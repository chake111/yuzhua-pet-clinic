package com.yuzhua.controller.admin;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.common.OptionalResult;
import com.yuzhua.service.ConsultReferralService;
import com.yuzhua.vo.ReferralSummaryVo;
import com.yuzhua.common.PageResult;
import com.yuzhua.common.Result;
import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.dto.ConsultCloseForm;
import com.yuzhua.dto.ConsultModerateForm;
import com.yuzhua.dto.AdminConsultQuery;
import com.yuzhua.dto.ClientConsultQuery;
import com.yuzhua.dto.ConsultMessageQuery;
import com.yuzhua.dto.MessageHiddenForm;
import com.yuzhua.security.RequireRole;
import com.yuzhua.service.ConsultService;
import com.yuzhua.vo.ConsultMessageVo;
import com.yuzhua.vo.ConsultSessionVo;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "管理后台-图文问诊")
@RestController
@RequestMapping(value = "/admin/consult", produces = MediaType.APPLICATION_JSON_VALUE)
@RequiredArgsConstructor
@RequireRole(AdminRole.DOCTOR)
public class AdminConsultController {

    private final ConsultService consultService;
    private final ConsultReferralService referrals;

    @Operation(operationId = "adminConsultReferralSummary", summary = "在接诊期间查看宠主授权的问诊小结")
    @GetMapping("/referral/{appointmentId}/summary")
    @RequireRole(AdminRole.DOCTOR)
    public OptionalResult<ReferralSummaryVo> summary(@PathVariable Long appointmentId) {
        return OptionalResult.of(referrals.summary(appointmentId));
    }

    @Operation(operationId = "adminConsultSessions", summary = "我接诊的会话列表（医生）")
    @GetMapping("/sessions")
    @RequireRole(AdminRole.DOCTOR)
    public Result<PageResult<ConsultSessionVo>> sessions(ClientConsultQuery query) {
        return Result.ok(consultService.pageMine(query));
    }

    @Operation(operationId = "adminConsultDetail", summary = "问诊会话详情（医生）")
    @GetMapping("/sessions/{id}")
    @RequireRole(AdminRole.DOCTOR)
    public Result<ConsultSessionVo> detail(@PathVariable Long id) {
        return Result.ok(consultService.detailMine(id));
    }

    @Operation(operationId = "adminConsultPage", summary = "全部会话分页（管理员只读 + 处置视图）")
    @GetMapping("/page")
    @RequireRole(value = AdminRole.ADMIN, allowClinicAdmin = false)
    public Result<PageResult<ConsultSessionVo>> page(AdminConsultQuery query) {
        return Result.ok(consultService.pageForAdmin(query));
    }

    @Operation(operationId = "adminConsultAccept", summary = "接诊：待接诊会话转为进行中")
    @PostMapping("/{id}/accept")
    @RequireRole(AdminRole.DOCTOR)
    public EmptyResult accept(@PathVariable Long id) {
        consultService.accept(id);
        return EmptyResult.ok("已接诊");
    }

    @Operation(operationId = "adminConsultClose", summary = "结束问诊，可附一段问诊小结（线上只建议、确诊要面诊）")
    @PostMapping("/{id}/close")
    @RequireRole(AdminRole.DOCTOR)
    public EmptyResult close(@PathVariable Long id,
                             @RequestBody(required = false) @Valid @Nullable ConsultCloseForm form) {
        consultService.close(id, form == null ? null : form.summary());
        return EmptyResult.ok("已结束");
    }

    @Operation(operationId = "adminConsultMessages", summary = "会话历史消息，新→旧分页（医生走参与方校验；管理员只读）")
    @GetMapping("/{id}/messages")
    @RequireRole(value = {AdminRole.DOCTOR, AdminRole.ADMIN}, allowClinicAdmin = false)
    public Result<PageResult<ConsultMessageVo>> messages(@PathVariable Long id, @Valid ConsultMessageQuery query) {
        return Result.ok(consultService.historyForViewer(id, query));
    }

    // 原因: 前端已读主走 WS READ 帧，保留受 @RequireRole(DOCTOR) 与会话归属校验保护的幂等 REST 入口供并发竞态回归脚本驱动
    @Operation(operationId = "adminConsultUnread", summary = "有未读的会话数（医生）")
    @GetMapping("/unread")
    @RequireRole(AdminRole.DOCTOR)
    public Result<Long> unread() {
        return Result.ok(consultService.unreadTotal());
    }

    @Operation(operationId = "adminConsultHideMessage", summary = "屏蔽 / 恢复一条消息（仅管理员；被屏蔽内容对参与方不可见，审计视图仍可见）")
    @PatchMapping("/message/{msgId}/hidden")
    @RequireRole(value = AdminRole.ADMIN, allowClinicAdmin = false)
    public EmptyResult hideMessage(@PathVariable Long msgId, @Valid @RequestBody MessageHiddenForm body) {
        int hidden = body.hidden();
        consultService.changeMessageHidden(msgId, hidden, body.reason());
        return EmptyResult.ok(hidden == 1 ? "已屏蔽" : "已恢复");
    }

    @Operation(operationId = "adminConsultModerate", summary = "处置会话：1 无效关闭 2 违规屏蔽，0 撤销（仅管理员；非 0 会连带关闭会话）")
    @PatchMapping("/{id}/moderate")
    @RequireRole(value = AdminRole.ADMIN, allowClinicAdmin = false)
    public EmptyResult moderate(@PathVariable Long id, @Valid @RequestBody ConsultModerateForm body) {
        ConsultModerationStatus moderateStatus = body.moderateStatus();
        consultService.moderate(id, moderateStatus, body.reason());
        return EmptyResult.ok(moderateStatus == ConsultModerationStatus.NORMAL ? "已撤销处置" : "已处置");
    }
}
