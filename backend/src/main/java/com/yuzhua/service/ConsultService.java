package com.yuzhua.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.spring.service.impl.ServiceImpl;
import com.yuzhua.common.BizException;
import com.yuzhua.common.BatchLookup;
import com.yuzhua.common.PageResult;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSenderRole;
import com.yuzhua.domain.enums.ConsultSessionStatus;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.dto.ConsultForm;
import com.yuzhua.dto.ConsultMessageQuery;
import com.yuzhua.domain.policy.ConsultPolicy;
import com.yuzhua.dto.AdminConsultQuery;
import com.yuzhua.dto.ClientConsultQuery;
import com.yuzhua.entity.ConsultMessage;
import com.yuzhua.entity.ConsultSession;
import com.yuzhua.entity.Doctor;
import com.yuzhua.entity.Pet;
import com.yuzhua.entity.SysUser;
import com.yuzhua.mapper.ConsultMessageMapper;
import com.yuzhua.mapper.ConsultSessionMapper;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.mapper.PetMapper;
import com.yuzhua.mapper.SysUserMapper;
import com.yuzhua.security.LoginUser;
import com.yuzhua.consult.ws.ConsultPushGateway;
import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.security.UserContext;
import com.yuzhua.vo.ConsultMessageVo;
import com.yuzhua.vo.ConsultSessionVo;
import com.yuzhua.vo.PetDisplayVo;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Consumer;

@Service
@RequiredArgsConstructor
public class ConsultService extends ServiceImpl<ConsultSessionMapper, ConsultSession> {

    private static final int MAX_SUGGEST_LEN = 500;
    private static final int RECENT_MAX = 50;
    private static final int MAX_REASON_LEN = 255;
    private static final int READ_BATCH_SIZE = 500;

    private final ConsultMessageMapper messageMapper;
    private final ConsultPushGateway consultPush;
    private final PetService petService;
    private final PetMapper petMapper;
    private final DoctorMapper doctorMapper;
    private final SysUserMapper sysUserMapper;
    private final PlatformTransactionManager txManager;
    private final FileStorageService fileStorage;
    private final ClinicalGrantService grants;
    @org.springframework.beans.factory.annotation.Autowired
    private @Nullable ConsultReferralService referrals;

    private boolean unavailable(ConsultSession session) {
        return session.getStatus() != ConsultSessionStatus.CLOSED && referrals != null
                && !referrals.reachable(session.getDoctorId());
    }

    /**
     * 校验宠物归属、医生存在且在诊（{@code EnableStatus.ENABLED}）及症状非空白后创建免费图文问诊会话（初始待接诊，未读数归零）。
     * 本接口无幂等键去重，重复提交会创建独立会话。
     */
    @Transactional
    public ConsultSessionVo create(ConsultForm req) {
        if (req.petId() == null) {
            throw new BizException("请选择问诊宠物");
        }
        Pet pet = petService.requireOwned(req.petId());
        if (req.doctorId() == null) {
            throw new BizException("请选择医生");
        }
        Doctor doctor = doctorMapper.selectById(req.doctorId());
        if (doctor == null) {
            throw BizException.notFound("医生");
        }
        if (doctor.getStatus() != EnableStatus.ENABLED) {
            throw new BizException("该医生已停诊，请换个医生");
        }
        if (referrals != null && !referrals.reachable(doctor.getId())) {
            throw new BizException("这位医生暂时无法接诊，请更换医生");
        }
        String symptom = req.symptom();
        if (symptom == null || symptom.isBlank()) {
            throw new BizException("请描述症状");
        }
        ConsultSession s = new ConsultSession();
        s.setUserId(pet.getUserId());
        s.setDoctorId(doctor.getId());
        s.setClinicId(doctor.getClinicId());
        s.setPetId(pet.getId());
        s.setSymptom(symptom.trim());
        fileStorage.validateUploadUrls(req.images());
        s.setImages(blankToNull(req.images()));
        s.setStatus(ConsultSessionStatus.PENDING);
        s.setUserUnread(0);
        s.setDoctorUnread(0);
        save(s);
        if (Boolean.TRUE.equals(req.shareHistory())) {
            grants.grant(s);
        }
        fileStorage.bind(s.getImages(), "CONSULT", s.getId(), s.getClinicId());
        // 原因: 新建时宠物档案必未删除，直接复用刚校验的实体构建展示摘要；历史列表再走含已删档案查询
        PetDisplayVo brief = new PetDisplayVo(Objects.requireNonNull(pet.getId()), Objects.requireNonNull(pet.getName()), Objects.requireNonNull(pet.getSpecies()), pet.getBreed(), pet.getAvatar());
        return toVo(s, false, brief, doctor, null);
    }

