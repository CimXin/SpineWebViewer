const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const read = path => readFileSync(join(__dirname, "..", path), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));
const files = (version, name = "root") => [
    { name: "demo.skel-preview.JSON.TXT", text: JSON.stringify({
        skeleton: { spine: version + ".99" }, bones: [{ name }], animations: { idle: {} },
    }) },
    { name: "demo.ATLAS", text: "demo.png\nsize: 8,8\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n" },
    { name: "demo.png" },
];

// 六个官方运行时、适配器、图集和骨架解析都走项目代码。仅替代浏览器、GPU 和图像解码。
async function createPage() {
    const nodes = {}, frames = new Map(), contexts = [], alerts = [], scans = [];
    let frameId = 0;
    class WebGLRenderingContext {
        textures = new Set();
        ONE = 1;
        ONE_MINUS_SRC_COLOR = 0x0301;
        SRC_ALPHA = 0x0302;
        ONE_MINUS_SRC_ALPHA = 0x0303;
        DST_COLOR = 0x0306;
        draws = [];
        blendFunc(src, dst) { this.blend = [src, dst, src, dst]; }
        blendFuncSeparate(...factors) { this.blend = factors; }
        drawElements() { this.draws.push(this.blend); }
        constructor(canvas) { this.canvas = canvas; this.lost = false; }
        createTexture() {
            const handle = {};
            this.textures.add(handle);
            return handle;
        }
        deleteTexture(handle) {
            assert.equal(this.lost, false);
            assert.ok(this.textures.delete(handle));
        }
        getExtension(key) {
            return key === "WEBGL_lose_context" ? { loseContext: () => { this.lost = true; } } : null;
        }
        isContextLost() { return this.lost; }
    }
    function node() {
        return {
            style: {}, dataset: {}, addEventListener() {}, setAttribute() {}, removeAttribute() {}, replaceChildren() {},
            remove() { delete nodes[this.id]; },
            appendChild(el) { if (el.id) nodes[el.id] = el; },
            insertBefore(el) { el.parentElement = this; this.appendChild(el); },
            getContext() {
                const gl = new Proxy(new WebGLRenderingContext(this), {
                    get: (obj, key) => key in obj ? obj[key] : () => true,
                });
                contexts.push(gl);
                return gl;
            },
        };
    }
    for (const id of ["ui", "controls", "canvas-wrapper", "file-panel", "version-label", "version-select",
        "anim-select", "posX", "posY", "extra-tracks-container", "skin-select", "skin-list"]) nodes[id] = node();
    nodes["version-select"].options = [node()];
    const page = vm.createContext({
        document: {
            createElement: node,
            getElementById: id => nodes[id],
            head: { appendChild(script) {
                if (script.src && page.failAdapter) return script.onerror();
                vm.runInContext(script.src ? read("public" + script.src) : script.textContent, page);
                script.onload?.();
            } },
        },
        HTMLCanvasElement: class {}, WebGLRenderingContext, console, innerWidth: 800, innerHeight: 600,
        requestAnimationFrame(fn) {
            assert.equal(typeof fn, "function");
            frames.set(++frameId, fn);
            return frameId;
        },
        cancelAnimationFrame(id) { frames.delete(id); },
        fetch: async url => ({ ok: true, text: () => read("public" + url) }),
        readFileAsText: async file => file.text,
        readFileAsArrayBuffer: async file => file.bytes,
        effectSystem: { scanEvents() { scans.push(page.skeleton); } },
        t: (key, vars) => key + (vars?.msg || ""), alert: msg => alerts.push(msg),
        binaryVersion: (await import("../src/loader/attachment-assets.js")).binaryVersion,
    });
    page.self = page.window = page;
    vm.runInContext(read("src/state/globals.js"), page);
    vm.runInContext(read("src/viewer/stage.js"), page);
    vm.runInContext(read("src/loader/atlas-pages.js"), page);
    page.readAtlasPagesOrReport = async () => [{ name: "demo.png", image: { width: 8, height: 8 } }];
    const loader = read("src/loader/spine-loader.js").replace(/^import .+/m, "").replace("export function", "function");
    vm.runInContext(loader, page);
    return { page, nodes, frames, contexts, alerts, scans };
}

