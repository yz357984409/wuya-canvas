# 流光线与卡片对齐整理 · flow-arrange

无涯画布 / infinite-canvas 单文件插件。作者 **Tangso**，版本 **1.0.0**。LOGO：发光流线穿过卡片。

由两个插件合并而成，一份装完三件事都有：

| 来源 | 版本 | 贡献 |
| --- | --- | --- |
| 流光线与对齐 | 1.0.0 | 选中卡片后的流光光柱（8 种风格）+ 拖拽卡片时的对齐参考线与吸附 |
| 整理（Arrange） | 2.0.13 | 选中 ≥2 张卡片后，选中工具条里的「整理」→ 按列数 / 行数排成宫格 |

## 本版要点

1. **设置面板有三个开关**（同一套样式、同一块面板）：
   - **光柱开关**：连线上有没有流光。
   - **对齐开关**：关掉后拖动卡片不再出现参考线，也不吸附，卡片停在手放的位置；光柱不受影响。
   - **整理开关**：关掉后选中工具条里不再出现「整理」；如果此时正好开着整理面板，会自动回滚并收起。
   - 三个开关都即时生效，不用刷新画布。
2. **面板顶部有 LOGO 与标题**（36px 圆角图 +「流光线与卡片对齐整理 / v1.0.0 · Tangso」）。
3. **面板底部有「打开主页」**，指向作者邮箱 `mailto:446924821@qq.com`。
4. **简介是三段**（功能一 / 功能二 / 功能三），清单与模块导出一致。
5. **市场卡片直接显示 LOGO**（无需开关，常开）。

> 关于插件卡片左侧那个图标位：宿主里这一格对「本地 / 第三方」插件是**写死的齿轮**
> （渲染代码直接 `createElement(Puzzle)`），作者固定显示「本地插件」，「打开主页」只认
> **市场目录条目**的 `homepage`，网关注册记录只返回 7 个字段（无 icon / author / homepage）。
> 也就是说：不变成「目录条目」，图标位永远拿不到 LOGO。
>
> 本版的做法：插件在 `fetch` 层给 `official-plugins.json` 的响应补一条**社区级（community）**
> 目录条目 —— id、名称、版本、三段简介、作者 Tangso、LOGO（128px 内联 data URL）、
> 主页 `mailto:446924821@qq.com`、模块地址。于是市场卡片按「目录条目」渲染：
> **左侧显示 LOGO、显示作者、详情页「更多」里有「打开主页」**。
> 到市场点一次「刷新」即可看到（目录只在拉取时注入）。
>
> 这是不改宿主文件就能让 LOGO 上卡片的路子，性质上属于「补一条目录数据」；
> 如果哪天想撤掉，删掉 `tools/merge.mjs` 里 `patchCatalogFetch` 那一段并重新合并即可。

## 功能一：流光光柱 + 对齐参考线

1. **对齐参考线**（拖拽卡片时，可用「对齐开关」整体关掉）：左 / 右 / 上 / 下边对齐、水平居中 / 垂直居中、左 / 右边对齐任意卡片垂直中心、顶 / 底边对齐任意卡片水平中心，青色虚线 + 自动吸附。
2. **流光光柱**（选中卡片才亮，不选中一根都没有）：
   - 每条关联线 3 个光柱，只从左向右；线段越长光柱越长、速度越快，最终一起汇合
   - 右侧实体亮芯，左侧渐变虚化拖尾；光柱随线与画布一同缩放
   - 多选取并集；悬停 / 点选单线只能在已点亮的链路里加亮加粗，不能单独点亮
   - 默认只点亮与选中卡片**直接相连**的线
3. **8 种风格**（设置里切换，即时生效）：

   | 风格 | id | 观感 |
   | --- | --- | --- |
   | 经典 | `classic` | 三层渐变拖尾 + 亮芯匀速滑行，默认 |
   | 冲刺 | `burst` | 出线瞬间加速冲出，尾巴拉长再收 |
   | 粒子雨 | `particles` | 8 颗光点沿连线散落 |
   | 光谱 | `spectrum` | 拖尾是流动的彩虹渐变 |
   | 心跳 | `heartbeat` | 两次快收缩、一次长停顿 |
   | 星轨 | `starfield` | 12 颗星点沿连线轻微闪烁 |
   | 扫描 | `sweep` | 一条宽光带整体扫过整根连线 |
   | 余晖 | `afterglow` | 亮芯过后留 10 段余火缓慢熄灭 |

4. **深浅色适配**：跟随宿主 `<html class="dark">` 实时同步；浅色画布下光柱强制白色（颜色选择置灰），切回深色自动恢复记忆的颜色。

## 功能二：整理（宫格）

选中两张以上卡片 → 选中工具条（和「打组 / 解组」同一排）出现「整理」→ 点开是列数 / 行数面板：

- 列数、行数两个滑轨联动反推，卡片始终排满，不会留空洞
- 紧凑模式：按列优先紧密堆叠（列内不留等行高空白）
- 排布算法与宿主内置宫格一致：行容差 100 排序、每列宽度取该列最宽、间距 40
- 面板贴在工具条正上方并逐帧跟随，尺寸恒定不闪
- **不点「完成」就取消选中 = 自动回滚**到整理前的位置
- 列数 / 紧凑模式会记住（`localStorage: arrange:settings:v2`）

