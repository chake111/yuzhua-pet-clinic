package com.yuzhua.service;

import com.yuzhua.vo.UserDetailVo;
import com.yuzhua.vo.UserVo;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class AdminUserDetailQuery {

    private static final int DETAIL_APPOINTMENT_LIMIT = 20;

    private final SysUserService users;
    private final PetService pets;
    private final AppointmentService appointments;

    public UserDetailVo find(Long userId) {
        UserVo user = users.findForAdmin(userId);
        return new UserDetailVo(
                user,
                pets.listByUser(userId),
                appointments.listByUserForAdmin(userId, DETAIL_APPOINTMENT_LIMIT)
        );
    }
}
