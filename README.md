# bulidmc · 基岩版结构导出验证

目前只实现 [计划](plan.md) 的 M0 导出与读回。首选 IBlockVolume JSON，保留固定 JS 作为回归对照。实机验收进度见 [Windows 导入检查表](docs/windows-import.md)。

## 本地运行

使用 Node.js 22.12+ 或 24 和 npm，在项目根目录执行以下命令。

```powershell
npm ci
npm run m0
npm test
```

`npm run m0` 会编译 TypeScript，调用项目内锁定的 `@minecraft/creator-tools@0.23.0`，依次生成三组文件。任一校验失败时命令以非零状态退出。测试在独立临时目录中执行，不会覆盖 `out`。

| 目录 | X × Y × Z | 实心 | 显式空气 | 留空 |
| --- | --- | ---: | ---: | ---: |
| `out/pavilion` | 9 × 7 × 9 | 281 | 104 | 182 |
| `out/direction` | 5 × 3 × 4 | 12 | 1 | 47 |
| `out/direction-90` | 4 × 3 × 5 | 12 | 1 | 47 |

每组均保留 `volume.json`、`fixed.js`、JSON 路径的 `output.mcstructure`、JS 路径的 `fixed.mcstructure` 和含 SHA-256、调色板及计数的 `report.json`。导入时首选 `output.mcstructure`。生成目录、原版资源包和本地 MCT 压缩包均不进入 Git。

## 夹具与核验

- [石亭](fixtures/pavilion.json) 为本地新设计，沿用计划的尺寸与三项计数。三层石瓦顶下悬挂海晶灯，南北两侧开口。
- [方向件](fixtures/direction.json) 用金块标原点，红、黄绿、蓝标记 +X、+Y、+Z。俯视顺时针 90° 对照件使用 `(x,y,z) → (深度-1-z,y,x)`，同步旋转原木、南瓜和带釉陶瓦的状态。旋转逻辑只适配本夹具。
- 夹具直接采用 MCT 的 IBlockVolume。数组依次为 Y 层、Z 行，行内字符沿 X 增长。`.` 映射为 `minecraft:air`，`_` 不注册到调色板，固定 JS 遇到它会跳过写入。其他未声明字符触发错误。
- [读回器](src/export-mct/readback.ts) 用独立的 prismarine-nbt 解析小端 NBT。按 `(x × 高度 + y) × 深度 + z` 找到原生索引，逐格核对方块、状态值及类型、空气和 -1 留空，同时检查第二层、实体、方块数据和文件长度。
- MCT 0.23.0 的 JSON 路径保留夹具指定的世界原点 `[0,0,0]`，JS 路径默认写入 `[10,10,10]`。回归测试分别断言这两个值，并比较其余 NBT 字段。原始文件哈希不同是预期结果。

M0 无需预览、原版资源包或网络服务。仅运行内置夹具，尚无自定义蓝图、模型或 Web 界面。
