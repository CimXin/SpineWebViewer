const FPS = 30;
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));

function frameCount(duration) {
    // 时间轴用 Float32 存秒数。消除半个尾数单位的舍入误差，避免 0.1 秒变成 4 帧。
    const frames = duration * FPS;
    return Math.max(1, Math.ceil(frames - frames * 2 ** -24));
}

function fileStem(name) {
    const stem = name.normalize().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().replace(/[. ]+$/, "") || "anim";
    return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem) ? "_" + stem : stem;
}

function uniqueName(name, used) {
    const stem = fileStem(name);
    let candidate = stem;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = stem + "_" + n;
    used.add(candidate.toLowerCase());
    return candidate;
}

// 透明底上混合后的 RGB 已包含透明度，即使源贴图为直通格式也是如此。
// 舞台的 WebGL 上下文标记为 premultipliedAlpha:false，直接 toBlob 会把暗下来的 RGB 当成原色。
function pngEncoder(gl, width, height) {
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
            const alpha = rgba[i + 3];
            if (!alpha || alpha === 255) continue;
            const factor = 255 / alpha;
            rgba[i] *= factor;
            rgba[i + 1] *= factor;
            rgba[i + 2] *= factor;
        }
        ctx.putImageData(image, 0, 0);
        return new Promise(resolve => output.toBlob(resolve, "image/png"));
    };
}

async function writeOutput(directory, name, data) {
    if (!data) throw new Error(window.t("export.encodeFailed"));
    const handle = await directory.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    try {
        await writable.write(data);
        await writable.close();
    } catch (error) {
        try { await writable.abort(); } catch { /* 流可能已关闭。 */ }
        throw error;
    }
}

