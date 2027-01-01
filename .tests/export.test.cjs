const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const read = path => readFileSync(join(__dirname, "..", path), "utf8");

function setup(t, version) {
    // 使用真实运行时和时间控制器，仅替换 WebGL 画布、包围盒与目录句柄。
    const runtime = {};
    vm.runInNewContext(read("public/vendor/spine/" + version + "/spine-webgl.js"), runtime);
    const { spine } = runtime;
    const clip = time => ({ bones: { root: { translate: [{ time: 0 }, { time, x: 20 }] } } });
    const data = new spine.SkeletonJson({}).readSkeletonData({
        skeleton: { spine: version + ".0" }, bones: [{ name: "root" }],
        animations: { "a/walk": clip(0.02), "A_WALK": clip(0.05), empty: {} },
    });
    const skeleton = new spine.Skeleton(data);
    const animationState = new spine.AnimationState(new spine.AnimationStateData(data));
    const track = animationState.setAnimation(0, "a/walk", false);
    track.trackTime = 0.015;
    const queued = animationState.addAnimation(0, "A_WALK", true, 0);
    const viewerConfig = { targetFps: 24, isExporting: false };
    spine.Skeleton.prototype.getBounds = function (offset, size) {
        assert.notEqual(this, skeleton);
        const first = viewerConfig.exportScene.state.getCurrent(0).animation.name === "a/walk";
        offset.set(1, 2);
        size.set(first ? 20 : 100, first ? 4 : 22);
    };
    const canvas = {
        width: 800, height: 600,
        toBlob(done) {
            const entry = viewerConfig.exportScene.state.getCurrent(0);
            done([canvas.width, canvas.height, entry.trackTime]);
        },
    };
    const elements = {
        canvas, "export-modal": { querySelector: () => ({}), style: {} },
        "export-status": {}, "export-progress-fill": { style: {} },
        "export-prefix": { value: "take" }, "export-digits": { value: "3" },
        "export-scale": { value: "1" }, "export-batch": { checked: true },
    };
    const gl = {
        getParameter: () => [4096, 4096], isContextLost: () => false,
        get drawingBufferWidth() { return canvas.width; },
        get drawingBufferHeight() { return canvas.height; },
        readPixels(x, y, w, h, format, type, pixels) { pixels.fill(0); },
    };
    const camera = { position: { x: 7, y: 9 }, zoom: 0.7, viewportWidth: 800, viewportHeight: 600, update() {} };
    const ortho = version === "4.0" || version === "4.1";
    const cam42 = { x: 15, y: -10, zoom: 2.5 };
    global.window = {
        spine, skeleton, animationState, viewerConfig, cam42, camX: 77, camY: 24, camZoom: 1.5,
        spineInstance: { gl, renderer: ortho ? { camera } : undefined }, t: key => key,
    };
    global.document = {
        addEventListener() {},
        getElementById: id => elements[id] || { addEventListener() {} },
        createElement(tag) {
            assert.equal(tag, "canvas");
            return {
                getContext() { return {
                    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
                    putImageData: image => { this.pixels = image.data; },
                }; },
                toBlob(done, type) {
                    assert.equal(type, "image/png");
                    assert.deepEqual([this.width, this.height], [canvas.width, canvas.height]);
                    canvas.toBlob(done, this.pixels);
                },
            };
        },
    };
    vm.runInNewContext(read("src/viewer/anim-control.js"), { window, document });
    const ctrl = window.animControl;
    Object.assign(ctrl, { currentTime: 0.015, isPlaying: false, isScrubbing: true, targetTime: 0.015 });
    global.requestAnimationFrame = done => {
        assert.equal(ctrl.nextDelta(10), 0);
        const model = ctrl.applyFrame(skeleton, animationState, 0);
        assert.notEqual(model, skeleton);
        done();
    };
    t.after(() => {
        delete global.window;
        delete global.document;
        delete global.requestAnimationFrame;
        delete global.ImageData;
    });
    const files = [];
    function folder(path = "") {
        return {
            getDirectoryHandle: name => folder(name + "/"),
            getFileHandle(name) {
                return {
                    createWritable: () => ({
                        write(blob) {
                            const zoom = ortho ? camera.zoom : spine.Physics ? cam42.zoom : window.camZoom;
                            files.push([path + name, blob, zoom]);
                        },
                        close() {},
                    }),
                };
            },
        };
    }
    function assertRestored() {
        assert.equal(animationState.getCurrent(0), track);
        assert.equal(track.trackTime, 0.015);
        assert.equal(track.next, queued);
        assert.equal(ctrl.currentTime, 0.015);
        assert.deepEqual([ctrl.isPlaying, ctrl.isScrubbing, ctrl.targetTime], [false, true, 0.015]);
        assert.deepEqual([window.camX, window.camY, window.camZoom], [77, 24, 1.5]);
        assert.deepEqual([camera.position.x, camera.position.y, camera.zoom], [7, 9, 0.7]);
        assert.deepEqual([camera.viewportWidth, camera.viewportHeight], [800, 600]);
        assert.deepEqual(cam42, { x: 15, y: -10, zoom: 2.5 });
        assert.deepEqual([canvas.width, canvas.height], [800, 600]);
        assert.equal(viewerConfig.exportScene, null);
        assert.equal(viewerConfig.isExporting, false);
    }
    return { elements, folder: folder(), files, assertRestored, ortho, gl };
}

