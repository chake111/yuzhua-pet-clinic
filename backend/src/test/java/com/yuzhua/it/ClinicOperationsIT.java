package com.yuzhua.it;

import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.dto.PaymentForm;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.UserContext;
import com.yuzhua.service.AppointmentService;
import com.yuzhua.service.DoctorScheduleService;
import com.yuzhua.service.DoctorService;
import com.yuzhua.service.PaymentGateway;
import com.yuzhua.service.PaymentRecovery;
import com.yuzhua.service.PaymentStore;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import tools.jackson.databind.JsonNode;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

class ClinicOperationsIT extends MySqlITSupport {
    @Autowired DoctorService doctors;
    @Autowired DoctorScheduleService schedules;
    @Autowired AppointmentService appointments;
    @Autowired PaymentStore store;
    @Autowired PaymentRecovery recovery;
    private String reception;
    private String other;
    private String owner;

    @BeforeEach
    void accounts() throws Exception {
        jdbc.update("""
                INSERT INTO admin_user(username,password,real_name,role,clinic_id)
                VALUES('desk',?,'本院前台','ADMIN',1),('other',?,'外院前台','ADMIN',2)
                """, SEED_PASSWORD_HASH, SEED_PASSWORD_HASH);
        reception = loginAdminToken(mockMvc, "desk");
        other = loginAdminToken(mockMvc, "other");
        owner = loginToken(mockMvc, "ituser");
        UserContext.set(clientUser());
    }

    @AfterEach
    void clear() {
        UserContext.clear();
        ClinicContext.clear();
    }

    private JsonNode read(String token, String path) throws Exception {
        var result = mockMvc.perform(get(path).header(authHeaderName(), bearer(token))).andReturn();
        return responseJson(result);
    }

    private int write(String token, String path, String body) throws Exception {
        var result = mockMvc.perform(post("/admin/appointment/" + path).header(authHeaderName(), bearer(token))
                .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn();
        return responseJson(result).path("code").asInt();
    }

    @Test
    void bookingAndPaymentRequireAnActiveAccountAtTheSameSite() {
        jdbc.update("DELETE FROM admin_user WHERE doctor_id=9001");
        assertThat(schedules.listBookable(9001L, null, 7)).isEmpty();
        assertThatThrownBy(() -> appointments.create(appointmentForm(FIRST_PET_ID))).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> doctors.changeStatus(9001L, EnableStatus.ENABLED)).isInstanceOf(BizException.class);
        seedDoctorAccount(9001);
        doctors.changeStatus(9001L, EnableStatus.ENABLED);
        long id = appointments.create(appointmentForm(FIRST_PET_ID)).id();
        jdbc.update("UPDATE admin_user SET clinic_id=2 WHERE doctor_id=9001");
        assertThatThrownBy(() -> appointments.pay(id)).isInstanceOf(BizException.class);
        jdbc.update("UPDATE admin_user SET clinic_id=1,status=0 WHERE doctor_id=9001");
        assertThatThrownBy(() -> store.reserve(new PaymentForm(id, "MOCK"))).isInstanceOf(BizException.class);
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=9001")).isEqualTo(19);
    }

    @Test
    void refreshedQuoteIsStoredAndAddressSurvivesStopSale() throws Exception {
        var original = schedules.listBookable(9001L, null, 7).getFirst();
        jdbc.update("UPDATE doctor SET consultation_fee=180 WHERE id=9001");
        var quote = schedules.listBookable(9001L, null, 7).getFirst();
        assertThat(quote.conditionVersion()).isNotEqualTo(original.conditionVersion());
        var result = mockMvc.perform(post("/client/appointment").header(authHeaderName(), bearer(owner))
                .contentType(MediaType.APPLICATION_JSON).content("""
                    {"doctorId":9001,"petId":90001,"scheduleId":9001,"symptom":"复诊","serviceItemId":1,"conditionVersion":"%s"}
                    """.formatted(quote.conditionVersion()))).andReturn();
        long id = responseJson(result).path("data").path("id").asLong();
        UserContext.set(clientUser());
        appointments.pay(id);
        schedules.stopClinic(9001L);
        assertThat(schedules.listBookable(9001L, null, 7)).isEmpty();
        var order = appointments.detail(id);
        assertThat(order.addressSnapshot()).isNotBlank().isEqualTo(quote.clinicAddress());
        assertThat(order.clinicName()).isNotBlank();
        assertThat(order.serviceName()).isNotBlank();
        assertThat(order.amount()).isEqualByComparingTo("180");
    }

