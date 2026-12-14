package com.yuzhua.controller.common;

import com.yuzhua.common.Result;
import com.yuzhua.security.PublicEndpoint;
import com.yuzhua.service.ShowcaseService;
import com.yuzhua.vo.LoginVo;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
public class ShowcaseController {
    private final ShowcaseService showcase;

    /** 只接受角色，体验空间和样本账号由服务端选择。 */
    @Operation(operationId = "showcaseLogin", summary = "进入共享样本医院")
    @PublicEndpoint(allowMutation = true)
    @PostMapping("/common/demo/{role}/login")
    public Result<LoginVo> login(@PathVariable ShowcaseService.Role role) {
        return Result.ok(showcase.login(role));
    }
}
