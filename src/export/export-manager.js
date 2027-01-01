import { prepareLayers, effectBounds, paintEffects } from "./composition.js";
import { streamGif } from "./gif-stream.js";

const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
const field = name => document.getElementById("export-" + name);

function settings(still) {
    const scale = Number(field("scale").value);
    const fps = still ? 30 : Number(field("fps").value);
    const start = still ? 0 : Number(field("start").value || 0);
    const end = still || !field("end").value ? Infinity : Number(field("end").value);
    if (!(scale >= 0.1 && scale <= 5)) throw new Error(window.t("export.invalidSize"));
    if (!Number.isInteger(fps) || fps < 1 || fps > 60) throw new Error(window.t("export.fpsError"));
    const invalidRange = !still && (field("start").validity?.badInput || field("end").validity?.badInput);
    if (invalidRange || !Number.isSafeInteger(start) || start < 0 || end < start || (end !== Infinity && !Number.isSafeInteger(end))) {
        throw new Error(window.t("export.rangeError"));
    }
    return {
        still, scale, fps, start, end,
        prefix: fileStem(field("prefix").value), digits: Number(field("digits").value),
        batch: !still && field("batch").checked, mounts: field("mounts").checked, effects: field("effects").checked,
    };
}

function clipsFor(skeleton, { still, batch, fps, start, end }) {
    if (still) return [{ animation: null, count: 1, firstTime: window.animControl.currentTime }];
    const selected = batch ? skeleton.data.animations : [window.animationState.tracks[0]?.animation];
    const clips = [];
    for (const animation of selected) {
        if (!animation || !Number.isFinite(animation.duration) || animation.duration <= 0) continue;
        // 排除 Float32 尾数造成的额外一帧。起止均为从 0 开始的帧号，包含结束帧。
        const raw = animation.duration * fps;
        const length = Math.max(1, Math.ceil(raw - raw * 2 ** -24));
        const count = Math.min(length, end + 1) - start;
        if (count > 0) clips.push({ animation, count, firstTime: start / fps });
    }
    if (!clips.length) throw new Error(window.t(start ? "export.noRange" : "export.noAnimation"));
    return clips;
}

function fileStem(name) {
    const stem = name.normalize().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().replace(/[. ]+$/, "") || "anim";
    return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem) ? "_" + stem : stem;
}

// 遍历一次目标目录。序列任一帧重名都改整组前缀，不混入上次导出的目录或序列。
async function assignNames(directory, plans, options, format, checkActive) {
    const used = new Set();
    for await (const name of directory.keys()) {
        checkActive();
        used.add(name.normalize().toLowerCase());
    }
    for (const plan of plans) {
        const folder = format === "png" && options.batch;
        const anim = fileStem(plan.animation?.name || "frame");
        let stem = options.prefix;
        if (folder) stem = anim;
        else if (options.batch || options.still) stem += "_" + anim;
        const extension = format === "gif" ? ".gif" : ".webm";
        const filename = (base, index) => {
            if (options.still) return base + ".png";
            if (format !== "png") return base + extension;
            return base + "_" + String(options.start + index).padStart(options.digits, "0") + ".png";
        };
        const exists = base => {
            if (folder) return used.has(base.toLowerCase());
            const count = format === "png" ? plan.count : 1;
            for (let i = 0; i < count; i++) if (used.has(filename(base, i).toLowerCase())) return true;
            return false;
        };
        let base = stem;
        for (let n = 2; exists(base); n++) base = stem + "_" + n;
        used.add((folder ? base : filename(base, 0)).toLowerCase());
        plan.folder = folder ? base : null;
        plan.filename = index => filename(base, index);
    }
}

