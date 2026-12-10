package com.yuzhua.controller.admin;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.common.PageResult;
import com.yuzhua.common.Result;
import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.dto.DoctorForm;
import com.yuzhua.dto.AdminDoctorQuery;
import com.yuzhua.dto.EnableStatusUpdateForm;
import com.yuzhua.security.RequireRole;
import com.yuzhua.service.DoctorService;
import com.yuzhua.vo.AdminDoctorDetailVo;
import com.yuzhua.vo.DoctorVo;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "管理后台-医生")
@RestController
@RequestMapping(value = "/admin/doctor", produces = MediaType.APPLICATION_JSON_VALUE)
@RequiredArgsConstructor
@RequireRole(AdminRole.ADMIN)
public class DoctorController {

    private final DoctorService doctorService;

    @Operation(operationId = "adminDoctorPage", summary = "医生分页（含停诊的）")
    @GetMapping("/page")
    @RequireRole({AdminRole.ADMIN, AdminRole.DOCTOR})
    public Result<PageResult<DoctorVo>> page(AdminDoctorQuery query) {
        return Result.ok(doctorService.pageForAdmin(query));
    }

    @Operation(operationId = "adminDoctorDetail", summary = "医生详情（编辑表单用，含手机号）")
    @GetMapping("/{id}")
    public Result<AdminDoctorDetailVo> detail(@PathVariable Long id) {
        return Result.ok(doctorService.detailForAdmin(id));
    }

    @Operation(operationId = "adminDoctorCreate", summary = "新增医生")
    @PostMapping
    public Result<DoctorVo> create(@Valid @RequestBody DoctorForm req) {
        return Result.ok("已新增", doctorService.create(req));
    }

    @Operation(operationId = "adminDoctorUpdate", summary = "修改医生（评分/接诊量/在线状态由系统维护，不在请求表单里）")
    @PutMapping("/{id}")
    public EmptyResult update(@PathVariable Long id, @Valid @RequestBody DoctorForm req) {
        doctorService.update(id, req);
        return EmptyResult.ok("已保存");
    }

    @Operation(operationId = "adminDoctorChangeStatus", summary = "停诊/恢复出诊。status: 0 停诊 1 正常")
    @PatchMapping("/{id}/status")
    public EmptyResult changeStatus(@PathVariable Long id, @Valid @RequestBody EnableStatusUpdateForm body) {
        EnableStatus status = body.status();
        doctorService.changeStatus(id, status);
        return EmptyResult.ok("已更新");
    }

    @Operation(operationId = "adminDoctorRemove", summary = "删除医生")
    @DeleteMapping("/{id}")
    public EmptyResult remove(@PathVariable Long id) {
        doctorService.remove(id);
        return EmptyResult.ok("已删除");
    }

    @Operation(operationId = "adminDoctorRefreshStats", summary = "重算该医生的评分与接诊量（评价数据被直接改过后可手工触发）")
    @PutMapping("/{id}/refresh-stats")
    public EmptyResult refreshStats(@PathVariable Long id) {
        doctorService.require(id);
        doctorService.refreshStats(id);
        return EmptyResult.ok("已重算");
    }
}
