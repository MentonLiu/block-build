# BuildMC · Java 与基岩版地图工作台

输入描述，可附一张参考图。工作台通过本机 Codex CLI 生成 JSON 蓝图，用 Three.js 预览。地图最大 **9102 × 256 × 9102**（X、Y、Z），支持多轮修改、框选和自由浏览。右上角下拉菜单可以直接下载以下三种世界存档。

| 选项 | MCP `format` | 打包方式 |
| --- | --- | --- |
| Java 存档 ZIP | `java` | Java 1.20.4，解压后将包含 `level.dat` 和 `region/` 的 BuildMC 文件夹放入 saves。已有同名世界时先改文件夹名 |
| 基岩版 .mcworld | `mcworld` | Bedrock 1.21.80，压缩包根目录包含 `level.dat`、`levelname.txt`、`db/`，双击导入 |
| 基岩版 ZIP | `bedrock` | 与 .mcworld 相同的目录布局，可解压到独立世界文件夹 |

小建筑仍可通过 Mojang Creator Tools 0.23.0 导出 `.mcstructure`（`structure`，最大 48 × 32 × 48）。未指定格式时，小建筑默认导出结构，大地图默认导出 .mcworld。网页导出固定使用点击时的版本，生成过程中显示区块进度并可取消。完成后本机下载链接保留 30 分钟。

**首次配置世界导出**需要 Python 3.11 和 [存档依赖](city/requirements.txt)。已配置城市样例的电脑可直接复用原环境。也可以将 `BUILDMC_PYTHON` 设为已安装这些包的 Python 可执行文件绝对路径。单体结构导出无需 Python。

```powershell
py -3.11 -m venv out/city-env
out/city-env/Scripts/python.exe -m pip install --only-binary=:all: -r city/requirements.txt
```

## 地图浏览与局部修改