// 透明底上混合后的 RGB 已包含透明度，即使源贴图为直通格式也是如此。
// 舞台的 WebGL 上下文标记为 premultipliedAlpha:false，直接 toBlob 会把暗下来的 RGB 当成原色。
function frameReader(gl, plan, scene, format) {
    const { width, height, bounds, scale } = plan;
    const output = document.createElement("canvas");
    output.width = width;
    output.height = height;
    const ctx = output.getContext("2d");
    if (!ctx) throw new Error(window.t("export.encodeFailed"));
    const image = ctx.createImageData(width, height);
    const rgba = image.data;
    // 复用一份帧缓冲和一行暂存。readPixels 自下而上，ImageData 自上而下。
    const pixels = new Uint8Array(rgba.buffer);
    const stride = width * 4;
    const row = new Uint8Array(stride);
    return () => {
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        for (let top = 0, bottom = pixels.length - stride; top < bottom; top += stride, bottom -= stride) {
            row.set(pixels.subarray(top, top + stride));
            pixels.copyWithin(top, bottom, bottom + stride);
            pixels.set(row, bottom);
        }
        for (let i = 0; i < rgba.length; i += 4) {
            // 延续旧版 GIF 的高亮处理。叠加混合的局部 RGB 峰值可以高于 Alpha。
            if (format === "gif") rgba[i + 3] = Math.max(rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]);
            const alpha = rgba[i + 3];
            if (!alpha || alpha === 255) continue;
            const factor = 255 / alpha;
            rgba[i] *= factor;
            rgba[i + 1] *= factor;
            rgba[i + 2] *= factor;
        }
        // GIF 的 worker 会接管传入缓冲；保留帧读取器的可复用缓冲。
        if (format === "gif" && !scene.effects.length) return rgba.slice();
        ctx.putImageData(image, 0, 0);
        if (scene.effects.length) paintEffects(ctx, scene.effects, bounds, scale);
        if (format === "gif") return ctx.getImageData(0, 0, width, height).data;
        return new Promise(resolve => output.toBlob(resolve, "image/png"));
    };
}

async function writeOutput(directory, name, write, checkActive) {
    checkActive();
    const handle = await directory.getFileHandle(name, { create: true });
    let stream;
    try {
        checkActive();
        stream = await handle.createWritable();
        checkActive();
        await write(stream);
        checkActive();
        await stream.close();
    } catch (error) {
        try { await stream?.abort(); } catch { /* 流可能已关闭。 */ }
        // 目录句柄在打开写入流之前会创建空文件。只清理本任务未成功写入的占位符。
        try {
            const file = await handle.getFile();
            if (!file.size && await handle.isSameEntry(await directory.getFileHandle(name))) {
                await directory.removeEntry(name);
            }
        } catch { /* 保留原错误 */ }
        throw error;
    }
}

// 保留原轨道、队列、物理状态和事件监听。导出只共享骨架数据、皮肤和贴图。
function createScene(model, animation) {
    if (!animation) return { still: true, skeleton: model, state: window.animationState };
    const { spine, animationState } = window;
    const skeleton = new spine.Skeleton(model.data);
    if (model.skin) skeleton.setSkin(model.skin);
    skeleton.setToSetupPose();
    skeleton.color.setFromColor(model.color);
    for (const key of ["x", "y", "scaleX", "scaleY", "flipX", "flipY"]) {
        if (key in model) skeleton[key] = model[key];
    }
    skeleton.updateWorldTransform(spine.Physics?.reset);

    const state = new spine.AnimationState(animationState.data);
    state.setAnimationWith(0, animation, false);
    // 叠加轨道和预览拖动时间轴时一样，保持当前时间和权重。
    animationState.tracks.forEach((track, index) => {
        if (!index || !track?.animation) return;
        const extra = state.setAnimationWith(index, track.animation, track.loop);
        extra.trackTime = track.trackTime;
        extra.alpha = track.alpha;
    });
    return { skeleton, state };
}

function exportCamera() {
    // 4.0/4.1 的 OrthoCamera.zoom 是放大倍率的倒数。
    const camera = window.spineInstance.renderer?.camera;
    if (camera) {
        const { x, y } = camera.position;
        const { zoom, viewportWidth, viewportHeight } = camera;
        function set(cx, cy, z, width, height) {
            camera.position.x = cx;
            camera.position.y = cy;
            camera.zoom = z;
            camera.viewportWidth = width;
            camera.viewportHeight = height;
            camera.update();
        }
        return {
            frame: (x, y, scale, w, h) => set(x, y, 1 / scale, w, h),
            restore: () => set(x, y, zoom, viewportWidth, viewportHeight),
        };
    }
    // 使用当前运行时识别相机，避免读到上一个版本遗留的全局变量。
    if (window.spine.Physics) {
        const camera = window.cam42;
        const saved = { ...camera };
        return {
            frame: (x, y, zoom) => Object.assign(camera, { x, y, zoom }),
            restore: () => Object.assign(camera, saved),
        };
    }
    const { camX, camY, camZoom } = window;
    return {
        frame: (camX, camY, camZoom) => Object.assign(window, { camX, camY, camZoom }),
        restore: () => Object.assign(window, { camX, camY, camZoom }),
    };
}

