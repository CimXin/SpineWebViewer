# Spine Web Viewer

## 文档

- 中文：本文件（README.md）
- English: [README.en.md](./README.en.md)

本地预览 Spine 动画的静态网页查看器。界面是黑白扁平的 TypeSafe 风格。播放逻辑改编自 Spine 播放器 3.0：打开文件夹、骨架列表（搜索 / 收藏）、播放与拖动时间轴、逐帧前进 / 后退、镜头平移缩放、皮肤混搭、多轨道、骨骼调试、事件、序列帧特效绑定、背景参考图、调色，以及 PNG 序列帧 / GIF 导出。页面左下角可在中文和 English 之间切换，默认中文。

运行时不是把旧压缩包里的 `spine-webgl-*.js` 原样塞进仓库，而是按版本从 Esoteric Software 的官方发布拉取。版本适配器（`public/runtime/logic/`）仍沿用参考播放器里针对各版本 WebGL API 的加载与渲染代码。

## 界面预览

下面是本地打开后的中文界面（默认语言）。画面里的骨架是 Spine 官方角色示例 spineboy，正在播放 idle。左下角的 **中文 | EN** 可切到英文，对应截图在 [README.en.md](./README.en.md)。

**开始页。** 点「打开动画文件夹」，选中包含骨架、图集和贴图的目录。

![开始页：打开动画文件夹](docs/screenshots/zh-home.png)

**主界面。** 左侧是骨架列表，中间是正在播放的舞台（原点坐标轴默认打开），右侧是动画检查器，底部是播放条。

![主界面：列表、舞台、检查器与播放条](docs/screenshots/zh-main.png)

**骨骼层级。** 在右侧展开「骨骼层级」。点某一项会在画面上标出该骨骼。

![骨骼层级：点选骨骼](docs/screenshots/zh-hierarchy.png)

## 在线预览

<https://cimxin.github.io/SpineWebViewer/>

推送到 `main` 后，GitHub Actions（`.github/workflows/pages.yml`）会执行 `npm ci`、`npm test` 和 `npm run build`，把 `dist/` 部署到 GitHub Pages。这次构建的 Vite `base` 是 `/SpineWebViewer/`，脚本、样式和 Spine 运行时都从该子路径加载。本机的 `npm run build` 和发布压缩包不设置 `PAGES_BASE`，仍然使用相对路径 `./`，解压到任意目录后用启动脚本打开即可。

如果部署成功但站点打不开，打开仓库 **Settings → Pages → Build and deployment**，把 **Source** 选成 **GitHub Actions**。

## 下载后直接使用