test("六版连续切换仅保留当前相机、首帧、物理按钮和实例，清空后释放上下文", async () => {
    const { page, nodes, frames, contexts, alerts, scans } = await createPage();
    for (const key of ["3.6", "3.7", "3.8", "4.0", "4.1", "4.2", "4.2", "3.8"]) {
        const oldButton = nodes["btn-reset-phy"];
        await page.loadSpineGroup(files(key));
        assert.deepEqual(alerts, [], key);
        assert.equal(page.spine, page.__spineRuntimes[key]);
        assert.equal(page.spineInstance.state, page.animationState);
        assert.ok(page.skeleton instanceof page.spine.Skeleton);
        assert.equal(scans.at(-1), page.skeleton);
        assert.equal(typeof page.camX === "number", key.startsWith("3"));
        assert.equal(!!page.renderer?.camera, key === "4.0" || key === "4.1");
        assert.equal(!!page.cam42, key === "4.2");
        assert.equal(!!nodes["btn-reset-phy"], key === "4.2");
        if (oldButton) assert.notEqual(nodes["btn-reset-phy"], oldButton);
        if (key === "4.2") {
            page.skeleton.x = 32;
            page.skeleton.y = -19;
            page.resetView();
            assert.equal(page.skeleton.x, 0);
            assert.equal(page.skeleton.y, 0);
        }
        assert.equal(contexts.filter(gl => !gl.lost).length, 1);
        assert.equal(contexts.at(-1).textures.size, 1);
        assert.equal(frames.size, 1);
        assert.ok(frames.has(page.viewerConfig.animRequestId));
    }
    page.unloadSpine();
    assert.equal(page.currentSpineFiles, null);
    assert.equal(page.skeleton, null);
    assert.equal(page.spineInstance, null);
    assert.equal(page.animationState, null);
    assert.equal(page.onmousemove, null);
    assert.equal(frames.size, 0);
    assert.ok(contexts.every(gl => gl.lost && gl.textures.size === 0));
});

for (const version of ["3.6", "3.7", "3.8", "4.0", "4.1", "4.2"]) {
    test(version + " 普通混合保持下层不透明，切换特殊混合和 PMA 后恢复正确系数", async () => {
        const { page, alerts, frames } = await createPage();
        const group = files(version);
        group[1].text += "fx\n  rotate: false\n  xy: 0,0\n  size: 8,8\n  orig: 8,8\n  offset: 0,0\n  index: -1\n";
        const slots = ["normal", "additive", "multiply", "screen", "normal"].map((blend, i) => ({
            name: "layer" + i, bone: "root", attachment: "fx", blend, color: "ffffff80",
        }));
        const attachments = Object.fromEntries(slots.map(s => [s.name, { fx: { width: 8, height: 8 } }]));
        group[0].text = JSON.stringify({
            skeleton: { spine: version + ".00" }, bones: [{ name: "root" }], slots,
            skins: version === "3.6" || version === "3.7" ? { default: attachments } : [{ name: "default", attachments }],
        });
        await page.loadSpineGroup(group);
        assert.deepEqual(alerts, []);
        page.animControl = { isPlaying: true, nextDelta: () => 0, applyFrame: skeleton => skeleton };
        const gl = page.spineInstance.gl;
        const { ONE, SRC_ALPHA, DST_COLOR, ONE_MINUS_SRC_ALPHA: invA, ONE_MINUS_SRC_COLOR: invRGB } = gl;
        // 各版特殊混合系数不同，按原运行时逐项对照。
        const legacy = version.startsWith("3.");
        const multiplyAlpha = { "4.0": invA, "4.1": ONE, "4.2": ONE }[version] ?? DST_COLOR;
        const screenDst = version === "4.1" || version === "4.2" ? invRGB : invA;
        const screenAlpha = version === "4.0" ? invRGB : ONE;
        for (const pma of [false, true, false]) {
            page.viewerConfig.pmaEnabled = pma;
            gl.draws.length = 0;
            const render = frames.get(page.viewerConfig.animRequestId);
            render(0);
            // 在 drawElements 记录实际生效的 RGB / Alpha 系数，覆盖批次切换前的 flush。
            const src = pma ? ONE : SRC_ALPHA;
            const normal = [src, invA, ONE, invA];
            assert.deepEqual(gl.draws, [
                normal,
                [src, ONE, legacy ? src : ONE, ONE],
                [DST_COLOR, invA, multiplyAlpha, invA],
                [ONE, screenDst, screenAlpha, screenDst],
                normal,
            ], "PMA " + pma);
        }
    });
}

