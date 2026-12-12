package com.yuzhua.controller.admin;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.vo.ClinicalPetVo;
import com.yuzhua.service.ClinicalService;
import org.jspecify.annotations.Nullable;
import org.springframework.web.bind.annotation.RequestParam;
import com.yuzhua.common.PageResult;
import com.yuzhua.common.Result;
import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.dto.PetForm;
import com.yuzhua.dto.PetQuery;
import com.yuzhua.security.RequireRole;
import com.yuzhua.service.PetService;
import com.yuzhua.vo.PetVo;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "管理后台-宠物档案")
@RestController
@RequestMapping(value = "/admin/pet", produces = MediaType.APPLICATION_JSON_VALUE)
@RequiredArgsConstructor
@RequireRole(AdminRole.ADMIN)
public class AdminPetController {

    private final ClinicalService clinicalService;
    private final PetService petService;

    @Operation(operationId = "adminPetPage", summary = "宠物分页（宠物名/主人昵称/手机号）")
    @GetMapping("/page")
    public Result<PageResult<PetVo>> page(PetQuery query) {
        return Result.ok(petService.pageForAdmin(query));
    }

    @Operation(operationId = "adminPetUpdate", summary = "修改宠物档案（纠正明显错误，归属不变）")
    @PutMapping("/{id}")
    public EmptyResult update(@PathVariable Long id, @Valid @RequestBody PetForm req) {
        petService.updateByAdmin(id, req);
        return EmptyResult.ok("已保存");
    }

    @Operation(operationId = "adminPetRemove", summary = "删除宠物档案（处理重复录入；历史预约里冗余了宠物名，不受影响）")
    @DeleteMapping("/{id}")
    public EmptyResult remove(@PathVariable Long id) {
        petService.removeByAdmin(id);
        return EmptyResult.ok("已删除");
    }

    @Operation(operationId = "adminPetClinical", summary = "当前接诊的宠物临床资料")
    @RequireRole({AdminRole.ADMIN, AdminRole.DOCTOR})
    @GetMapping("/{id}/clinical")
    public Result<ClinicalPetVo> clinical(@PathVariable Long id,
            @RequestParam(required = false) @Nullable Long appointmentId,
            @RequestParam(required = false) @Nullable Long sessionId) {
        return Result.ok(clinicalService.clinical(id, appointmentId, sessionId));
    }
}