    @Test
    void checkedInAndAcceptedCasesCanBeHandedOverAndClosedOnce() throws Exception {
        long first = appointments.create(appointmentForm(FIRST_PET_ID)).id();
        long second = appointments.create(appointmentForm(FIRST_PET_ID + 1)).id();
        appointments.pay(first);
        appointments.pay(second);
        jdbc.update("UPDATE appointment SET checked_in_at=NOW(),checkin_deadline=NOW()-INTERVAL 1 MINUTE");
        jdbc.update("UPDATE appointment SET status=1,accept_time=NOW() WHERE id=?", second);
        String queue = "/admin/appointment/follow-ups";
        assertThat(read(reception, queue + "?doctorId=9001").at("/data/total").asInt()).isEqualTo(2);
        assertThat(read(reception, queue).at("/data/total").asInt()).isZero();
        String cancel = "{\"note\":\"已联系宠主，改约其他医生\",\"cancel\":true}";
        assertThat(write(reception, second + "/follow-up", cancel)).isEqualTo(400);
        doctors.changeStatus(9001L, EnableStatus.DISABLED);
        assertThat(appointments.markMissedOne(first)).isFalse();
        assertThat(read(other, queue).at("/data/total").asInt()).isZero();
        assertThat(write(other, second + "/follow-up", cancel)).isEqualTo(404);
        assertThat(write(reception, second + "/follow-up", "{\"note\":\"待回电\",\"cancel\":false}")).isEqualTo(200);
        var pending = read(reception, queue);
        assertThat(pending.at("/data/total").asInt()).isEqualTo(2);
        assertThat(pending.toString()).contains("待回电", "本院前台");
        assertThat(write(reception, second + "/follow-up", cancel)).isEqualTo(200);
        assertThat(write(reception, second + "/follow-up", cancel)).isEqualTo(400);
        assertThat(write(reception, first + "/follow-up", cancel)).isEqualTo(400);
        assertThat(write(reception, first + "/follow-up", "{\"note\":\"现场已交接\",\"cancel\":false}")).isEqualTo(200);
        assertThat(write(reception, first + "/follow-up", cancel)).isEqualTo(200);
        assertThat(read(reception, queue + "?history=true").at("/data/total").asInt()).isEqualTo(2);
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=9001")).isEqualTo(20);
    }