    /**
     * 医生接诊。先锁会话行再判断状态，和发送/结束/处置共用同一把锁；
     * 条件更新仍保留，锁外被其他路径改动时不会误覆盖。
     */
    @Transactional
    public void accept(Long sessionId) {
        ConsultSession s = lockMember(sessionId);
        ConsultPolicy.assertCanAccept(s.getStatus(), UserContext.require().isDoctor());
        Long sid = Objects.requireNonNull(s.getId());
        boolean won = update(Wrappers.<ConsultSession>lambdaUpdate()
                .set(ConsultSession::getStatus, ConsultSessionStatus.ACTIVE)
                .set(ConsultSession::getStartTime, LocalDateTime.now())
                .eq(ConsultSession::getId, sid)
                .eq(ConsultSession::getStatus, ConsultSessionStatus.PENDING));
        if (!won) {
            throw new BizException("这个会话已被接诊，请刷新");
        }
        ConsultMessage sys = systemMessage(sid, s.getClinicId(), "医生已接诊，会话开始。");
        consultPush.push(sid, new ConsultWsServerFrame.SessionFrame(
                sid, ConsultSessionStatus.ACTIVE, null, toMessageVo(sys)));
    }

    /**
     * 结束会话：持会话行锁校验状态（医生随时可结束并可附不超过 500 字小结；患者仅可关闭待接诊会话且忽略小结），
     * 并经条件更新写入 {@code CLOSED}。结束系统消息仅通过 {@code consultPush.push} 注册 {@code afterCommit}
     * 在事务提交后推送，确保对端仅在库内提交成功后收到终止帧。
     */
    @Transactional
    public void close(Long sessionId, @Nullable String summary) {
        ConsultSession s = lockMember(sessionId);
        boolean byDoctor = UserContext.require().isDoctor();
        if (byDoctor || !unavailable(s)) {
            ConsultPolicy.assertCanClose(s.getStatus(), byDoctor);
        }
        String concl = byDoctor ? blankToNull(summary) : null;
        if (concl != null && concl.length() > MAX_SUGGEST_LEN) {
            throw new BizException("问诊小结不超过 500 字");
        }
        Long sid = Objects.requireNonNull(s.getId());
        boolean won = update(Wrappers.<ConsultSession>lambdaUpdate()
                .set(ConsultSession::getStatus, ConsultSessionStatus.CLOSED)
                .set(ConsultSession::getEndTime, LocalDateTime.now())
                .set(concl != null, ConsultSession::getSummary, concl)
                .eq(ConsultSession::getId, sid)
                .eq(ConsultSession::getStatus, s.getStatus()));
        if (!won) {
            throw new BizException("会话状态刚刚变化，请刷新后再试");
        }
        ConsultMessage sys = systemMessage(sid, s.getClinicId(), byDoctor ? "医生已结束本次问诊。" : "用户已关闭本次问诊。");
        consultPush.push(sid, new ConsultWsServerFrame.SessionFrame(
                sid, ConsultSessionStatus.CLOSED, concl, toMessageVo(sys)));
    }

    public ConsultSession requireMember(Long sessionId) {
        return requireMember(getById(sessionId));
    }

