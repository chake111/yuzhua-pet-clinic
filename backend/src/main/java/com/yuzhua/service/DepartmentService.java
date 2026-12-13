package com.yuzhua.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.spring.service.impl.ServiceImpl;
import com.yuzhua.common.BizException;
import com.yuzhua.common.PageResult;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.dto.DepartmentForm;
import com.yuzhua.dto.PageQuery;
import com.yuzhua.entity.Department;
import com.yuzhua.entity.Doctor;
import com.yuzhua.mapper.DepartmentMapper;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.mapper.MedicalRecordMapper;
import com.yuzhua.mapper.DoctorReviewMapper;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.MedicalRecord;
import com.yuzhua.entity.DoctorReview;
import com.yuzhua.vo.DepartmentVo;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class DepartmentService extends ServiceImpl<DepartmentMapper, Department> {

    private final DoctorMapper doctorMapper;
    private final AppointmentMapper appointmentMapper;
    private final MedicalRecordMapper recordMapper;
    private final DoctorReviewMapper reviewMapper;

    private static final int DEFAULT_SORT = 99;

    private @Nullable DepartmentCache cache;

    @org.springframework.beans.factory.annotation.Autowired
    void enableCache(DepartmentCache cache) {
        this.cache = cache;
    }

    private void changed() {
        if (cache != null) {
            cache.evict();
        }
    }

    public List<DepartmentVo> listEnabled() {
        return cache == null ? queryEnabled() : cache.enabled(this::queryEnabled);
    }

    private List<DepartmentVo> queryEnabled() {
        return list(Wrappers.<Department>lambdaQuery()
                .eq(Department::getStatus, EnableStatus.ENABLED)
                .orderByAsc(Department::getSort)
                .orderByAsc(Department::getId))
                .stream().map(DepartmentService::toVo).toList();
    }

    public PageResult<DepartmentVo> page(PageQuery query, @Nullable String keyword) {
        LambdaQueryWrapper<Department> qw = Wrappers.<Department>lambdaQuery()
                .like(keyword != null && !keyword.isBlank(), Department::getName, keyword)
                .orderByAsc(Department::getSort)
                .orderByAsc(Department::getId);
        Page<Department> page = page(new Page<>(query.getPageNum(), query.getPageSize()), qw);
        return PageResult.of(page, page.getRecords().stream().map(DepartmentService::toVo).toList());
    }

    /**
     * 校验名称与编码必填、应用层判重（{@code exists}，并发同编码由库表唯一约束兜底）后新建科室；
     * 排序默认 {@code DEFAULT_SORT}，{@code status} 非空时校验合法性，为空默认 {@code EnableStatus.ENABLED}。
     */
    @Transactional
    public DepartmentVo create(DepartmentForm form) {
        requireName(form.name());
        requireCode(form.code());
        if (form.status() != null) {
            requireStatus(form.status());
        }
        if (exists(Wrappers.<Department>lambdaQuery().eq(Department::getCode, form.code()))) {
            throw new BizException("科室编码 " + form.code() + " 已存在");
        }
        Department d = new Department();
        d.setName(form.name());
        d.setCode(form.code());
        d.setIcon(form.icon());
        d.setDescription(form.description());
        d.setSort(form.sort() == null ? DEFAULT_SORT : form.sort());
        d.setStatus(form.status() == null ? EnableStatus.ENABLED : form.status());
        save(d);
        changed();
        return toVo(d);
    }

    /**
     * 校验科室存在、{@code name} 与 {@code code} 必填，并在编码变更时排除自身 {@code id} 校验唯一性后更新；
     * {@code status} 仅在非 {@code null} 时校验合法性。
     */
    @Transactional
    public void update(Long id, DepartmentForm form) {
        Department d = require(id);
        requireName(form.name());
        requireCode(form.code());
        if (form.status() != null) {
            requireStatus(form.status());
        }
        String code = Objects.requireNonNull(form.code());
        if (!code.equals(d.getCode())
                && exists(Wrappers.<Department>lambdaQuery()
                .eq(Department::getCode, code).ne(Department::getId, id))) {
            throw new BizException("科室编码 " + code + " 已存在");
        }
        Department row = new Department();
        row.setId(id);
        row.setName(form.name());
        row.setCode(code);
        row.setIcon(form.icon());
        row.setDescription(form.description());
        row.setSort(form.sort());
        row.setStatus(form.status());
        updateById(row);
        changed();
    }

    /**
     * 在 READ_COMMITTED 与科室行锁内校验无医生挂靠及历史业务引用后逻辑删除科室。
     * 与 DoctorService 写入共用科室行锁，防止删科与转科并发产生悬空归属。
     */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void remove(Long id) {
        // 原因: 必须走锁定读校验存在并串行化 DoctorService 写入，避免快照读并发产生悬空医生
        if (baseMapper.selectByIdForUpdate(id) == null) {
            throw BizException.notFound("科室");
        }
        long mounted = doctorMapper.selectCount(Wrappers.<Doctor>lambdaQuery()
                .eq(Doctor::getDepartmentId, id));
        if (mounted > 0) {
            throw new BizException("该科室下还有 " + mounted + " 名医生，请先调整医生归属");
        }
        if (appointmentMapper.selectCount(Wrappers.<Appointment>lambdaQuery().eq(Appointment::getDepartmentId, id)) > 0
                || recordMapper.selectCount(Wrappers.<MedicalRecord>lambdaQuery().eq(MedicalRecord::getDepartmentId, id)) > 0
                || reviewMapper.selectCount(Wrappers.<DoctorReview>lambdaQuery().eq(DoctorReview::getDepartmentId, id)) > 0) {
            throw new BizException("科室已有业务记录，请使用停用保留档案");
        }
        removeById(id);
        changed();
    }

    /** 停用科室从启用列表下架，关联医生和既有诊疗记录继续保留原科室归属。 */
    @Transactional
    public void changeStatus(Long id, @Nullable EnableStatus status) {
        requireStatus(status);
        require(id);
        update(Wrappers.<Department>lambdaUpdate()
                .set(Department::getStatus, status)
                .eq(Department::getId, id));
        changed();
    }

    public Department require(Long id) {
        Department d = getById(id);
        if (d == null) {
            throw BizException.notFound("科室");
        }
        return d;
    }

    private void requireName(@Nullable String name) {
        if (name == null || name.isBlank()) {
            throw new BizException("请填写科室名称");
        }
    }

    private void requireCode(@Nullable String code) {
        if (code == null || code.isBlank()) {
            throw new BizException("请填写科室编码");
        }
    }

    private void requireStatus(@Nullable EnableStatus status) {
        if (status == null) {
            throw new BizException("状态只能是停用或启用");
        }
    }

    private static DepartmentVo toVo(Department d) {
        return new DepartmentVo(
                Objects.requireNonNull(d.getId()),
                Objects.requireNonNull(d.getName()),
                Objects.requireNonNull(d.getCode()),
                d.getIcon(),
                d.getDescription(),
                d.getSort(),
                d.getStatus(),
                d.getCreateTime()
        );
    }
}
