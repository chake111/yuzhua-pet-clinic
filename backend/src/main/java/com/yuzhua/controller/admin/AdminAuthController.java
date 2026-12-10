package com.yuzhua.controller.admin;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.common.Result;
import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.dto.AuthDto;
import com.yuzhua.security.PublicEndpoint;
import com.yuzhua.security.RequireRole;
import com.yuzhua.service.AdminUserService;
import com.yuzhua.vo.AdminProfileVo;
import com.yuzhua.vo.LoginVo;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "后台-认证")
@RestController
@RequestMapping(value = "/admin/auth", produces = MediaType.APPLICATION_JSON_VALUE)
@RequiredArgsConstructor
public class AdminAuthController {

    private final AdminUserService adminUserService;

    /** 免鉴权后台登录写入口（{@code @PublicEndpoint(allowMutation = true)}）：校验凭证与启用状态，更新最后登录时间并签发后台 JWT。 */
    @Operation(operationId = "adminAuthLogin", summary = "后台登录")
    @PublicEndpoint(allowMutation = true)
    @PostMapping("/login")
    public Result<LoginVo> login(@Valid @RequestBody AuthDto.Login req) {
        return Result.ok(adminUserService.login(req));
    }

    @Operation(operationId = "adminAuthProfile", summary = "当前登录账号")
    @RequireRole({AdminRole.ADMIN, AdminRole.DOCTOR})
    @GetMapping("/profile")
    public Result<AdminProfileVo> profile() {
        return Result.ok(adminUserService.current());
    }

    @Operation(operationId = "adminAuthChangePassword", summary = "修改密码")
    @RequireRole({AdminRole.ADMIN, AdminRole.DOCTOR})
    @PutMapping("/password")
    public EmptyResult changePassword(@Valid @RequestBody AuthDto.ChangePassword req) {
        adminUserService.changePassword(req);
        return EmptyResult.ok("密码已修改，请重新登录");
    }
}
