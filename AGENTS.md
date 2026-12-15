涉及外部状态、破坏性操作或扩大既有契约时，先说明影响并获确认。

Agent 启动浏览器时一律使用无头模式（Playwright 使用 `headless: true`）。启动 Vite 时为该进程设置 `BROWSER=none`，避免自动打开浏览器窗口。
