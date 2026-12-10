package com.yuzhua.controller.client;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.common.Result;
import com.yuzhua.dto.AuthDto;
import com.yuzhua.security.PublicEndpoint;
import com.yuzhua.service.SysUserService;
import com.yuzhua.vo.LoginVo;
import com.yuzhua.vo.UserVo;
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

@Tag(name = "用户端-认证")
@RestController
@RequestMapping(value = "/client/auth", produces = MediaType.APPLICATION_JSON_VALUE)
@RequiredArgsConstructor
public class AuthController {

    private final SysUserService sysUserService;

    /** 免鉴权用户注册写入口（{@code @PublicEndpoint(allowMutation = true)}）：校验账号与手机号唯一（并发冲突由库表唯一约束兜底）后创建账号并签发含 JWT 的登录响应。 */
    @Operation(operationId = "clientAuthRegister", summary = "注册（成功即登录，直接返回 token）")
    @PublicEndpoint(allowMutation = true)
    @PostMapping("/register")
    public Result<LoginVo> register(@Valid @RequestBody AuthDto.Register req) {
        return Result.ok("注册成功", sysUserService.register(req));
    }

    /** 免鉴权用户登录写入口（{@code @PublicEndpoint(allowMutation = true)}）：校验凭证与启用状态并签发用户端 JWT。 */
    @Operation(operationId = "clientAuthLogin", summary = "登录")
    @PublicEndpoint(allowMutation = true)
    @PostMapping("/login")
    public Result<LoginVo> login(@Valid @RequestBody AuthDto.Login req) {
        return Result.ok(sysUserService.login(req));
    }

    @Operation(operationId = "clientAuthProfile", summary = "当前登录用户资料")
    @GetMapping("/profile")
    public Result<UserVo> profile() {
        return Result.ok(sysUserService.current());
    }

    @Operation(operationId = "clientAuthUpdateProfile", summary = "修改资料")
    @PutMapping("/profile")
    public EmptyResult updateProfile(@Valid @RequestBody AuthDto.UpdateProfile req) {
        sysUserService.updateProfile(req);
        return EmptyResult.ok("已保存");
    }

    @Operation(operationId = "clientAuthChangePassword", summary = "修改密码")
    @PutMapping("/password")
    public EmptyResult changePassword(@Valid @RequestBody AuthDto.ChangePassword req) {
        sysUserService.changePassword(req);
        return EmptyResult.ok("密码已修改，请重新登录");
    }
}
