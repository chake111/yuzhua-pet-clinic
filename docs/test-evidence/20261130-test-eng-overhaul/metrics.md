# Test Observability Report (all)

- Generated At: `2026-11-30T08:48:36.860Z`
- Slow Thresholds: unit `2000ms`, it `15000ms`

## Test Suites

| Suite | Lang | Kind | Tests | Passed | Failed | Skipped | Duration (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| java-unit | java | unit | 1209 | 1209 | 0 | 0 | 27835 |
| java-it | java | it | 26 | 26 | 0 | 0 | 89249 |
| ts-unit | ts | unit | 151 | 151 | 0 | 0 | 54199 |

## Slow Tests Top 10

| # | Lang | Kind | Test | Duration (ms) | Threshold (ms) | Status |
| ---: | --- | --- | --- | ---: | ---: | --- |
| 1 | ts | unit | test#routeProgress.ts 与 loadingPhase.ts 同时受首屏禁导与工具层反向依赖约束 | 13745 | 2000 | SLOW |
| 2 | ts | unit | test#Home.vue（首屏 ∩ client 视图）同时受首屏禁导、底层 http 与跨端隔离约束 | 10907 | 2000 | SLOW |
| 3 | ts | unit | test#messageBox.ts 允许具名导入 ElMessageBox，但仍拦截全量导入与上层依赖 | 9360 | 2000 | SLOW |
| 4 | ts | unit | test#ConsultPanel.vue（通用组件）允许 @/api/common，拦截 @/api/user、@/api/admin 与相对路径回绕 | 6713 | 2000 | SLOW |
| 5 | ts | unit | test#api-schema.mjs --write 生成 LF 文件且 --check 一致通过、漂移失败 | 6286 | 2000 | SLOW |
| 6 | java | it | com.yuzhua.it.ObservabilityIT#prometheusExposesHttpServerRequestsWithApplicationTag | 5317 | 15000 | OK |
| 7 | java | unit | com.yuzhua.arch.CommentGuardrailsTest#checkstyleRegexesShouldMatchPositiveAndIgnoreNegativeCases | 3222 | 2000 | SLOW |
| 8 | java | it | com.yuzhua.it.BookingRaceIT#exactlyTwentyOfHundredConcurrentBookingsSucceed | 3146 | 15000 | OK |
| 9 | java | it | com.yuzhua.it.ExpireAndRaceIT#payRejectsExpiredOrderAndLeavesItPending | 3131 | 15000 | OK |
| 10 | java | it | com.yuzhua.it.BookingFlowIT#bookingPayAndCancelFlow | 2814 | 15000 | OK |

## Tier-1 Zero Coverage

None.

## Tier-1 & Tier-2 Module Metrics

| Module | Tier | Line Cov | Mutation | Baseline | Delta | Survived Lines |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| backend/src/main/java/com/yuzhua/common/ApiResult.java | T1 | — | — | 100.00% | — | — |
| backend/src/main/java/com/yuzhua/common/BatchLookup.java | T1 | 93.75% | 83.33% | 83.33% | 0.00% | 40 |
| backend/src/main/java/com/yuzhua/common/BizException.java | T1 | 100.00% | — | 100.00% | — | — |
| backend/src/main/java/com/yuzhua/common/EmptyResult.java | T1 | 100.00% | — | 100.00% | — | — |
| backend/src/main/java/com/yuzhua/common/GlobalExceptionHandler.java | T1 | 100.00% | 100.00% | 100.00% | 0.00% | — |
| backend/src/main/java/com/yuzhua/common/OptionalResult.java | T1 | 100.00% | — | 100.00% | — | — |
| backend/src/main/java/com/yuzhua/common/PageResult.java | T1 | 75.00% | — | 100.00% | — | — |
| backend/src/main/java/com/yuzhua/common/Result.java | T1 | 100.00% | — | 100.00% | — | — |
| backend/src/main/java/com/yuzhua/common/TraceIdFilter.java | T1 | 100.00% | 100.00% | 100.00% | 0.00% | — |
| backend/src/main/java/com/yuzhua/config/SlowSqlInterceptor.java | T1 | 100.00% | 83.33% | 83.33% | 0.00% | 78 |
| backend/src/main/java/com/yuzhua/controller/admin/AdminAppointmentController.java | T2 | 0.00% | 0.00% | — | — | 50, 58, 66 |
| backend/src/main/java/com/yuzhua/controller/admin/AdminAuthController.java | T2 | 25.00% | 0.00% | — | — | 49 |
| backend/src/main/java/com/yuzhua/controller/admin/AdminConsultController.java | T2 | 13.33% | 0.00% | — | — | 63, 72, 105, 106, 115, 116 |
| backend/src/main/java/com/yuzhua/controller/admin/AdminPetController.java | T2 | 0.00% | 0.00% | — | — | 42, 49 |
| backend/src/main/java/com/yuzhua/controller/admin/AdminRecordController.java | T2 | 0.00% | — | — | — | — |
| backend/src/main/java/com/yuzhua/controller/admin/AdminReviewController.java | T2 | 0.00% | 0.00% | — | — | 48, 56, 57 |
| backend/src/main/java/com/yuzhua/controller/admin/AdminUserController.java | T2 | 0.00% | 0.00% | — | — | 47 |
| backend/src/main/java/com/yuzhua/controller/admin/DepartmentController.java | T2 | 0.00% | 0.00% | — | — | 63, 70, 77 |
| backend/src/main/java/com/yuzhua/controller/admin/DoctorController.java | T2 | 0.00% | 0.00% | — | — | 59, 66, 73, 81 |
| backend/src/main/java/com/yuzhua/controller/admin/NoticeController.java | T2 | 0.00% | 0.00% | — | — | 62, 69, 76 |
| backend/src/main/java/com/yuzhua/controller/admin/ScheduleController.java | T2 | 15.38% | 0.00% | — | — | 54, 74, 81, 88, 95 |
| backend/src/main/java/com/yuzhua/controller/admin/StatsController.java | T2 | 100.00% | — | — | — | — |
| backend/src/main/java/com/yuzhua/controller/client/AppointmentController.java | T2 | 57.14% | 0.00% | — | — | 56 |
| backend/src/main/java/com/yuzhua/controller/client/AuthController.java | T2 | 14.28% | 0.00% | — | — | 54, 61 |
| backend/src/main/java/com/yuzhua/controller/client/CatalogController.java | T2 | 36.36% | — | — | — | — |
| backend/src/main/java/com/yuzhua/controller/client/ConsultController.java | T2 | 0.00% | 0.00% | — | — | 58 |
| backend/src/main/java/com/yuzhua/controller/client/PetController.java | T2 | 0.00% | 0.00% | — | — | 46, 53 |
| backend/src/main/java/com/yuzhua/controller/client/RecordController.java | T2 | 0.00% | — | — | — | — |
| backend/src/main/java/com/yuzhua/controller/client/ReviewController.java | T2 | 0.00% | — | — | — | — |
| backend/src/main/java/com/yuzhua/controller/common/UploadController.java | T2 | 0.00% | — | — | — | — |
| backend/src/main/java/com/yuzhua/security/AccountGuard.java | T1 | 93.75% | 83.33% | 83.33% | 0.00% | 43, 44, 49, 50 |
| backend/src/main/java/com/yuzhua/security/AuthInterceptor.java | T1 | 91.37% | 71.15% | 71.15% | 0.00% | 55, 59, 64, 68, 69, 70, 79, 80, 81, 96, 99, 137, 138, 139 |
| backend/src/main/java/com/yuzhua/security/Jackson3JwtDeserializer.java | T1 | 100.00% | 100.00% | 100.00% | 0.00% | — |
| backend/src/main/java/com/yuzhua/security/Jackson3JwtSerializer.java | T1 | 100.00% | 100.00% | 100.00% | 0.00% | — |
| backend/src/main/java/com/yuzhua/security/JwtUtils.java | T1 | 100.00% | 97.14% | 97.14% | 0.00% | 106 |
| backend/src/main/java/com/yuzhua/security/LoginUser.java | T1 | 88.88% | 78.57% | 78.57% | 0.00% | 34, 52, 53 |
| backend/src/main/java/com/yuzhua/security/PublicEndpoint.java | T1 | — | — | 100.00% | — | — |
| backend/src/main/java/com/yuzhua/security/RequireRole.java | T1 | — | — | 100.00% | — | — |
| backend/src/main/java/com/yuzhua/security/UserContext.java | T1 | 89.47% | 75.00% | 75.00% | 0.00% | 39, 48 |
| backend/src/main/java/com/yuzhua/security/WsHandshakeInterceptor.java | T1 | 100.00% | 95.23% | 95.23% | 0.00% | 79 |
| backend/src/main/java/com/yuzhua/service/AdminUserService.java | T1 | 100.00% | 90.00% | 90.00% | 0.00% | 119, 122 |
| backend/src/main/java/com/yuzhua/service/AppointmentService.java | T2 | 90.83% | 53.52% | — | — | 96, 98, 106, 110, 123, 125, 138, 139, 141, 146, 169, 201, 202, 203, 207, 210, 211, 212, 213, 214, 215, 216, 219, 227, 230, 233, 238, 247, 248, 249, 270, 273, 276, 281, 357, 363, 364, 367, 368, 369, 370, 442, 453, 454, 455, 456, 458, 459, 463, 487, 491, 502, 503, 513, 515, 517, 522, 559, 572, 573, 576, 580, 593, 622, 623, 630, 631, 700 |
| backend/src/main/java/com/yuzhua/service/ConsultService.java | T2 | 84.27% | 44.80% | — | — | 72, 76, 80, 91, 92, 93, 95, 97, 98, 148, 154, 158, 161, 171, 193, 206, 210, 212, 216, 225, 226, 233, 243, 254, 267, 281, 282, 307, 323, 326, 329, 332, 337, 341, 342, 343, 344, 345, 357, 374, 377, 378, 379, 393, 398, 404, 412, 417, 418, 419, 424, 425, 426, 427, 429, 438, 459, 462, 472, 475, 490, 492, 499, 512, 513, 514, 515, 516, 517, 518, 547, 548, 549, 552, 583, 587 |
| backend/src/main/java/com/yuzhua/service/DepartmentService.java | T2 | 66.27% | 24.44% | — | — | 44, 52, 53, 66, 68, 69, 71, 75, 76, 77, 78, 92, 93, 94, 95, 98, 99, 105, 106, 107, 108, 109, 110, 121, 126, 129, 130, 131, 147, 154 |
| backend/src/main/java/com/yuzhua/service/DoctorReviewService.java | T2 | 93.16% | 46.03% | — | — | 63, 66, 69, 88, 89, 90, 91, 92, 95, 96, 98, 109, 112, 147, 164, 165, 166, 175, 176, 182, 190, 191, 192, 212, 213, 220, 225 |
| backend/src/main/java/com/yuzhua/service/DoctorScheduleService.java | T2 | 97.63% | 79.23% | — | — | 72, 79, 80, 81, 82, 117, 206, 250, 261, 301, 355, 382, 387, 426, 429, 436, 442, 443, 456, 457, 458, 459, 461, 462, 468 |
| backend/src/main/java/com/yuzhua/service/DoctorService.java | T2 | 59.63% | 18.82% | — | — | 61, 62, 63, 67, 70, 87, 107, 108, 119, 124, 136, 137, 138, 139, 140, 143, 144, 145, 146, 147, 149, 150, 151, 152, 153, 154, 155, 158, 170, 171, 172, 174, 175, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 224, 225, 226, 227, 228, 229, 243, 251, 257, 258, 265, 268, 274, 298, 299 |
| backend/src/main/java/com/yuzhua/service/FileStorageService.java | T1 | 94.00% | 94.11% | 94.11% | 0.00% | 54, 98 |
| backend/src/main/java/com/yuzhua/service/MedicalRecordService.java | T2 | 53.96% | 33.33% | — | — | 60, 61, 64, 72, 73, 75, 76, 77, 78, 79, 80, 95, 100, 117, 119, 121, 122, 139, 142, 143, 144, 151, 154, 163, 169, 176, 177, 182, 218, 225, 228, 234 |
| backend/src/main/java/com/yuzhua/service/NoticeService.java | T2 | 59.48% | 48.48% | — | — | 40, 49, 55, 56, 57, 63, 64, 65, 66, 80, 92, 93, 96, 97, 119, 121, 125, 126, 141, 145, 146, 147, 161, 162, 163, 171, 177, 180, 186, 187 |
| backend/src/main/java/com/yuzhua/service/PetService.java | T2 | 60.76% | 25.37% | — | — | 39, 51, 54, 55, 56, 57, 60, 61, 62, 63, 64, 65, 66, 67, 68, 91, 98, 108, 110, 115, 133, 136, 140, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 169, 176, 179, 182, 189, 194, 201 |
| backend/src/main/java/com/yuzhua/service/StatsService.java | T1 | 100.00% | 81.25% | 81.25% | 0.00% | 51, 70, 75 |
| backend/src/main/java/com/yuzhua/service/SysUserService.java | T2 | 46.72% | 31.57% | — | — | 49, 50, 51, 52, 53, 62, 74, 75, 82, 90, 122, 132, 136, 146, 158, 159, 160, 161, 162, 163, 164, 202 |
| backend/src/main/java/com/yuzhua/task/AppointmentSweepTask.java | T1 | 100.00% | 91.66% | 91.66% | 0.00% | 59 |
| backend/src/main/java/com/yuzhua/task/SchedulerLease.java | T1 | 100.00% | 80.00% | 80.00% | 0.00% | 42, 57 |
| backend/src/main/java/com/yuzhua/websocket/ConsultDeliveryGuard.java | T1 | 100.00% | 100.00% | 100.00% | 0.00% | — |
| backend/src/main/java/com/yuzhua/websocket/ConsultPush.java | T1 | 96.87% | 88.46% | 88.46% | 0.00% | 79, 128, 140 |
| backend/src/main/java/com/yuzhua/websocket/ConsultSocketRegistry.java | T1 | 100.00% | 78.57% | 78.57% | 0.00% | 43, 79 |
| backend/src/main/java/com/yuzhua/websocket/ConsultWebSocketHandler.java | T1 | 96.66% | 82.24% | 82.24% | 0.00% | 132, 134, 154, 199, 203, 207, 219, 236, 242, 249, 257, 261, 262, 284, 289, 295, 306, 321, 338 |
| frontend/src/api/http.ts | T1 | 100.00% | 88.66% | 88.66% | 0.00% | 47, 50, 59, 95, 96, 106, 109, 146, 153, 162, 180, 216, 229, 242, 262 |
| frontend/src/api/httpError.ts | T1 | 100.00% | 96.55% | 96.55% | 0.00% | 24 |
| frontend/src/stores/admin.ts | T2 | — | — | — | — | — |
| frontend/src/stores/client.ts | T2 | — | — | — | — | — |
| frontend/src/stores/session.ts | T2 | — | — | — | — | — |
| frontend/src/utils/allergy.ts | T1 | 100.00% | 97.87% | 97.87% | 0.00% | 6 |
| frontend/src/utils/consultPanelState.ts | T2 | 93.69% | — | — | — | — |
| frontend/src/utils/consultSocket.ts | T2 | 87.71% | — | — | — | — |
| frontend/src/utils/demoPreset.ts | T1 | 95.65% | 79.16% | 79.16% | 0.00% | 22, 29, 37, 41 |
| frontend/src/utils/deptIcons.ts | T2 | — | — | — | — | — |
| frontend/src/utils/dict.ts | T2 | — | — | — | — | — |
| frontend/src/utils/format.ts | T2 | 50.00% | — | — | — | — |
| frontend/src/utils/idempotencyKey.ts | T1 | 100.00% | 71.42% | 71.42% | 0.00% | 11, 13 |
| frontend/src/utils/imageGalleryState.ts | T2 | 100.00% | — | — | — | — |
| frontend/src/utils/imageViewer.ts | T2 | 97.01% | — | — | — | — |
| frontend/src/utils/listScroll.ts | T2 | — | — | — | — | — |
| frontend/src/utils/loadingPhase.ts | T1 | 100.00% | 94.73% | 94.73% | 0.00% | 33, 51 |
| frontend/src/utils/medicalRecord.ts | T2 | — | — | — | — | — |
| frontend/src/utils/messageBox.ts | T2 | — | — | — | — | — |
| frontend/src/utils/noticeDraftRules.ts | T1 | 100.00% | 85.71% | 85.71% | 0.00% | 17, 19, 30 |
| frontend/src/utils/paymentDeadline.ts | T1 | 100.00% | 76.11% | 76.11% | 0.00% | 8, 9, 19, 24, 28, 29, 34, 39, 40, 41 |
| frontend/src/utils/routeProgress.ts | T1 | 100.00% | 100.00% | 100.00% | 0.00% | — |
| frontend/src/utils/schedule.ts | T2 | — | — | — | — | — |
| frontend/src/utils/scheduleFormRules.ts | T1 | 100.00% | 75.77% | 75.77% | 0.00% | 32, 44, 48, 53, 54, 60, 61, 65, 71, 79, 80, 82, 98, 102, 107, 146, 147, 148, 149, 150, 151, 166, 167, 170, 173, 175 |
| frontend/src/utils/tableDensity.ts | T1 | 100.00% | 97.75% | 97.75% | 0.00% | 30, 38 |
| frontend/src/utils/toast.ts | T2 | 91.56% | — | — | — | — |
| frontend/src/utils/token.ts | T2 | 92.59% | — | — | — | — |