    private ConsultSession requireMember(@Nullable ConsultSession s) {
        if (s == null) {
            throw BizException.notFound("问诊会话");
        }
        LoginUser u = UserContext.require();
        if (u.isDoctor() && !Objects.equals(u.getClinicId(), s.getClinicId())) {
            throw BizException.forbidden("无法访问其他院区的问诊");
        }
        ConsultPolicy.assertParticipantAccess(u.isClient() ? u.getId() : null, u.isDoctor() ? u.getDoctorId() : null,
                s.getUserId(), s.getDoctorId(), s.getModerateStatus());
        return s;
    }

    private ConsultSession lockMember(Long sessionId) {
        return requireMember(baseMapper.selectByIdForUpdate(sessionId));
    }

    private ConsultSession lockSession(Long sessionId) {
        ConsultSession s = baseMapper.selectByIdForUpdate(sessionId);
        if (s == null) {
            throw BizException.notFound("问诊会话");
        }
        return s;
    }

    public ConsultSessionVo detailMine(Long id) {
        ConsultSession s = requireMember(id);
        return buildVos(List.of(s), UserContext.require().isDoctor()).get(0);
    }

    public PageResult<ConsultSessionVo> pageMine(ClientConsultQuery q) {
        LoginUser u = UserContext.require();
        if (!u.isClient() && !u.isDoctor()) {
            throw BizException.forbidden("管理员账号不参与问诊会话");
        }
        // 原因: 条件式 eq 第三参会在调用前求值，不能在患者分支触发 requireDoctorId() 抛 403
        Long mineAsDoctor = u.isDoctor() ? UserContext.requireDoctorId() : null;
        LambdaQueryWrapper<ConsultSession> qw = Wrappers.<ConsultSession>lambdaQuery()
                .eq(u.isClient(), ConsultSession::getUserId, u.getId())
                .eq(mineAsDoctor != null, ConsultSession::getDoctorId, mineAsDoctor)
                // 原因: 被管理员处置的会话对参与方不可见，避免出现无法点开的未读红点
                .eq(ConsultSession::getModerateStatus, ConsultModerationStatus.NORMAL)
                .eq(q.getStatus() != null, ConsultSession::getStatus, q.getStatus())
                .last("ORDER BY COALESCE(last_message_time, create_time) DESC, id DESC");
        Page<ConsultSession> page = page(new Page<>(q.getPageNum(), q.getPageSize()), qw);
        return PageResult.of(page, buildVos(page.getRecords(), u.isDoctor()));
    }

    public PageResult<ConsultSessionVo> pageForAdmin(AdminConsultQuery q) {
        Page<ConsultSession> page = page(new Page<>(q.getPageNum(), q.getPageSize()),
                Wrappers.<ConsultSession>lambdaQuery()
                        .eq(q.getStatus() != null, ConsultSession::getStatus, q.getStatus())
                        .eq(q.getModerateStatus() != null, ConsultSession::getModerateStatus, q.getModerateStatus())
                        .orderByDesc(ConsultSession::getLastMessageTime)
                        .orderByDesc(ConsultSession::getId));
        return PageResult.of(page, buildVos(page.getRecords(), false));
    }

    private List<ConsultSessionVo> buildVos(List<ConsultSession> rows, boolean asDoctor) {
        if (rows.isEmpty()) {
            return List.of();
        }
        Map<Long, PetDisplayVo> pets = BatchLookup.mapByIds(petMapper::selectHistoryDisplay, BatchLookup.ids(rows, ConsultSession::getPetId), PetDisplayVo::id);
        Map<Long, Doctor> doctors = BatchLookup.mapByIds(doctorMapper::selectBatchIds, BatchLookup.ids(rows, ConsultSession::getDoctorId), Doctor::getId);
        Map<Long, SysUser> users = BatchLookup.mapByIds(sysUserMapper::selectBatchIds, BatchLookup.ids(rows, ConsultSession::getUserId), SysUser::getId);
        List<ConsultSessionVo> out = new ArrayList<>(rows.size());
        for (ConsultSession s : rows) {
            out.add(toVo(s, asDoctor, pets.get(s.getPetId()), doctors.get(s.getDoctorId()), users.get(s.getUserId())));
        }
        return out;
    }