    @Test
    void checkedInVisitRequiresFreshContactAfterWholeSessionStops() throws Exception {
        long id = appointments.create(appointmentForm(FIRST_PET_ID)).id();
        appointments.pay(id);
        jdbc.update("UPDATE appointment SET checked_in_at=NOW() WHERE id=?", id);
        String path = id + "/follow-up";
        String contact = "{\"note\":\"内部交接记录\",\"cancel\":false}";
        String cancel = "{\"note\":\"门诊暂停，请改约\",\"cancel\":true}";
        doctors.changeStatus(9001L, EnableStatus.DISABLED);
        assertThat(write(reception, path, contact)).isEqualTo(200);
        doctors.changeStatus(9001L, EnableStatus.ENABLED);
        assertThat(read(owner, "/client/appointment/" + id).at("/data/handoverPending").asBoolean()).isFalse();
        var stopped = mockMvc.perform(post("/admin/schedule/9001/cancel-clinic")
                .header(authHeaderName(), bearer(reception)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"reason\":\"设备检修\"}")).andReturn();
        assertThat(responseJson(stopped).at("/data/manual/0").asLong()).isEqualTo(id);
        assertThat(read(owner, "/client/appointment/" + id).at("/data/handoverPending").asBoolean()).isTrue();
        assertThat(write(reception, id + "/cancel", "{}")).isEqualTo(400);
        assertThat(write(reception, path, cancel)).isEqualTo(400);
        assertThat(write(other, path, contact)).isEqualTo(404);
        assertThat(write(reception, path, contact)).isEqualTo(200);
        assertThat(read(reception, "/admin/appointment/follow-ups").at("/data/records/0/contactRecorded").asBoolean()).isTrue();
        assertThat(write(reception, path, cancel)).isEqualTo(200);
        assertThat(write(reception, path, cancel)).isEqualTo(400);
        var result = read(owner, "/client/appointment/" + id).path("data");
        assertThat(result.path("handoverPending").asBoolean()).isFalse();
        assertThat(result.path("cancelReason").asText()).isEqualTo("门诊暂停，请改约");
        assertThat(result.toString()).doesNotContain("内部交接记录");
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=9001")).isEqualTo(20);
    }

    @Test
    void clinicChangesUseActorAndCancellationTimeBeforePagination() throws Exception {
        long id = appointments.create(appointmentForm(FIRST_PET_ID)).id();
        jdbc.update("UPDATE appointment SET create_time=NOW()-INTERVAL 60 DAY WHERE id=?", id);
        for (int i = 0; i < 21; i++) {
            long cancelled = appointments.create(appointmentForm(FIRST_PET_ID + 1)).id();
            appointments.cancelByUser(cancelled, "院方停诊");
        }
        assertThat(write(reception, id + "/cancel", "{\"reason\":\"设备故障\"}")).isEqualTo(200);
        var result = read(owner, "/client/appointment/page?status=3&clinicChanges=true&pageSize=20");
        assertThat(result.at("/data/total").asInt()).isOne();
        assertThat(result.at("/data/records/0/id").asLong()).isEqualTo(id);
    }

    @Test
    void lateRefundCanOnlyBeResubmittedByItsClinicWithTheOriginalNumber() throws Exception {
        long id = appointments.create(appointmentForm(FIRST_PET_ID)).id();
        var payment = store.reserve(new PaymentForm(id, "MOCK"));
        jdbc.update("UPDATE appointment SET expires_at=NOW()-INTERVAL 3 MINUTE");
        jdbc.update("UPDATE payment_order SET expires_at=NOW()-INTERVAL 3 MINUTE");
        appointments.expireOne(id);
        var late = store.read(payment.payNo());
        String number = "R" + late.payNo();
        store.settle(late, new PaymentGateway.Receipt(late.payNo(), late.amount(), "T" + late.payNo(),
                late.expiresAt().minusDays(1)));
        for (int i = 0; i < 6; i++) store.deferRefund(late, number);
        String list = "/admin/appointment/refunds";
        assertThat(read(reception, list).toString()).contains(number, "MANUAL");
        assertThat(read(other, list).at("/data/total").asInt()).isZero();
        String retry = id + "/refunds/" + number + "/recheck";
        assertThat(write(other, retry, "")).isEqualTo(404);
        assertThat(write(reception, retry, "")).isEqualTo(200);
        assertThat(write(reception, retry, "")).isEqualTo(400);
        assertThat(recovery.refunds().getFirst().number()).isEqualTo(number);
        store.refunded(late, number);
        assertThat(read(reception, list).at("/data/total").asInt()).isZero();
        assertThat(read(reception, list + "?history=true").toString()).contains("REFUNDED", number);
        assertThat(queryInt("SELECT COUNT(*) FROM refund_order")).isOne();
        assertThat(queryInt("SELECT COUNT(*) FROM appointment_action_log WHERE action_name='REFUND_RECHECK'")).isOne();
    }
}
