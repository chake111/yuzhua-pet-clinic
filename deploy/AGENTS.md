# deploy/AGENTS.md

- `deploy/demo/index.html` 第二屏截图保持延后替换（`data-shot` 键 → 脚本内固定路径映射），不改为直接写 `src`，避免弱网下 Chromium 扩大 `loading="lazy"` 触发距离而提前抢跑图片带宽；截图地址不得从 DOM 文本拼出。
- `/demo` 预热队列须维持两阶段调度：第一阶段仅拉取阻塞型 `.js`/`.css` 并显式传入 `mode: 'cors', credentials: 'same-origin'` 以匹配 `<script type="module" crossorigin>` 缓存键；第二阶段再加载图片（背景见 `docs/adr/0012-frontend-cold-start-and-asset-delivery.md`）。

- `main` 推送构建两个镜像并记录 digest。生产发布从 `main` 手动触发，由 `production` 审批。部署按 digest 对账，冒烟失败时恢复健康快照。操作步骤见 `docs/部署步骤.md` 第 7.2 节。
