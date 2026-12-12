package com.yuzhua.controller.common;

import com.yuzhua.common.BizException;
import com.yuzhua.common.Result;
import com.yuzhua.dto.FileUploadDto;
import com.yuzhua.security.PublicEndpoint;
import com.yuzhua.service.ObjectFileService;
import com.yuzhua.vo.PresignedUploadVo;
import com.yuzhua.vo.UploadVo;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
@RequestMapping(value = "/common", produces = MediaType.APPLICATION_JSON_VALUE)
public class FileController {
    private static final int STORAGE_DISABLED = 501;
    private final ObjectProvider<ObjectFileService> objects;

    private ObjectFileService service() {
        ObjectFileService service = objects.getIfAvailable();
        if (service == null) throw new BizException(STORAGE_DISABLED, "对象存储未启用");
        return service;
    }

    @Operation(operationId = "commonFilePresign", summary = "申请临时图片上传签名")
    @PostMapping("/upload/presign")
    public Result<PresignedUploadVo> presign(@RequestBody @Valid FileUploadDto.Presign request,
                                              HttpServletResponse response) {
        response.setHeader("Cache-Control", "private, no-store");
        return Result.ok(service().presign(request));
    }

    @Operation(operationId = "commonFileConfirm", summary = "核验上传版本和图片内容")
    @PostMapping("/upload/confirm")
    public Result<UploadVo> confirm(@RequestBody @Valid FileUploadDto.Confirm request) {
        return Result.ok(service().confirm(request));
    }

    @PublicEndpoint
    @Operation(operationId = "commonFileAccess", summary = "按当前业务权限获取短时图片链接")
    @GetMapping("/files/{id}/access")
    public Result<UploadVo> access(@PathVariable String id, HttpServletResponse response) {
        response.setHeader("Cache-Control", "private, no-store");
        return Result.ok(service().access(id));
    }
}
