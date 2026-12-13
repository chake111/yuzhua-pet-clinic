package com.yuzhua.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.spring.service.impl.ServiceImpl;
import com.yuzhua.common.BatchLookup;
import com.yuzhua.common.BizException;
import com.yuzhua.common.PageResult;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.dto.PageQuery;
import com.yuzhua.dto.ReviewForm;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.Doctor;
import com.yuzhua.entity.DoctorReview;
import com.yuzhua.entity.SysUser;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.mapper.DoctorReviewMapper;
import com.yuzhua.mapper.PetMapper;
import com.yuzhua.mapper.SysUserMapper;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.vo.PetDisplayVo;
import com.yuzhua.vo.ReviewVo;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class DoctorReviewService extends ServiceImpl<DoctorReviewMapper, DoctorReview> {

    private static final int COMMENT_REQUIRED_MAX = 3;
    private static final int MIN_RATING = 1;
    private static final int MAX_RATING = 5;

    private final SysUserMapper sysUserMapper;
    private final AppointmentService appointmentService;
    private final DoctorMapper doctorMapper;
    private final AppointmentMapper appointmentMapper;
    private final PetMapper petMapper;
    private final FileStorageService fileStorage;

    /** 先锁本人已完成预约，再落库评价、标记已评并锁医生刷新均分。 */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ReviewVo submit(ReviewForm req) {
        Appointment a = validateSubmitEligibility(req);
        DoctorReview r = buildReview(req, a);
        save(r);
        fileStorage.bind(r.getImages(), "REVIEW", r.getId(), null);
        appointmentService.markReviewed(Objects.requireNonNull(a.getId()));
        refreshDoctorStats(Objects.requireNonNull(a.getDoctorId()));
        return toVo(r, null, null, a, null, false);
    }

    private Appointment validateSubmitEligibility(ReviewForm req) {
        if (req.rating() == null || req.rating() < MIN_RATING || req.rating() > MAX_RATING) {
            throw new BizException("评分为 1-5 星");
        }
        if (req.rating() <= COMMENT_REQUIRED_MAX && (req.content() == null || req.content().isBlank())) {
            throw new BizException("三星及以下请填写评价说明");
        }
        if (req.appointmentId() == null) {
            throw new BizException("缺少预约单");
        }
        Appointment a = appointmentService.lockForWrite(req.appointmentId());
        if (!Objects.equals(a.getUserId(), UserContext.requireId())) {
            throw BizException.notFound("预约记录");
        }
        if (a.getStatus() != AppointmentStatus.FINISHED) {
            throw new BizException("问诊完成后才能评价");
        }
        if (Integer.valueOf(1).equals(a.getIsReviewed())) {
            throw new BizException("这个预约已经评价过了");
        }
        if (exists(Wrappers.<DoctorReview>lambdaQuery().eq(DoctorReview::getAppointmentId, a.getId()))) {
            // 原因: 兜底 is_reviewed 被手工改写时仍受唯一键语义保护
            throw new BizException("这个预约已经评价过了");
        }
        return a;
    }

    private DoctorReview buildReview(ReviewForm req, Appointment a) {
        DoctorReview r = new DoctorReview();
        r.setAppointmentId(a.getId());
        r.setUserId(a.getUserId());
        r.setDoctorId(a.getDoctorId());
        r.setClinicId(a.getClinicId());
        r.setDepartmentId(a.getDepartmentId());
        r.setRating(req.rating());
        r.setAttitudeScore(req.attitudeScore() == null ? req.rating() : req.attitudeScore());
        r.setEffectScore(req.effectScore() == null ? req.rating() : req.effectScore());
        r.setContent(req.content() == null || req.content().isBlank() ? null : req.content().trim());
        fileStorage.validateUploadUrls(req.images());
        r.setImages(req.images() == null || req.images().isBlank() ? null : req.images());
        r.setIsAnonymous(Integer.valueOf(1).equals(req.isAnonymous()) ? 1 : 0);
        r.setStatus(EnableStatus.ENABLED);
        return r;
    }

    /**
     * 医生或管理员回复评价：要求已登录，先对未裁剪原串校验非空白且 {@code reply.length() <= 500}，
     * 通过后再将 {@code reply.trim()} 与 {@code replyTime} 落库；
     * 医生身份仅可回复归属本人 {@code doctorId} 的评价（越权抛 403），管理员可代回复；直接覆写不校验展示状态。
     */
    @Transactional
    public void reply(Long id, @Nullable String reply) {
        if (reply == null || reply.isBlank()) {
            throw new BizException("请填写回复内容");
        }
        if (reply.length() > 500) {
            throw new BizException("回复不超过 500 字");
        }
        DoctorReview r = require(id);
        LoginUser u = UserContext.require();
        if (u.isDoctor() && !Objects.equals(r.getDoctorId(), u.getDoctorId())) {
            throw BizException.forbidden("只能回复自己收到的评价");
        }
        update(Wrappers.<DoctorReview>lambdaUpdate()
                .set(DoctorReview::getReply, reply.trim())
                .set(DoctorReview::getReplyTime, LocalDateTime.now())
                .eq(DoctorReview::getId, id));
    }

    /**
     * 显示 / 隐藏评价。评分聚合只统计启用态（{@code EnableStatus.ENABLED}，库值 {@code status = 1}）的行，
     * 按预约、评价、医生顺序加锁后重算评分。
     */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void changeStatus(Long id, @Nullable EnableStatus status) {
        if (status == null) {
            throw new BizException("状态只能是 0 隐藏 或 1 显示");
        }
        DoctorReview r = require(id);
        appointmentService.lockForWrite(Objects.requireNonNull(r.getAppointmentId()));
        update(Wrappers.<DoctorReview>lambdaUpdate()
                .set(DoctorReview::getStatus, status)
                .eq(DoctorReview::getId, id));
        Long doctorId = r.getDoctorId();
        if (doctorId != null) {
            refreshDoctorStats(doctorId);
        }
    }

    private void refreshDoctorStats(Long doctorId) {
        doctorMapper.selectByIdForUpdate(doctorId);
        doctorMapper.refreshStats(doctorId);
    }

    public DoctorReview require(Long id) {
        DoctorReview r = getById(id);
        if (r == null) {
            throw BizException.notFound("评价");
        }
        return r;
    }

    public PageResult<ReviewVo> pageForDoctor(Long doctorId, PageQuery q) {
        Page<DoctorReview> page = page(new Page<>(q.getPageNum(), q.getPageSize()),
                Wrappers.<DoctorReview>lambdaQuery()
                        .eq(DoctorReview::getDoctorId, doctorId)
                        .eq(DoctorReview::getStatus, EnableStatus.ENABLED)
                        .orderByDesc(DoctorReview::getCreateTime));
        return toVoPage(page, true);
    }

    public PageResult<ReviewVo> pageForStaff(@Nullable Long doctorId, @Nullable EnableStatus status, PageQuery q) {
        return pageForStaff(doctorId, status, q, null);
    }

    public PageResult<ReviewVo> pageForStaff(@Nullable Long doctorId, @Nullable EnableStatus status, PageQuery q,
                                              @Nullable Boolean replied) {
        LoginUser u = UserContext.require();
        Long scoped = u.isDoctor() ? UserContext.requireDoctorId() : doctorId;
        LambdaQueryWrapper<DoctorReview> qw = Wrappers.<DoctorReview>lambdaQuery()
                .eq(scoped != null, DoctorReview::getDoctorId, scoped)
                .eq(status != null, DoctorReview::getStatus, status)
                .orderByDesc(DoctorReview::getCreateTime);
        if (Boolean.TRUE.equals(replied)) qw.isNotNull(DoctorReview::getReply).ne(DoctorReview::getReply, "");
        if (Boolean.FALSE.equals(replied)) qw.and(w -> w.isNull(DoctorReview::getReply).or().eq(DoctorReview::getReply, ""));
        return toVoPage(page(new Page<>(q.getPageNum(), q.getPageSize()), qw), false);
    }

    private PageResult<ReviewVo> toVoPage(Page<DoctorReview> page, boolean anonymousMasked) {
        Map<Long, SysUser> users = usersOf(page.getRecords());
        // 原因: 医生归属与预约上下文仅后台需要，公开展示以医生主页为上下文不冗余查询
        Map<Long, Doctor> doctors = anonymousMasked ? Map.of() : doctorsOf(page.getRecords());
        Map<Long, Appointment> appointments = anonymousMasked ? Map.of() : appointmentsOf(page.getRecords());
        Map<Long, PetDisplayVo> pets = petsOf(appointments.values());
        List<ReviewVo> rows = page.getRecords().stream().map(r -> {
            SysUser u = users.get(r.getUserId());
            Doctor d = doctors.get(r.getDoctorId());
            Appointment a = appointments.get(r.getAppointmentId());
            PetDisplayVo p = a == null ? null : pets.get(a.getPetId());
            return toVo(r, u, d, a, p, anonymousMasked);
        }).toList();
        return PageResult.of(page, rows);
    }

    private static ReviewVo toVo(DoctorReview r, @Nullable SysUser u, @Nullable Doctor d,
                                 @Nullable Appointment a, @Nullable PetDisplayVo p, boolean anonymousMasked) {
        boolean masked = anonymousMasked && Integer.valueOf(1).equals(r.getIsAnonymous());
        String userNickname = masked ? "匿名用户" : (u == null ? null : u.getNickname());
        String userAvatar = masked ? null : (u == null ? null : u.getAvatar());
        return new ReviewVo(
                Objects.requireNonNull(r.getId()),
                Objects.requireNonNull(r.getAppointmentId()),
                Objects.requireNonNull(r.getDoctorId()),
                Objects.requireNonNull(r.getDepartmentId()),
                r.getRating(),
                r.getAttitudeScore(),
                r.getEffectScore(),
                r.getContent(),
                r.getImages(),
                r.getIsAnonymous(),
                r.getReply(),
                r.getReplyTime(),
                r.getStatus(),
                r.getCreateTime(),
                userNickname,
                userAvatar,
                d == null ? null : d.getName(),
                d == null ? null : d.getTitle(),
                a == null ? null : a.getOrderNo(),
                a == null ? null : a.getAppointmentDate(),
                p == null ? null : p.name(),
                p == null ? null : p.species()
        );
    }

    private Map<Long, SysUser> usersOf(List<DoctorReview> rows) {
        return BatchLookup.mapByIds(sysUserMapper::selectBatchIds,
                BatchLookup.ids(rows, DoctorReview::getUserId), SysUser::getId);
    }

    private Map<Long, Doctor> doctorsOf(List<DoctorReview> rows) {
        return BatchLookup.mapByIds(doctorMapper::selectBatchIds,
                BatchLookup.ids(rows, DoctorReview::getDoctorId), Doctor::getId);
    }

    private Map<Long, Appointment> appointmentsOf(List<DoctorReview> rows) {
        return BatchLookup.mapByIds(appointmentMapper::selectBatchIds,
                BatchLookup.ids(rows, DoctorReview::getAppointmentId), Appointment::getId);
    }

    private Map<Long, PetDisplayVo> petsOf(Collection<Appointment> appointments) {
        return BatchLookup.mapByIds(petMapper::selectHistoryDisplay,
                BatchLookup.ids(appointments, Appointment::getPetId), PetDisplayVo::id);
    }
}
