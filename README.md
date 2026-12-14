# Block Build

在浏览器或 Windows 桌面搭建 Minecraft 地图。可以从模板、参考图或描述开始，也可以打开已有蓝图，圈出一片区域继续修改。

**[当前开发版代码](https://github.com/MentonLiu/block-build/tree/dev) · [Windows 桌面构建](https://github.com/MentonLiu/block-build/actions/workflows/desktop.yml) · [提交记录](https://github.com/MentonLiu/block-build/commits/dev/)**

![Block Build 开始页](docs/home.png)

## 开始使用

### Windows x64

在 [Windows desktop](https://github.com/MentonLiu/block-build/actions/workflows/desktop.yml) 中打开成功的运行记录，登录 GitHub 后可在 Artifacts 下载 `Block-Build-Setup-x64`。解压后运行安装程序。测试构建未签名，安装包旁的 SHA-256 文件可用于核对下载结果。桌面版内置 Electron、Node.js、预览材质、结构及世界导出器。

使用「文件 → 在浏览器打开」可以在电脑上的浏览器使用桌面工作台，地址为 [127.0.0.1:4387](http://127.0.0.1:4387/)。桌面程序启动的服务在退出时一并关闭。通过「文件 → 打开项目目录」访问自动保存的工程数据。卸载前请单独备份项目文件。

### 从源码启动浏览器版

使用 Node.js 24 或 22.12+，在项目目录运行下列命令。Windows 也可双击「启动工作台.cmd」。

```sh
git clone -b dev https://github.com/MentonLiu/block-build.git
cd block-build
npm ci
npm start
```

打开 [开始页](http://127.0.0.1:4386/) 或 [工作台](http://127.0.0.1:4386/#editor)。需要支持 WebGL 2 的浏览器。源码版项目保存在 `out/buildmc`，与安装版各自独立。应用由本地服务提供预览、文件管理和导出功能。使用 `PORT` 自定义端口时，同步设置 MCP 的 `BUILDMC_PORT`。可通过 `BUILDMC_HOME` 指定项目目录。

## 项目与编辑

- **新建项目**　设置名称、X/Y/Z 尺寸和一层初始地面，也可从木屋、灯塔、重檐亭模板开始。地图最大 9102 × 256 × 9102 格。点击尺寸旁的「调整」可以扩展地图。
- **打开文件**　支持 `.blockbuild` 和蓝图 JSON。最近项目显示各文件最近一次保存的版本。项目以独立编号区分，同名文件可以并存。顶部下拉菜单可导出可移植的项目文件，历史版本保留在本机。
- **浏览**　按住鼠标拖动转向，WASD 移动，Q 下降，E 或空格上升，Shift 加速，滚轮调速，Esc 返回观察视角。普通视图支持旋转、平移、切层与材料清单。
- **多轮修改**　在「框选」中俯视拖动，按需微调起点、终点和高度，再提交修改要求。界面坐标包含两端。修改只追加选区内操作，选区默认保留。越界操作和过期版本会被拒绝。移除选区后可继续修改全图。
- **多人或多窗口**　同一服务的网页和 MCP 共享当前项目、版本和最近设置的选区。切换项目会同步到其他页面。不要将服务暴露给公网。

![使用内置材质的 Windows 工作台](docs/editor.png)

## 智能体与 API

开始页和工作台右上角均可打开「智能体与 API」。

| 客户端 | 一键配置写入位置 |
| --- | --- |
| [Codex](https://developers.openai.com/codex/mcp/) | `~/.codex/config.toml` 的 `mcp_servers.block-build` |
| [Claude Code](https://code.claude.com/docs/en/mcp) | `~/.claude.json` 的 `mcpServers` |
| [ZCode](https://zcode.z.ai/cn/docs/mcp-services) | `~/.zcode/cli/config.json` 的 `mcp.servers` |

只在点击对应客户端的按钮后写入配置。已有配置会在原目录备份，同名冲突会停止写入。配置指向当前安装路径，移动或卸载应用前可从客户端移除相应条目。重启客户端后，在智能体对话里要求调用 Block Build。原有工具名 `buildmc_*` 保留兼容。

1. 用 `buildmc_catalog` 获取材料和坐标规则，用 `buildmc_get` 获取蓝图、版本、当前选区和相交操作。操作可分页，`limit: 0` 获取摘要。
2. 通过 `buildmc_create` 新建项目，或用 `buildmc_edit` 传回 `baseRevision`。选区生效时使用 `selection` 和 `append`，坐标使用地图绝对值。历史可通过 `buildmc_restore` 恢复。
3. 用 `buildmc_export` 导出当前或指定历史版本。返回本地路径、可编辑蓝图和 SHA-256。MCP 直接接受智能体设计的蓝图，不代为调用其他模型。

应用内生成可选已登录的 Codex CLI、OpenAI 兼容 Chat Completions 或 Anthropic Messages。API 基础地址应包含版本路径，例如 `https://api.openai.com/v1`，应用会追加接口路径。远程服务要求 HTTPS，回环地址可使用 HTTP。模型名称按服务商填写。密钥仅保存在当前窗口会话中，切回 Codex 并保存即可清除。

提交生成或修改时，会将描述、可选参考图（PNG/JPEG/WebP，最大 5 MB）发送到选定服务。修改时还会附带最近 8 轮请求、选区及相关操作。相交操作超过 800 条时保留前 100 和后 700 条。生成可能消耗订阅或 API 额度。查看模板、打开文件和导出可以离线完成。

## 存档格式

| 菜单 | MCP format | 结果 |
| --- | --- | --- |
| Java 存档 ZIP | `java` | Java 1.20.4。解压后将含 level.dat 和 region 的 Block Build 目录放入 saves，已有同名目录请先改名 |
| 基岩版 .mcworld | `mcworld` | Bedrock 1.21.80，双击导入 |
| 基岩版 ZIP | `bedrock` | 根目录含 level.dat、levelname.txt 和 db，解压至独立世界文件夹 |
| 单体结构 | `structure` | 最大 48 × 32 × 48，使用 Creator Tools 0.23.0 导出并逐格校验 NBT |

默认小建筑导出结构，大地图导出 .mcworld。世界采用创造模式，蓝图原点为游戏坐标 (0, 48, 0)，出生点选在靠近中心的非空列上方。地图外部可能生成自然地形，Java 外部使用空白超平坦。预生成的区块范围与世界边界不同。最大尺寸覆盖 569 × 569 个区块。切层不影响导出范围。

## 蓝图示例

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

坐标顺序 X、Y、Z，Y 向上，+Z 为正面。蓝图中 from 包含起点，to 不含终点。后写覆盖前写，`carve` 显式清空。另支持 shell、gableX、gableZ、cylinder、ring。每张蓝图最多 12000 项操作，单轮生成最多 800 项。过多的碎片与重叠会被拒绝。现有 58 种材料，以完整方块为主，不含实体、容器或红石逻辑。预览的光照、材质与游戏内可能不同。

## 构建与验证

```sh
npm run build
npm test
npm run test:ui
npm run desktop:build
npm run desktop:test
```

Windows x64 打包使用 Electron、NSIS、生产依赖和当前 Node.js 运行时。安装包、校验和与解压版在 `release/` 下。单元测试检查存档读回、选区和版本保护。UI 测试使用 Edge 及模拟模型，桌面测试在独立用户目录启动打包后的程序。未用真实付费 API 做自动化测试。游戏内加载及网易版兼容性仍需独立验证。

[潮汐湾](city/README.md) 是独立的历史城市样例，需要额外生成数据，未随安装包分发。主工作台的世界导出仅依赖 Node.js。自有资源包可放入 `resource_packs/vanilla/textures/blocks`，缺少材质时使用内置绘制的预览纹理。

开发默认分支为 `dev`，测试里程碑使用 `0.1.0-devN`。详见 [Git 工作流](AGENTS.md)、[历史计划](plan.md) 和 [Windows 结构验收](docs/windows-import.md)。
