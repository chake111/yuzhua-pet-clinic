package com.yuzhua.controller.client;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.common.Result;
import com.yuzhua.service.ClinicalGrantService;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/client/clinical-grants")
@RequiredArgsConstructor
public class ClinicalGrantsController {
    private final ClinicalGrantService grants;

    @Operation(operationId = "listClinicalGrants", summary = "查看本人尚可撤销的授权")
    @GetMapping
    public Result<List<ClinicalGrantService.Grant>> mine() {
        return Result.ok(grants.mine());
    }

    @Operation(operationId = "revokeClinicalGrant", summary = "撤销本次接诊查阅跨院病历的授权")
    @PostMapping("/{id}/revoke")
    public EmptyResult revoke(@PathVariable long id) {
        grants.revoke(id);
        return EmptyResult.ok("已撤销跨院病历授权");
    }
}