// 保留原轨道、队列、物理状态和事件监听。导出只共享骨架数据、皮肤和贴图。
function createScene(model, animation) {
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

// 预扫描只计算姿势和包围盒，不必等待屏幕刷新或读取 WebGL 位图。
async function measure(scene, count, progress, checkActive) {
    const { skeleton } = scene;
    const offset = new window.spine.Vector2();
    const size = new window.spine.Vector2();
    const vertices = [];
    let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
    let lastYield = performance.now();
    for (let i = 0; i < count; i++) {
        if (i && window.spine.Physics) skeleton.update(1 / FPS);
        window.animControl.targetTime = i / FPS;
        window.animControl.applyFrame(skeleton, scene.state, 0);
        skeleton.getBounds(offset, size, vertices);
        if (size.x > 0 && size.y > 0) {
            left = Math.min(left, offset.x);
            bottom = Math.min(bottom, offset.y);
            right = Math.max(right, offset.x + size.x);
            top = Math.max(top, offset.y + size.y);
        }
        if (performance.now() - lastYield > 16) {
            progress(30 * (i + 1) / count);
            await nextFrame();
            checkActive();
            lastYield = performance.now();
        }
    }
    if (left === Infinity) return { x: 0, y: 100, width: 200, height: 200 };
    return { x: (left + right) / 2, y: (bottom + top) / 2, width: right - left + 20, height: top - bottom + 20 };
}

export async function exportSequence(rootDirHandle, format) {
    const { skeleton, animControl: ctrl, viewerConfig: config, spineInstance } = window;
    if (config.isExporting) return;
    const prefix = fileStem(document.getElementById("export-prefix").value);
    const digits = Number(document.getElementById("export-digits").value);
    const scale = Number(document.getElementById("export-scale").value);
    if (!(scale >= 0.1 && scale <= 5)) throw new Error(window.t("export.invalidSize"));
    const batch = document.getElementById("export-batch").checked;
    const selected = batch ? skeleton.data.animations : [window.animationState.tracks[0]?.animation];
    const animations = selected.filter(a => a && a.duration > 0 && Number.isFinite(a.duration));
    if (!animations.length) throw new Error(window.t("export.noAnimation"));

    const canvas = document.getElementById("canvas");
    const { width, height } = canvas;
    const camera = exportCamera();
    const modal = document.getElementById("export-modal");
    const title = modal.querySelector("h2");
    const fill = document.getElementById("export-progress-fill");
    const status = document.getElementById("export-status");
    const progress = percent => {
        if (window.spineInstance === spineInstance) fill.style.width = percent + "%";
    };
    const used = new Set();
    const { isScrubbing, targetTime } = ctrl;
    const gl = spineInstance.gl;
    const limit = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    function checkActive() {
        if (window.skeleton !== skeleton || window.spineInstance !== spineInstance) {
            throw new Error(window.t("export.interrupted"));
        }
        if (gl.isContextLost()) throw new Error(window.t("export.encodeFailed"));
    }

    config.isExporting = true;
    Object.assign(ctrl, { isScrubbing: true, targetTime: 0 });
    try {
        ctrl.invalidate?.();
        for (const [index, animation] of animations.entries()) {
            checkActive();
            const name = uniqueName(animation.name, used);
            const filePrefix = !batch ? prefix : format === "png" ? name : prefix + "_" + name;
            const count = frameCount(animation.duration);
            title.textContent = window.t("export.running", { name: filePrefix });
            status.textContent = window.t("export.progress", { i: index + 1, n: animations.length, name: animation.name });
            progress(0);
            config.exportScene = createScene(skeleton, animation);
            const bounds = await measure(config.exportScene, count, progress, checkActive);
            checkActive();
            const w = Math.ceil(bounds.width * scale / 2) * 2;
            const h = Math.ceil(bounds.height * scale / 2) * 2;
            if (!(w > 0 && h > 0 && w <= limit[0] && h <= limit[1])) {
                throw new Error(window.t("export.invalidSize"));
            }
            // 适配器导出时跳过舞台尺寸同步，批次中每个动作各自设置尺寸。
            canvas.width = w;
            canvas.height = h;
            if (gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h) {
                throw new Error(window.t("export.invalidSize"));
            }
            camera.frame(bounds.x, bounds.y, scale, w, h);

            // 用新的物理状态从首帧开始。适配器在导出时逐帧绘制，忽略预览帧率。
            const scene = createScene(skeleton, animation);
            config.exportScene = scene;
            ctrl.targetTime = 0;
            async function render(i) {
                checkActive();
                if (i && window.spine.Physics) scene.skeleton.update(1 / FPS);
                ctrl.targetTime = i / FPS;
                await nextFrame();
                checkActive();
                progress(30 + (i + 1) / count * (format === "gif" ? 40 : 70));
            }

            if (format === "png") {
                // 创建失败必须中止，回退到根目录会让多段动画写入同一文件。
                const directory = batch ? await rootDirHandle.getDirectoryHandle(name, { create: true }) : rootDirHandle;
                const encode = pngEncoder(gl, w, h);
                for (let i = 0; i < count; i++) {
                    await render(i);
                    const blob = await encode();
                    checkActive();
                    await writeOutput(directory, filePrefix + "_" + String(i).padStart(digits, "0") + ".png", blob);
                }
            } else {
                const gif = format === "gif";
                const data = gif
                    ? await encodeGif(gl, w, h, count, render, progress)
                    : await encodeWebM(canvas, format, count, render);
                checkActive();
                await writeOutput(rootDirHandle, filePrefix + (gif ? ".gif" : ".webm"), data);
            }
        }
        checkActive();
        progress(100);
        status.textContent = window.t("export.done");
        setTimeout(() => {
            if (!config.isExporting) modal.style.display = "none";
        }, 1000);
    } finally {
        // 切换骨架时加载器会解除导出状态。旧的异步任务不能清掉新任务。
        if (window.skeleton === skeleton && window.spineInstance === spineInstance) {
            config.exportScene = null;
            config.isExporting = false;
            Object.assign(ctrl, { isScrubbing, targetTime });
            canvas.width = width;
            canvas.height = height;
            camera.restore();
            ctrl.invalidate?.();
        }
    }
}

const bayer = [
    [ 0, 48, 12, 60,  3, 51, 15, 63 ],
    [32, 16, 44, 28, 35, 19, 47, 31 ],
    [ 8, 56,  4, 52, 11, 59,  7, 55 ],
    [40, 24, 36, 20, 43, 27, 39, 23 ],
    [ 2, 50, 14, 62,  1, 49, 13, 61 ],
    [34, 18, 46, 30, 33, 17, 45, 29 ],
    [10, 58,  6, 54,  9, 57,  5, 53 ],
    [42, 26, 38, 22, 41, 25, 37, 21 ],
];

// gif.js 保存 ImageData 引用。每帧直接填充独立缓冲区，免去 2D 画布写入及读回。
function gifFrame(pixels, width, height) {
    const image = new ImageData(width, height);
    const out = image.data;
    let dst = 0;
    for (let y = 0; y < height; y++) {
        let src = (height - 1 - y) * width * 4;
        for (let x = 0; x < width; x++, src += 4, dst += 4) {
            const r = pixels[src], g = pixels[src + 1], b = pixels[src + 2];
            const intensity = Math.max(pixels[src + 3], r, g, b);
            if (intensity < (bayer[y % 8][x % 8] + 0.5) * 4) {
                out[dst] = 255;
                out[dst + 2] = 255;
            } else {
                const factor = 255 / intensity;
                out[dst] = Math.floor(r * factor);
                out[dst + 1] = Math.floor(g * factor);
                out[dst + 2] = Math.floor(b * factor);
            }
            out[dst + 3] = 255;
        }
    }
    return image;
}

async function encodeGif(gl, width, height, count, render, progress) {
    const gif = new window.GIF({
        workers: 4, quality: 10, width, height,
        workerScript: (window.__ASSET_BASE__ || "/") + "vendor/gif/gif.worker.js",
        transparent: 0xff00ff,
    });
    const pixels = new Uint8Array(width * height * 4);
    for (let i = 0; i < count; i++) {
        await render(i);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        // GIF 时长精度为 10 ms，按累计时间取整避免 30 帧变成 900 ms。
        const ticks = Math.round((i + 1) * 100 / FPS) - Math.round(i * 100 / FPS);
        gif.addFrame(gifFrame(pixels, width, height), { delay: ticks * 10 });
    }
    // gif.js 0.2.0 不转发 worker 加载错误，完成后也不会终止空闲 worker。
    try {
        return await new Promise((resolve, reject) => {
            gif.on("finished", resolve);
            gif.on("progress", value => progress(70 + value * 30));
            gif.render();
            for (const worker of gif.activeWorkers) {
                worker.onerror = worker.onmessageerror = () => reject(new Error(window.t("export.encodeFailed")));
            }
        });
    } finally {
        for (const worker of [...gif.activeWorkers, ...gif.freeWorkers]) worker.terminate();
    }
}

async function encodeWebM(canvas, format, count, render) {
    if (format === "webm-v9-pro") {
        if (!window.VideoEncoder) throw new Error(window.t("export.noWebCodecs"));
        const { WebMMuxer } = await import("./webm-muxer.js");
        const { width, height } = canvas;
        const muxer = new WebMMuxer({ video: { codec: "V_VP9", width, height, frameRate: FPS, alpha: true } });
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
                const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / FPS), alpha: "keep" });
                try {
                    encoder.encode(frame, { keyFrame: i % FPS === 0 });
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

    const stream = canvas.captureStream(FPS);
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
            const delay = start + (i + 1) * 1000 / FPS - performance.now();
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