1. 在[工作台](http://127.0.0.1:4317/)新建或导入蓝图。点击尺寸旁的「调整」可向正方向扩展地图，保持原点和建筑坐标。缩小时会检查全部操作的边界。
2. 在「浏览」中按住鼠标拖动转向，WASD 飞行，Q 下降，E 或空格上升，Shift 加速，滚轮调速。Esc 返回之前的观察视角。浏览相机可直接穿过方块。
3. 点击「框选」，在俯视图拖出矩形。左侧的起点、终点均包含在范围内，可直接调整 X、Y、Z。默认选中全部高度，显示层高只控制预览。用「定位选区」放大细节。Esc 可取消正在进行的拖框。
4. 在对话框输入修改要求，按 Ctrl+Enter 提交。每轮只追加修改，版本冲突或操作越界时整轮拒绝。选区默认保留，可继续追问。移除选区后「继续修改」作用于全图。「新建」会独立生成。当前页面保留最近 8 轮请求，上下文包含当前版本的相交操作，超出 800 项时保留前 100 和后 700 项。
5. 也可框选后直接在 Codex 对话中要求修改。当前选区在本机服务内共享，`buildmc_get` 返回 `selection` 和分页的 `selectedOps`。调用 `buildmc_edit` 时传回 `baseRevision`、`selection` 与 `append`，使用地图绝对坐标。蓝图和 MCP 的 `to` **不含终点**。全图换材、删除或替换原操作前请先清除选区。

世界原点为游戏坐标 (0, 48, 0)，出生点取靠近中心的非空列顶部。未建造部分为空气。最大水平范围按 569 × 569 个区块写入，边缘补空气。此范围只表示预生成部分，基岩版范围外可能生成自然地形。Java 版范围外采用空白超平坦生成器。工作台按互不重叠的长方体计算用量和覆盖，导出按区块编码。生成的地图不包含实体、玩家数据或自定义资源包。

[潮汐湾城市全景](http://127.0.0.1:4317/#city) 是独立的 2048 × 2048 基岩版城市样例，提供自由浏览、`.mcworld` 下载和九个观察点，框选编辑在工作台蓝图中使用。城市生成器读取 [市政厅蓝图](city/civic.json) 快照。单体 MCP 编辑后需要更新快照并重新生成城市才能反映到存档。详见 [城市构建说明](city/README.md)。

如果旧版服务仍占用 4317，新版启动器和 MCP 会自动改用 [4318](http://127.0.0.1:4318/)，继续读取同一个项目版本目录。请在新版页面编辑。显式端口配置优先。

## 直接在 Codex 对话中使用

可以直接说“用 BuildMC 根据这张图片建一座双坡顶小屋”，再说“只把屋顶换成深板岩瓦”或“恢复上一个版本并导出”。Codex 根据当前对话设计蓝图，MCP 工具在本机操作结构，不再发起额外模型请求。

[打开预览](http://127.0.0.1:4317/)。首次读取或提交建筑时，MCP 会按需启动本地服务。所有使用该工作区的对话和网页共用当前建筑。网页顶部的版本号会随提交更新。同尺寸的局部修改保留视角和切层。切换示例、导入蓝图和选择历史记录也会发布为新版本。若同时提交发生冲突，先重新读取当前版本。

| 工具 | 用途 |
| --- | --- |
| `buildmc_catalog` | 查看材料、尺寸与坐标规则 |
| `buildmc_get` | 获取蓝图、版本、材料统计和最近 24 条历史。操作可用 `offset`、`limit` 分页 |
| `buildmc_create` | 提交新蓝图，保留之前的版本 |
| `buildmc_edit` | 基于 `baseRevision` 修改名称、尺寸，按原始下标替换或移除操作，批量换材或追加操作 |
| `buildmc_restore` | 将指定历史版本复制为最新版本 |
| `buildmc_export` | 导出当前或指定版本，返回 `file`、可编辑蓝图路径和存档 SHA-256 |

版本保存在 `out/buildmc/revisions`，对话导出物保存在 `out/buildmc/exports` 下的独立目录。两者都不随 Git 提交，清理 out 前请备份。网页导出仍使用浏览器下载。

当前电脑已配置名为 `buildmc` 的 stdio 服务。迁移项目时，在新目录运行以下 PowerShell 命令重新注册。

```powershell
npm ci
npm run build
codex mcp add buildmc -- (Get-Command node.exe).Source (Resolve-Path dist/src/mcp.js).Path
codex mcp get buildmc
node dist/src/call.js buildmc_get '{"limit":0}'
```

最后一行通过本地 MCP 客户端读取摘要。可用 `node dist/src/call.js buildmc_export '{"format":"java"}'` 导出 Java 存档。未加载新工具的旧会话也可以通过该客户端操作。手动更改端口时，工作台的 `PORT` 和 MCP 进程的 `BUILDMC_PORT` 应相同。

## 单独启动网页

Windows 上双击 [启动工作台.cmd](启动工作台.cmd)，或在项目目录使用 Node.js 22.12+ 或 24 运行以下命令。

```powershell
npm ci
npm start
```

在浏览器打开 [本地工作台](http://127.0.0.1:4317/)，保持终端运行。按 Ctrl+C 停止。服务只监听 127.0.0.1，可以通过环境变量 `PORT` 改端口。预览需要 WebGL 2。原版 PNG 从 `resource_packs/vanilla/textures/blocks` 读取，资源不打包。找不到的材质会标紫并提示。

- 选择林间木屋、海岸灯塔或朱红重檐亭，立即预览和导出。示例为内置蓝图。
- 修改描述，按需选择、粘贴或拖入 PNG、JPEG、WebP 参考图，最大 5 MB。点击“生成结构”或按 Ctrl+Enter 会将本次描述和所选图片交给 Codex，修改时附带上述地图和对话上下文，使用订阅额度。最近 12 次成功生成的蓝图和描述保存在当前浏览器的本地存储中，历史不保存图片。
- 左键旋转，右键平移，滚轮缩放。可切换俯视、正视，降低显示层高查看内部，打开材料清单查看总用量。导出始终包含所有层。
- 点击“导出结构”下载经独立 NBT 逐格校验的 `.mcstructure`。右侧下拉菜单可保存蓝图 JSON，后续用“导入蓝图”重新打开。[Windows 导入检查表](docs/windows-import.md) 记录了游戏端的验证步骤。游戏实际加载及网易版兼容性尚未验证。

## 网页生成按钮与蓝图

需要支持 `exec --output-schema --image --ignore-user-config` 的 Codex CLI。用 `codex login status` 检查 ChatGPT 登录状态。本机 CLI 版本为 0.177.4。Windows 启动时可自动查找桌面版，也可以设置 `BUILDMC_CODEX` 指向可执行文件。工作台不配置其他模型服务。查看示例、导入、预览与导出均可离线完成。

生成时使用独立临时目录、只读沙盒、临时会话，关闭 shell 工具、应用和搜索。描述从标准输入传入，图片作为本次附件。使用本地输出约束和二次校验，模型输出只按数据解析。单次生成超时为 5 分钟。取消会终止本地 CLI 进程，已提交的请求可能仍会消耗额度。

[蓝图编译器](src/blueprint.ts) 接受 `name`、`size`、`ops`。坐标顺序为 X、Y、Z，Y 向上，+Z 为正面。起点包含、终点不包含。后写覆盖前写，单体结构的未写区域保留原地形，`carve` 显式清空。示例如下。

```json
{
  "name": "小石亭",
  "size": [7, 7, 7],
  "ops": [
    {"op":"fill","block":"stone_bricks","from":[0,0,0],"to":[7,1,7]},
    {"op":"walls","block":"oak_planks","from":[1,1,1],"to":[6,4,6]},
    {"op":"carve","block":"air","from":[3,1,5],"to":[4,4,6]},
    {"op":"hip","block":"deepslate_tiles","from":[0,4,0],"to":[7,7,7]}
  ]
}
```

另支持 `shell` 六面外壳、`gableX` 和 `gableZ` 双坡顶、`cylinder` 实心椭圆柱和 `ring` 环墙。地图蓝图最多 12000 项操作，网页每次生成最多 800 项。编译时限制过度碎片化与重叠，最多保留 25 万个区域，空间索引最多 200 万个引用。[材料目录](src/catalog.ts) 限定 58 种方块，原木竖直。预览近似显示玻璃、树叶、光照与阴影，动画纹理取首帧。尚未实现门、楼梯、实体、容器或自动通行检查。

## 验证

`npm test` 运行编译器、版本存储、模拟 Codex、HTTP、MCT 和 NBT 回归测试。配置 Python 后还会用 Amulet 独立打开三种存档，检查跨区域、跨高度和不满整区块的边界。`npm run test:ui` 使用本机 Edge 和原版资源包，启动独立临时服务，模拟网页模型返回，通过真实 stdio MCP 客户端检查创建、编辑、版本冲突、网页自动更新、恢复、地图扩展、飞行、框选多轮修改和导出。两组测试均不提交真实生成请求。

## M0 导出回归

保留原有的 [M0 计划](plan.md)、夹具与独立读回流程。

```powershell
npm run m0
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

M0 夹具验证无需预览、原版资源包或网络服务。
