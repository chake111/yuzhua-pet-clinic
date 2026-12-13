package com.yuzhua.controller.admin;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.security.RequireRole;
import com.yuzhua.service.ClinicDirectory;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequireRole(AdminRole.ADMIN)
@RequiredArgsConstructor
@RequestMapping("/admin/clinic")
public class ClinicController {
    public record Services(@NotNull List<@NotNull Long> itemIds) {}
    private final ClinicDirectory directory;

    @Operation(operationId = "adminClinicServices", summary = "维护本院提供的服务")
    @PutMapping("/{id}/services")
    public EmptyResult services(@PathVariable long id, @Valid @RequestBody Services form) {
        directory.setServices(id, form.itemIds());
        return EmptyResult.ok("院区服务已更新");
    }
}
