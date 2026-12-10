package com.yuzhua.domain.policy;

import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.PayStatus;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AppointmentPolicyTest {

    @Test
    void idempotencyKeysAreOptionalAndHaveBoundedLengthAndAlphabet() {
        assertThat(AppointmentPolicy.validateIdempotencyKey(null)).isNull();
        assertThat(AppointmentPolicy.validateIdempotencyKey(" \t ")).isNull();
        assertThat(AppointmentPolicy.validateIdempotencyKey("  Az0._:-8  ")).isEqualTo("Az0._:-8");
        assertThat(AppointmentPolicy.validateIdempotencyKey("x".repeat(64))).hasSize(64);
        for (String key : new String[]{"x".repeat(7), "x".repeat(65), "abcd/efgh"}) {
            assertThatThrownBy(() -> AppointmentPolicy.validateIdempotencyKey(key)).isInstanceOf(BizException.class);
        }
    }

    @Test
    void exactPaymentDeadlineExpiresAndOnlyPaidPendingPastVisitsAreOverdue() {
        LocalDateTime created = LocalDateTime.of(2026, 12, 10, 9, 0);
        LocalDateTime deadline = created.plusMinutes(30);
        assertThat(AppointmentPolicy.isPayExpired(null, deadline, 30)).isFalse();
        assertThat(AppointmentPolicy.isPayExpired(created, deadline.minusNanos(1), 30)).isFalse();
        assertThat(AppointmentPolicy.isPayExpired(created, deadline, 30)).isTrue();
        assertThat(AppointmentPolicy.isPayExpired(created, deadline, 31)).isFalse();

        LocalDate today = created.toLocalDate();
        LocalDate yesterday = today.minusDays(1);
        assertThat(AppointmentPolicy.isVisitOverdue(AppointmentStatus.PENDING, PayStatus.PAID, yesterday, today)).isTrue();
        assertThat(AppointmentPolicy.isVisitOverdue(AppointmentStatus.PENDING, PayStatus.PAID, today, today)).isFalse();
        assertThat(AppointmentPolicy.isVisitOverdue(AppointmentStatus.PENDING, PayStatus.PAID, null, today)).isFalse();
        assertThat(AppointmentPolicy.isVisitOverdue(AppointmentStatus.PENDING, PayStatus.UNPAID, yesterday, today)).isFalse();
        assertThat(AppointmentPolicy.isVisitOverdue(AppointmentStatus.ACCEPTED, PayStatus.PAID, yesterday, today)).isFalse();
    }

    @Test
    void transitionsDistinguishPaidPendingAcceptedAndCancelled() {
        AppointmentPolicy.assertCanPay(AppointmentStatus.PENDING);
        AppointmentPolicy.assertCanCancel(AppointmentStatus.PENDING);
        AppointmentPolicy.assertCanAccept(AppointmentStatus.PENDING, PayStatus.PAID);
        AppointmentPolicy.assertCanFinish(AppointmentStatus.ACCEPTED);
        assertThatThrownBy(() -> AppointmentPolicy.assertCanPay(AppointmentStatus.ACCEPTED))
                .isInstanceOf(BizException.class).hasMessageContaining("不能支付");
        assertThatThrownBy(() -> AppointmentPolicy.assertCanCancel(AppointmentStatus.CANCELLED))
                .isInstanceOf(BizException.class).hasMessage("该预约已取消");
        assertThatThrownBy(() -> AppointmentPolicy.assertCanCancel(AppointmentStatus.ACCEPTED))
                .isInstanceOf(BizException.class).hasMessageContaining("无法取消");
        assertThatThrownBy(() -> AppointmentPolicy.assertCanAccept(AppointmentStatus.CANCELLED, PayStatus.PAID))
                .isInstanceOf(BizException.class).hasMessageContaining("待接诊");
        assertThatThrownBy(() -> AppointmentPolicy.assertCanAccept(AppointmentStatus.PENDING, PayStatus.UNPAID))
                .isInstanceOf(BizException.class).hasMessageContaining("尚未支付");
        assertThatThrownBy(() -> AppointmentPolicy.assertCanFinish(AppointmentStatus.PENDING))
                .isInstanceOf(BizException.class).hasMessageContaining("请先接诊");
    }
}
