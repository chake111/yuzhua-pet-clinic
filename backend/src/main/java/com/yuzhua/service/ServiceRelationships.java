package com.yuzhua.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.yuzhua.entity.Pet;
import com.yuzhua.entity.SysUser;
import com.yuzhua.security.ClinicContext;

/** Only non-cancelled appointments or visible consultations establish a local relationship. */
final class ServiceRelationships {
    private static final String USERS = """
            id IN (SELECT user_id FROM appointment WHERE deleted=0 AND status IN (0,1,2)
                   UNION SELECT user_id FROM consult_session WHERE moderate_status=0)
            """;
    private static final String PETS = """
            id IN (SELECT pet_id FROM appointment WHERE deleted=0 AND status IN (0,1,2)
                   UNION SELECT pet_id FROM consult_session WHERE moderate_status=0)
            """;

    private ServiceRelationships() {}

    static LambdaQueryWrapper<SysUser> users(LambdaQueryWrapper<SysUser> query) {
        return query.apply(ClinicContext.clinicId() != null, USERS);
    }

    static LambdaQueryWrapper<Pet> pets(LambdaQueryWrapper<Pet> query) {
        return query.apply(ClinicContext.clinicId() != null, PETS);
    }
}
