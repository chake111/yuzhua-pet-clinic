package com.yuzhua.controller.admin;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.common.PageResult;
import com.yuzhua.common.Result;
import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.dto.PageQuery;
import com.yuzhua.dto.CancelForm;
import com.yuzhua.service.ClinicCancellationService;
import com.yuzhua.vo.ClinicCancellationVo;
import com.yuzhua.dto.ScheduleBatchForm;
import com.yuzhua.dto.ScheduleEditForm;
import com.yuzhua.dto.ScheduleForm;
import com.yuzhua.security.RequireRole;
import com.yuzhua.security.UserContext;
import com.yuzhua.service.DoctorScheduleService;
import com.yuzhua.vo.ScheduleBatchSummaryVo;
import com.yuzhua.vo.ScheduleVo;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.http.MediaType;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

@Tag(name = "管理后台-排班号源")
@RestController
@RequestMapping(value = "/admin/schedule", produces = MediaType.APPLICATION_JSON_VALUE)
@RequiredArgsConstructor
@RequireRole(AdminRole.ADMIN)
public class ScheduleController {

    private final DoctorScheduleService scheduleService;
    private final ClinicCancellationService cancellations;

    @Operation(operationId = "adminScheduleCancelClinic", summary = "整场停诊，关闭待诊预约并发起退款")
    @PostMapping("/{id}/cancel-clinic")
    public Result<ClinicCancellationVo> cancelClinic(@PathVariable Long id, @Valid @RequestBody CancelForm req) {
        return Result.ok(cancellations.cancel(id, req.reason()));
    }

    @Operation(operationId = "adminSchedulePage", summary = "排班分页")
    @GetMapping("/page")
    @RequireRole({AdminRole.ADMIN, AdminRole.DOCTOR})
    public Result<PageResult<ScheduleVo>> page(
            @RequestParam(required = false) @Nullable Long doctorId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) @Nullable LocalDate start,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) @Nullable LocalDate end,
            @RequestParam(required = false) @Nullable EnableStatus status,
            @RequestParam(defaultValue = "false") boolean ascending, PageQuery query) {
        // 原因: 医生仅可查看本人排班，忽略传入 doctorId 防止越权查询他人班表
        Long scopedDoctorId = UserContext.require().isDoctor() ? UserContext.requireDoctorId() : doctorId;
        return Result.ok(scheduleService.pageAdmin(scopedDoctorId, start, end, status, query, ascending));
    }

    @Operation(operationId = "adminScheduleCreate", summary = "单条排班")
    @PostMapping
    public Result<ScheduleVo> create(@Valid @RequestBody ScheduleForm req) {
        return Result.ok("已排班", scheduleService.create(req));
    }

    @Operation(operationId = "adminScheduleBatch", summary = "按星期模板批量排班")
    @PostMapping("/batch")
    public Result<ScheduleBatchSummaryVo> batch(@Valid @RequestBody ScheduleBatchForm req) {
        ScheduleBatchSummaryVo s = scheduleService.batchCreate(req);
        return Result.ok("新增 " + s.created() + " 条，跳过 " + s.skipped() + " 条已存在", s);
    }

    @Operation(operationId = "adminScheduleUpdate", summary = "修改排班（不含停诊状态，停诊/恢复请用 /stop 与 /resume）")
    @PutMapping("/{id}")
    public EmptyResult update(@PathVariable Long id, @Valid @RequestBody ScheduleEditForm req) {
        scheduleService.update(id, req);
        return EmptyResult.ok("已保存");
    }

    @Operation(operationId = "adminScheduleStop", summary = "停止放号，保留已有预约")
    @PutMapping("/{id}/stop")
    public EmptyResult stop(@PathVariable Long id) {
        scheduleService.stopClinic(id);
        return EmptyResult.ok("已停止放号");
    }

    @Operation(operationId = "adminScheduleResume", summary = "恢复排班出诊状态，保留当前号源余量")
    @PutMapping("/{id}/resume")
    public EmptyResult resume(@PathVariable Long id) {
        scheduleService.resumeClinic(id);
        return EmptyResult.ok("已恢复");
    }

    @Operation(operationId = "adminScheduleRemove", summary = "删除排班")
    @DeleteMapping("/{id}")
    public EmptyResult remove(@PathVariable Long id) {
        scheduleService.remove(id);
        return EmptyResult.ok("已删除");
    }
}
