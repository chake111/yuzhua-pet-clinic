package com.yuzhua.websocket;

import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultSessionStatus;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.entity.ConsultSession;
import com.yuzhua.mapper.ConsultSessionMapper;
import com.yuzhua.security.AccountGuard;
import com.yuzhua.security.LoginUser;
import com.yuzhua.websocket.ConsultDeliveryGuard.Decision;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ConsultDeliveryGuardTest {

    @Test
    void deliveryChecksSuspendTheCallerWithoutOpeningAnotherTransaction() {
        var checks = java.util.Arrays.stream(ConsultDeliveryGuard.class.getDeclaredMethods())
                .filter(method -> method.getName().startsWith("check")).toList();
        assertThat(checks).hasSize(3).allSatisfy(method ->
                assertThat(method.getAnnotation(org.springframework.transaction.annotation.Transactional.class).propagation())
                        .isEqualTo(org.springframework.transaction.annotation.Propagation.NOT_SUPPORTED));
    }

    private AccountGuard accountGuard;
    private ConsultSessionMapper sessionMapper;
    private ConsultDeliveryGuard guard;

    @BeforeEach
    void setUp() {
        accountGuard = mock(AccountGuard.class);
        sessionMapper = mock(ConsultSessionMapper.class);
        guard = new ConsultDeliveryGuard(accountGuard, sessionMapper);
    }

    @Test
    void checkAccountReflectsAccountGuardState() {
        LoginUser owner = client(10L);
        when(accountGuard.active(owner)).thenReturn(true, false);

        assertThat(guard.checkAccount(owner)).isEqualTo(Decision.OK);
        assertThat(guard.checkAccount(owner)).isEqualTo(Decision.ACCOUNT_INVALID);
    }

    @Test
    void checkBusinessReturnsAccountInvalidWithoutQueryingSessionWhenInactive() {
        LoginUser owner = client(10L);
        when(accountGuard.active(owner)).thenReturn(false);

        assertThat(guard.checkBusiness(owner, 100L)).isEqualTo(Decision.ACCOUNT_INVALID);
        verify(sessionMapper, never()).selectById(any());
    }

    @Test
    void checkBusinessAllowsNullSessionAndClosedNormalSessionForMembers() {
        LoginUser owner = client(10L);
        LoginUser doctor = doctor(20L, 9001L);
        when(accountGuard.active(any())).thenReturn(true);

        assertThat(guard.checkBusiness(owner, null)).isEqualTo(Decision.OK);

        ConsultSession closedNullModerate = session(100L, 10L, 9001L, ConsultSessionStatus.CLOSED, null);
        when(sessionMapper.selectById(100L)).thenReturn(closedNullModerate);
        assertThat(guard.checkBusiness(owner, 100L)).isEqualTo(Decision.OK);
        assertThat(guard.checkBusiness(doctor, 100L)).isEqualTo(Decision.OK);

        ConsultSession closedNormal = session(101L, 10L, 9001L, ConsultSessionStatus.CLOSED, ConsultModerationStatus.NORMAL);
        when(sessionMapper.selectById(101L)).thenReturn(closedNormal);
        assertThat(guard.checkBusiness(owner, 101L)).isEqualTo(Decision.OK);
        assertThat(guard.checkBusiness(doctor, 101L)).isEqualTo(Decision.OK);
    }

    @Test
    void checkBusinessDeniesMissingSessionNonMemberAndModeratedSession() {
        LoginUser owner = client(10L);
        LoginUser otherOwner = client(11L);
        LoginUser otherDoctor = doctor(21L, 9002L);
        LoginUser unboundDoctor = doctor(22L, null);
        LoginUser admin = admin(30L);
        when(accountGuard.active(any())).thenReturn(true);

        when(sessionMapper.selectById(404L)).thenReturn(null);
        assertThat(guard.checkBusiness(owner, 404L)).isEqualTo(Decision.SESSION_DENIED);

        ConsultSession normal = session(100L, 10L, 9001L, ConsultSessionStatus.ACTIVE, ConsultModerationStatus.NORMAL);
        when(sessionMapper.selectById(100L)).thenReturn(normal);
        assertThat(guard.checkBusiness(otherOwner, 100L)).isEqualTo(Decision.SESSION_DENIED);
        assertThat(guard.checkBusiness(otherDoctor, 100L)).isEqualTo(Decision.SESSION_DENIED);
        assertThat(guard.checkBusiness(unboundDoctor, 100L)).isEqualTo(Decision.SESSION_DENIED);
        assertThat(guard.checkBusiness(admin, 100L)).isEqualTo(Decision.SESSION_DENIED);

        ConsultSession invalid = session(102L, 10L, 9001L, ConsultSessionStatus.CLOSED, ConsultModerationStatus.INVALID);
        ConsultSession violation = session(103L, 10L, 9001L, ConsultSessionStatus.CLOSED, ConsultModerationStatus.VIOLATION);
        when(sessionMapper.selectById(102L)).thenReturn(invalid);
        when(sessionMapper.selectById(103L)).thenReturn(violation);
        assertThat(guard.checkBusiness(owner, 102L)).isEqualTo(Decision.SESSION_DENIED);
        assertThat(guard.checkBusiness(doctor(20L, 9001L), 103L)).isEqualTo(Decision.SESSION_DENIED);
    }

    @Test
    void checkParticipantAllowsMembersEvenWhenModeratedAndDeniesNonMembersOrInactive() {
        LoginUser owner = client(10L);
        LoginUser doctor = doctor(20L, 9001L);
        LoginUser outsider = client(99L);

        when(accountGuard.active(owner)).thenReturn(false);
        assertThat(guard.checkParticipant(owner, 100L)).isEqualTo(Decision.ACCOUNT_INVALID);

        when(accountGuard.active(any())).thenReturn(true);
        assertThat(guard.checkParticipant(owner, null)).isEqualTo(Decision.OK);

        when(sessionMapper.selectById(404L)).thenReturn(null);
        assertThat(guard.checkParticipant(owner, 404L)).isEqualTo(Decision.SESSION_DENIED);

        ConsultSession moderated = session(100L, 10L, 9001L, ConsultSessionStatus.CLOSED, ConsultModerationStatus.VIOLATION);
        when(sessionMapper.selectById(100L)).thenReturn(moderated);
        assertThat(guard.checkParticipant(owner, 100L)).isEqualTo(Decision.OK);
        assertThat(guard.checkParticipant(doctor, 100L)).isEqualTo(Decision.OK);
        assertThat(guard.checkParticipant(outsider, 100L)).isEqualTo(Decision.SESSION_DENIED);
    }

    private static LoginUser client(Long id) {
        return new LoginUser(id, "u" + id, "宠主", null, TokenType.CLIENT, UserRole.USER, null, 1, null);
    }

    private static LoginUser doctor(Long id, Long doctorId) {
        return new LoginUser(id, "d" + id, "医生", null, TokenType.ADMIN, UserRole.DOCTOR, doctorId, 1, null);
    }

    private static LoginUser admin(Long id) {
        return new LoginUser(id, "a" + id, "管理", null, TokenType.ADMIN, UserRole.ADMIN, null, 1, null);
    }

    private static ConsultSession session(Long id, Long userId, Long doctorId,
                                          ConsultSessionStatus status, ConsultModerationStatus moderateStatus) {
        ConsultSession s = new ConsultSession();
        s.setId(id);
        s.setUserId(userId);
        s.setDoctorId(doctorId);
        s.setStatus(status);
        s.setModerateStatus(moderateStatus);
        return s;
    }
}