// 从起点逐帧预热 4.2 的物理约束，保证片段与整段相同帧号的结果一致。
async function initScene(clip, options, checkActive) {
    const scene = createScene(window.skeleton, clip.animation);
    window.viewerConfig.exportScene = scene;
    prepareLayers(scene, options, clip.firstTime);
    const ctrl = window.animControl;
    ctrl.targetTime = clip.firstTime;
    if (!scene.still && options.start && window.spine.Physics) {
        let start = performance.now();
        for (let i = 0; i < options.start; i++) {
            ctrl.targetTime = i / options.fps;
            ctrl.applyFrame(scene.skeleton, scene.state, 0);
            scene.skeleton.update(1 / options.fps);
            if (performance.now() - start > 16) {
                await nextFrame();
                checkActive();
                start = performance.now();
            }
        }
        ctrl.targetTime = clip.firstTime;
    }
    return scene;
}

function selectFrame(scene, clip, fps, index) {
    if (index && window.spine.Physics) scene.skeleton.update(1 / fps);
    window.animControl.targetTime = clip.firstTime + index / fps;
}

// 预扫描只计算姿势和包围盒，覆盖挂件及事件层的旋转、缩放和位移。
async function measure(clip, options, checkActive, progress) {
    const scene = await initScene(clip, options, checkActive);
    checkActive();
    const offset = new window.spine.Vector2(), size = new window.spine.Vector2(), vertices = [];
    let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
    function include(x, y) {
        left = Math.min(left, x);
        bottom = Math.min(bottom, y);
        right = Math.max(right, x);
        top = Math.max(top, y);
    }
    function includeModel(model) {
        model.getBounds(offset, size, vertices);
        if (size.x <= 0 || size.y <= 0) return;
        include(offset.x, offset.y);
        include(offset.x + size.x, offset.y + size.y);
    }
    let lastYield = performance.now();
    for (let i = 0; i < clip.count; i++) {
        selectFrame(scene, clip, options.fps, i);
        window.animControl.applyFrame(scene.skeleton, scene.state, 0);
        includeModel(scene.skeleton);
        scene.drawAttachments("back", includeModel);
        scene.drawAttachments("front", includeModel);
        effectBounds(scene.effects, include);
        if (performance.now() - lastYield > 16) {
            progress(i + 1);
            await nextFrame();
            checkActive();
            lastYield = performance.now();
        }
    }
    const bounds = left === Infinity ? { x: 0, y: 100, width: 200, height: 200 }
        : { x: (left + right) / 2, y: (bottom + top) / 2, width: right - left + 20, height: top - bottom + 20 };
    const { scale, fps } = options;
    const width = Math.ceil(bounds.width * scale / 2) * 2;
    const height = Math.ceil(bounds.height * scale / 2) * 2;
    return { ...clip, bounds, width, height, scale, fps };
}

function estimateText(plan, frames, format) {
    // 帧缓存、画布及暂存像素的量级估计，不包含模型纹理和浏览器内部开销。
    const bytes = plan.width * plan.height * 4 * (format === "gif" ? 6 : 4);
    return window.t("export.summary", {
        w: plan.width, h: plan.height, n: frames, mb: bytes < 104858 ? "< 0.1" : (bytes / 1048576).toFixed(1),
    });
}

