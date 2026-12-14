# Block Build 建筑工作流

用户要求生成或修改建筑时，使用已配置的 `block-build` MCP（兼容旧名 `buildmc`），工具名仍为 `buildmc_*`。根据对话描述和参考图直接设计蓝图，无需再次调用模型。

- 先用 `buildmc_get` 读取当前建筑和版本。用 `buildmc_catalog` 查询可用材料和坐标约定。
- 新建用 `buildmc_create`。局部修改用 `buildmc_edit`，框选时传回 `selection` 并且只在其中追加 `append` 操作，传入刚读取的 `baseRevision`，保留无关部位。版本冲突时重新读取并核对修改范围。
- 工作台自动显示提交后的建筑。向用户提供返回的预览链接。用户要求导出时用 `buildmc_export`，给出实际返回的文件链接。支持 `java`、`mcworld`、`bedrock` 和 `structure`。
- 若当前会话尚未加载工具，可在本项目运行 `node dist/src/call.js buildmc_get`。省略工具名可列出完整接口，传参用 `node dist/src/call.js 工具名 -` 从标准输入读取 JSON。同一客户端会通过 stdio 调用本项目 MCP。缺少 dist 时先运行 `npm run build`。

## Git 工作流

- 从 main 建立 dev。功能、修复分别从 dev 建立 feat/*、fix/*，按里程碑提交，经测试后合回 dev，递增 0.1.0-devN 测试标签。
- 文档分支 doc/* 从 main 建立，仅修改文档和非代码素材，合回 main。禁止直接向 main 提交或推送代码。
- 未获用户明确授权不得将 dev 合入 main，不得升主次版本号或创建预览、正式发布标签。
- 提交说明采用 chore:、docs:、feat:、fix:、merge: 加中文摘要。新增注释用中文。
