# backend/AGENTS.md

- 新建写接口须先明确幂等语义（如 `Idempotency-Key` 与数据库唯一索引，参考 `docs/adr/0010-order-idempotency-key.md`），对应校验或测试在同一次 PR 落地。
- 新建生产包须同时提供零 Javadoc 的 `@NullMarked` `package-info.java`；Controller 统一返回 `ApiResult`，且不在公开契约（Controller、VO、DTO、Service、WS 帧）中暴露 `entity` 或裸 `Map`/`Object`（完整架构规则见 `src/test/java/com/yuzhua/arch/ArchitectureRulesTest.java`）。
