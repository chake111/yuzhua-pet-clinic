package com.yuzhua.controller.admin;

import com.yuzhua.common.OptionalResult;
import com.yuzhua.dto.PageQuery;
import com.yuzhua.service.ClinicalService;
import org.jspecify.annotations.Nullable;
import org.springframework.web.bind.annotation.RequestParam;
import com.yuzhua.common.PageResult;
import com.yuzhua.common.Result;
import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.dto.MedicalRecordForm;
import com.yuzhua.dto.RecordQuery;
import com.yuzhua.security.RequireRole;
import com.yuzhua.service.MedicalRecordService;
import com.yuzhua.vo.MedicalRecordVo;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "管理后台-病历处方")
@RestController
@RequestMapping(value = "/admin/record", produces = MediaType.APPLICATION_JSON_VALUE)
@RequiredArgsConstructor
public class AdminRecordController {

    private final ClinicalService clinicalService;
    private final MedicalRecordService recordService;

    @Operation(operationId = "adminRecordPage", summary = "病历分页（医生账号自动限定为本人）")
    @RequireRole(value = {AdminRole.ADMIN, AdminRole.DOCTOR}, allowClinicAdmin = false)
    @GetMapping("/page")
    public Result<PageResult<MedicalRecordVo>> page(RecordQuery query) {
        return Result.ok(recordService.pageForStaff(query));
    }

    @Operation(operationId = "adminRecordOfAppointment", summary = "某张预约单上的病历，未写则为空")
    @RequireRole(value = {AdminRole.ADMIN, AdminRole.DOCTOR}, allowClinicAdmin = false)
    @GetMapping("/appointment/{appointmentId}")
    public OptionalResult<MedicalRecordVo> ofAppointment(@PathVariable Long appointmentId) {
        return OptionalResult.of(recordService.ofAppointmentForStaff(appointmentId));
    }

    @Operation(operationId = "adminRecordDetail", summary = "病历详情")
    @RequireRole(value = {AdminRole.ADMIN, AdminRole.DOCTOR}, allowClinicAdmin = false)
    @GetMapping("/{id}")
    public Result<MedicalRecordVo> detail(@PathVariable Long id) {
        return Result.ok(recordService.detail(id));
    }

    @Operation(operationId = "adminRecordSave", summary = "书写 / 修订病历（诊断结论必填，仅医生账号，R4）")
    @RequireRole(AdminRole.DOCTOR)
    @PostMapping("/appointment/{appointmentId}")
    public Result<MedicalRecordVo> save(@PathVariable Long appointmentId, @Valid @RequestBody MedicalRecordForm req) {
        return Result.ok("病历已保存", recordService.saveOrUpdateForAppointment(appointmentId, req));
    }

    @Operation(operationId = "adminPetRecordHistory", summary = "当前接诊的宠物既往病历")
    @RequireRole(value = {AdminRole.ADMIN, AdminRole.DOCTOR}, allowClinicAdmin = false)
    @GetMapping("/pet/{petId}")
    public Result<PageResult<MedicalRecordVo>> history(@PathVariable Long petId,
            @RequestParam(required = false) @Nullable Long appointmentId,
            @RequestParam(required = false) @Nullable Long sessionId, PageQuery query) {
        return Result.ok(clinicalService.history(petId, appointmentId, sessionId, query));
    }
}