    public PageResult<ConsultMessageVo> history(Long sessionId, ConsultMessageQuery q) {
        requireMember(sessionId);
        return pageHistory(sessionId, q, false);
    }

    public PageResult<ConsultMessageVo> historyForViewer(Long sessionId, ConsultMessageQuery q) {
        boolean admin = UserContext.require().isAdmin();
        if (admin) {
            if (getById(sessionId) == null) {
                throw BizException.notFound("问诊会话");
            }
        } else {
            requireMember(sessionId);
        }
        return pageHistory(sessionId, q, admin);
    }

    private PageResult<ConsultMessageVo> pageHistory(Long sessionId, ConsultMessageQuery q, boolean includeHidden) {
        if (q.getBeforeId() != null && q.getAfterId() != null) throw new BizException("消息游标不能同时使用");
        Page<ConsultMessage> page = messageMapper.selectPage(new Page<>(q.getPageNum(), q.getPageSize()),
                Wrappers.<ConsultMessage>lambdaQuery()
                        .eq(ConsultMessage::getSessionId, sessionId)
                        .lt(q.getBeforeId() != null, ConsultMessage::getId, q.getBeforeId())
                        .gt(q.getAfterId() != null, ConsultMessage::getId, q.getAfterId())
                        // 原因: 管理员审计视图保留已屏蔽消息便于合规追溯，参与方视图过滤屏蔽行
                        .eq(!includeHidden, ConsultMessage::getHidden, ConsultMessage.HIDE_NO)
                        .orderBy(true, q.getAfterId() != null, ConsultMessage::getId));
        return PageResult.of(page, ConsultService::toMessageVo);
    }

    public List<ConsultMessageVo> recent(Long sessionId, int limit) {
        int n = Math.min(Math.max(limit, 1), RECENT_MAX);
        List<ConsultMessage> rows = messageMapper.selectList(Wrappers.<ConsultMessage>lambdaQuery()
                .eq(ConsultMessage::getSessionId, sessionId)
                .eq(ConsultMessage::getHidden, ConsultMessage.HIDE_NO)
                .orderByDesc(ConsultMessage::getId)
                .last("LIMIT " + n));
        Collections.reverse(rows);
        return rows.stream().map(ConsultService::toMessageVo).toList();
    }

    /**
     * 在会话行锁内落库消息并累加对侧未读数与最后消息摘要。
     * 清零仅由 {@link #markRead} 在同锁内完成，避免在线推送丢帧导致红点永久丢失。
     */
    @Transactional
    public ConsultMessageVo send(Long sessionId, @Nullable ConsultMsgType msgType, @Nullable String content) {
        return send(sessionId, msgType, content, null, null);
    }