test("六版初始取景与归位使用首帧边界，原点特效保持原始尺寸，空骨架不偏移", async () => {
    const { page, alerts, nodes } = await createPage();
    page.innerWidth = 1920;
    page.innerHeight = 855;
    for (const version of ["3.6", "3.7", "3.8", "4.0", "4.1", "4.2"]) {
        for (const [width, height, x, y] of [
            [48, 32, 0, 0], [1800, 2200, 30, 1300], [20000, 600, -80, 10], [0, 0, 0, 0],
        ]) {
            const group = files(version);
            if (width) {
                group[1].text += "fx\n  rotate: false\n  xy: 0,0\n  size: 8,8\n  orig: 8,8\n  offset: 0,0\n  index: -1\n";
                const attachments = { slot: { fx: { width, height } } };
                group[0].text = JSON.stringify({
                    skeleton: { spine: version + ".99" }, bones: [{ name: "root", x, y }],
                    slots: [{ name: "slot", bone: "root", attachment: "fx" }],
                    skins: version === "3.6" || version === "3.7" ? { default: attachments } : [{ name: "default", attachments }],
                });
            }
            await page.loadSpineGroup(group);
            assert.deepEqual(alerts, []);
            const { skeleton, stageCamera } = page;
            function checkView() {
                const camera = stageCamera.read();
                assert.equal(skeleton.x, 0);
                assert.equal(skeleton.y, 0);
                assert.ok(Math.abs(Number(nodes.posY.value) - (version === "4.2" ? y : 0)) < 0.001);
                assert.ok(Math.abs(camera.x - x) < 0.001);
                assert.ok(Math.abs(camera.y - y) < 0.001);
                if (height <= 32) {
                    assert.equal(camera.zoom, 1);
                } else {
                    const fill = Math.max(width / nodes.canvas.width, height / nodes.canvas.height) * camera.zoom;
                    assert.ok(Math.abs(fill - 0.8) < 0.001);
                }
            }
            checkView();
            const initialZoom = stageCamera.read().zoom;
            nodes.canvas.onwheel({ deltaY: -1 });
            assert.ok(stageCamera.read().zoom > initialZoom);
            skeleton.x = 96;
            skeleton.y = 107;
            skeleton.bones[0].x += 250;
            skeleton.updateWorldTransform(page.spine.Physics?.pose);
            stageCamera.write({ x: -400, zoom: 0.2 });
            page.resetView();
            checkView();
        }
    }
});

