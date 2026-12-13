-- 可选的预置资料更新。仅匹配原始值，保留所有预约及其地址快照。
START TRANSACTION;

UPDATE clinic
SET address = SUBSTRING(address, CHAR_LENGTH('示例地址 · ') + 1), phone = ''
WHERE workspace_id = 1 AND status = 1 AND CAST(phone AS BINARY) = '演示专用'
  AND (id, name, area, CAST(address AS BINARY), latitude, longitude) IN (
    (1, '旗舰总院', '中心区', '示例地址 · 中心路 1 号', 31.2304, 121.4737),
    (2, '城东分院', '城东区', '示例地址 · 城东区康宁路 18 号', 31.238, 121.636),
    (3, '城南分院', '城南区', '示例地址 · 城南区海棠路 28 号', 31.076, 121.45)
  );

UPDATE notice
SET title = '下半年会员体检套餐', summary = '会员体检预约安排及到院须知',
    content = '会员体检需提前预约。请在预约前核对体检项目和接诊院区，到院时携带宠物既往体检报告。'
WHERE workspace_id = 1 AND clinic_id = 1 AND id = 6 AND deleted = 0 AND status = 0
  AND type = 1 AND top_flag = 0 AND cover IS NULL AND view_count = 0
  AND publish_time IS NULL AND publish_by IS NULL
  AND CAST(title AS BINARY) = '草稿：下半年会员体检套餐（未发布）'
  AND CAST(summary AS BINARY) = '仅管理员可见的草稿状态示例'
  AND CAST(content AS BINARY) = '本条用于演示 status=0 草稿状态，不会出现在用户端列表中。';

UPDATE sys_user SET remark = '账号已停用'
WHERE workspace_id = 1 AND id = 6 AND CAST(username AS BINARY) = 'zhouba'
  AND nickname = '周八' AND status = 0 AND deleted = 0
  AND CAST(remark AS BINARY) = '已禁用账号示例';

COMMIT;
