package com.yuzhua.it;

import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.dto.PaymentForm;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.service.AppointmentLedger;
import com.yuzhua.service.AppointmentService;
import com.yuzhua.service.ClinicCancellationService;
import com.yuzhua.service.PaymentGateway;
import com.yuzhua.service.PaymentRecovery;
import com.yuzhua.service.PaymentStore;
import com.yuzhua.vo.PaymentVo;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.math.BigDecimal;
import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PaymentFlowIT extends MySqlITSupport {
    @Autowired PaymentStore store;
    @Autowired AppointmentService appointments;
    @Autowired AppointmentLedger ledger;
    @Autowired PaymentRecovery recovery;
    @Autowired ClinicCancellationService cancellation;

    @BeforeEach
    void order() {
        var owner = new LoginUser();
        owner.setId(IT_USER_ID);
        owner.setTyp(TokenType.CLIENT);
        UserContext.set(owner);
        ClinicContext.set(1L, null);
        jdbc.update("""
                INSERT INTO appointment(id,order_no,user_id,doctor_id,pet_id,department_id,schedule_id,
                    appointment_date,amount,expires_at,clinic_id)
                VALUES (901,'B901',9001,9001,90001,9001,9001,CURDATE()+INTERVAL 1 DAY,80,NOW()+INTERVAL 30 MINUTE,1)
                """);
        jdbc.update("UPDATE doctor_schedule SET remain_num=19 WHERE id=9001");
    }

    @AfterEach
    void clearContext() {
        UserContext.clear();
        ClinicContext.clear();
    }

    @Test
    void paymentDeadlinesMatchTheDatabaseWallClock() {
        var order = store.reserve(new PaymentForm(901L, "MOCK"));
        var deadline = queryDateTime("SELECT expires_at FROM appointment WHERE id=901");
        assertEquals(deadline, order.expiresAt());
        assertEquals(deadline, store.read(order.payNo()).expiresAt());
        backdate(3);
        assertTrue(appointments.expireOne(901L));
    }

    @Test
    void duplicateAndSecondChannelEachHaveOneOutcome() {
        var first = store.reserve(new PaymentForm(901L, "MOCK"));
        var second = store.reserve(new PaymentForm(901L, "ALIPAY"));
        assertEquals(first.payNo(), store.reserve(new PaymentForm(901L, "MOCK")).payNo());
        jdbc.update("UPDATE doctor SET consultation_fee=200 WHERE id=9001");
        assertEquals(new BigDecimal("80.00"), first.amount());
        var altered = new PaymentGateway.Receipt(first.payNo(), BigDecimal.ONE, "T1", ledger.now());
        assertThrows(BizException.class, () -> store.settle(first, altered));
        settle(first, ledger.now());
        settle(first, ledger.now());
        settle(second, ledger.now());
        settle(second, ledger.now());
        assertEquals("PAID", store.mine(first.payNo()).status());
        assertEquals("PENDING", store.mine(second.payNo()).refundStatus());
        assertEquals(1, queryInt("SELECT COUNT(*) FROM refund_order"));
        String refund = "R" + second.payNo();
        recovery.consume("REFUND-" + refund);
        recovery.consume("REFUND-" + refund);
        assertEquals(1, queryInt("SELECT COUNT(*) FROM mq_consumed_event"));
        store.refunded(second, refund);
        store.refunded(second, refund);
        assertEquals(1, queryInt("SELECT pay_status FROM appointment WHERE id=901"));
        assertFalse(ledger.hasOpenTransactions(1L));
    }

    @Test
    void releaseAtHardDeadlineNeverRestoresTheSlot() {
        var order = store.reserve(new PaymentForm(901L, "MOCK"));
        backdate(1);
        assertFalse(appointments.expireOne(901L));
        assertEquals("VERIFYING", queryString("SELECT payment_state FROM appointment WHERE id=901"));
        backdate(2);
        assertTrue(appointments.expireOne(901L));
        assertFalse(appointments.expireOne(901L));
        var late = store.read(order.payNo());
        settle(late, late.expiresAt().minusSeconds(1));
        assertEquals(3, queryInt("SELECT status FROM appointment WHERE id=901"));
        assertEquals(20, queryInt("SELECT remain_num FROM doctor_schedule WHERE id=9001"));
        assertEquals("PENDING", store.mine(order.payNo()).refundStatus());
        for (int i = 0; i < 6; i++) {
            store.deferRefund(late, "R" + late.payNo());
        }
        assertEquals("MANUAL", store.mine(late.payNo()).refundStatus());
        assertTrue(ledger.hasOpenTransactions(1L));
        assertEquals(1, queryInt("SELECT COUNT(*) FROM dead_letter_event"));
    }

    @Test
    void twoLateReceiptsKeepTheManualRefundVisibleUntilBothAreConfirmed() {
        var first = store.reserve(new PaymentForm(901L, "MOCK"));
        var second = store.reserve(new PaymentForm(901L, "ALIPAY"));
        appointments.cancelByUser(901L, "改约");
        settle(first, ledger.now());
        for (int i = 0; i < 6; i++) store.deferRefund(first, "R" + first.payNo());
        settle(second, ledger.now());
        store.refunded(second, "R" + second.payNo());
        assertEquals("MANUAL", queryString("SELECT refund_status FROM appointment WHERE id=901"));
        store.refunded(first, "R" + first.payNo());
        assertEquals("REFUNDED", queryString("SELECT refund_status FROM appointment WHERE id=901"));
    }

    @Test
    void retainedSlotHonorsTheChannelTimeUntilVerificationEnds() {
        var order = store.reserve(new PaymentForm(901L, "MOCK"));
        backdate(1);
        assertFalse(appointments.expireOne(901L));
        var delayed = store.read(order.payNo());
        settle(delayed, delayed.expiresAt().minusSeconds(1));
        assertEquals("PAID", store.mine(order.payNo()).status());
        assertFalse(appointments.expireOne(901L));
    }

    @Test
    void paymentExactlyAtDeadlineIsRefunded() {
        var order = store.reserve(new PaymentForm(901L, "MOCK"));
        backdate(1);
        var delayed = store.read(order.payNo());
        settle(delayed, delayed.expiresAt());
        assertTrue(appointments.expireOne(901L));
        assertEquals("PENDING", store.mine(order.payNo()).refundStatus());
        assertEquals(0, queryInt("SELECT pay_status FROM appointment WHERE id=901"));
    }

    @Test
    void clinicCancellationIsIdempotentAndKeepsAcceptedOrdersForReview() {
        var order = store.reserve(new PaymentForm(901L, "MOCK"));
        settle(order, ledger.now());
        jdbc.update("""
                INSERT INTO appointment(id,order_no,user_id,doctor_id,pet_id,department_id,schedule_id,
                    appointment_date,status,pay_status,amount,clinic_id)
                VALUES (902,'B902',9001,9001,90002,9001,9001,CURDATE(),1,1,80,1),
                       (903,'B903',9001,9001,90003,9001,9001,CURDATE(),0,0,80,1)
                """);
        var result = cancellation.cancel(9001L, "设备检修");
        assertEquals(901L, result.refunded().getFirst());
        assertEquals(902L, result.manual().getFirst());
        assertEquals(903L, result.closed().getFirst());
        var retry = cancellation.cancel(9001L, "设备检修");
        assertTrue(retry.closed().isEmpty());
        assertEquals(result.manual(), retry.manual());
        assertEquals(1, queryInt("SELECT COUNT(*) FROM refund_order"));
        assertThrows(BizException.class, () -> store.reserve(new PaymentForm(901L, "MOCK")));
        assertEquals(1, queryInt("SELECT status FROM appointment WHERE id=902"));
    }


    @Test
    void stoppedDoctorReturnsPaymentFromAnAlreadyOpenCheckout() {
        var order = store.reserve(new PaymentForm(901L, "MOCK"));
        jdbc.update("UPDATE doctor SET status=0 WHERE id=9001");
        assertThrows(BizException.class, () -> store.reserve(new PaymentForm(901L, "ALIPAY")));
        settle(order, ledger.now());
        assertEquals("PENDING", store.mine(order.payNo()).refundStatus());
        assertEquals(3, queryInt("SELECT status FROM appointment WHERE id=901"));
        assertEquals(20, queryInt("SELECT remain_num FROM doctor_schedule WHERE id=9001"));
    }

    @Test
    void closingNewBookingsDoesNotInvalidateExistingAppointments() {
        jdbc.update("UPDATE doctor_schedule SET status=0 WHERE id=9001");
        var order = store.reserve(new PaymentForm(901L, "MOCK"));
        settle(order, ledger.now());
        assertEquals("PAID", store.mine(order.payNo()).status());
        assertEquals(1, queryInt("SELECT pay_status FROM appointment WHERE id=901"));
    }


    @Test
    void checkinDeadlineExcludesVerifiedArrivalAndPendingConfirmation() {
        jdbc.update("""
                UPDATE appointment SET pay_status=1, appointment_date=CURDATE(),
                    checkin_deadline=NOW()+INTERVAL 1 HOUR WHERE id=901
                """);
        assertFalse(appointments.markMissedOne(901L));
        jdbc.update("UPDATE appointment SET checkin_deadline=NOW(),checked_in_at=NOW() WHERE id=901");
        assertFalse(appointments.markMissedOne(901L));
        jdbc.update("UPDATE appointment SET checked_in_at=NULL,payment_state='VERIFYING' WHERE id=901");
        assertFalse(appointments.markMissedOne(901L));
        jdbc.update("UPDATE appointment SET payment_state='PAID' WHERE id=901");
        assertTrue(recovery.missedVisits().stream().anyMatch(j -> "901".equals(j.number())));
        assertTrue(appointments.markMissedOne(901L));
        assertEquals(4, queryInt("SELECT status FROM appointment WHERE id=901"));
    }

    @Test
    void clinicFailureCannotBecomePatientNoShow() {
        var order = store.reserve(new PaymentForm(901L, "MOCK"));
        settle(order, ledger.now());
        jdbc.update("UPDATE appointment SET checkin_deadline=NOW() WHERE id=901");
        jdbc.update("UPDATE doctor SET status=0 WHERE id=9001");
        assertFalse(appointments.markMissedOne(901L));
        assertEquals(3, queryInt("SELECT status FROM appointment WHERE id=901"));
        assertEquals("PENDING", store.mine(order.payNo()).refundStatus());
    }


    @Test
    @org.springframework.transaction.annotation.Transactional
    void activeDemoDeadlineRunsInItsOwnScope() {
        demoOrder();
        jdbc.update("UPDATE appointment SET checkin_deadline=NOW(),pay_status=1 WHERE id=901");
        var job = recovery.missedVisits().stream().filter(j -> j.workspace() == 81601L).findFirst().orElseThrow();
        recovery.process(job);
        assertEquals(4, queryInt("SELECT status FROM appointment WHERE id=901 AND workspace_id=81601"));
        assertEquals(1L, ClinicContext.workspaceId());
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void expiredDemoRefundsAlreadyIssuedCheckoutBeforeCleanup() {
        demoOrder();
        ClinicContext.set(81601L, null);
        var order = store.reserve(new PaymentForm(901L, "MOCK"));
        jdbc.update("UPDATE demo_workspace SET state='CLOSING' WHERE id=81601");
        settle(order, ledger.now());
        assertEquals("PENDING", store.mine(order.payNo()).refundStatus());
        assertTrue(ledger.hasOpenTransactions(81601L));
        assertEquals(3, queryInt("SELECT status FROM appointment WHERE id=901"));
    }

    private void demoOrder() {
        jdbc.update("""
                INSERT INTO demo_workspace(id,state,expires_at,last_active_at)
                VALUES(81601,'ACTIVE',NOW()+INTERVAL 1 HOUR,NOW())
                """);
        jdbc.update("""
                INSERT INTO clinic(id,workspace_id,name,area,address,latitude,longitude,phone)
                VALUES(81602,81601,'回归院区','演示区','示例路',0,0,'00000000')
                """);
        jdbc.update("UPDATE admin_user SET workspace_id=81601,clinic_id=81602 WHERE doctor_id=9001");
        jdbc.update("UPDATE doctor SET workspace_id=81601,clinic_id=81602 WHERE id=9001");
        jdbc.update("UPDATE doctor_schedule SET workspace_id=81601,clinic_id=81602 WHERE id=9001");
        jdbc.update("UPDATE appointment SET workspace_id=81601,clinic_id=81602 WHERE id=901");
    }


    @Test
    void twoSchedulersCannotClaimTheSamePendingAttemptOrRefund() {
        var payments = org.mockito.Mockito.mock(com.yuzhua.service.PaymentService.class);
        var isolated = new PaymentRecovery(jdbc, appointments, payments);
        var form = new PaymentForm(901L, "MOCK");
        var order = store.reserve(form);
        assertEquals(1L, store.scopeForVerifiedTrade(order.payNo(), "MOCK"));
        jdbc.update("UPDATE payment_order SET next_check_at=NOW() WHERE pay_no=?", order.payNo());
        var payment = isolated.paymentChecks().getFirst();
        isolated.process(payment);
        isolated.process(payment);
        org.mockito.Mockito.verify(payments).reconcile(order.payNo());
        assertTrue(isolated.paymentChecks().isEmpty());
        settle(order, ledger.now());
        appointments.cancelByUser(901L, "改约");
        var refund = isolated.refunds().getFirst();
        isolated.process(refund);
        isolated.process(refund);
        org.mockito.Mockito.verify(payments).refund("R" + order.payNo());
        assertTrue(isolated.refunds().isEmpty());
        assertEquals(1L, ClinicContext.workspaceId());
    }

    @Test
    void declinedPaymentClosesAfterVerificationAndLegacyRefundStaysLocal() {
        var order = store.reserve(new PaymentForm(901L, "MOCK"));
        store.checkout(order, "/pay-mock/checkout/local");
        assertEquals("/pay-mock/checkout/local", store.mine(order.payNo()).checkoutUrl());
        store.checked(order, false);
        assertTrue(ledger.hasOpenTransactions(1L));
        backdate(1);
        assertFalse(appointments.expireOne(901L));
        store.checked(order, true);
        assertTrue(appointments.expireOne(901L));
        assertFalse(ledger.hasOpenTransactions(1L));
        jdbc.update("""
                INSERT INTO appointment(id,order_no,user_id,doctor_id,pet_id,department_id,schedule_id,
                    appointment_date,pay_status,pay_type,amount,clinic_id)
                VALUES (902,'B902',9001,9001,90002,9001,9001,CURDATE(),1,'LEGACY_MOCK',80,1)
                """);
        appointments.cancelByUser(902L, "改约");
        assertEquals(2, queryInt("SELECT pay_status FROM appointment WHERE id=902"));
        assertEquals(0, queryInt("SELECT COUNT(*) FROM refund_order WHERE appointment_id=902"));
    }

    private void backdate(int minutes) {
        jdbc.update("UPDATE appointment SET expires_at=NOW()-INTERVAL ? MINUTE WHERE id=901", minutes);
        jdbc.update("UPDATE payment_order SET expires_at=NOW()-INTERVAL ? MINUTE WHERE appointment_id=901", minutes);
    }

    private void settle(PaymentVo order, LocalDateTime paid) {
        store.settle(order, new PaymentGateway.Receipt(order.payNo(), order.amount(), "T" + order.payNo(), paid));
    }
}