test("六版暂停后不保持 RAF，操作合并成一次刷新，恢复时不累计暂停的时间", async () => {
    const { page, frames, nodes, alerts } = await createPage();
    const listeners = {};
    page.document.addEventListener = (type, listener) => { listeners[type] = listener; };
    page.animDirector = { tick() {}, attach() {} };
    for (const id of ["timeline", "time-text", "btn-play", "bg-color"]) nodes[id] = { addEventListener() {} };
    vm.runInContext(read("src/viewer/anim-control.js"), page);
    const ctrl = page.animControl;
    function paint(time) {
        const id = page.viewerConfig.animRequestId;
        assert.equal(frames.size, 1);
        const callback = frames.get(id);
        frames.delete(id);
        callback(time);
    }
    for (const version of ["3.6", "3.7", "3.8", "4.0", "4.1", "4.2"]) {
        const group = files(version);
        const data = JSON.parse(group[0].text);
        data.animations.idle = { bones: { root: { translate: [{ time: 0 }, { time: 2, x: 8 }] } } };
        group[0].text = JSON.stringify(data);
        await page.loadSpineGroup(group);
        assert.deepEqual(alerts, []);
        const track = page.animationState.getCurrent(0);
        ctrl.pauseForStep();
        paint(0);
        assert.equal(frames.size, 0);
        ctrl.seek(0.25);
        ctrl.seek(1.25);
        listeners.change();
        paint(1);
        assert.equal(page.skeleton.bones[0].x, 5);
        assert.equal(frames.size, 0);
        nodes.canvas.onwheel({ deltaY: -1 });
        listeners.click();
        paint(2);
        assert.equal(frames.size, 0);
        ctrl.togglePlay();
        paint(60000);
        assert.equal(track.trackTime, 1.25);
        paint(60050);
        assert.ok(Math.abs(track.trackTime - 1.3) < 1e-5);
        ctrl.step(1);
        paint(60051);
        assert.equal(frames.size, 0);
        const held = track.trackTime;
        Object.assign(page.viewerConfig, {
            isExporting: true, exportScene: { skeleton: page.skeleton, state: page.animationState },
        });
        ctrl.invalidate();
        paint(60052);
        paint(60053);
        page.viewerConfig.isExporting = false;
        ctrl.invalidate();
        paint(60054);
        assert.equal(frames.size, 0);
        assert.equal(track.trackTime, held);
        ctrl.togglePlay();
        const late = frames.get(page.viewerConfig.animRequestId);
        page.unloadSpine();
        late(90000);
        assert.equal(frames.size, 0);
    }
});

test("可见区域取景避开左右面板和底栏，手动调镜头后缩放窗口保留镜头", async () => {
    const { page, nodes } = await createPage();
    page.innerWidth = 1600;
    page.innerHeight = 900;
    nodes["file-panel"].getBoundingClientRect = () => ({ width: 300, right: 320 });
    nodes.ui.getBoundingClientRect = () => ({ width: 400, left: 1200 });
    nodes.controls.getBoundingClientRect = () => ({ height: 130, top: 750 });
    const group = files("3.8");
    group[0].text = JSON.stringify({
        skeleton: { spine: "3.8.99", x: -550, y: 0, width: 1100, height: 1500 },
        bones: [{ name: "root" }],
    });
    await page.loadSpineGroup(group);
    nodes.canvas.getBoundingClientRect = () => ({ width: 1600, height: 900, left: 0, top: 0 });
    const camera = page.stageCamera;
    const center = camera.worldAt(760, 375);
    assert.equal(center.x, 0);
    assert.equal(center.y, 750);
    assert.equal(camera.read().zoom, 0.4);
    camera.write({ x: 123, zoom: 2 });
    camera.resize();
    assert.equal(camera.read().x, 123);
    assert.equal(camera.read().zoom, 2);
});

test("旧文件、运行时和贴图晚到时均不能覆盖当前选择或启动第二个渲染循环", async () => {
    const { page, nodes, frames, contexts, alerts } = await createPage();
    const fetch = page.fetch;
    let finishRuntime, finishFile, finishImage;
    page.fetch = url => new Promise(resolve => { finishRuntime = () => resolve(fetch(url)); });
    const first = page.loadSpineGroup(files("4.1"));
    await flush();
    page.fetch = fetch;
    const secondFiles = files("3.6");
    secondFiles[0].text = new Promise(resolve => { finishFile = resolve; });
    const second = page.loadSpineGroup(secondFiles);
    const readPages = page.readAtlasPagesOrReport;
    page.readAtlasPagesOrReport = () => new Promise(resolve => { finishImage = resolve; });
    const third = page.loadSpineGroup(files("3.8"));
    await flush();
    page.readAtlasPagesOrReport = readPages;
    await page.loadSpineGroup(files("4.2", "latest"));
    finishImage(await readPages());
    finishFile("malformed");
    finishRuntime();
    await Promise.all([first, second, third]);
    assert.deepEqual(alerts, []);
    assert.equal(nodes["version-select"].value, "4.2");
    assert.equal(page.spine, page.__spineRuntimes["4.2"]);
    assert.equal(page.skeleton.bones[0].data.name, "latest");
    assert.equal(contexts.length, 1);
    assert.equal(frames.size, 1);

    page.readAtlasPagesOrReport = () => new Promise(resolve => { finishImage = resolve; });
    const late = page.loadSpineGroup(files("3.8"));
    await flush();
    page.unloadSpine();
    finishImage(await readPages());
    await late;
    assert.equal(contexts.length, 1);
    assert.equal(frames.size, 0);
    assert.equal(page.skeleton, null);
});