for (const version of ["3.6", "3.7", "3.8", "4.0", "4.1", "4.2"]) {
    test("Spine " + version + " 批量导出单独取景、消除重名并保留原动作与队列", async t => {
        const { exportSequence } = await import("../src/export/export-manager.js");
        const { folder, files, elements, assertRestored, ortho } = setup(t, version);
        const scale = version === "3.8" ? 1 : 2;
        elements["export-scale"].value = String(scale);
        await exportSequence(folder, "png");
        const zoom = ortho ? 1 / scale : scale;
        assert.deepEqual(files, [
            ["a_walk/a_walk_000.png", [40 * scale, 24 * scale, 0], zoom],
            ["A_WALK_2/A_WALK_2_000.png", [120 * scale, 42 * scale, 0], zoom],
            ["A_WALK_2/A_WALK_2_001.png", [120 * scale, 42 * scale, 1 / 30], zoom],
        ]);
        assertRestored();
    });

    test("Spine " + version + " PNG 翻转帧缓冲并恢复半透明像素的原色", async t => {
        const { exportSequence } = await import("../src/export/export-manager.js");
        const { folder, elements, gl, files } = setup(t, version);
        elements["export-batch"].checked = false;
        // 直通和预乘纹理经过混合后，帧缓冲均为预乘颜色。
        gl.readPixels = (x, y, w, h, format, type, pixels) => {
            pixels.set([1, 0, 1, 1, 0, 0, 0, 0]);
            pixels.set([128, 128, 128, 128, 24, 48, 12, 64, 17, 81, 227, 255], (h - 1) * w * 4);
        };
        elements.canvas.toBlob = (done, pixels) => {
            const row = (elements.canvas.height - 1) * elements.canvas.width * 4;
            done([...pixels.slice(0, 12), ...pixels.slice(row, row + 8)]);
        };
        for (const pma of [false, true]) {
            window.viewerConfig.pmaEnabled = pma;
            await exportSequence(folder, "png");
            assert.deepEqual(files.at(-1)[1], [
                255, 255, 255, 128, 96, 191, 48, 64, 17, 81, 227, 255,
                255, 0, 255, 1, 0, 0, 0, 0,
            ]);
        }
    });
}

test("帧数消除 Float32 误差，保留真实的小数帧和极短动作", async t => {
    const { exportSequence } = await import("../src/export/export-manager.js");
    const { folder, files, elements, assertRestored } = setup(t, "4.1");
    elements["export-batch"].checked = false;
    for (const [duration, count] of [[0.1, 3], [0.10001, 4], [1e-7, 1]]) {
        window.animationState.getCurrent(0).animation.duration = Math.fround(duration);
        files.length = 0;
        await exportSequence(folder, "png");
        assert.equal(files.length, count);
        assertRestored();
    }
});

