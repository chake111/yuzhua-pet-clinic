package com.yuzhua.controller.admin;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.common.PageResult;
import com.yuzhua.common.Result;
import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.dto.AppointmentQuery;
import com.yuzhua.dto.CancelForm;
import com.yuzhua.dto.FollowUpForm;
import com.yuzhua.dto.PageQuery;
import com.yuzhua.service.ClinicOperationsService;
import com.yuzhua.vo.RefundEntryVo;
import com.yuzhua.vo.VisitFollowUpVo;
import org.springframework.web.bind.annotation.RequestParam;
import com.yuzhua.security.RequireRole;
import com.yuzhua.service.AppointmentService;
import com.yuzhua.vo.AppointmentVo;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "管理后台-预约订单")
@RestController
@RequestMapping(value = "/admin/appointment", produces = MediaType.APPLICATION_JSON_VALUE)
@RequiredArgsConstructor
public class AdminAppointmentController {

    private final AppointmentService appointmentService;
    private final ClinicOperationsService operations;

    @Operation(operationId = "visitFollowUps", summary = "停诊待处理、交接记录与医生停诊预览")
    @RequireRole(AdminRole.ADMIN)
    @GetMapping("/follow-ups")
    public Result<PageResult<VisitFollowUpVo>> followUps(PageQuery page, @RequestParam(defaultValue = "false") boolean history,
            @RequestParam(required = false) @Nullable Long doctorId) {
        return Result.ok(operations.visits(page, history, doctorId));
    }

    @Operation(operationId = "recordVisitFollowUp", summary = "登记联系结果或取消无法履约的预约")
    @RequireRole(AdminRole.ADMIN)
    @PostMapping("/{id}/follow-up")
    public EmptyResult followUp(@PathVariable Long id, @Valid @RequestBody FollowUpForm form) {
        appointmentService.followUp(id, form.note(), form.cancel());
        return EmptyResult.ok("已登记");
    }

    @Operation(operationId = "refundEntries", summary = "核对渠道退款流水")
    @RequireRole(AdminRole.ADMIN)
    @GetMapping("/refunds")
    public Result<PageResult<RefundEntryVo>> refunds(PageQuery page, @RequestParam(defaultValue = "false") boolean history) {
        return Result.ok(operations.refunds(page, history));
    }

    @Operation(operationId = "recheckRefund", summary = "按原退款号重新核实人工单")
    @RequireRole(AdminRole.ADMIN)
    @PostMapping("/{id}/refunds/{number}/recheck")
    public EmptyResult recheck(@PathVariable Long id, @PathVariable String number) {
        operations.retry(id, number);
        return EmptyResult.ok("已提交渠道核实");
    }

    @Operation(operationId = "adminAppointmentPage", summary = "订单分页（医生账号自动限定为本人）")
    @RequireRole({AdminRole.ADMIN, AdminRole.DOCTOR})
    @GetMapping("/page")
    public Result<PageResult<AppointmentVo>> page(AppointmentQuery query) {
        return Result.ok(appointmentService.pageForStaff(query));
    }

    @Operation(operationId = "adminAppointmentDetail", summary = "订单详情（含患者联系方式）")
    @RequireRole({AdminRole.ADMIN, AdminRole.DOCTOR})
    @GetMapping("/{id}")
    public Result<AppointmentVo> detail(@PathVariable Long id) {
        return Result.ok(appointmentService.detail(id));
    }

    @Operation(operationId = "adminAppointmentCheckIn", summary = "到院报到")
    @RequireRole({AdminRole.ADMIN, AdminRole.DOCTOR})
    @PostMapping("/{id}/check-in")
    public EmptyResult checkIn(@PathVariable Long id) {
        appointmentService.checkIn(id);
        return EmptyResult.ok("已报到");
    }

    @Operation(operationId = "adminAppointmentAccept", summary = "接诊：报到后才能开始（仅医生账号，R4）")
    @RequireRole(AdminRole.DOCTOR)
    @PostMapping("/{id}/accept")
    public EmptyResult accept(@PathVariable Long id) {
        appointmentService.accept(id);
        return EmptyResult.ok("已开始接诊");
    }

    @Operation(operationId = "adminAppointmentFinish", summary = "结束问诊（仅医生账号，R4）")
    @RequireRole(AdminRole.DOCTOR)
    @PostMapping("/{id}/finish")
    public EmptyResult finish(@PathVariable Long id) {
        appointmentService.finish(id);
        return EmptyResult.ok("问诊已结束");
    }

    @Operation(operationId = "adminAppointmentCancel", summary = "代患者取消（号源退回）")
    @RequireRole({AdminRole.ADMIN, AdminRole.DOCTOR})
    @PostMapping("/{id}/cancel")
    public EmptyResult cancel(@PathVariable Long id, @RequestBody(required = false) @Valid @Nullable CancelForm req) {
        appointmentService.cancelByStaff(id, req == null ? null : req.reason());
        return EmptyResult.ok("已取消，号源已退回");
    }
}
