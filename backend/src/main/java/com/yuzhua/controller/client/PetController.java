package com.yuzhua.controller.client;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.common.Result;
import com.yuzhua.dto.PetForm;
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
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@Tag(name = "用户端-宠物档案")
@RestController
@RequestMapping(value = "/client/pet", produces = MediaType.APPLICATION_JSON_VALUE)
@RequiredArgsConstructor
public class PetController {

    private final PetService petService;

    @Operation(operationId = "clientPetList", summary = "我的宠物列表")
    @GetMapping
    public Result<List<PetVo>> list() {
        return Result.ok(petService.listMine());
    }

    @Operation(operationId = "clientPetCreate", summary = "新增宠物")
    @PostMapping
    public Result<PetVo> create(@Valid @RequestBody PetForm req) {
        return Result.ok("已保存", petService.create(req));
    }

    @Operation(operationId = "clientPetUpdate", summary = "修改宠物")
    @PutMapping("/{id}")
    public EmptyResult update(@PathVariable Long id, @Valid @RequestBody PetForm req) {
        petService.update(id, req);
        return EmptyResult.ok("已保存");
    }

    @Operation(operationId = "clientPetRemove", summary = "删除宠物")
    @DeleteMapping("/{id}")
    public EmptyResult remove(@PathVariable Long id) {
        petService.remove(id);
        return EmptyResult.ok("已删除");
    }
}
