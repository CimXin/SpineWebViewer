# Spine Web Viewer

## Documentation

- English: this file (README.en.md)
- 中文：[README.md](./README.md)

A static web viewer for previewing Spine animations locally. The interface is a black-and-white TypeSafe-style layout. Playback is adapted from Spine Player 3.0: open a folder, a skeleton list (search / favorites), play and scrub the timeline, step forward / back one frame, pan and zoom the camera, mix skins, extra tracks, bone debug draw, events, frame-sequence effect bindings, a reference background, color controls, and PNG sequence / GIF export. A switch at the bottom-left of the page toggles Chinese and English. Chinese is the default.

The runtimes are not the old `spine-webgl-*.js` files dropped in from a previous archive. Each version is fetched from Esoteric Software’s official releases. The version adapters (`public/runtime/logic/`) still use the reference player’s load and render code for each WebGL API.

## Interface preview

The page as it looks locally, with the English UI. The skeleton on the stage is the official Spine character spineboy, playing idle. **中文 | EN** at the bottom-left switches the language. The Chinese UI is in [README.md](./README.md).

**Start page.** Click “Open animation folder” and choose the directory that contains the skeleton, atlas, and textures.

![Start page: open an animation folder](docs/screenshots/en-home.png)

**Main view.** The file list is on the left, the stage (origin axes on by default) is in the center, the animation inspector is on the right, and the transport sits along the bottom.

![Main view: file list, stage, inspector, and transport](docs/screenshots/en-main.png)

**Hierarchy.** Open Hierarchy on the right. Click a bone to mark it on the stage.

![Hierarchy: select a bone](docs/screenshots/en-hierarchy.png)

## Online preview

<https://cimxin.github.io/SpineWebViewer/>

After a push to `main`, GitHub Actions (`.github/workflows/pages.yml`) runs `npm ci`, `npm test` and `npm run build`, then deploys `dist/` to GitHub Pages. That build sets the Vite `base` to `/SpineWebViewer/`, so scripts, styles, and the Spine runtimes load from that subpath. A local `npm run build` and the release zip do not set `PAGES_BASE`. They keep the relative base `./`, so the unpacked folder can be opened with the start script from any directory.

If the deployment succeeds but the site does not open, go to **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.

## Download and run

