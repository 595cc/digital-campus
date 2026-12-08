# 数字孪生校园 · 九江职业大学濂溪校区

用 Three.js 纯代码程序化生成的校园 3D 可交互模型。不依赖建模软件：楼栋轮廓来自数据表，几何体由代码生成。

方法论参考 `_ref/制作流程.md`（数据表 + AI 写 Three.js 代码的六步流程）。

## 快速开始

```bash
npm install
npm run dev       # http://localhost:5180（端口固定，被占用会直接报错）
npm run build     # 产物输出到 dist/
npm run preview   # 本地预览构建结果
```

## 操作

| 操作 | 效果 |
|---|---|
| 左键拖拽 / 单指拖拽 | 旋转视角 |
| 右键拖拽 / 双指拖拽 | 平移（沿地面） |
| 滚轮 / 双指捏合 | 缩放，范围 40–2400 m |
| 点击楼栋 | 左下角弹出信息卡（名称、类型、楼层、高度、编号），`Esc` 或 `×` 关闭 |
| 右上角「楼名」 | 开关楼名标签 |

- 视角不能钻到地面以下。
- 拖拽位移超过 5px 不算点击，避免转视角时误弹卡片。
- 楼名标签按距离淡出；屏幕上互相重叠时只保留离相机最近的一个（致知楼 7 栋同名，靠这条规则去重）。
- 控制台里 `window.__app` 可直接访问场景，用于定点截图核对。

## 目录结构

```
index.html              页面骨架：canvas、楼名开关、信息卡
vite.config.js          端口 5180，strictPort
styles/base.css         页面与浮层样式
src/
  main.js               入口，创建 App 并启动
  core/App.js           渲染器、相机、光照、拾取、信息卡
  core/Config.js        全局颜色与相机参数
  controls/Orbit.js     轨道相机封装
  campus/
    Campus.js           按数据分发楼栋建模、校园边界、静态网格合并
    <楼栋>.js           每栋楼一个专用建模类
    Massing.js          兜底白模（当前不会被触发，见下）
    Landscape.js        道路、水面、田径场与看台、球场、树木
    Gate.js             校门
    Labels.js           楼名标签
    mergeStatic.js      静态网格合并
_ref/                   数据表、生成脚本的输入、参考图
tools/                  标注工具与数据生成脚本
```

## 坐标与数据约定

- **1 单位 = 1 米**；`+X` 向东，`+Z` 向南，`Y` 向上，北 = `-Z`。
- **原点**是旧绿色田径场中心；底图为高德 GCJ-02 卫星影像，比例 0.51896 m/px。
- 楼栋轮廓来源：OSM 建筑轮廓（WGS-84 转 GCJ-02）+ 在卫星图上手工标的矩形。

### `_ref/buildings-v2.json`（53 栋）

`meta` 记录坐标系、比例、校园边界 `boundary_m`、排除区 `exclusions_m`、数据来源。

每栋楼字段：

| 字段 | 说明 |
|---|---|
| `id` | 编号，如 `U14`、`D03`、`C10` |
| `kind` | `dormitory` / `university` / `custom` |
| `name` | 楼名 |
| `floors` / `height` | 层数、高度（米） |
| `x` / `z` | 中心坐标 |
| `shift` | 标注工具里手工平移的量 |
| `polygon` | 屋顶轮廓点（世界坐标） |
| `parts` | 带洞的轮廓组，用于带内院的楼 |

### `_ref/landscape-v2.json`

道路 24 段、水面 2 处、田径场 1 个（含看台 `grandstand`）、球场 4 片、树 2079 棵。

### `_ref/building-colors.json`

逐栋屋顶颜色，由 `tools/sample-roof-colors.ps1` 从卫星影像按轮廓内缩 3 米取中位色得到。

## 数据流水线

改数据时按顺序跑，JSON 是被 `import` 进源码的，跑完刷新页面即生效。

```bash
# 1. 启动标注服务，浏览器打开 http://127.0.0.1:5182/tools/mark/index.html
#    标注或拖动建筑后点「保存到工作区」，写入 _ref/campus-mark.json
python tools/mark_server.py

# 2. 应用平移量，生成建筑表
node tools/build-buildings.mjs        # -> _ref/buildings-v2.json

# 3. 重新采样屋顶颜色（读 tools/mark/satellite.png）
powershell -File tools/sample-roof-colors.ps1   # -> _ref/building-colors.json

# 4. 生成景观表（依赖 _ref/refs/trees.json）
node tools/build-landscape.mjs        # -> _ref/landscape-v2.json
```

## 楼栋建模约定

- 每栋楼一个类，构造后暴露 `group` 和 `meshes`；网格的 `userData` 指向数据表里的楼对象，点击拾取靠它。
- **专用类**：图书馆 U14、文远楼 U15、笃行楼 U13、明德楼 U16、致知楼群 U06–U12、大礼堂 C01、理想信念教育基地 C02、立美楼 U02、体育馆 U01、创新创业学院 C07、青年教师公寓 C12、一食堂 C20、二食堂 C10、三食堂 U17、技师学院 D01/D02、培训中心 U05。
- **板楼标准**：`Dormitory` 统一处理 30 栋——学生宿舍 D03–D23（含 A4、A6–A8、B1–B8、C1–C4、D1–D5）、A1/A2/A3/A5、G1–G3、琴房 U03/U04。
- **兜底**：`Massing.js` 只在数据里出现没有专用类的新楼时才会生成白模。当前 53 栋全部被上面两类接走，这条路径不会触发。
- 墙色、地面、道路、水体、跑道等颜色统一在 `core/Config.js`；屋顶色走 `building-colors.json`。

## 性能约定

- `mergeStatic` 把「同材质 + 同楼栋」的静态网格烘焙合并，大幅减少 draw call；合并后拾取信息不变。
- 场景静态，阴影贴图只在首帧生成一次（`shadowMap.autoUpdate = false`）。
- 树用 `InstancedMesh`，2079 棵只占一个 draw call。
- 像素比上限 2，触屏设备 1.5。

## 当前状态

**已完成**

- 53 栋楼体量建模、校园边界、道路、水面、田径场与看台、球场、树木、校门
- 轨道相机、点击信息卡、楼名标签与开关

**未做**

- 立面材质：目前仍是白模，`Config.js` 里注明实景色（红砖 + 白窗带）待逐栋恢复
- 昼夜切换、第一人称漫游、小地图、NPC 动线、楼栋拆解滑杆
- 手机横屏实测

## 已知问题与遗留

- `tools/analyze.html`（`_ref/refs/trees.json` 的来源工具）已不在仓库，树木数据无法重新采样。
- `tools/campus-check.html` 仍在比对 43 栋 / 50 栋的旧数据，没有更新到 v2 的 53 栋。
- `_ref` 里保留着历史版本数据（`buildings-43.json`、`buildings-50.json`、`roads-43/50.json`、`landscape-43.json`、`demo-v5.html`、`osm-campus.json` 等），当前代码只读 v2 系列。
- `_ref/refs` 下约 256 张参考图（约 243MB）不入 git，其中卫星裁切、VR 截图、楼栋立面参考图是建模时的对照素材，删了要重新采集。
- git 身份是仓库内配置的 `luo` / `luo@local.invalid`，推送到远程前需要改成真实邮箱。
