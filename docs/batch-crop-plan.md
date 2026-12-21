# 批量裁剪施工图（batch image-crop）

> 状态：施工蓝图 · 2026-12-21
> 目标：把「批量裁剪」作为**现有 `/batch` 批处理队列的一个新操作**落地，不新增独立工具卡、不新增路由。
> 原则：零依赖纯内核、Node 可单测、离线可用、结果可复现、不碰脆弱护栏。

---

## 0. 关键决策与修正（施工前提）

1. **不新增工具卡 / 路由。** 裁剪挂进 `src/lib/batch.js` 的 `OPS` 注册表，UI 挂在 `src/views/BatchQueue.vue`。
   - 理由：工具卡数量受 `check-consistency.mjs` I 项护栏约束（首页卡片数 = `TOOL_COUNT`），新增卡片会连锁触发 README / manifest / i18n.tasks / SEO 五处文案改动，风险远超收益。批处理页本就是「多文件统一工序」的容器，裁剪天然归属此处。
   - 收益：注册表、路由、导航、首页卡片、命令面板、SEO 全部零改动。

2. **主体定位用「零依赖纯 JS 显著性检测」，不用 mediapipe 人脸检测。**
   - 复核 `videoprivacy.js:80-176`：`detectFaces()` 是 **Pro 门控（L3，视图层 `can('video-ai-reblur')`）**、19MB wasm/模型 public 资源、面向视频抽帧（`extractFrames` + 时间戳）。直接用于开源版批量图片裁剪会踩门控红线且违背「轻量离线」定位。
   - 决策：`crop.js` 内实现轻量显著性热力图（边缘密度 + 区域聚合，降采样到 ≤256px 长边），纯 JS、零依赖、Worker 友好。人脸检测仅保留为未来 Pro 接缝（接口预留 `subjectHints` 入参，本轮不接入）。

3. **「统一比例」全局锁定，「窗口位置」分层决策**（回应用户方案的核心修正）：
   - 全局几何（全批统一）：比例、目标尺寸、输出格式/质量、EXIF 方向校正。
   - 每张定位（优先级递降）：智能主体检测（默认）→ 九宫格锚点（批量套用）→ 手动框选（例外覆盖）。
   - 质检导出：缩略图预览墙画出裁剪框 + 标记「主体越界」图 → 打包 ZIP。

---

## 1. 文件清单与改动矩阵

| # | 文件 | 动作 | 说明 |
|---|------|------|------|
| 1 | `src/lib/crop.js` | **新建** | 纯函数内核：比例解析、裁剪矩形求解、显著性检测、一次编码裁剪；Node 可单测，不依赖 DOM |
| 2 | `src/lib/batch.js` | 改 | `OPS` 注册 `image-crop`；`PRESETS` 加 4 个比例预设；导入 crop 内核 |
| 3 | `src/views/BatchQueue.vue` | 改 | 裁剪参数区（比例/定位/锚点/目标尺寸/质量）+ 缩略图预览墙 + 手动框选 |
| 4 | `src/components/CropBox.vue` | **新建** | 轻量手动框选组件：canvas 拖拽调整裁剪框，输出归一化 rect |
| 5 | `src/lib/i18n.ui.c.js` | 改 | 五语 batch 块补裁剪词条（约 20 个 key × 5 语言） |
| 6 | `tests/unit/crop.test.mjs` | **新建** | 内核单测：比例求解、锚点、safeArea、防放大、显著性、无越界 |
| 7 | `tests/unit/batch-exif.test.mjs` | 改 | 追加 `image-crop` OP 契约测试（返回真 Blob、文件名后缀） |
| 8 | `scripts/check-consistency.mjs` | **不动** | 本轮无新工具/路由/卡片，护栏应零漂移（仅验证） |

**不动**：`tool-registry.js`、`router/index.js`、`formats.js`、`README.md`、`index.html`、`manifest`、`i18n.tasks.js`、`public/sw.js`、`package.json`（无新依赖）。

---

## 2. crop.js 内核设计（纯函数，Node 可测）

### 2.1 数据结构