[Download Spine Web Viewer v1.1.0](https://github.com/CimXin/SpineWebViewer/releases/download/v1.1.0/SpineWebViewer-v1.1.0.zip)

v1.1.0 adds [stage tools](#stage-tools), [bone attachments](#attach-a-spine-skeleton-to-a-bone) and [frame range exports](#image-and-animation-export). See the [release notes](https://github.com/CimXin/SpineWebViewer/releases/tag/v1.1.0) for details.

1. Download `SpineWebViewer-v1.1.0.zip` and unpack it.
2. Use the start script to open the viewer on localhost. Browser restrictions on `file://` can block module loading and folder selection.
3. Open the page with the start script in the unpacked folder (it serves the page locally and opens a browser):
   - Windows: double-click `Start-Windows.bat`. It uses Python when Python is installed, otherwise the built-in PowerShell. Node is not required.
   - macOS: double-click `Start-Mac.command` (if the system blocks it, right-click the file and choose Open).
   - Linux: from the unpacked folder, run `bash Start-Linux.sh`.
4. In the page, click **Open animation folder** and select the folder that contains the `.json` or `.skel`, the `.atlas`, and the textures. Opening another folder appends to the list on the left. **Clear list** removes those entries. After something is loaded, **Add files** on the left can append one more set. See “Load a local animation” below.

Close the start-script window to stop the server. `OPEN.txt` in the archive is the same note.

Build that zip from source:

```bash
npm install
npm run package
```

`npm run build` writes a relative-path `dist/` (Spine runtimes and the start scripts). `npm run package` packs it as `release/SpineWebViewer-v1.1.0.zip`.

## Environment

Developing from source needs Node.js 18 or newer. The release archive above does not need Node.

Use Chrome or Edge. Folder picking and the export directory use the browser file APIs, so the page must be opened through the start script, `npm run dev`, or another local static server.

## Install and run

```bash
npm install
npm run dev
```

Open the address printed in the terminal (by default `http://localhost:5173`).

Run `npm test` to check imports, runtime switching, playback, attachments, debug tools and exports. The [review report](./docs/project-review.md) records the separate browser checks.

Build for production with the following command.

```bash
npm run build
npm run preview
```

`dist/` is a deployable static site. Assets use relative paths, and the folder includes `Start-Windows.bat`, `Start-Mac.command`, and `Start-Linux.sh`. Host it with any static server, for example:

```bash
npx vite preview
# or
npx serve dist
```

The only dependency in `package.json` is Vite, used for development. There is no UI framework and no extra runtime npm package. GIF encoding uses [gif.js 0.2.0](https://github.com/jnordberg/gif.js), shipped with the reference player (`public/vendor/gif/`).

## Load a local animation

1. **Open animation folder** (or drop a folder on the page) scans every skeleton in that directory and appends them to the list on the left. The start page has only that button.
2. After a load, **Add files** on the left appends another set. In one file picker, select the skeleton data (`.json` / `.json.txt` or `.skel` / `.skel.bytes`) together with that set’s `.atlas` (or `.atlas.txt`) and textures. The browser does not hand the page files you left unselected, so a skeleton file alone cannot be matched to an atlas and textures. If that selection contains one skeleton, the selected atlas and textures are used even when the names do not match exactly. If it contains several skeletons, atlases and textures are matched by file name.
3. Each set needs at least:
   - Skeleton data: `.json` / `.json.txt`, or `.skel` / `.skel.bytes`
   - Atlas: `.atlas` or `.atlas.txt`
   - Textures can use `.png`, `.jpg`, `.jpeg` or `.webp`.
4. The viewer skips duplicates by path, size and modification time across the skeleton, atlas and textures. Updating a texture alone lets you import a second version. For atlas pages such as `a/page.png` and `b/page.png`, open the whole folder to preserve relative paths. **Clear list** releases the current stage and resets search and filters. Saved favorites remain available.
5. The list can be searched, and the star marks a favorite. Click an item to preview it.
6. The version is read from the JSON `skeleton.spine` field or from the binary header. The control at the bottom-right can also force 3.6, 3.7, 3.8, 4.0, 4.1, or 4.2.

Press Space or use the play button to pause and resume. Drag the timeline to scrub. **Step back** and **Step forward** move one frame at the preview frame rate and leave playback paused. Use **A** or Left Arrow to step back and **D** or Right Arrow to step forward.

Drag with the left mouse button to pan, use the wheel to zoom, and click **Reset view** to restore the camera. The axes button on the stage toolbar toggles the red X and green Y axes, shown by default. Premultiply alpha (PMA) starts off. Enable it in the animation panel if needed. In **Hierarchy**, click a bone to highlight it on the stage and click again to clear the highlight.

Language: **中文 | EN** is at the bottom-left of the page. The first visit is Chinese. The choice is stored in `localStorage` under `spine-viewer-lang` and kept across reloads. The browser tab title is 「Spine查看器」 in Chinese and “Spine Viewer” in English.

## Stage tools

- **Pick** a visible part to find its slot, bone and atlas region. Hover to inspect, double-click to focus the bone, or drag a mounted skeleton to adjust its offset. Esc cancels the drag. The stage shows the pointer's world coordinates.
- **Atlas** lets you switch pages, search regions, inspect packed rectangles, trim offsets and rotation, and export a restored PNG at its original size. Visible regions link back to the stage.
- **Analyze** samples a frame and offers a Markdown report. Inspect the main skeleton, animations, meshes, textures and warnings. Draw calls and state changes cover the stage's WebGL submissions for that frame. Atlas usage counts overlapping rectangles once. Texture memory assumes RGBA8 at the original dimensions. Resample after changing the pose.
- **Compare** files for the same runtime version or add a copy of the current skeleton. Use side-by-side, origin-aligned overlay or pixel diff. Match seconds or normalized progress, or play independently. Pink and orange highlight changes in the rendered frame, with matches in gray. **Compare assets** checks skeleton structure, animation lengths, atlas regions and decoded texture pixels separately.
- **Layout** persists panel visibility and widths. Drag an edge to resize and double-click to reset. For multiple animations, search and use the arrow keys and Enter to select. Use ± or Ctrl + wheel to zoom the timeline up to 16×. Click the zoom percentage for 100%, or **Fit** to frame the pose. H toggles clean preview and Esc exits.

## Image and animation export

**Current frame PNG** captures the current pose. PNG sequences and GIFs default to 30 fps. Set an independent rate of 1–60 fps under **Frame range and layers**. Frame numbers start at zero and include the last frame. Leave the end blank to use the rest of the animation. **Estimate** measures the largest frame, total frame count and pixel buffers. Browser and encoder overhead varies.

Export the main skeleton alone or include visible attachments and event-bound effects. Reference backgrounds, manually previewed effects, comparison copies and debug layers are excluded. Batch export frames each animation separately. Name conflicts add a suffix to preserve previous files and folders. Keep the tab in the foreground. Click **Cancel** or press Esc to stop and keep completed files.

## Attach a Spine skeleton to a bone

1. Select the main skeleton. Under **Hierarchy**, select a bone and click **Attach Spine**. Pick a loaded skeleton or click **＋** to add files. A bone can hold multiple attachments.
2. Choose an animation, skin, offset, scale, rotation and layer. Changes preview live. Cancel restores the previous settings. Attachments follow bone rotation, scale and the main animation time by default. Turn off **Sync timeline** for independent playback that still respects pause.
   - **Origin** defaults to **Bone origin**. Selecting **Main skeleton origin** or changing bones in that mode captures the offset from the bone to the main origin in the current pose. The attachment then follows the bone’s movement. X/Y add an offset along the red and green axes. The setup saves the captured offset. Older setups without it use the pose at import time.
3. Click an attachment name in the tree to edit it. Hide or show each attachment separately, or click **×** to remove it.
4. Switching skeletons or toggling Unpack restores confirmed attachments for each file group. Before reloading the page or clearing the list, click the download icon beside the search field to save a `.attachments.json` file. It stores settings and references only. To restore, load the original files, select the main skeleton and click the upload icon. A successful import replaces the current attachments.

Use the same Spine major and minor version for both skeletons, such as 3.8.x. Versions 3.6 and 3.7 require JSON.

## Preview from a URL

If the page URL contains an http(s) link, the viewer fetches and previews that Spine as soon as it loads. No file picker. With none of these parameters, the page still opens a folder by hand, as before.

Only `http:` and `https:` are accepted. `file:`, `javascript:`, `blob:`, and any other scheme are rejected. The page does not read the local disk. The host can be this machine (`127.0.0.1`, `localhost`), a LAN address, or a remote server, as long as the current browser can reach it.

### `?spine=` (preferred)

The `spine` value is one whole URL. Put it in the page query with `encodeURIComponent`. A `?` or `&` inside that URL belongs to the local server, not to the viewer.

A local page can open the viewer like this:

```html
<a id="open">Preview Spine</a>
<script>
  var spine = "http://127.0.0.1:8932/spine-file?dir="
    + encodeURIComponent("remoteAssets/operation/cn/spine/shiJi")
    + "&name=";
  document.getElementById("open").href =
    "https://cimxin.github.io/SpineWebViewer/?spine=" + encodeURIComponent(spine);
</script>
```

The resulting address is:

```text
https://cimxin.github.io/SpineWebViewer/?spine=http%3A%2F%2F127.0.0.1%3A8932%2Fspine-file%3Fdir%3DremoteAssets%252Foperation%252Fcn%252Fspine%252FshiJi%26name%3D
```

Keep `name` even when it is empty. The viewer treats that whole string as a file API. It uses the last segment of the directory (`shiJi` here) as the file stem, then requests the same URL with `name` set to `shiJi.skel` / `shiJi.json`, `shiJi.atlas`, and each texture page named in the atlas. Every page of a multi-page atlas is resolved against that atlas / spine URL, not against the viewer’s own origin.

The first response from that API can be:

- a single skeleton, atlas, or texture
- a JSON file list (an array of strings, or an object with `files` / `skel` / `atlas` / `images`)
- an HTML directory listing
- a zip that contains the set

Static files use `spine` the same way. Point it at a `.skel` or `.json`. The `.atlas` and textures are filled in from the same directory. A directory URL that lists its files works too.

```text
https://cimxin.github.io/SpineWebViewer/?spine=http%3A%2F%2F127.0.0.1%3A8932%2Fhero%2Fhero.skel
```

### `skel` / `json` + `atlas`

When the skeleton and atlas URLs are already known, pass them as two viewer parameters. Encode each value:

```html
<script>
  var skel = "http://127.0.0.1:8932/hero/hero.skel";
  var atlas = "http://127.0.0.1:8932/hero/hero.atlas";
  var href = "https://cimxin.github.io/SpineWebViewer/?skel="
    + encodeURIComponent(skel) + "&atlas=" + encodeURIComponent(atlas);
</script>
```

For a JSON skeleton, use `json` instead of `skel`. Atlas pages resolve relative to the atlas URL, including every page of a multi-page atlas. If `spine` is also present, `spine` wins.

### The local static server must send CORS

The page on `https://cimxin.github.io` fetches your URL with `fetch`. On failure, a dismissible banner at the top explains the problem in Chinese and English. It does not use `alert`. The local server must send `Access-Control-Allow-Origin` allowing this page (at least `https://cimxin.github.io`, or `*`), and the URL must open from the current browser.

`python -m http.server` does not send CORS headers, so preview fails. This script serves the current directory and adds CORS:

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

Put `hero.skel`, `hero.atlas`, and `hero.png` in the directory you start it from, then open the `?spine=` or `?skel=&atlas=` link from a local page. Stop the process to stop the server.

## Supported Spine versions

| Version | Source | Pinned release |
| --- | --- | --- |
| 3.6 | `spine-ts/build/spine-webgl.js` from a [spine-runtimes](https://github.com/EsotericSoftware/spine-runtimes) tag | `3.6.53` |
| 3.7 | same | `3.7.94` |
| 3.8 | same | `3.8.95` |
| 4.0 | `dist/iife/spine-webgl.js` from the npm package `@esotericsoftware/spine-webgl` | `4.0.31` |
| 4.1 | same | `4.1.55` |
| 4.2 | same | `4.2.119` |

The files live alongside their licenses in `public/vendor/spine/<version>/`. See `public/vendor/spine/versions.json` for the manifest. The viewer loads the runtime and its adapter in parallel, caches each runtime separately, and activates the version for the latest selection.

The official web runtimes for 3.6 and 3.7 do not include a full binary parser. Export JSON for those versions. From 3.8 upward, both JSON and binary work.

## Update the runtimes

Edit the tag or npm version in `scripts/fetch-runtimes.mjs` (a patch on the same major line, for example replacing `4.2.119` with a newer `4.2.x`), then:

```bash
npm run fetch-runtimes
```

The script downloads the IIFE / prebuilt files and the licenses again, and rewrites `versions.json`. Export formats stay compatible within one major version. If Esoteric renames WebGL classes, update the `spine.*` calls in `public/runtime/logic/logic_*.js` to match.

Official repository: <https://github.com/EsotericSoftware/spine-runtimes>  
Browser package notes for 4.x: <https://github.com/EsotericSoftware/spine-runtimes/blob/4.2/spine-ts/README.md>

## Directory

```
index.html                 page entry
src/main.js                Vite entry; loads modules in order
src/i18n/i18n.js           Chinese and English strings, language switch
src/styles/app.css         UI styles
src/state/globals.js       shared config, colors, and the log
src/files/file-handler.js  folder scan, drag-and-drop, favorites
src/loader/spine-loader.js version detection and official runtime loading
src/loader/remote-spine.js  load an http(s) URL from the query string
src/viewer/                playback, camera, background, bone debug, extra tracks
src/effects/               events and frame-sequence effects
src/export/                PNG and GIF export, internal WebM code
src/config/                saved local settings
src/boot.js                UI setup at startup
public/vendor/spine/       official spine-webgl runtimes
public/runtime/logic/      per-version load and render adapters
public/vendor/gif/         gif.js and its worker
```

## License

The viewer code is adapted from the reference player. Spine runtimes use the [Spine Runtimes License](http://esotericsoftware.com/spine-runtimes-license). Each version directory includes a `LICENSE`. Using those runtimes means following Esoteric Software’s terms (typically a valid Spine editor license). gif.js is published under the MIT license in its own repository.