## 设置项一览

| 设置 | 存储位置 | 说明 |
| --- | --- | --- |
| 风格 / 周期 / 颜色 / 光柱开关 / 对齐开关 | `flow-layout:settings:v1` | 与旧版共用同一键，升级后原设置保留 |
| 整理开关 | `flow-arrange:arrange-enabled` | 两半共用；改动会广播 `flow-arrange:arrange-changed` |

## 两种构建（重要）

| 构建 | 文件 | 含目录注入 | 用途 |
| --- | --- | --- | --- |
| **发布版** | `index.release.js` | ❌ | 对外发布 / 投稿。市场卡片图标由**目录条目**给你，不靠运行时注入 |
| 本地版 | `index.js` | ✅ | 自己机器上测试，市场卡片立刻显示 LOGO |

```bash
node tools/merge.mjs                # 本地版 → index.js
node tools/merge.mjs --no-catalog   # 发布版 → index.release.js（会自检：残留目录注入就报错退出）
```

为什么发布版要剥掉：注入的那条目录条目里 `url` 指向**读者自己机器**的
`/v1/plugins/flow-arrange/files/index.js`，别人没装插件时那条条目会指向空地址 ——
等于往所有人的市场里塞一张点不动的卡。发布版不带这个行为，图标走正式目录条目。

## 安装

1. **安装包**：`流光线与卡片对齐整理-v1.0.0.zip`（发布版，zip 根目录即 `plugin.json`，入口 `index.js`）。
2. **模块 URL**：
   - `http://127.0.0.1:3077/flow-arrange-1.0.0.js`（画布同源，零跨域）
   - `http://127.0.0.1:8765/flow-arrange-1.0.0.js`（带 CORS 的本地分发服务，`node tools/serve.mjs`）
3. **直接放目录**：宿主启动时扫描 `G:\0无涯画布\插件\`（指向 `comfyui-gateway\data\plugins`），把文件夹丢进去即可。

升级 = 同 id 重新安装 / 覆盖文件，然后刷新画布页。旧的「流光线与对齐」要停用，否则注册 id 冲突。

## 目录

```
流光线与卡片对齐整理-v1.0.0/
├── plugin.json            # 宿主契约清单：id / client.entry / icon / homepage
├── index.js               # 合并产物（单文件 ESM，可直装）
├── icon-256.png           # 清单图标素材
├── README.md
├── 流光线与卡片对齐整理-v1.0.0.zip
├── assets/                # LOGO 原图与 72/128/256 三种尺寸
├── tools/merge.mjs        # 合并脚本（vendor/ → index.js）
├── tools/serve.mjs        # 带 CORS 的本地分发服务
└── vendor/
    ├── flow-layout-1.0.0.js     # 光柱 + 对齐（混淆产物，源码在 flow-layout-plugin/standalone/client.js）
    ├── arrange-2.0.13.js        # 整理（含「整理开关」门控）
    └── arrange-2.0.13.orig.js   # 整理的原始版本，留作对照
```

## 重新生成

```bash
# 1) 改光柱那半：flow-layout-plugin/standalone/client.js → 重新混淆构建
cd C:\Users\Administrator\WorkBuddy\2026-12-02-22-43-35\flow-layout-plugin
node tools/build-protected.mjs          # → dist/flow-layout-1.0.0.js（LOGO 自动内联）
# 2) 产物复制到 vendor/ 后合并
node tools/merge.mjs
```

合并规则：两边的包体各自整段塞进一个工厂函数作用域，只摘掉语句级 `export` 前缀，
其余字节一字不动；模块对外只暴露新的 `id / name / version / apply`，
`apply` 里用两个 try/catch 分别调用两半（一半挂不上不影响另一半）。

## 契约

```js
export const id = "flow-arrange";
export const name = "流光线与卡片对齐整理";
export const version = "1.0.0";
export const inject = ["canvas"];
export function apply(ctx) { /* 光柱 + 对齐 + 整理 三处注册 */ }
```

实际注册：`canvasOverlays`（光柱与参考线）、`settings`（光柱 · 对齐 · 整理）、`preferences`（偏好兜底入口）、`selectionActions`（整理）。

## 发布版（投稿用）

本目录有两份构建产物，差异只在「是否注入市场目录条目」：

| 文件 | 用途 | 目录注入 |
| --- | --- | --- |
| index.js | 本地自用 | 有：patchCatalogFetch() 往 official-plugins.json 响应里补一条自己的目录条目，让卡片立刻显示 LOGO / 作者 / 主页 |
| index.release.js | 投稿上架 | 无：剥掉注入，LOGO / 作者 / 主页改由市场目录条目提供 |

投稿包里的 index.js 用的是 index.release.js（由 node tools/merge.mjs --no-catalog 生成）。
原因：往官方目录响应里注入自己会被审核判定为篡改市场数据，且上架后目录条目本身就能提供这些信息。
