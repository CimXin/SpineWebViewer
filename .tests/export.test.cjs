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
        assert.equal(this === skeleton, !!viewerConfig.exportScene.still);
        const first = viewerConfig.exportScene.state.getCurrent(0)?.animation.name === "a/walk";
        offset.set(1, 2);
        size.set(first ? 20 : 100, first ? 4 : 22);
    };
    const canvas = {
        width: 800, height: 600,
        toBlob(done) {
            const entry = viewerConfig.exportScene.state.getCurrent(0);
            done([canvas.width, canvas.height, entry?.trackTime]);
        },
    };
    const elements = {
        canvas, "export-modal": { querySelector: () => ({}), style: {} },
        "export-status": {}, "export-progress-fill": { style: {} },
        "export-prefix": { value: "take" }, "export-digits": { value: "3" },
        "export-scale": { value: "1" }, "export-batch": { checked: true },
        "export-fps": { value: "30" }, "export-start": { value: "0" }, "export-end": { value: "" },
        "export-mounts": { checked: false }, "export-effects": { checked: false },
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
        assert.equal(model === skeleton, !!viewerConfig.exportScene.still);
        done();
    };
    t.after(() => {
        delete global.window;
        delete global.document;
        delete global.requestAnimationFrame;
        delete global.Worker;
    });
    const files = [];
    function folder(path = "") {
        return {
            keys: () => [],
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

test("GIF 逐帧调用原版 worker 并流式写出，延时之和和结束标记正确", async t => {
    const { exportSequence } = await import("../src/export/export-manager.js");
    const { folder, elements, gl, files, assertRestored } = setup(t, "3.8");
    elements["export-batch"].checked = false;
    window.animationState.getCurrent(0).animation.duration = 1;
    const delays = [];
    let terminated = 0;
    gl.readPixels = (x, y, w, h, format, type, pixels) => {
        pixels.set([255, delays.length, 0, 255], (h - 1) * w * 4);
    };
    global.Worker = class {
        constructor() {
            this.self = { postMessage: data => this.onmessage({ data }) };
            vm.runInNewContext(read("public/vendor/gif/gif.worker.js"), { self: this.self });
        }
        postMessage(task, transfer) {
            // 前一帧的编码数据已经写入。当前帧交给 worker 后主线程不再持有它。
            assert.equal(files.length, task.index);
            assert.equal(task.data[1], task.index);
            delays.push(task.delay);
            this.self.onmessage({ data: structuredClone(task, { transfer }) });
            assert.equal(task.data.byteLength, 0);
        }
        terminate() { terminated++; }
    };
    await exportSequence(folder, "gif");
    assert.equal(terminated, 1);
    assert.equal(delays.length, 30);
    assert.equal(delays.reduce((sum, delay) => sum + delay, 0), 1000);
    const gif = Buffer.from(await new Blob(files.map(f => f[1])).arrayBuffer());
    assert.equal(gif.toString("ascii", 0, 6), "GIF89a");
    assert.equal(gif.at(-1), 0x3b);
    assertRestored();
});

test("GIF worker 出错或取消时终止编码、回滚流并还原预览", async t => {
    const { exportSequence } = await import("../src/export/export-manager.js");
    const { folder, elements, assertRestored } = setup(t, "3.8");
    elements["export-batch"].checked = false;
    for (const cancel of [false, true]) {
        const controller = new AbortController();
        let aborted = false, terminated = false;
        folder.getFileHandle = () => ({
            createWritable: () => ({ abort() { aborted = true; } }),
        });
        global.Worker = class {
            postMessage() { queueMicrotask(() => cancel ? controller.abort() : this.onerror()); }
            terminate() { terminated = true; }
        };
        await assert.rejects(exportSequence(folder, "gif", { signal: controller.signal }),
            cancel ? { name: "AbortError" } : /export.encodeFailed/);
        assert.ok(terminated && aborted);
        assertRestored();
    }
});

test("预估不写文件，片段按指定帧率与起止帧采样，历史同名文件会更换整组前缀", async t => {
    const { exportSequence } = await import("../src/export/export-manager.js");
    const { folder, elements, files, assertRestored } = setup(t, "4.1");
    elements["export-batch"].checked = false;
    elements["export-fps"].value = "24";
    elements["export-start"].value = "6";
    elements["export-end"].value = "8";
    window.animationState.getCurrent(0).animation.duration = 2;
    const { plans } = await exportSequence(null, "png", { estimate: true });
    assert.deepEqual([plans[0].count, plans[0].firstTime, plans[0].width, plans[0].height], [3, 0.25, 40, 24]);
    assert.equal(files.length, 0);
    assertRestored();
    folder.keys = () => ["TAKE_007.png", "take_2_006.png"];
    await exportSequence(folder, "png");
    assert.deepEqual(files.map(file => file[0]), ["take_3_006.png", "take_3_007.png", "take_3_008.png"]);
    files.forEach(([, blob], i) => assert.ok(Math.abs(blob[2] - (i + 6) / 24) < 1e-8));
    assertRestored();
    elements["export-end"].value = "5";
    await assert.rejects(exportSequence(folder, "png"), /export.rangeError/);
    elements["export-end"].value = "";
    elements["export-fps"].value = "0";
    await assert.rejects(exportSequence(folder, "png"), /export.fpsError/);
});

test("当前帧输出保留播放时间、忽略区间与批量，初始姿势仍能独立导出", async t => {
    const { exportSequence } = await import("../src/export/export-manager.js");
    const { folder, elements, files, assertRestored } = setup(t, "4.2");
    elements["export-start"].value = "100";
    elements["export-fps"].value = "0";
    folder.keys = () => ["take_frame.png"];
    await exportSequence(folder, "png", { still: true });
    assert.deepEqual(files[0].slice(0, 2), ["take_frame_2.png", [40, 24, 0.015]]);
    assertRestored();
    window.animationState.clearTracks();
    await exportSequence(folder, "png", { still: true });
    assert.equal(files.length, 2);
    assert.equal(window.animationState.getCurrent(0), null);
});

test("组合预扫描包括挂件及带旋转的事件特效，使用独立挂件姿势", async t => {
    const { prepareLayers, effectBounds } = await import("../src/export/composition.js");
    const { items, defaults } = await import("../src/viewer/spine-attachments.js");
    const { createAttachmentPlayer } = await import("../src/viewer/attachment-renderer.js");
    setup(t, "3.8");
    const { skeleton, animationState } = window;
    const config = { ...defaults, bone: "root", animation: "A_WALK", x: 200 };
    const player = createAttachmentPlayer(skeleton.data, config);
    items.push({ config, player, asset: { source: { data: skeleton.data } } });
    t.after(() => { items.length = 0; });
    const instances = [{ effectId: "fx", frameIndex: 0, x: 50, y: 60, zIndex: 1 }];
    window.effectSystem = {
        sampleBindings() { return instances; },
        effects: { fx: { frames: [{ width: 20, height: 30 }], rotation: 90, scaleX: 2, scaleY: 3, offsetX: 0, offsetY: 0 } },
    };
    const scene = { skeleton, state: animationState };
    skeleton.updateWorldTransform();
    prepareLayers(scene, { mounts: true, effects: true }, 0);
    let child;
    scene.drawAttachments("front", s => { child = s; });
    assert.notEqual(child, player.skeleton);
    assert.equal(player.state.getCurrent(0).trackTime, 0);
    assert.ok(child.bones[0].worldX > 200);
    const points = [];
    effectBounds(scene.effects, (x, y) => points.push([Math.round(x), Math.round(y)]));
    assert.deepEqual(points, [[110, 40], [20, 40], [110, 80], [20, 80]]);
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
