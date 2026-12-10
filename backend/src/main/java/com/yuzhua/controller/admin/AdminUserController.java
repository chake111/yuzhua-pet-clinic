package com.yuzhua.controller.admin;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.common.PageResult;
import com.yuzhua.common.Result;
import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.dto.EnableStatusUpdateForm;
import com.yuzhua.dto.UserQuery;
import com.yuzhua.security.RequireRole;
import com.yuzhua.service.AdminUserDetailQuery;
import com.yuzhua.service.SysUserService;
import com.yuzhua.vo.UserDetailVo;
import com.yuzhua.vo.UserVo;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "管理后台-用户")
@RestController
@RequestMapping(value = "/admin/user", produces = MediaType.APPLICATION_JSON_VALUE)
@RequiredArgsConstructor
@RequireRole(AdminRole.ADMIN)
public class AdminUserController {

    private final SysUserService sysUserService;
    private final AdminUserDetailQuery userDetail;

    @Operation(operationId = "adminUserPage", summary = "用户分页（昵称/手机号/账号、状态）")
    @GetMapping("/page")
    public Result<PageResult<UserVo>> page(UserQuery query) {
        return Result.ok(sysUserService.pageForAdmin(query));
    }

    @Operation(operationId = "adminUserDetail", summary = "用户详情：账号 + 宠物档案 + 最近预约")
    @GetMapping("/{id}")
    public Result<UserDetailVo> detail(@PathVariable Long id) {
        return Result.ok(userDetail.find(id));
    }

    @Operation(operationId = "adminUserChangeStatus", summary = "禁用/恢复账号。status: 0 禁用 1 正常")
    @PatchMapping("/{id}/status")
    public EmptyResult changeStatus(@PathVariable Long id, @Valid @RequestBody EnableStatusUpdateForm body) {
        EnableStatus status = body.status();
        sysUserService.changeStatus(id, status);
        return EmptyResult.ok("已更新");
    }
}
