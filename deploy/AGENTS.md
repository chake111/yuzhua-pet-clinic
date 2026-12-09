# deploy/AGENTS.md

- `deploy/demo/index.html` 第二屏截图保持 `data-src` 延后替换，不改为直接写 `src`，避免弱网下 Chromium 扩大 `loading="lazy"` 触发距离而提前抢跑图片带宽。
- `/demo` 预热队列须维持两阶段调度：第一阶段仅拉取阻塞型 `.js`/`.css` 并显式传入 `mode: 'cors', credentials: 'same-origin'` 以匹配 `<script type="module" crossorigin>` 缓存键；第二阶段再加载图片（背景见 `docs/adr/0012-frontend-cold-start-and-asset-delivery.md`）。