test("脚本和适配器均能在失败后重试，解析失败也能释放 WebGL 并重开", async () => {
    const { page, contexts, alerts, frames } = await createPage();
    const fetch = page.fetch;
    page.fetch = async () => ({ ok: false });
    await page.loadSpineGroup(files("4.0"));
    page.fetch = fetch;
    await page.loadSpineGroup(files("4.0"));
    assert.ok(page.skeleton);
    page.failAdapter = true;
    await page.loadSpineGroup(files("4.2"));
    page.failAdapter = false;
    await page.loadSpineGroup(files("4.2"));
    assert.ok(page.skeleton);
    assert.equal(alerts.filter(s => s.startsWith("status.script")).length, 2);

    const broken = files("4.2");
    broken[0].text = '{"skeleton":{"spine":"4.2.99"},"slots":[{"name":"a","bone":"missing"}]}';
    await page.loadSpineGroup(broken);
    assert.match(alerts.at(-1), /^status.loadFail/);
    assert.equal(page.currentSpineFiles, broken);
    assert.ok(contexts.at(-1).lost);
    assert.equal(contexts.at(-1).textures.size, 0);
    assert.equal(frames.size, 0);
    await page.loadSpineGroup(files("4.2"));
    assert.equal(frames.size, 1);
});

test("3.8 可混合两个带附件的皮肤，并保留皮肤专用骨骼", async () => {
    const { page, alerts } = await createPage();
    const group = files("3.8");
    group[0].text = JSON.stringify({
        skeleton: { spine: "3.8.99" }, bones: [{ name: "root" }, { name: "extra", parent: "root", skin: true }],
        slots: [{ name: "slot", bone: "root" }],
        skins: ["helmet", "glove"].map(name => ({
            name, bones: ["extra"], attachments: { slot: { [name]: { type: "point" } } },
        })),
    });
    await page.loadSpineGroup(group);
    assert.deepEqual(alerts, []);
    page.updateMixSkin(["helmet", "glove"]);
    const { skin } = page.skeleton;
    assert.ok(skin.getAttachment(0, "helmet"));
    assert.ok(skin.getAttachment(0, "glove"));
    assert.equal(skin.bones.length, 1);
});

test("上传中断和图集解析失败都会回收已创建的纹理", async () => {
    const { page } = await createPage();
    const alive = new Set();
    class Texture {
        constructor(gl, image) {
            if (!image) throw new Error("upload");
            alive.add(this);
        }
        dispose() { assert.ok(alive.delete(this)); }
    }
    const runtime = { TextureAtlas: class { constructor() { throw new Error("parse"); } } };
    const texture = { image: {} };
    assert.throws(() => page.buildSpineAtlas(runtime, {}, "", [texture, {}], Texture), /upload/);
    assert.equal(alive.size, 0);
    assert.throws(() => page.buildSpineAtlas(runtime, {}, "", [texture, texture], Texture), /parse/);
    assert.equal(alive.size, 0);
});

test("大写 SKEL.BYTES 通过实际二进制头选择 3.8，兼容缺图集区域样例", async () => {
    const { page, alerts } = await createPage();
    const path = "scripts/fixtures/region-miss/skeleton";
    vm.runInContext(read("src/loader/missing-regions.js"), page);
    page.readAtlasPagesOrReport = async () => [{ name: "skeleton.png", image: { width: 1127, height: 189 } }];
    await page.loadSpineGroup([
        { name: "skeleton.SKEL.BYTES", bytes: readFileSync(join(__dirname, "..", path + ".skel")) },
        { name: "skeleton.atlas.txt", text: read(path + ".atlas") },
        { name: "skeleton.png" },
    ]);
    assert.deepEqual(alerts, []);
    assert.equal(page.skeleton.data.version, "3.8.99");
    assert.equal(page.__reportedMissingAtlasRegions.length, 1);
});