    @Transactional
    public ConsultMessageVo send(Long sessionId, @Nullable ConsultMsgType msgType, @Nullable String content,
                                 @Nullable String clientMessageId, @Nullable Long serviceItemId) {
        ConsultSession s = lockMember(sessionId);
        LoginUser u = UserContext.require();
        boolean byDoctor = u.isDoctor();
        ConsultMsgType type = ConsultPolicy.validateMessageType(msgType, byDoctor);
        String text = ConsultPolicy.validateMessageContent(type, content);
        Long sid = Objects.requireNonNull(s.getId());
        ConsultMessage m = buildMessage(sid, u, byDoctor, type, text);
        m.setClinicId(s.getClinicId());
        m.setClientMessageId(clientMessageId);
        m.setServiceItemId(serviceItemId);
        ConsultMessage previous = previous(m);
        if (previous != null) {
            return toMessageVo(previous);
        }
        ConsultPolicy.assertCanSend(s.getStatus());
        if (unavailable(s)) {
            throw new BizException("接诊医生暂时无法继续问诊，请刷新后关闭本次会话并另选医生");
        }
        if (type == ConsultMsgType.IMAGE) {
            fileStorage.validateSingleUploadUrl(text);
        }
        if (serviceItemId != null && type != ConsultMsgType.SUGGEST) {
            throw new BizException("仅到院建议可选择服务项目");
        }
        messageMapper.insert(m);
        if (type == ConsultMsgType.IMAGE) {
            fileStorage.bind(text, "MESSAGE", m.getId(), s.getClinicId());
        }
        if (type == ConsultMsgType.SUGGEST && referrals != null) {
            if (s.getStatus() != ConsultSessionStatus.ACTIVE || (clientMessageId != null && serviceItemId == null)) {
                throw new BizException("请在接诊后选择服务项目再发送建议");
            }
            // 旧版医生端的普通建议没有服务项目，维持消息展示，不建立转诊或共享关系。
            if (serviceItemId != null) {
                referrals.recommend(s, m, serviceItemId);
            }
        }
        baseMapper.touchOnMessage(sid, ConsultPolicy.buildPreview(type, text), byDoctor, true);
        return toMessageVo(m);
    }

    private @Nullable ConsultMessage previous(ConsultMessage message) {
        String id = message.getClientMessageId();
        if (id == null) {
            return null;
        }
        if (!id.matches("[a-zA-Z0-9._:-]{8,64}")) {
            throw new BizException("发送标识格式有误");
        }
        ConsultMessage previous = messageMapper.selectOne(Wrappers.<ConsultMessage>lambdaQuery()
                .eq(ConsultMessage::getSessionId, message.getSessionId())
                .eq(ConsultMessage::getSenderRole, message.getSenderRole())
                .eq(ConsultMessage::getSenderId, message.getSenderId())
                .eq(ConsultMessage::getClientMessageId, id));
        if (previous != null && (previous.getMsgType() != message.getMsgType()
                || !Objects.equals(previous.getContent(), message.getContent())
                || !Objects.equals(previous.getServiceItemId(), message.getServiceItemId())
                || Objects.equals(previous.getHidden(), ConsultMessage.HIDE_YES))) {
            throw new BizException("此发送标识已使用，请核对聊天记录");
        }
        return previous;
    }

    private ConsultMessage buildMessage(Long sessionId, LoginUser u, boolean byDoctor, ConsultMsgType type, String text) {
        ConsultMessage m = new ConsultMessage();
        m.setSessionId(sessionId);
        // 原因: 后台账号 id 与医生 id 独立编号，消息发送者统一存医生侧业务 id 以对齐会话归属
        m.setSenderId(byDoctor ? u.getDoctorId() : u.getId());
        m.setSenderRole(byDoctor ? ConsultSenderRole.DOCTOR : ConsultSenderRole.USER);
        m.setSenderName(u.getName());
        m.setSenderAvatar(u.getAvatar());
        m.setMsgType(type);
        m.setContent(text);
        m.setIsRead(0);
        return m;
    }

    public List<Long> markRead(Long sessionId) {
        List<Long> ids = new ArrayList<>();
        markRead(sessionId, ids::addAll);
        return ids;
    }

    public void markRead(Long sessionId, Consumer<List<Long>> afterBatch) {
        // 原因: 每批提交后才能发回执，首批上界固定以保留并发到达的新消息。
        TransactionTemplate tx = new TransactionTemplate(txManager);
        tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        ReadBatch batch = Objects.requireNonNull(tx.execute(status -> readBatch(sessionId, 0, null)));
        afterBatch.accept(batch.ids());
        while (batch.ids().size() == READ_BATCH_SIZE && batch.ids().getLast() < batch.maxId()) {
            long afterId = batch.ids().getLast();
            long upperBound = batch.maxId();
            batch = Objects.requireNonNull(tx.execute(status -> readBatch(sessionId, afterId, upperBound)));
            if (!batch.ids().isEmpty()) {
                afterBatch.accept(batch.ids());
            }
        }
    }

