package com.yuzhua.websocket;

import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.entity.ConsultSession;
import com.yuzhua.mapper.ConsultSessionMapper;
import com.yuzhua.security.AccountGuard;
import com.yuzhua.security.LoginUser;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Component
@RequiredArgsConstructor
public class ConsultDeliveryGuard {

    public enum Decision {
        OK,
        ACCOUNT_INVALID,
        SESSION_DENIED
    }

    private final AccountGuard accountGuard;
    private final ConsultSessionMapper sessionMapper;

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public Decision checkBusiness(LoginUser receiver, Long sessionId) {
        if (!accountGuard.active(receiver)) {
            return Decision.ACCOUNT_INVALID;
        }
        if (sessionId == null) {
            return Decision.OK;
        }
        ConsultSession s = sessionMapper.selectById(sessionId);
        if (s == null || !isMember(receiver, s)) {
            return Decision.SESSION_DENIED;
        }
        if (s.getModerateStatus() != null && s.getModerateStatus() != ConsultModerationStatus.NORMAL) {
            return Decision.SESSION_DENIED;
        }
        return Decision.OK;
    }

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public Decision checkParticipant(LoginUser receiver, Long sessionId) {
        if (!accountGuard.active(receiver)) {
            return Decision.ACCOUNT_INVALID;
        }
        if (sessionId == null) {
            return Decision.OK;
        }
        ConsultSession s = sessionMapper.selectById(sessionId);
        return s != null && isMember(receiver, s) ? Decision.OK : Decision.SESSION_DENIED;
    }

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public Decision checkAccount(LoginUser receiver) {
        return accountGuard.active(receiver) ? Decision.OK : Decision.ACCOUNT_INVALID;
    }

    private static boolean isMember(LoginUser u, ConsultSession s) {
        return (u.isClient() && s.getUserId() != null && s.getUserId().equals(u.getId()))
                || (u.isDoctor() && u.getDoctorId() != null && s.getDoctorId() != null
                && java.util.Objects.equals(u.getClinicId(), s.getClinicId())
                && s.getDoctorId().equals(u.getDoctorId()));
    }
}