export async function exportSequence(root, format, { still = false, estimate = false, signal } = {}) {
    const { skeleton, animControl: ctrl, viewerConfig: config, spineInstance } = window;
    if (config.isExporting) return;
    const options = settings(still);
    const clips = clipsFor(skeleton, options);
    const total = clips.reduce((sum, clip) => sum + clip.count, 0);
    const canvas = document.getElementById("canvas");
    const { width, height } = canvas;
    const camera = exportCamera();
    const title = field("modal").querySelector("h2");
    const status = field("status");
    const progress = percent => { field("progress-fill").style.width = percent + "%"; };
    const { isScrubbing, targetTime } = ctrl;
    const gl = spineInstance.gl;
    const limit = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    function checkActive() {
        signal?.throwIfAborted();
        if (window.skeleton !== skeleton || window.spineInstance !== spineInstance) {
            throw new Error(window.t("export.interrupted"));
        }
        if (gl.isContextLost()) throw new Error(window.t("export.encodeFailed"));
    }

    checkActive();
    config.isExporting = true;
    ctrl.isScrubbing = true;
    try {
        ctrl.invalidate?.();
        title.textContent = window.t("export.measuring");
        const plans = [];
        let measured = 0;
        for (const clip of clips) {
            status.textContent = clip.animation?.name || window.t("export.still");
            const plan = await measure(clip, options, checkActive,
                n => progress((measured + n) / total * (estimate ? 100 : 30)));
            checkActive();
            const { width: w, height: h } = plan;
            if (!(w > 0 && h > 0 && w <= limit[0] && h <= limit[1])) throw new Error(window.t("export.invalidSize"));
            measured += clip.count;
            plans.push(plan);
        }
        const largest = plans.reduce((a, b) => a.width * a.height > b.width * b.height ? a : b);
        const summary = estimateText(largest, total, format);
        if (estimate) return { summary, plans };
        await assignNames(root, plans, options, format, checkActive);
        checkActive();
        let completed = 0;
        for (const plan of plans) {
            const { width: w, height: h, bounds, count, fps } = plan;
            title.textContent = window.t("export.running", { name: plan.animation?.name || window.t("export.still") });
            canvas.width = w;
            canvas.height = h;
            if (gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h) throw new Error(window.t("export.invalidSize"));
            camera.frame(bounds.x, bounds.y, options.scale, w, h);
            const scene = await initScene(plan, options, checkActive);
            checkActive();
            async function render(index) {
                checkActive();
                selectFrame(scene, plan, fps, index);
                await nextFrame();
                checkActive();
                scene.sampleLayers(ctrl.targetTime);
                status.textContent = (completed + index + 1) + " / " + total + " · " + w + " × " + h;
                progress(30 + (completed + index + 1) / total * 70);
            }
            if (format === "png" || format === "gif") {
                const read = frameReader(gl, plan, scene, format);
                if (format === "png") {
                    const directory = plan.folder ? await root.getDirectoryHandle(plan.folder, { create: true }) : root;
                    for (let i = 0; i < count; i++) {
                        await render(i);
                        const png = await read();
                        if (!png) throw new Error(window.t("export.encodeFailed"));
                        await writeOutput(directory, plan.filename(i), stream => stream.write(png), checkActive);
                    }
                } else {
                    await writeOutput(root, plan.filename(0), stream =>
                        streamGif(stream, plan, read, render, checkActive, signal), checkActive);
                }
            } else {
                const data = await encodeWebM(canvas, format, count, render, fps);
                await writeOutput(root, plan.filename(0), stream => stream.write(data), checkActive);
            }
            completed += count;
        }
        checkActive();
        return { summary, plans };
    } finally {
        // 切换骨架时加载器会解除导出状态。旧的异步任务不能清掉新任务。
        if (window.skeleton === skeleton && window.spineInstance === spineInstance) {
            config.exportScene = null;
            config.isExporting = false;
            Object.assign(ctrl, { isScrubbing, targetTime });
            if (!estimate) {
                canvas.width = width;
                canvas.height = height;
                camera.restore();
            }
            ctrl.invalidate?.();
        }
    }
}

async function encodeWebM(canvas, format, count, render, fps) {
    if (format === "webm-v9-pro") {
        if (!window.VideoEncoder) throw new Error(window.t("export.noWebCodecs"));
        const { WebMMuxer } = await import("./webm-muxer.js");
        const { width, height } = canvas;
        const muxer = new WebMMuxer({ video: { codec: "V_VP9", width, height, frameRate: fps, alpha: true } });
        let failure;
        const encoder = new VideoEncoder({
            output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
            error: error => { failure = error; },
        });
        try {
            encoder.configure({
                codec: "vp09.00.50.08", width, height, bitrate: 8000000,
                alpha: "keep", hardwareAcceleration: "prefer-software",
            });
            for (let i = 0; i < count; i++) {
                await render(i);
                if (failure) throw failure;
                const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), alpha: "keep" });
                try {
                    encoder.encode(frame, { keyFrame: i % fps === 0 });
                } finally {
                    frame.close();
                }
            }
            await encoder.flush();
            return muxer.finalize();
        } finally {
            if (encoder.state !== "closed") encoder.close();
        }
    }

    const stream = canvas.captureStream(fps);
    let recorder;
    try {
        recorder = new MediaRecorder(stream, {
            mimeType: "video/webm; codecs=vp8", videoBitsPerSecond: 5000000,
        });
        const chunks = [];
        let failure;
        const stopped = new Promise(resolve => { recorder.onstop = resolve; });
        recorder.onerror = event => { failure = event.error || new Error(window.t("export.encodeFailed")); };
        recorder.ondataavailable = event => chunks.push(event.data);
        recorder.start();
        const start = performance.now();
        for (let i = 0; i < count; i++) {
            await render(i);
            if (failure) throw failure;
            const delay = start + (i + 1) * 1000 / fps - performance.now();
            if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
        }
        recorder.stop();
        await stopped;
        if (failure) throw failure;
        return new Blob(chunks, { type: "video/webm" });
    } finally {
        if (recorder && recorder.state !== "inactive") recorder.stop();
        for (const track of stream.getTracks()) track.stop();
    }
}