    private ReadBatch readBatch(Long sessionId, long afterId, @Nullable Long maxId) {
        lockMember(sessionId);
        ConsultSenderRole peer = UserContext.require().isDoctor() ? ConsultSenderRole.USER : ConsultSenderRole.DOCTOR;
        Long upperBound = maxId == null ? messageMapper.latestUnreadPeerId(sessionId, peer) : maxId;
        if (upperBound == null) {
            baseMapper.refreshUnread(sessionId);
            return new ReadBatch(List.of(), 0);
        }
        List<Long> ids = messageMapper.unreadPeerIdsForUpdate(sessionId, peer, afterId, upperBound, READ_BATCH_SIZE);
        if (!ids.isEmpty() && messageMapper.markPeerRead(sessionId, peer, ids) != ids.size()) {
            throw new IllegalStateException("已读消息更新数量不一致");
        }
        baseMapper.refreshUnread(sessionId);
        return new ReadBatch(ids, upperBound);
    }

    private record ReadBatch(List<Long> ids, long maxId) {
    }

    public long unreadTotal() {
        LoginUser u = UserContext.require();
        if (!u.isClient() && !u.isDoctor()) {
            return 0;
        }
        Long mineAsDoctor = u.isDoctor() ? UserContext.requireDoctorId() : null;
        return count(Wrappers.<ConsultSession>lambdaQuery()
                .eq(u.isClient(), ConsultSession::getUserId, u.getId())
                .eq(mineAsDoctor != null, ConsultSession::getDoctorId, mineAsDoctor)
                // 原因: 被处置的会话对参与方不可见，须同步从红点计数排除
                .eq(ConsultSession::getModerateStatus, ConsultModerationStatus.NORMAL)
                .gt(u.isClient(), ConsultSession::getUserUnread, 0)
                .gt(u.isDoctor(), ConsultSession::getDoctorUnread, 0));
    }

    /**
     * 管理员屏蔽/恢复消息，仅改 hidden 标志并重算会话摘要与未读角标（锁顺序：会话行 -> 消息行）；
     * 不修改会话诊疗状态与已读标志。
     */
    @Transactional
    public void changeMessageHidden(Long messageId, @Nullable Integer hidden, @Nullable String reason) {
        if (hidden == null || (hidden != ConsultMessage.HIDE_NO && hidden != ConsultMessage.HIDE_YES)) {
            throw new BizException("无法完成消息操作，请刷新后重试");
        }
        // 原因: 先用普通读定位所属会话，再严格按“会话行 -> 消息行”加锁防止与 send/markRead 成环
        ConsultMessage found = messageMapper.selectById(messageId);
        if (found == null) {
            throw BizException.notFound("问诊消息");
        }
        lockSession(Objects.requireNonNull(found.getSessionId()));
        // 原因: 持会话锁后重新当前读消息行，防止并发管理员基于旧快照覆盖标志位
        ConsultMessage m = messageMapper.selectByIdForUpdate(messageId);
        if (m == null) {
            throw BizException.notFound("问诊消息");
        }
        boolean hide = hidden == ConsultMessage.HIDE_YES;
        String why = blankToNull(reason);
        if (hide && why == null) {
            throw new BizException("请填写屏蔽原因");
        }
        if (why != null && why.length() > MAX_REASON_LEN) {
            throw new BizException("屏蔽原因不超过 255 字");
        }
        messageMapper.update(null, Wrappers.<ConsultMessage>lambdaUpdate()
                .set(ConsultMessage::getHidden, hidden)
                .set(ConsultMessage::getHiddenReason, hide ? why : null)
                .set(ConsultMessage::getHiddenBy, hide ? UserContext.requireId() : null)
                .set(ConsultMessage::getHiddenTime, hide ? LocalDateTime.now() : null)
                .eq(ConsultMessage::getId, messageId));
        Long sid = Objects.requireNonNull(m.getSessionId());
        // 原因: 被屏蔽或恢复的消息可能是最后一条或未读消息，须按剩余可见消息重算摘要与未读
        refreshSessionAggregates(sid);
        m.setHidden(hidden);
        m.setHiddenReason(null);
        m.setHiddenBy(null);
        m.setHiddenTime(null);
        consultPush.push(sid, new ConsultWsServerFrame.MessageVisibilityFrame(
                sid, messageId, hidden, hidden == 0 ? toMessageVo(m) : null));
    }

