package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.ConsultMessage;
import com.yuzhua.entity.ConsultSession;
import com.yuzhua.it.MySqlITSupport;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.Objects;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ClinicalLedgerIT extends MySqlITSupport {
    @Autowired AppointmentLedger ledger;
    @Autowired AppointmentMapper appointments;
    @Autowired ClinicalGrantService grants;
    @Autowired ConsultReferralService referrals;

    @BeforeEach
    void arrange() {
        UserContext.set(clientUser());
        jdbc.update("""
                INSERT INTO appointment(id,order_no,user_id,pet_id,doctor_id,department_id,schedule_id,
                  appointment_date,clinic_id,service_item_id)
                VALUES (101,'TEST101',?,?,?,9001,?,CURDATE(),1,1)
                """, IT_USER_ID, FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID);
    }

    @AfterEach
    void clear() {
        UserContext.clear();
        ClinicContext.clear();
    }

    private Appointment order() {
        return Objects.requireNonNull(appointments.selectById(101L));
    }

    private void doctor() {
        var login = new LoginUser(IT_DOCTOR_ID, "doctor", null, null, TokenType.ADMIN, UserRole.DOCTOR, IT_DOCTOR_ID, 1, null);
        login.setClinicId(1L);
        UserContext.set(login);
        ClinicContext.set(1, 1L);
    }

    @Test
    void refundRequiresConfirmedPaymentAndRetriesEmitOnlyOnce() {
        Appointment order = order();
        assertThat(ledger.clinicUnableToServe(order)).isFalse();
        assertThat(ledger.holdForVerification(order, ledger.now())).isFalse();
        jdbc.update("""
                INSERT INTO payment_order(pay_no,clinic_id,appointment_id,user_id,amount,channel,status,expires_at)
                VALUES ('PAY101',1,101,?,80,'MOCK','PENDING',NOW())
                """, IT_USER_ID);
        assertThat(ledger.holdForVerification(order, ledger.now())).isTrue();
        assertThat(order().getPaymentState()).isEqualTo("VERIFYING");
        assertThatThrownBy(() -> ledger.refund(order, "PAY101", "停诊")).isInstanceOf(IllegalStateException.class);
        jdbc.update("UPDATE payment_order SET status='PAID',paid_at=NOW() WHERE pay_no='PAY101'");
        String refund = ledger.refund(order, "PAY101", "停诊");
        assertThat(ledger.refund(order, "PAY101", "停诊")).isEqualTo(refund);
        ledger.action(order, "REFUND", "停诊", refund);
        assertThat(queryInt("SELECT COUNT(*) FROM refund_order WHERE amount=80 AND refund_no=?", refund)).isOne();
        assertThat(queryInt("SELECT COUNT(*) FROM outbox_event WHERE aggregate_no=?", refund)).isOne();
        assertThat(queryInt("SELECT COUNT(*) FROM appointment_action_log WHERE actor_id=? AND refund_no=?",
                IT_USER_ID, refund)).isOne();
    }

    @Test
    void referralSummaryAndRecordAccessCanBeRevokedSeparately() {
        var chat = new ConsultSession();
        chat.setId(202L);
        chat.setUserId(IT_USER_ID);
        chat.setPetId(FIRST_PET_ID);
        chat.setDoctorId(IT_DOCTOR_ID);
        chat.setClinicId(1L);
        jdbc.update("""
                INSERT INTO consult_session(id,user_id,pet_id,doctor_id,clinic_id,status,start_time,summary)
                VALUES (202,?,?,?,1,2,NOW(),'问诊小结')
                """, IT_USER_ID, FIRST_PET_ID, IT_DOCTOR_ID);
        var message = new ConsultMessage();
        message.setId(203L);
        jdbc.update("""
                INSERT INTO consult_message(id,session_id,sender_id,sender_role,msg_type,content)
                VALUES (203,202,?,'DOCTOR','SUGGEST','建议到院')
                """, IT_DOCTOR_ID);
        referrals.recommend(chat, message, 1L);
        Appointment order = order();
        assertThatThrownBy(() -> referrals.bind(null, true, order)).isInstanceOf(BizException.class);
        referrals.bind(203L, true, order);
        assertThatThrownBy(() -> referrals.bind(203L, true, order)).isInstanceOf(BizException.class);
        grants.grant(order);
        var grant = grants.mine().getFirst();
        assertThat(grant.appointmentId()).isEqualTo(101L);
        doctor();
        assertThat(referrals.summary(101L)).isNull();
        assertThat(grants.canReadHistory(IT_DOCTOR_ID, FIRST_PET_ID)).isFalse();
        jdbc.update("UPDATE appointment SET checked_in_at=NOW(),accept_time=NOW(),pay_status=1,status=1 WHERE id=101");
        assertThat(Objects.requireNonNull(referrals.summary(101L)).summary()).isEqualTo("问诊小结");
        assertThat(grants.canReadHistory(IT_DOCTOR_ID, FIRST_PET_ID)).isTrue();
        clear();
        UserContext.set(clientUser());
        referrals.revoke(203L);
        doctor();
        assertThat(referrals.summary(101L)).isNull();
        assertThat(grants.canReadHistory(IT_DOCTOR_ID, FIRST_PET_ID)).isTrue();
        clear();
        UserContext.set(clientUser());
        grants.revoke(grant.id());
        assertThat(grants.mine()).isEmpty();
        doctor();
        assertThat(grants.canReadHistory(IT_DOCTOR_ID, FIRST_PET_ID)).isFalse();
    }
}