```js
// 目标比例：字符串 '1:1'|'4:3'|'16:9'|'9:16'|'3:2'|'2:3' 或数字（宽/高）
// 归一化矩形（相对源图，0..1）：{ x, y, w, h }

// 求解结果（纯函数返回）
{
  rect: { x, y, w, h },        // 源图上的裁剪窗口（像素，整数）
  target: { w, h },            // 输出尺寸（像素，整数）
  upscale: false,              // 是否被用户请求放大（内核拒绝并回退）
  issues: [{ code, level, params }]  // code 化诊断，对齐 app-icon.js 风格
}
```

### 2.2 导出 API

| 函数 | 签名 | 职责 |
|------|------|------|
| `parseRatio` | `(r) => {w,h}` | 解析比例串/数字，非法回退 1:1 并给 issue |
| `anchorPoint` | `(anchor) => {x,y}` | 九宫格锚点 → 归一化中心点（top/center/bottom × left/center/right） |
| `computeCropRect` | `(src, opts) => result` | 核心：按 ratio 在源图内求最大内接窗口，按 location 策略定位，应用 safeArea，**拒绝放大** |
| `detectSalientRegion` | `(imageData, opts) => {x,y,w,h,score}` | 轻量显著性：降采样 → Sobel 梯度幅值 → 盒式模糊热力图 → 取最高能窗口，归一化返回 |
| `cropImageData` | `(src, rect, target, opts) => ImageData` | 一次完成「裁剪 + 面积平均缩放 + 透明合成」，不依赖 Canvas，Node 可测 |
| `planCrop` | `(imageData, opts) => result` | 统一执行计划（视图与单测共用）：串起上面各函数，产出 rect/target/issues |

### 2.3 关键算法约束（写进代码注释）

- **最大内接窗口**：给定源图 `sw×sh` 与目标比例 `r=w/h`，窗口取 `min(sw, sh*r) × min(sh, sw/r)`，保证比例精确且不超源图边界。
- **safeArea**：主体框周围留 5–10% 边距（默认 8%），把窗口适度放大后再钳制回源图边界，避免主体贴边被判「切到」。
- **禁止放大失真**：`target.w/h` 大于裁剪窗口时，内核**不放大**（像素插值会糊），改为回退到窗口原始尺寸并记 `issue: 'upscale-suppressed'`。
- **一次编码**：裁剪 + 缩放 + 压缩在内存里一次完成；scale 用 `app-icon.js:scaleRgba` 的面积平均（box filter）思路，避免混叠。
- **三分法偏移**：智能定位时，主体中心优先对齐三分线交点（x∈{1/3,2/3}, y∈{1/3,2/3}）而非死居中，构图更耐看。
- **可复现**：同一输入 + 同一 opts → 同一 rect（纯函数，无随机）。

---

## 3. batch.js 接入

```js
'image-crop': {
  id: 'image-crop',
  label: '批量裁剪',
  accept: 'image/*',
  match: (f) => IMG_RE.test(f.name),
  defaults: {
    ratio: '1:1',
    location: 'smart',      // smart | anchor | manual
    anchor: 'center',       // 九宫格锚点
    safeArea: 0.08,
    targetW: 0,             // 0 = 跟随裁剪窗口
    targetH: 0,
    outMime: 'image/jpeg', quality: 0.9,
  },
  async run(file, p, ctx) {
    const src = await decodeToImageData(file)      // 复用 image.js:18
    const plan = planCrop(src, {                    // 来自 crop.js
      ...p,
      rect: p.rects && p.rects[file.name],          // 手动框选按文件名注入
    })
    for (const iss of plan.issues) ctx.onIssue && ctx.onIssue(iss) // 上抛诊断
    const out = cropImageData(src, plan.rect, plan.target, { outMime: p.outMime })
    const blob = await encodeBlob(out, p.outMime, p.quality)        // 复用 image.js 编码
    return { name: file.name.replace(/\.[^.]+$/, '') + `-${ratioSlug(p.ratio)}.${ext}`, blob }
  },
}
```

- 手动框选 rects：`runBatch` 的 params 传入 `rects: { [filename]: {x,y,w,h} }`，按文件名命中，未命中的图走默认智能定位。
- `PRESETS` 新增：`crop-1x1` / `crop-4x3` / `crop-16x9` / `crop-9x16`（头像 / 证件 / 横屏封面 / 竖屏短视频）。
- 编码：在 `image.js` 导出一个 `encodeBlob(imageData, mime, quality)`（复用现有 `canvasEncode`，JPG 铺白底、PNG 走 upng），`crop.js` 保持纯内核不碰 DOM，`batch.js` 负责编解码桥接。

