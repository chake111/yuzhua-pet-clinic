package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.dto.ClientDoctorQuery;
import com.yuzhua.dto.UserQuery;
import com.yuzhua.it.MySqlITSupport;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.UserContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ClinicDirectoryIT extends MySqlITSupport {
    @Autowired ClinicDirectory directory;
    @Autowired DoctorService doctors;
    @Autowired SysUserService users;

    @AfterEach
    void clear() {
        ClinicContext.clear();
        UserContext.clear();
    }

    @Test
    @Transactional
    void nearbySearchRespectsServiceCapacityAndCutoff() {
        var query = new ClientDoctorQuery();
        query.setClinicOrder(List.of(2L, 1L));
        query.setServiceItemId(1L);
        query.setHasSlots(true);
        query.setPeriod(3);
        var found = doctors.pageVisible(query).records();
        assertThat(found).hasSize(1);
        assertThat(found.getFirst().bookableRemain()).isEqualTo(20);
        assertThat(doctors.listTopVisible(1).getFirst().id()).isEqualTo(IT_DOCTOR_ID);
        query.setPeriod(2);
        assertThat(doctors.pageVisible(query).total()).isZero();
        query.setPeriod(3);
        jdbc.update("UPDATE doctor_schedule SET booking_cutoff=NOW()-INTERVAL 1 DAY WHERE id=?", IT_SCHEDULE_ID);
        assertThat(doctors.pageVisible(query).total()).isZero();
        query.setServiceMode("ONLINE");
        assertThat(doctors.pageVisible(query).total()).isOne();
    }

    @Test
    @Transactional
    void clinicCannotDropBookedServicesOrReadUnrelatedClients() {
        ClinicContext.set(1, 1L);
        assertThatThrownBy(() -> directory.setServices(2, List.of(1L))).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> directory.setServices(1, List.of(-1L))).isInstanceOf(BizException.class);
        directory.setServices(1, List.of(1L, 1L));
        assertThat(directory.clinics().getFirst().serviceItemIds()).containsExactly(1L);
        assertThat(users.pageForAdmin(new UserQuery()).records()).isEmpty();
        jdbc.update("""
                INSERT INTO appointment(id,order_no,user_id,pet_id,doctor_id,department_id,schedule_id,
                  appointment_date,clinic_id,service_item_id)
                VALUES (101,'TEST101',?,?,?,9001,?,CURDATE(),1,1)
                """, IT_USER_ID, FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID);
        assertThat(users.findForAdmin(IT_USER_ID).address()).isNull();
        assertThatThrownBy(() -> directory.setServices(1, List.of())).isInstanceOf(BizException.class);
        assertThat(directory.clinics().getFirst().serviceItemIds()).containsExactly(1L);
    }
}
