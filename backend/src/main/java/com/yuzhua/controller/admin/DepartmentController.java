package com.yuzhua.controller.admin;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.common.PageResult;
import com.yuzhua.common.Result;
import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.dto.DepartmentForm;
import com.yuzhua.dto.PageQuery;
import com.yuzhua.security.RequireRole;
import com.yuzhua.service.DepartmentService;
import com.yuzhua.vo.DepartmentVo;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@Tag(name = "管理后台-科室")
@RestController
@RequestMapping("/admin/department")
@RequiredArgsConstructor
@RequireRole(AdminRole.ADMIN)
public class DepartmentController {

    private final DepartmentService departmentService;

    @Operation(summary = "科室分页")
    @GetMapping("/page")
    @RequireRole({AdminRole.ADMIN, AdminRole.DOCTOR})
    public Result<PageResult<DepartmentVo>> page(PageQuery query,
                                                 @RequestParam(required = false) @Nullable String keyword) {
        return Result.ok(departmentService.page(query, keyword));
    }

    @Operation(summary = "全部科室（下拉选项用）")
    @GetMapping("/list")
    @RequireRole({AdminRole.ADMIN, AdminRole.DOCTOR})
    public Result<List<DepartmentVo>> list() {
        return Result.ok(departmentService.listEnabled());
    }

    @Operation(summary = "新增科室")
    @PostMapping
    public Result<DepartmentVo> create(@Valid @RequestBody DepartmentForm req) {
        return Result.ok("已新增", departmentService.create(req));
    }

    @Operation(summary = "修改科室")
    @PutMapping("/{id}")
    public EmptyResult update(@PathVariable Long id, @Valid @RequestBody DepartmentForm req) {
        departmentService.update(id, req);
        return EmptyResult.ok("已保存");
    }

    @Operation(summary = "启用/停用科室。status: 0 停用 1 启用")
    @PutMapping("/{id}/status")
    public EmptyResult changeStatus(@PathVariable Long id, @RequestParam EnableStatus status) {
        departmentService.changeStatus(id, status);
        return EmptyResult.ok("已更新");
    }

    @Operation(summary = "删除科室（有医生挂靠时会被拒绝）")
    @DeleteMapping("/{id}")
    public EmptyResult remove(@PathVariable Long id) {
        departmentService.remove(id);
        return EmptyResult.ok("已删除");
    }
}
