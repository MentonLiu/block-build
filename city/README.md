# 潮汐湾

原创基岩版城市。主世界预生成范围为 X 和 Z 均从 0 到 2047，共 128 × 128 个区块。出生点设在市政厅南广场 (1064, 65, 1091)。主世界使用普通生成器，城外可能出现自然地形与接缝。建模范围不等于世界边界。适合创造模式飞行查看，住宅和高楼以外观及楼板为主，没有逐栋制作家具、楼梯、电梯或交通模拟。

## 查看

启动 Block Build 后访问 [全景](http://127.0.0.1:4386/#city)。选择底部地点、在小地图上点选坐标或使用鼠标旋转、缩放、平移。全景使用方块外露面，近处叠加本地材质，远处使用简化颜色。全景省略底面，将玻璃近似为实色。右上角提供完整世界下载。

| 地点 | X | Z |
|---|---:|---:|
| 铜顶市政厅 | 1064 | 1064 |
| 中央商务区 | 984 | 904 |
| 北岭观景塔 | 1290 | 218 |
| 西湾机场 | 303 | 475 |
| 东侧深水港 | 1845 | 1080 |
| 海岛球场 | 1024 | 1744 |

## 重新生成

这是独立的历史样例构建流程。执行前请先核对 Amulet Core、PyMCTranslate 等依赖的授权范围。本程序的日常地图导出使用独立 Node.js 编码器，不需要这些 Python 依赖。

以下命令从项目根目录执行，使用 Node.js 22.12+、Windows x64、Python 3.11。依赖安装后可离线运行。脚本会重新生成 `out/tidebay` 下的同名产物，约需 1 GB 临时磁盘空间。不会直接写入已安装的游戏。

```powershell
npm ci
npm run build
py -3.11 -m venv out/city-env
out/city-env/Scripts/python.exe -m pip install --only-binary=:all: -r city/requirements.txt
out/city-env/Scripts/python.exe city/build.py
node city/mesh.mjs
out/city-env/Scripts/python.exe city/world.py
npm run test:ui
npm start
```

- `civic.json` 为 Block Build 提交的 45 × 32 × 45 市政厅。替换它时应保持相同占地、净空及钟顶位置，或同步更新生成脚本中的定位和断言。
- `build.py` 生成五片陆地、街区、港口、山地、桥梁和地标，按 Z、X、Y 排列写入 `blocks.raw`。数组起始高度为世界 Y=48，下方空置，Y=48 是基岩。街道顶层方块位于 Y=64。
- `mesh.mjs` 从原始方块生成三维预览、俯视地图和高度数据。Web 服务只开放命名的预览文件和世界包。
- `world.py` 创建 Bedrock 1.21.80 格式存档，编码 LevelDB、打包 `Tidebay-2048.mcworld`，再解压用 Amulet 逐个解码子区块，比对方块 ID 和区块坐标。离线核验无法替代实际游戏加载测试。