    /**
     * 管理员处置会话（{@code ConsultModerationStatus.INVALID} 无效关闭 / {@code VIOLATION} 违规屏蔽 / {@code NORMAL} 撤销处置；{@code null} 抛业务异常），持会话行锁执行。
     * 非 {@code NORMAL} 处置连带关闭未结束会话并由 {@link ConsultPush#pushModeration} 清退房间订阅；撤销不恢复关闭态。
     */
    @Transactional
    public void moderate(Long sessionId, @Nullable ConsultModerationStatus moderateStatus, @Nullable String reason) {
        if (moderateStatus == null) {
            throw new BizException("无法完成会话处置，请刷新后重试");
        }
        // 原因: 处置与发送/结束共用会话行锁，保证处置提交时无在途消息写入
        ConsultSession s = lockSession(sessionId);
        if (moderateStatus == ConsultModerationStatus.NORMAL) {
            // 原因: 撤销处置仅清空处置标志，已连带关闭的会话保持关闭态
            update(Wrappers.<ConsultSession>lambdaUpdate()
                    .set(ConsultSession::getModerateStatus, ConsultModerationStatus.NORMAL)
                    .set(ConsultSession::getModerateReason, null)
                    .set(ConsultSession::getModerateBy, null)
                    .set(ConsultSession::getModerateTime, null)
                    .eq(ConsultSession::getId, sessionId));
            consultPush.push(sessionId,
                    new ConsultWsServerFrame.ModerationFrame(sessionId, ConsultModerationStatus.NORMAL));
            return;
        }
        String why = blankToNull(reason);
        if (why == null) {
            throw new BizException("请填写处置原因");
        }
        if (why.length() > MAX_REASON_LEN) {
            throw new BizException("处置原因不超过 255 字");
        }
        boolean closeIt = s.getStatus() != ConsultSessionStatus.CLOSED;
        boolean won = update(Wrappers.<ConsultSession>lambdaUpdate()
                .set(ConsultSession::getModerateStatus, moderateStatus)
                .set(ConsultSession::getModerateReason, why)
                .set(ConsultSession::getModerateBy, UserContext.requireId())
                .set(ConsultSession::getModerateTime, LocalDateTime.now())
                .set(closeIt, ConsultSession::getStatus, ConsultSessionStatus.CLOSED)
                .set(closeIt, ConsultSession::getEndTime, LocalDateTime.now())
                .eq(ConsultSession::getId, sessionId)
                .eq(closeIt, ConsultSession::getStatus, s.getStatus()));
        if (!won) {
            throw new BizException("会话状态刚刚变化，请刷新后再试");
        }
        if (closeIt) {
            // 原因: 处置关闭后的系统消息仅管理员审计视图可见，参与方已无法读取整个会话
            systemMessage(sessionId, s.getClinicId(), "该会话已由管理员处置关闭。");
        }
        // 原因: pushModeration 内部注册 afterCommit，在事务提交后先发 MODERATION 帧再清退房间订阅，防旧连接续收正文
        consultPush.pushModeration(sessionId, new ConsultWsServerFrame.ModerationFrame(sessionId, moderateStatus));
    }