---

## 4. UI 设计（BatchQueue.vue + CropBox.vue）

### 4.1 BatchQueue.vue 改动
- 参数区新增 `v-if="opId === 'image-crop'"`：
  - 比例下拉（1:1 / 4:3 / 16:9 / 9:16 / 3:2 / 2:3）
  - 定位方式下拉（智能 / 九宫格锚点 / 手动）
  - 九宫格锚点选择器（3×3 按钮，仅 `location==='anchor'` 显示）
  - 目标尺寸输入（可选，0 = 跟随窗口；超窗口给「将不放大」提示）
  - 质量滑杆（复用现有 quality 控件）
- `applyPreset` 处理 `p.params.ratio / location / anchor`。
- 队列结果区上方新增**缩略图预览墙**：每张画出裁剪框（`<CropBox :rect="..." readonly>`），主体越界的图加警示角标。
- 「批量套用锚点」：选一个锚点后一键写入所有图的 rect，保留少数手动例外。

### 4.2 CropBox.vue（轻量手动框选）
- props: `imageData`（用于缩略图绘制）、`rect`（归一化）、`ratio`（锁定比例）、`readonly`
- canvas 绘制源图 + 半透明遮罩 + 裁剪框；拖拽框体移动、四角缩放（保持比例）
- emit `update:rect`（归一化），供父组件写回 `rects[filename]`
- 键盘可达：方向键微调框位置（对齐项目无障碍惯例）

---

## 5. i18n 五语词条

在 `src/lib/i18n.ui.c.js` 五个语言块的 `batch` 对象内追加（约 20 key）：
`cropRatio / cropLocation / cropSmart / cropAnchor / cropManual / cropSafeArea / cropTarget / cropQuality / cropNoUpscale / cropOutOfBounds / cropApplyAll / cropPreview / cropRatio11 …` 等。
五语：zh / en / ja / ko / es。键值与现有风格一致（中文简洁、英文自然）。

---

## 6. 测试计划

- **单元测试**（`tests/unit/crop.test.mjs`）：
  - `parseRatio` 合法/非法回退
  - `computeCropRect` 各比例最大内接窗口、不越界、整数像素
  - 九宫格锚点定位正确
  - safeArea 生效且钳制回边界
  - 禁止放大：target > 窗口 → 回退 + issue
  - `detectSalientRegion`：构造「浅色背景 + 中央深色块」图，断言检测框覆盖深色块
  - `cropImageData`：输出尺寸精确、不放大、RGBA 正确
  - 纯函数可复现：同输入同输出
- **契约测试**（`batch-exif.test.mjs` 追加）：`OPS['image-crop'].run()` 返回真 Blob、文件名后缀、无异常。
- **回归**：`node tests/run.mjs unit`（全量单测）+ `node scripts/check-consistency.mjs`（护栏）+ `npm run build`。

---

## 7. 验收标准（Definition of Done）

1. `crop.js` 全部分支被单测覆盖，无 DOM 依赖，`node --test` 直接通过。
2. `image-crop` OP 在批处理页可选，4 个比例预设可用，跑通「拖入 → 裁剪 → 预览 → ZIP」闭环。
3. 手动框选可用且比例锁定；预览墙画框与成品一致（共用同一 rect 换算）。
4. 五语词条齐全，`check-consistency` 全绿（无漂移）。
5. `npm run build` 通过；无新增依赖、无跨域请求。
6. 本地 commit 后**单独询问用户确认**才推送（遵循项目铁律：每次推送前单独批准）。

---

## 8. 风险与回滚

- **风险**：显著性检测对纯色/低对比图可能定位到噪声。缓解：低对比时回退九宫格锚点中心；提供手动兜底。
- **风险**：`encodeBlob` 抽取影响 image.js 现有编码路径。缓解：复用私有 `canvasEncode`，仅加导出别名，不改其内部。
- **回滚**：全部改动集中在 6 个文件（1 新建内核 + 1 新建组件 + 4 修改），可按文件粒度 revert；无数据迁移、无存储变更。