test("切换骨架后，旧帧不写盘、不覆盖新导出的状态", async t => {
    const { exportSequence } = await import("../src/export/export-manager.js");
    const { folder, files, elements } = setup(t, "3.6");
    const replacement = {};
    elements.canvas.toBlob = done => {
        window.skeleton = {};
        window.viewerConfig.exportScene = replacement;
        done({});
    };
    await assert.rejects(exportSequence(folder, "png"), /export.interrupted/);
    assert.equal(files.length, 0);
    assert.equal(window.viewerConfig.isExporting, true);
    assert.equal(window.viewerConfig.exportScene, replacement);
});

test("目录失败不回退到根目录，帧写入失败时中止文件流并恢复预览", async t => {
    const { exportSequence } = await import("../src/export/export-manager.js");
    const { folder, files, elements, assertRestored } = setup(t, "4.2");
    folder.getDirectoryHandle = () => { throw new Error("no directory"); };
    await assert.rejects(exportSequence(folder, "png"), /no directory/);
    assert.equal(files.length, 0);
    assertRestored();
    elements["export-batch"].checked = false;
    let aborted = false;
    folder.getFileHandle = () => ({
        createWritable: () => ({
            write() { throw new Error("disk full"); },
            abort() { aborted = true; },
        }),
    });
    await assert.rejects(exportSequence(folder, "png"), /disk full/);
    assert.equal(aborted, true);
    assertRestored();
    elements.canvas.toBlob = done => done(null);
    await assert.rejects(exportSequence(folder, "png"), /export.encodeFailed/);
    assertRestored();
});

test("GIF 逐帧传入独立位图，worker 失败不会阻塞导出", async t => {
    const { exportSequence } = await import("../src/export/export-manager.js");
    const { folder, elements, gl, assertRestored } = setup(t, "3.8");
    elements["export-batch"].checked = false;
    window.animationState.getCurrent(0).animation.duration = 1;
    const frames = [];
    let terminated = 0;
    global.ImageData = class {
        constructor(w, h) { this.data = new Uint8ClampedArray(w * h * 4); }
    };
    gl.readPixels = (x, y, w, h, format, type, pixels) => {
        pixels.set([255, frames.length, 0, 255], (h - 1) * w * 4);
    };
    window.GIF = class {
        activeWorkers = [{ terminate() { terminated++; } }];
        freeWorkers = [{ terminate() { terminated++; } }];
        on() {}
        addFrame(image, { delay }) { frames.push({ image, delay }); }
        render() { queueMicrotask(() => this.activeWorkers[0].onerror()); }
    };
    await assert.rejects(exportSequence(folder, "gif"), /export.encodeFailed/);
    assert.equal(terminated, 2);
    assert.equal(frames.length, 30);
    assert.equal(frames.reduce((sum, frame) => sum + frame.delay, 0), 1000);
    frames.forEach(({ image }, i) => assert.equal(image.data[1], i));
    assertRestored();
});

test("WebM 按原始字节写入大帧并正确编码 EBML 长度", async () => {
    const { WebMMuxer } = await import("../src/export/webm-muxer.js");
    const muxer = new WebMMuxer({ video: { width: 32, height: 32, frameRate: 30 } });
    assert.deepEqual([...muxer.encodeVINT(126)], [0xfe]);
    assert.deepEqual([...muxer.encodeVINT(127)], [0x40, 0x7f]);
    const data = new Uint8Array(256).fill(0x33);
    muxer.addVideoChunk({ type: "key", timestamp: 0, byteLength: data.length, copyTo: out => out.set(data) });
    const blob = muxer.finalize();
    assert.equal(blob.type, "video/webm");
    const bytes = Buffer.from(await blob.arrayBuffer());
    assert.equal(bytes.includes(Buffer.concat([Buffer.from([0xa3, 0x41, 0x04, 0x81, 0, 0, 0x80]), data])), true);
});