    private void refreshSessionAggregates(Long sessionId) {
        baseMapper.refreshUnread(sessionId);
        // 原因: changeMessageHidden 锁会话前已执行普通 SELECT，此处须用 FOR UPDATE 当前读最新可见消息以重算末条摘要
        ConsultMessage last = messageMapper.selectLastVisibleForUpdate(sessionId);
        if (last == null) {
            baseMapper.setLastMessage(sessionId, null, null);
        } else {
            ConsultMsgType msgType = last.getMsgType() == null ? ConsultMsgType.TEXT : last.getMsgType();
            baseMapper.setLastMessage(sessionId,
                    ConsultPolicy.buildPreview(msgType, last.getContent() == null ? "" : last.getContent()),
                    last.getCreateTime());
        }
    }

    public void markDoctorOnline(Long doctorId, boolean online) {
        doctorMapper.update(null, Wrappers.<Doctor>lambdaUpdate()
                .setSql(online ? "online_status = IF(status = 1, 1, 0)" : "online_status = 0")
                .eq(Doctor::getId, doctorId));
    }

    @org.springframework.beans.factory.annotation.Value("${YUZHUA_REDIS_ENABLED:false}")
    private boolean distributed;

    @PostConstruct
    void resetDoctorOnline() {
        if (distributed) {
            return;
        }
        doctorMapper.update(null, Wrappers.<Doctor>lambdaUpdate()
                .set(Doctor::getOnlineStatus, 0)
                .eq(Doctor::getOnlineStatus, 1));
    }

    private ConsultMessage systemMessage(Long sessionId, @Nullable Long clinicId, String text) {
        ConsultMessage m = new ConsultMessage();
        m.setSessionId(sessionId);
        m.setClinicId(clinicId);
        m.setSenderId(0L);
        m.setSenderRole(ConsultSenderRole.SYSTEM);
        m.setSenderName("系统");
        m.setMsgType(ConsultMsgType.SYSTEM);
        m.setContent(text);
        m.setIsRead(1);
        messageMapper.insert(m);
        baseMapper.touchOnMessage(sessionId, text, false, false);
        return m;
    }

    private ConsultSessionVo toVo(ConsultSession s, boolean asDoctor,
                                         @Nullable PetDisplayVo pet, @Nullable Doctor doctor, @Nullable SysUser patient) {
        return new ConsultSessionVo(
                Objects.requireNonNull(s.getId()),
                s.getAppointmentId(),
                Objects.requireNonNull(s.getUserId()),
                Objects.requireNonNull(s.getDoctorId()),
                Objects.requireNonNull(s.getPetId()),
                Objects.requireNonNull(s.getSymptom()),
                s.getImages(),
                s.getSummary(),
                s.getStatus(),
                s.getModerateStatus(),
                s.getModerateReason(),
                s.getModerateBy(),
                s.getModerateTime(),
                s.getLastMessage(),
                s.getLastMessageTime(),
                s.getUserUnread(),
                s.getDoctorUnread(),
                s.getStartTime(),
                s.getEndTime(),
                s.getCreateTime(),
                pet == null ? null : pet.name(),
                doctor == null ? null : doctor.getName(),
                doctor == null ? null : doctor.getAvatar(),
                patient == null ? null : patient.getNickname(),
                patient == null ? null : patient.getPhone(),
                asDoctor ? s.getDoctorUnread() : s.getUserUnread(),
                s.getClinicId(), unavailable(s)
        );
    }

    public static ConsultMessageVo toMessageVo(ConsultMessage m) {
        return new ConsultMessageVo(
                Objects.requireNonNull(m.getId()),
                Objects.requireNonNull(m.getSessionId()),
                Objects.requireNonNull(m.getSenderId()),
                Objects.requireNonNull(m.getSenderRole()),
                m.getSenderName(),
                m.getSenderAvatar(),
                Objects.requireNonNull(m.getMsgType()),
                Objects.requireNonNull(m.getContent()),
                m.getIsRead(),
                m.getHidden(),
                m.getHiddenReason(),
                m.getHiddenBy(),
                m.getHiddenTime(),
                m.getCreateTime(), m.getClientMessageId(), m.getServiceItemId()
        );
    }

    private static @Nullable String blankToNull(@Nullable String s) {
        return s == null || s.isBlank() ? null : s;
    }


}
