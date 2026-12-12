package com.yuzhua.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.yuzhua.common.BizException;
import com.yuzhua.consult.ws.ConsultPushGateway;
import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSenderRole;
import com.yuzhua.domain.enums.ConsultSessionStatus;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.dto.ConsultForm;
import com.yuzhua.dto.ConsultMessageQuery;
import com.yuzhua.entity.ConsultMessage;
import com.yuzhua.entity.ConsultSession;
import com.yuzhua.entity.Doctor;
import com.yuzhua.entity.Pet;
import com.yuzhua.mapper.ConsultMessageMapper;
import com.yuzhua.mapper.ConsultSessionMapper;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.mapper.PetMapper;
import com.yuzhua.mapper.SysUserMapper;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.vo.ConsultMessageVo;
import com.yuzhua.vo.ConsultSessionVo;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;

import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class ConsultServiceTest {

    @Mock
    private ConsultSessionMapper sessionMapper;
    @Mock
    private ConsultMessageMapper messageMapper;
    @Mock
    private ConsultPushGateway consultPush;
    @Mock
    private PetService petService;
    @Mock
    private PlatformTransactionManager txManager;
    @Mock
    private PetMapper petMapper;
    @Mock
    private DoctorMapper doctorMapper;
    @Mock
    private SysUserMapper sysUserMapper;

    private ConsultService service;

    @BeforeAll
    static void initTableInfo() {
        MybatisConfiguration cfg = new MybatisConfiguration();
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(cfg, "test"), ConsultSession.class);
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(cfg, "test"), ConsultMessage.class);
    }

    @BeforeEach
    void setUp() {
        when(txManager.getTransaction(any())).thenAnswer(invocation -> new SimpleTransactionStatus());
        service = new ConsultService(messageMapper, consultPush, petService, petMapper, doctorMapper, sysUserMapper,
                txManager, new FileStorageService(new com.yuzhua.props.AppProperties()),
                org.mockito.Mockito.mock(ClinicalGrantService.class));
        ReflectionTestUtils.setField(service, "baseMapper", sessionMapper);
        when(messageMapper.insert(any(ConsultMessage.class))).thenAnswer(inv -> {
            ((ConsultMessage) inv.getArgument(0)).setId(900L);
            return 1;
        });
    }

    @AfterEach
    void clearContext() {
        UserContext.clear();
    }

    private static void asClient(long userId) {
        UserContext.set(new LoginUser(userId, "u" + userId, "宠主", null, TokenType.CLIENT, UserRole.USER, null, 1, null));
    }

    private static void asDoctor(long doctorId) {
        UserContext.set(new LoginUser(88L, "doc" + doctorId, "王医生", null, TokenType.ADMIN, UserRole.DOCTOR, doctorId, 1, null));
    }

    private static void asAdmin() {
        UserContext.set(new LoginUser(1L, "admin", "管理员", null, TokenType.ADMIN, UserRole.ADMIN, null, 1, null));
    }

    private static ConsultSession session(long id, long userId, long doctorId, ConsultSessionStatus status) {
        ConsultSession s = new ConsultSession();
        s.setId(id);
        s.setUserId(userId);
        s.setDoctorId(doctorId);
        s.setPetId(30L);
        s.setStatus(status);
        s.setModerateStatus(ConsultModerationStatus.NORMAL);
        return s;
    }

    @Test
    void createValidatesDoctorStatusAndSymptomAndInitializesPendingSession() {
        asClient(10L);
        Pet pet = new Pet();
        pet.setId(30L);
        pet.setUserId(10L);
        pet.setName("团团");
        pet.setSpecies("猫");
        when(petService.requireOwned(30L)).thenReturn(pet);

        Doctor stopped = new Doctor();
        stopped.setId(20L);
        stopped.setStatus(EnableStatus.DISABLED);
        when(doctorMapper.selectById(20L)).thenReturn(stopped);
        assertThat(catchThrowable(() -> service.create(new ConsultForm(30L, 20L, "咳嗽", null))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("停诊");

        stopped.setStatus(EnableStatus.ENABLED);
        stopped.setName("王医生");
        assertThat(catchThrowable(() -> service.create(new ConsultForm(30L, 20L, "  ", null))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("症状");

        when(sessionMapper.insert(any(ConsultSession.class))).thenAnswer(inv -> {
            ConsultSession row = inv.getArgument(0);
            row.setId(55L);
            return 1;
        });
        ConsultSessionVo vo = service.create(new ConsultForm(30L, 20L, "  咳嗽两天  ", " "));
        assertThat(vo.id()).isEqualTo(55L);
        assertThat(vo.status()).isEqualTo(ConsultSessionStatus.PENDING);
        assertThat(vo.symptom()).isEqualTo("咳嗽两天");
        assertThat(vo.images()).isNull();
    }

    @Test
    void acceptEnforcesDoctorRolePendingStateRaceCheckAndPushesSessionFrame() {
        ConsultSession pending = session(50L, 10L, 20L, ConsultSessionStatus.PENDING);
        when(sessionMapper.selectByIdForUpdate(50L)).thenReturn(pending);

        asClient(10L);
        assertThat(catchThrowable(() -> service.accept(50L)))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("接诊医生");

        asDoctor(20L);
        pending.setStatus(ConsultSessionStatus.ACTIVE);
        assertThat(catchThrowable(() -> service.accept(50L)))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("待接诊");

        pending.setStatus(ConsultSessionStatus.PENDING);
        when(sessionMapper.update(any(), any())).thenReturn(0, 1);
        assertThat(catchThrowable(() -> service.accept(50L)))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("已被接诊");

        service.accept(50L);
        ArgumentCaptor<ConsultWsServerFrame> frameCaptor = ArgumentCaptor.forClass(ConsultWsServerFrame.class);
        verify(consultPush).push(eq(50L), frameCaptor.capture());
        assertThat(frameCaptor.getValue()).isInstanceOf(ConsultWsServerFrame.SessionFrame.class);
        ConsultWsServerFrame.SessionFrame sf = (ConsultWsServerFrame.SessionFrame) frameCaptor.getValue();
        assertThat(sf.status()).isEqualTo(ConsultSessionStatus.ACTIVE);
        verify(sessionMapper).touchOnMessage(eq(50L), any(), eq(false), eq(false));
    }

    @Test
    void closeEnforcesClientPendingOnlyAndDoctorSummaryLimit() {
        ConsultSession active = session(51L, 10L, 20L, ConsultSessionStatus.ACTIVE);
        when(sessionMapper.selectByIdForUpdate(51L)).thenReturn(active);

        asClient(10L);
        assertThat(catchThrowable(() -> service.close(51L, "想写小结")))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("医生");

        active.setStatus(ConsultSessionStatus.PENDING);
        when(sessionMapper.update(any(), any())).thenReturn(1);
        service.close(51L, "忽略小结");
        ArgumentCaptor<ConsultWsServerFrame> clientFrame = ArgumentCaptor.forClass(ConsultWsServerFrame.class);
        verify(consultPush).push(eq(51L), clientFrame.capture());
        assertThat(((ConsultWsServerFrame.SessionFrame) clientFrame.getValue()).summary()).isNull();

        asDoctor(20L);
        active.setStatus(ConsultSessionStatus.ACTIVE);
        assertThat(catchThrowable(() -> service.close(51L, "x".repeat(501))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("500");

        active.setStatus(ConsultSessionStatus.CLOSED);
        assertThat(catchThrowable(() -> service.close(51L, "小结")))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("结束");
    }

    @Test
    void requireMemberIsolatesOutsidersAndModeratedSessions() {
        ConsultSession s = session(52L, 10L, 20L, ConsultSessionStatus.ACTIVE);
        when(sessionMapper.selectById(52L)).thenReturn(s);

        asClient(99L);
        assertThat(catchThrowable(() -> service.requireMember(52L)))
                .isInstanceOf(BizException.class)
                .satisfies(e -> assertThat(((BizException) e).getCode()).isEqualTo(403));

        asDoctor(21L);
        assertThat(catchThrowable(() -> service.requireMember(52L)))
                .isInstanceOf(BizException.class)
                .satisfies(e -> assertThat(((BizException) e).getCode()).isEqualTo(403));

        asClient(10L);
        s.setModerateStatus(ConsultModerationStatus.VIOLATION);
        assertThat(catchThrowable(() -> service.requireMember(52L)))
                .isInstanceOf(BizException.class)
                .satisfies(e -> assertThat(((BizException) e).getCode()).isEqualTo(404));

        asAdmin();
        when(messageMapper.selectPage(any(), any())).thenReturn(new Page<>());
        assertThat(service.historyForViewer(52L, new ConsultMessageQuery()).records()).isEmpty();
    }

    @Test
    void sendValidatesStateTypeBoundsAndSetsRoleSenderId() {
        ConsultSession s = session(53L, 10L, 20L, ConsultSessionStatus.CLOSED);
        when(sessionMapper.selectByIdForUpdate(53L)).thenReturn(s);

        asClient(10L);
        assertThat(catchThrowable(() -> service.send(53L, ConsultMsgType.TEXT, "hi")))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("关闭");

        s.setStatus(ConsultSessionStatus.ACTIVE);
        assertThat(catchThrowable(() -> service.send(53L, ConsultMsgType.SYSTEM, "sys")))
                .isInstanceOf(BizException.class);
        assertThat(catchThrowable(() -> service.send(53L, ConsultMsgType.SUGGEST, "建议")))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("医生");
        assertThat(catchThrowable(() -> service.send(53L, ConsultMsgType.TEXT, "  ")))
                .isInstanceOf(BizException.class);
        assertThat(catchThrowable(() -> service.send(53L, ConsultMsgType.TEXT, "a".repeat(1001))))
                .isInstanceOf(BizException.class);
        assertThat(catchThrowable(() -> service.send(53L, ConsultMsgType.IMAGE, "a".repeat(256))))
                .isInstanceOf(BizException.class);

        asDoctor(20L);
        assertThat(catchThrowable(() -> service.send(53L, ConsultMsgType.SUGGEST, "a".repeat(501))))
                .isInstanceOf(BizException.class);
        doAnswer(inv -> {
            ConsultMessage m = inv.getArgument(0);
            m.setId(901L);
            return 1;
        }).when(messageMapper).insert(any(ConsultMessage.class));

        ConsultMessageVo vo = service.send(53L, ConsultMsgType.SUGGEST, null);
        assertThat(vo.id()).isEqualTo(901L);
        assertThat(vo.senderId()).isEqualTo(20L);
        assertThat(vo.senderRole()).isEqualTo(ConsultSenderRole.DOCTOR);
        verify(sessionMapper).touchOnMessage(53L, "[建议到院就医]", true, true);
    }

    @Test
    void markReadUpdatesPeerMessagesAndUnreadTotalReturnsZeroForAdmin() {
        ConsultSession s = session(54L, 10L, 20L, ConsultSessionStatus.ACTIVE);
        when(sessionMapper.selectByIdForUpdate(54L)).thenReturn(s);

        asDoctor(20L);
        when(messageMapper.latestUnreadPeerId(54L, ConsultSenderRole.USER)).thenReturn(2L);
        when(messageMapper.unreadPeerIdsForUpdate(54L, ConsultSenderRole.USER, 0, 2, 500))
                .thenReturn(List.of(1L, 2L));
        when(messageMapper.markPeerRead(54L, ConsultSenderRole.USER, List.of(1L, 2L))).thenReturn(1, 2);
        assertThat(catchThrowable(() -> service.markRead(54L))).isInstanceOf(IllegalStateException.class);

        assertThat(service.markRead(54L)).containsExactly(1L, 2L);
        verify(sessionMapper).refreshUnread(54L);

        asClient(10L);
        when(messageMapper.latestUnreadPeerId(54L, ConsultSenderRole.DOCTOR)).thenReturn(3L);
        when(messageMapper.unreadPeerIdsForUpdate(54L, ConsultSenderRole.DOCTOR, 0, 3, 500)).thenReturn(List.of(3L));
        when(messageMapper.markPeerRead(54L, ConsultSenderRole.DOCTOR, List.of(3L))).thenReturn(1);
        assertThat(service.markRead(54L)).containsExactly(3L);

        asAdmin();
        assertThat(service.unreadTotal()).isZero();
    }

    @Test
    void readBatchesCommitBeforeReceiptsAndKeepTheFirstUpperBound() {
        when(sessionMapper.selectByIdForUpdate(54L)).thenReturn(session(54L, 10L, 20L, ConsultSessionStatus.ACTIVE));
        asDoctor(20L);
        List<Long> first = java.util.stream.LongStream.rangeClosed(1, 500).boxed().toList();
        List<Long> last = List.of(501L);
        when(messageMapper.latestUnreadPeerId(54L, ConsultSenderRole.USER)).thenReturn(501L);
        when(messageMapper.unreadPeerIdsForUpdate(54L, ConsultSenderRole.USER, 0, 501, 500)).thenReturn(first);
        when(messageMapper.unreadPeerIdsForUpdate(54L, ConsultSenderRole.USER, 500, 501, 500)).thenReturn(last);
        when(messageMapper.markPeerRead(54L, ConsultSenderRole.USER, first)).thenReturn(500);
        when(messageMapper.markPeerRead(54L, ConsultSenderRole.USER, last)).thenReturn(1);

        var receipts = new java.util.ArrayList<List<Long>>();
        service.markRead(54L, ids -> {
            receipts.add(ids);
            verify(txManager, org.mockito.Mockito.times(receipts.size())).commit(any());
        });
        assertThat(receipts).containsExactly(first, last);
        verify(messageMapper).latestUnreadPeerId(54L, ConsultSenderRole.USER);
    }

    @Test
    void emptyReadAndExactlyOneFullBatchEachCommitOnce() {
        when(sessionMapper.selectByIdForUpdate(54L)).thenReturn(session(54L, 10L, 20L, ConsultSessionStatus.ACTIVE));
        asDoctor(20L);
        List<Long> fullBatch = java.util.stream.LongStream.rangeClosed(1, 500).boxed().toList();
        when(messageMapper.latestUnreadPeerId(54L, ConsultSenderRole.USER)).thenReturn(null, 500L);
        when(messageMapper.unreadPeerIdsForUpdate(54L, ConsultSenderRole.USER, 0, 500, 500)).thenReturn(fullBatch);
        when(messageMapper.markPeerRead(54L, ConsultSenderRole.USER, fullBatch)).thenReturn(500);

        assertThat(service.markRead(54L)).isEmpty();
        assertThat(service.markRead(54L)).containsExactlyElementsOf(fullBatch);
        verify(sessionMapper, org.mockito.Mockito.times(2)).selectByIdForUpdate(54L);
        verify(txManager, org.mockito.Mockito.times(2)).commit(any());
    }

    @Test
    void changeMessageHiddenAndModerateEnforceValidationAndPushFrames() {
        asAdmin();
        assertThat(catchThrowable(() -> service.changeMessageHidden(1L, 9, "bad")))
                .isInstanceOf(BizException.class);

        ConsultSession s = session(55L, 10L, 20L, ConsultSessionStatus.ACTIVE);
        ConsultMessage msg = new ConsultMessage();
        msg.setId(77L);
        msg.setSessionId(55L);
        msg.setSenderId(10L);
        msg.setSenderRole(ConsultSenderRole.USER);
        msg.setMsgType(ConsultMsgType.IMAGE);
        msg.setContent("/api/uploads/x.png");
        msg.setCreateTime(LocalDateTime.now());
        when(messageMapper.selectById(77L)).thenReturn(msg);
        when(sessionMapper.selectByIdForUpdate(55L)).thenReturn(s);
        when(messageMapper.selectByIdForUpdate(77L)).thenReturn(msg);

        assertThat(catchThrowable(() -> service.changeMessageHidden(77L, 1, "  ")))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("原因");

        when(messageMapper.selectLastVisibleForUpdate(55L)).thenReturn(null, msg);
        service.changeMessageHidden(77L, 1, "违规图片");
        verify(sessionMapper).setLastMessage(55L, null, null);
        ArgumentCaptor<ConsultWsServerFrame> hideFrame = ArgumentCaptor.forClass(ConsultWsServerFrame.class);
        verify(consultPush).push(eq(55L), hideFrame.capture());
        assertThat(((ConsultWsServerFrame.MessageVisibilityFrame) hideFrame.getValue()).message()).isNull();

        service.changeMessageHidden(77L, 0, null);
        verify(sessionMapper).setLastMessage(eq(55L), eq("[图片]"), any());

        assertThat(catchThrowable(() -> service.moderate(55L, null, "x"))).isInstanceOf(BizException.class);
        assertThat(catchThrowable(() -> service.moderate(55L, ConsultModerationStatus.VIOLATION, " ")))
                .isInstanceOf(BizException.class);
        when(sessionMapper.update(any(), any())).thenReturn(1);
        service.moderate(55L, ConsultModerationStatus.VIOLATION, "违规");
        verify(consultPush).pushModeration(55L, new ConsultWsServerFrame.ModerationFrame(55L, ConsultModerationStatus.VIOLATION));

        service.moderate(55L, ConsultModerationStatus.NORMAL, null);
        verify(consultPush).push(55L, new ConsultWsServerFrame.ModerationFrame(55L, ConsultModerationStatus.NORMAL));
    }
}