[下载 Spine Web Viewer v1.1.0](https://github.com/CimXin/SpineWebViewer/releases/download/v1.1.0/SpineWebViewer-v1.1.0.zip)

v1.1.0 新增[舞台工具](#舞台工具)、[骨骼挂件](#在骨骼上挂载-spine)和[分段导出](#图片和动画导出)。可在[发布说明](https://github.com/CimXin/SpineWebViewer/releases/tag/v1.1.0)中查看详细变更。

1. 下载 `SpineWebViewer-v1.1.0.zip` 并解压。
2. 请使用启动脚本通过 localhost 打开。直接双击 `index.html` 会走 `file://`，浏览器可能阻止加载模块和选择导出目录。
3. 用解压目录里的启动脚本打开（脚本会在本机起一个页面并自动打开浏览器）：
   - Windows：双击 `Start-Windows.bat`。有 Python 就用 Python；没有则用系统自带的 PowerShell，不用再安装 Node。
   - macOS：双击 `Start-Mac.command`（若被拦截，右键该文件再选“打开”）。
   - Linux：在解压目录执行 `bash Start-Linux.sh`。
4. 在页面里点 **打开动画文件夹**，选中包含 `.json` 或 `.skel`、`.atlas` 和贴图的整个文件夹。再次打开会追加到左侧列表；点 **清空列表** 才会清掉。加载之后，左侧的 **添加单个** 可以再追加一套，用法见下面「加载本地动画」。

关掉启动脚本那个窗口即停止服务。压缩包里的 `OPEN.txt` 是同样的说明。

自己从源码打这个压缩包：

```bash
npm install
npm run package
```

`npm run build` 会生成相对路径的 `dist/`（含 Spine 运行时和启动脚本）。`npm run package` 再把它打成 `release/SpineWebViewer-v1.1.0.zip`。

## 环境

从源码开发时需要 Node.js 18 或更高。只使用上面的发布压缩包时不需要安装 Node。

请用 Chrome 或 Edge。文件夹选择和导出目录使用浏览器文件 API，必须通过启动脚本、`npm run dev` 或其它本地静态服务打开。

## 安装与运行

```bash
npm install
npm run dev
```

浏览器打开终端里给出的地址（默认 `http://localhost:5173`）。

运行 `npm test` 可检查导入、版本切换、播放、挂件、调试和导出。[审查报告](./docs/project-review.md) 另有浏览器实测记录。

运行以下命令构建生产版本。

```bash
npm run build
npm run preview
```

`dist/` 是可部署的静态站点，资源使用相对路径，并带有 `Start-Windows.bat`、`Start-Mac.command`、`Start-Linux.sh`。用任意静态服务器托管即可，例如：

```bash
npx vite preview
# 或
npx serve dist
```

`package.json` 里唯一的依赖是开发用的 Vite，没有 UI 框架，也没有额外的运行时 npm 包。GIF 编码使用随参考播放器附带的 [gif.js 0.2.0](https://github.com/jnordberg/gif.js)（`public/vendor/gif/`）。

## 加载本地动画

1. **打开动画文件夹**（或把文件夹拖进页面）会扫描目录里的全部骨架，并追加到左侧列表。开始页只有这一个按钮。
2. 加载之后，左侧的 **添加单个** 用来再追加一套。在同一次文件选择里选中骨架数据（`.json` / `.json.txt` 或 `.skel` / `.skel.bytes`），以及这一套的 `.atlas`（或 `.atlas.txt`）和贴图。浏览器不会把没选中的同目录文件交给页面，所以只点一个骨架文件时配不上图集和贴图。这一次如果只有一套骨架，会用上这次选中的那一张图集和这些贴图，文件名不完全一致也可以；一次选了多套时，按文件名把图集和贴图配给对应的骨架。
3. 每一套至少要有：
   - 骨架数据：`.json` / `.json.txt`，或 `.skel` / `.skel.bytes`
   - 图集：`.atlas` 或 `.atlas.txt`
   - 贴图支持 `.png`、`.jpg`、`.jpeg` 和 `.webp`
4. 追加时按骨架、图集和贴图的路径、大小及修改时间去重。只更新贴图也能追加新版本。遇到 `a/page.png` 和 `b/page.png` 这样的同名页，请打开整个文件夹以保留相对路径。**清空列表** 会释放当前舞台并重置搜索及筛选，收藏记录保留。
5. 列表可以搜索，点星标收藏。点某一项开始预览。
6. 版本会从 JSON 的 `skeleton.spine` 或二进制文件头里自动判断。右下角也可以手动指定 3.6、3.7、3.8、4.0、4.1、4.2。

底部播放键或空格键可以暂停和继续。拖动时间轴可定位到指定时刻。播放键两侧的 **逐帧后退** 和 **逐帧前进** 按当前预览帧率移动一帧，移动后保持暂停。键盘 **A** 或 **←** 后退，**D** 或 **→** 前进。

按住鼠标左键平移，滚轮缩放，**归位** 恢复镜头。舞台顶部的坐标轴按钮控制原点显示，默认开启，红色代表 X，绿色代表 Y。预乘 Alpha（PMA）默认关闭，需要时在右侧动画面板勾选。展开 **骨骼层级**，单击骨骼可在舞台上标黄，再次单击可取消。

语言：页面左下角是 **中文 | EN**。第一次打开为中文。选择写在浏览器 `localStorage`（键名 `spine-viewer-lang`），刷新后保留。浏览器标签在中文下是「Spine查看器」，英文下是 “Spine Viewer”。

## 舞台工具

- **拾取** 开启后，悬停可查看部件，单击可定位插槽、骨骼和图集区域，双击聚焦骨骼。拖动挂件可调整偏移，拖动时按 Esc 可撤销。舞台显示鼠标所在的世界坐标。
- **图集** 支持切换贴图页、搜索区域和查看打包框。选中区域可查看裁剪、偏移与旋转，导出还原原始尺寸的 PNG。当前姿势可见的区域还能反查舞台。
- **分析** 采样一帧，列出主体骨架、动画、网格、纹理和异常项，并可下载 Markdown 报告。绘制次数及切换次数来自这一帧的舞台 WebGL 调用。图集利用率按打包矩形的并集计算，显存按 RGBA8 原图估算。换姿势后可重新采样。
- **对比** 可从文件列表加入同一运行时版本的资源，或创建当前骨架的副本。选择并排、按原点叠加或像素差异，按秒数或动作进度同步，也可独立播放。粉橙色标记舞台渲染差异，灰色表示匹配。**分析资源差异** 单独比较骨架结构、动画时长、图集和解码后的贴图像素。
- **工作区** 可折叠两侧面板，拖动边缘调宽，双击边缘恢复默认宽度。浏览器会记住面板布局。多动作时可搜索并用 ↑ ↓ 和回车选择。时间轴可用 ± 或 Ctrl + 滚轮放大至 16 倍。点击缩放百分比恢复 100%，**适应** 为当前姿势取景。按 H 切换纯净预览，Esc 退出。

## 图片和动画导出

**当前帧 PNG** 保存当前姿势。PNG 序列和 GIF 默认 30 FPS，在 **帧范围与合成** 中可设置独立的 1–60 FPS。帧号从 0 开始，包含结束帧，结束帧留空时导出到动作末尾。**预估** 会计算最大画面尺寸、总帧数和像素缓冲用量，实际进程内存还受浏览器和编码器影响。

默认导出主体，可额外勾选可见挂件和事件绑定特效。参考背景、手动预览特效、对比副本和调试图层不参与导出。批量模式为每段动作单独取景。遇到已有同名文件或目录时自动追加序号。导出期间请保持页面在前台，点 **取消** 或按 Esc 可停止，已完成的文件会保留。

## 在骨骼上挂载 Spine

1. 选中主骨架，在右侧 **骨骼层级** 中点选一根骨骼，再点 **挂载 Spine**。可以从左侧已加载的骨架中选择，也可以用资源旁的 **＋** 添加文件。一个挂点可以挂多个骨架。
2. 选择动画和皮肤，调整偏移、缩放、旋转和主体前后层级。画面实时预览，取消会撤销本次编辑。默认跟随骨骼的旋转、缩放和主动画时间。关闭 **同步时间轴** 后，挂件按自己的进度播放，仍随播放器暂停。
   - **位置基准** 默认使用 **挂点原点**。选 **主 Spine 原点** 或在该模式下更换挂点时，查看器按当前姿势计算一次挂点到主骨架原点的偏移。之后挂点移动多少，挂件就移动多少。X/Y 可沿红绿坐标轴额外微调。配置会保存自动偏移，旧配置缺少该值时按导入时的姿势补算。
3. 点骨骼下的挂件名称重新编辑。可单独隐藏或显示，点 **×** 移除。
4. 切换主骨架或重新解包贴图时，查看器按文件组暂存并恢复已确认的挂件。清空列表或刷新页面前，点搜索栏旁的下载图标保存 `.attachments.json`。配置只记录挂载关系和参数。恢复时先加载原资源并选中主骨架，再点上传图标导入配置。成功导入会替换当前挂件。

主骨架和挂件须使用相同的 Spine 主、次版本，例如同为 3.8.x。3.6 和 3.7 仅支持 JSON。

## 从链接自动预览

页面地址里带上 http(s) 链接时，打开后会直接拉取并预览，不用再选文件。没有这些参数时，仍然是原来的手动打开文件夹。

只接受 `http:` 和 `https:`。`file:`、`javascript:`、`blob:` 以及其他协议会被拒绝，页面不会去读本机磁盘。链接可以是本机（`127.0.0.1`、`localhost`）、局域网或远程服务器，只要当前浏览器访问得到。

### `?spine=`（推荐）

`spine` 的值是一整段 URL，需要用 `encodeURIComponent` 编进页面查询串。本地服务自己的 `?` 和 `&` 属于那段 URL，不是查看器的参数。

本地页面可以这样打开查看器：

```html
<a id="open">预览 Spine</a>
<script>
  var spine = "http://127.0.0.1:8932/spine-file?dir="
    + encodeURIComponent("remoteAssets/operation/cn/spine/shiJi")
    + "&name=";
  document.getElementById("open").href =
    "https://cimxin.github.io/SpineWebViewer/?spine=" + encodeURIComponent(spine);
</script>
```

编出来的地址是：

```text
https://cimxin.github.io/SpineWebViewer/?spine=http%3A%2F%2F127.0.0.1%3A8932%2Fspine-file%3Fdir%3DremoteAssets%252Foperation%252Fcn%252Fspine%252FshiJi%26name%3D
```

`name` 即使为空也要保留。查看器会把这一整段当成文件接口：目录名的最后一段（这里是 `shiJi`）当作文件名主干，再请求同一个地址并把 `name` 设成 `shiJi.skel` / `shiJi.json`、`shiJi.atlas` 以及图集里的每一页贴图。多页图集的每一页都相对于这条 atlas / spine 地址，不会跑去查看器自己的域名。

这条接口的第一次响应可以是：

- 单个骨架、图集或贴图
- JSON 文件列表（字符串数组，或带 `files` / `skel` / `atlas` / `images` 的对象）
- HTML 目录列表
- 包含成套文件的 zip

静态文件同样用 `spine`，值指向 `.skel` 或 `.json`。同目录下的 `.atlas` 和贴图按相对路径补齐。也可以直接指向会列出文件的目录 URL。

```text
https://cimxin.github.io/SpineWebViewer/?spine=http%3A%2F%2F127.0.0.1%3A8932%2Fhero%2Fhero.skel
```

### `skel` / `json` + `atlas`

已经知道骨架和图集的地址时，可以分成两个查看器参数（各自都要编码）：

```html
<script>
  var skel = "http://127.0.0.1:8932/hero/hero.skel";
  var atlas = "http://127.0.0.1:8932/hero/hero.atlas";
  var href = "https://cimxin.github.io/SpineWebViewer/?skel="
    + encodeURIComponent(skel) + "&atlas=" + encodeURIComponent(atlas);
</script>
```

JSON 骨架把 `skel` 换成 `json`。图集页相对于 atlas 的地址解析，多页也会逐张拉取。同时带了 `spine` 时，以 `spine` 为准。

### 本地静态服务要带 CORS

浏览器是从 `https://cimxin.github.io` 上的页面去 `fetch` 你的地址。失败时页面顶部会给出可关闭的提示（中英文都会写清楚），而不是 `alert`。本地服务必须返回 `Access-Control-Allow-Origin`，允许本页来源（至少 `https://cimxin.github.io`，或 `*`），并且这个 URL 要能在当前浏览器里打开。

`python -m http.server` 默认不发送 CORS 头，这样预览会失败。下面这个脚本在当前目录提供静态文件，并加上 CORS：

```python
#!/usr/bin/env python3
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8932), Handler).serve_forever()
```

把 `hero.skel`、`hero.atlas`、`hero.png` 放在启动目录里，用本地网页打开上面的 `?spine=` 或 `?skel=&atlas=` 链接即可。关掉这个进程即停止服务。

## 支持的 Spine 版本

| 版本 | 来源 | 当前钉住的发布 |
| --- | --- | --- |
| 3.6 | [spine-runtimes](https://github.com/EsotericSoftware/spine-runtimes) 标签里的 `spine-ts/build/spine-webgl.js` | `3.6.53` |
| 3.7 | 同上 | `3.7.94` |
| 3.8 | 同上 | `3.8.95` |
| 4.0 | npm `@esotericsoftware/spine-webgl` 的 `dist/iife/spine-webgl.js` | `4.0.31` |
| 4.1 | 同上 | `4.1.55` |
| 4.2 | 同上 | `4.2.119` |

运行时与许可文件位于 `public/vendor/spine/<版本>/`，清单见 `public/vendor/spine/versions.json`。查看器并行加载运行时和对应适配器，分版本缓存，仅激活最新选择的版本。

3.6 / 3.7 的官方 Web 运行时没有完整的二进制解析器。这两个版本请导出 JSON。3.8 及以上 JSON 和二进制都可以。

## 更新运行时

编辑 `scripts/fetch-runtimes.mjs` 里的标签或 npm 版本（同一条主版本线内的补丁，例如把 `4.2.119` 换成更新的 `4.2.x`），然后：

```bash
npm run fetch-runtimes
```

脚本会重新下载 IIFE / 预构建文件和许可证，并重写 `versions.json`。同一主版本的导出格式兼容；若 Esoteric 改了 WebGL 类名，需要对照 `public/runtime/logic/logic_*.js` 里的 `spine.*` 调用一起改。

官方仓库：<https://github.com/EsotericSoftware/spine-runtimes>  
4.x 的浏览器包说明：<https://github.com/EsotericSoftware/spine-runtimes/blob/4.2/spine-ts/README.md>

## 目录

```
index.html                 页面入口
src/main.js                Vite 入口，按顺序加载各模块
src/i18n/i18n.js           中英文文案与语言切换
src/styles/app.css         界面样式
src/state/globals.js       全局配置与颜色 / 日志
src/files/file-handler.js  文件夹扫描、拖放、收藏数据
src/loader/spine-loader.js 版本识别，加载官方运行时
src/loader/remote-spine.js 查询串里的 http(s) 地址自动加载
src/viewer/                播放、镜头背景、骨骼调试、多轨道
src/effects/               事件与序列帧特效
src/export/                PNG、GIF 导出及未开放的 WebM 实现
src/config/                本地设置记忆
src/boot.js                启动时的界面初始化
public/vendor/spine/       官方 spine-webgl 运行时
public/runtime/logic/      各版本加载与渲染适配
public/vendor/gif/         gif.js 与 worker
```

## 许可

查看器业务代码改编自参考播放器。Spine 运行时使用 [Spine Runtimes License](http://esotericsoftware.com/spine-runtimes-license)，每个版本目录下有一份 `LICENSE`。使用这些运行时需要遵守 Esoteric Software 的许可条款（通常需要有效的 Spine 编辑器许可）。gif.js 以其仓库中的 MIT 许可发布。
