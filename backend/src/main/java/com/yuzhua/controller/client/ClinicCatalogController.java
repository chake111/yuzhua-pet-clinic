package com.yuzhua.controller.client;

import com.yuzhua.common.Result;
import com.yuzhua.security.PublicEndpoint;
import com.yuzhua.service.ClinicDirectory;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@PublicEndpoint
@RequiredArgsConstructor
@RequestMapping("/client/catalog")
public class ClinicCatalogController {
    private final ClinicDirectory directory;

    @Operation(operationId = "clientClinics", summary = "查看院区及支持的诊疗项目")
    @GetMapping("/clinics")
    public Result<List<ClinicDirectory.Clinic>> clinics() {
        return Result.ok(directory.clinics());
    }

    @Operation(operationId = "clientServices", summary = "查看可选诊疗项目")
    @GetMapping("/services")
    public Result<List<ClinicDirectory.Item>> services() {
        return Result.ok(directory.services());
    }
}
