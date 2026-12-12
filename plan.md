基岩版 LLM 建筑生成器｜开发计划 v0.1

我建议新建一个 TypeScript 项目，把 Mojang Creator Tools v0.23.0 当作导出后端。 LLM 负责建筑布局和风格，生成一份可编辑的 JSON 蓝图；自己的编译器负责搭建、校验和预览；最后由 MCT 写出原生 .mcstructure。先不 fork Mojang 的编辑器，也不让模型逐块输出坐标或生成可执行脚本。

这条路线可以从之前跑通的 9×7×9 石亭起步：云端已导出原生结构，并独立解析出 281 个实心块、104 个显式空气和 182 个留空位置。还没做游戏内导入，所以第一个里程碑是用 Windows 国际基岩版导入验收，不是先接 LLM 或做界面。

1. 技术路线
自然语言 → 建筑蓝图 JSON → 校验与模块展开 → 方块体积
                                             ├─ MCT → .mcstructure → 独立读回比对
                                             └─ 预览 → 平面切片 / 三维
原版资源包 → 本地材质解析 ──────────────────────────────┘
目标版本方块目录 → 蓝图选材 / 方块状态校验
选 Node.js 22+、TypeScript、JSON Schema + Ajv、Vitest。CLI 先行；Web 预览放在第二阶段，用 Vite + Three.js 即可。把 MCT 精确锁为 @minecraft/creator-tools@0.23.0，提交 lockfile，不用 @latest。下载好的源码留作查阅，整套仓库不用合进新项目。固定版本的安装与 CLI 文档 (https://github.com/Mojang/minecraft-creator-tools/blob/v0.23.0/app/jsnode/README.md)

导出优先走数据接口。 v0.23.0 的 mct buildstructure 支持 IBlockVolume JSON 或 JavaScript。之前实测的是 JavaScript 路线；开发时先拿石亭验证 JSON 路线能否等价保留尺寸、方块状态、空气和留空。如果不能，就让适配器用项目自带的固定 JS 模板读取已验证数据，不执行模型产出的 JS。预览另跑，先别给导出加 --preview：之前云端的 Chromium 初始化失败，但结构文件本身正常导出。v0.23.0 命令参考 (https://github.com/Mojang/minecraft-creator-tools/blob/v0.23.0/plugins/minecraft/skills/creator-tools-cli/references/commands.md)

# 导出适配器内部执行；volume.json 由编译器生成
npx @minecraft/creator-tools@0.23.0 buildstructure volume.json output.mcstructure
首版不依赖 MCP、BDS 或游戏内脚本。等 CLI 稳定后，可以把自己的 validate / compile / preview / export 封装成窄接口 MCP，供 Codex 调用。

2. 蓝图怎么设计

蓝图记录建筑意图，而非成千上万个方块。第一版只做几种好测试的操作：fill 填充、shell 外壳、carve 挖空、repeat 重复、placeModule 放置参数化部件。模块库先实现墙体开口、柱列、台阶、双坡顶；楼梯和门单独做成经过实机验证的模块，再加入白名单。
{
  "schemaVersion": 1,
  "target": "bedrock-retail",
  "seed": 42,
  "size": [15, 10, 17],
  "palette": {
    "base": "minecraft:cobblestone",
    "wall": "minecraft:oak_planks"
  },
  "ops": [
    {"id":"floor","op":"fill","from":[1,0,1],"to":[14,1,16],"material":"base"},
    {"id":"walls","op":"shell","from":[1,1,1],"to":[14,6,16],"material":"wall"},
    {"id":"entry","op":"carve","from":[6,1,1],"to":[9,4,2]}
  ]
}
这是本项目的蓝图，不是 MCT 输入。规定 Y 向上、坐标从 0 起、from 包含/`to` 不包含，按顺序覆盖。默认未写入单元为 void（加载时保留原地形），只有 carve 等明确操作才写 air（清掉原方块）。旋转要同时变换位置和朝向，不能只转坐标。用不对称方块和 90° 旋转做测试，避免轴交换或镜像错误。

设计上，我会让 LLM 决定层高、轴线、开间、材料组合和空间用途，把屋檐出挑、窗户间距、楼梯方向交给代码。首版支持“只改屋顶”这类修改：按稳定的 op.id 更新，展示方块差异，保留其余建筑和上个版本。不用为一个屋顶重生成整栋楼。

3. 原版资源包怎么用

把它当作本地只读的预览资产。配置 resourcePackPath，先读取材质映射与贴图，例如包内如有 blocks.json、textures/terrain_texture.json，就用来解析方块各面的纹理。先支持实心方块和玻璃，再做楼梯、栅栏等特殊模型。缺贴图就显示占位和告警，不能把预览缺图误判成导出失败。

方块是否合法，要另外按目标游戏版本判断。 用对应版本的 Mojang 方块元数据 (https://github.com/Mojang/bedrock-samples/blob/main/metadata/vanilladata_modules/mojang-blocks.json?utm_source=chatgpt.com) 加一份小型实测白名单，记录 ID、合法状态类型和组合、预览形状。MVP 从约 30 种常见建筑方块开始。资源包能找到一张楼梯贴图，并不说明游戏接受某个楼梯朝向。对外发布时先不打包用户的原版资源，由使用者自行指定路径；CI 用自制测试贴图，跟正式资产分开。

4. 开发里程碑
里程碑	实现内容	通过条件
M0：导出与实机	新建 Git 仓库，固定 MCT 版本；复用石亭；加一个不对称方向测试件	独立读回原生文件；在 Windows 国际基岩版临时世界导入；实测尺寸、朝向、显式空气及留空行为
M1：无模型编译器	蓝图 Schema、坐标与状态校验、体素编译、MCT 适配、材料清单；先用手写蓝图	石亭、小屋、带屋顶和入口的塔楼都能生成；同蓝图、种子、目录和编译器版本得到同样的方块结果
M2：LLM 与局部修改	单模型适配器；严格结构化输出；把含 JSON 路径、操作 ID 的错误回传；按 ID 修改、保存修订	用 12 条中文需求评测，第一版目标至少 10 条在最多一次修复后合法导出；越界、非法状态和超预算一律不导出；“只改屋顶”白名单外零改动
M3：本地预览与发布	材质 3D 预览、楼层切片、材料清单、修改对比、下载结构	能在网页检查入口和内部空间；预览与导出读回的方块一致；无纹理时仍能查看几何并导出


**范围先收紧：**单栋建筑，尺寸最多 48×32×48，这是项目自己的预算，不是基岩版的上限。初版只接受原版方块，不做实体、容器数据、含水状态、红石、整城和地形适配。不以预览好看当作可用：至少检查入口是否被堵、内部是否有可达空间、指定楼层能否到达；风格、比例和立面节奏再用人工评分。Windows 客户端的结构方块可通过加载模式导入；网易版如要支持，单列目标版本和导入测试，不从国际版结果推断。微软结构方块导入说明 (https://learn.microsoft.com/en-us/minecraft/creator/documents/structures/introductiontostructureblocks)

建议仓库按 src/{blueprint,catalog,compiler,export-mct,planner,cli} 划分，fixtures/ 放石亭和方向测试件。每次生成保留 blueprint.json、output.mcstructure、report.json，有预览再附 PNG。CI 检查编译结果与 NBT 读回是否一致；Windows 实机清单作为发布门槛。复杂建筑以后做分件时，再考虑输出各部件和拼装坐标，交给 Bedrock Editor Layouts，而不是首版直接写世界存档。Editor Layouts 官方文档 (https://learn.microsoft.com/en-us/minecraft/creator/documents/bedrockeditor/editorlayouts)

**给 Codex 的第一张任务单：**只做 M0。新建 TypeScript 仓库，锁定 v0.23.0，把云端石亭和一个不对称测试件做成回归夹具，比较 IBlockVolume JSON 和已跑通的固定 JS 导出路径；独立读回比对方块状态与 air/void，写好 Windows 导入检查表。在这一步通过之前，不接模型、不做 WebUI、不改 Mojang 源码。