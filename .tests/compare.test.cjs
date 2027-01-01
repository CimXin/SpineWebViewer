const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const read = path => readFileSync(join(__dirname, "..", path), "utf8");

function scene(version) {
    const page = vm.createContext({
        document: { addEventListener() {}, getElementById() { return null; } },
        viewerConfig: { isExporting: false },
        animControl: { isPlaying: true, isScrubbing: false, currentTime: 0.5, duration: 1, invalidate() {} },
    });
    page.window = page.self = page;
    vm.runInContext(read("public/vendor/spine/" + version + "/spine-webgl.js"), page);
    vm.runInContext(read("src/viewer/anim-director.js").replace(/^import .+/m, ""), page);
    const { spine } = page;
    const data = new spine.SkeletonJson({}).readSkeletonData({
        skeleton: { spine: version + ".0" },
        bones: [{ name: "root" }],
        slots: [{ name: "face", bone: "root" }],
        animations: { walk: { bones: { root: { translate: [{ time: 0 }, { time: 2, x: 10 }] } } } },
    });
    const skeleton = page.skeleton = new spine.Skeleton(data);
    page.spineInstance = { skeleton, atlas: { pages: [], regions: [] }, gl: {} };
    page.stageCompare.addClone();
    return page;
}

for (const version of ["3.6", "3.7", "3.8", "4.0", "4.1", "4.2"]) {
    test(version + " 统一取景、同步进度、独立播放、叠加/差异、导出隔离", async () => {
        const { compareData } = await import("../src/viewer/compare-data.js");
        const page = scene(version);
        const { stageCompare: stage, animControl: ctrl } = page;
        const target = stage.items[0];
        assert.equal(target.atlas, page.spineInstance.atlas);
        const summary = compareData(
            { data: page.skeleton.data, atlas: page.spineInstance.atlas },
            { data: target.skeleton.data, atlas: target.atlas }
        );
        assert.ok(Object.values(summary).every(item => !item.changes.length));
        const calls = [];
        const batch = { flush() { calls.push("flush"); } };
        page.compareTools = {
            capture() {
                calls.push("capture");
                return { present(mode, opacity) { calls.push(mode, opacity); } };
            },
            release() { calls.push("release"); },
            refresh() {},
        };
        function render(dt) {
            stage.draw(sk => calls.push(sk), dt, batch);
            stage.afterDraw();
        }
        const current = () => target.state.getCurrent(0).trackTime;
        render(0);
        assert.equal(current(), 0.5);
        assert.ok(target.skeleton.x > page.skeleton.x);
        assert.deepEqual(calls.splice(0), [target.skeleton]);
        stage.sync = "progress";
        render(0);
        assert.equal(current(), 1);
        stage.sync = "independent";
        render(0.25);
        assert.equal(current(), 1.25);
        ctrl.isPlaying = false;
        ctrl.currentTime = 0.8;
        render(1);
        assert.equal(current(), 1.25);
        calls.length = 0;
        for (const mode of ["overlay", "diff"]) {
            stage.setPresentation(mode);
            stage.opacity = 0.3;
            render(0);
            assert.equal(target.skeleton.x, page.skeleton.x);
            assert.deepEqual(calls.splice(0), ["flush", "capture", target.skeleton, mode, 0.3]);
        }
        page.viewerConfig.isExporting = true;
        render(1);
        assert.deepEqual(calls, []);
        page.viewerConfig.isExporting = false;
        stage.setPresentation("side");
        assert.deepEqual(calls.splice(0), ["release"]);
        target.dispose = () => calls.push("dispose");
        stage.clear();
        assert.deepEqual(calls, ["dispose", "release"]);
        assert.equal(stage.visibleExtras().length, 0);
    });
}

test("资源变化包含同名动作时长、骨骼偏移、插槽增删、图集区域和贴图变化", async t => {
    const { compareData, pairPages, countPixelChanges } = await import("../src/viewer/compare-data.js");
    const make = (duration, x, slot, pageName) => ({
        data: {
            animations: [{ name: "walk", duration }], bones: [{ name: "root", x }], skins: [],
            slots: [{ name: slot, boneData: { name: "root" }, color: { r: 1, g: 1, b: 1, a: 1 } }],
        },
        atlas: { regions: [{ name: "sprite", page: { name: pageName } }] },
    });
    const changes = compareData(make(1, 0, "leg", "one"), make(2, 2, "arm", "two"));
    assert.equal(changes.animations.changes[0].after, "2 s");
    assert.equal(changes.bones.changes[0].kind, "changed");
    assert.deepEqual(changes.slots.changes.map(change => change.kind), ["removed", "added"]);
    assert.equal(changes.regions.changes.length, 1);
    const page = (name, image) => ({ name, texture: { getImage: () => image } });
    const a = { width: 2, height: 65, rgba: new Uint32Array(130) };
    const b = { ...a, rgba: a.rgba.slice() };
    b.rgba[0] = 1;
    b.rgba[129] = 2;
    const pairs = pairPages({ pages: [page("a", a), page("b", b)] }, { pages: [page("b", b), page("c", b)] });
    assert.deepEqual(pairs.map(pair => pair.b.name), ["c", "b"]);
    let pixels;
    const ctx = {
        clearRect() {},
        drawImage(img, x, y, w, h) { pixels = img.rgba.slice(y * w, (y + h) * w); },
        getImageData() { return { data: pixels }; },
    };
    global.document = { createElement: () => ({ getContext: () => ctx }) };
    t.after(() => { delete global.document; });
    const pair = pairs[0];
    assert.equal(await countPixelChanges(pair.a, pair.b, () => false), 2);
    assert.equal(await countPixelChanges(pair.a, pair.b, () => true), null);
    assert.equal(await countPixelChanges(pair.a, null, () => false), 130);
});

test("仅在显式比较时建立两个 GPU 纹理，重复绘制复用并回收着色程序、缓冲和纹理", async () => {
    const { createCompositor } = await import("../src/viewer/compare-renderer.js");
    const resources = new Set();
    const create = () => { const id = {}; resources.add(id); return id; };
    const remove = id => assert.ok(resources.delete(id));
    let copies = 0, draws = 0;
    const gl = new Proxy({
        canvas: { width: 800, height: 600 }, TEXTURE0: 1, TEXTURE1: 2,
        createProgram: create, createBuffer: create, createShader: create, createTexture: create,
        deleteProgram: remove, deleteBuffer: remove, deleteShader: remove, deleteTexture: remove,
        copyTexSubImage2D() { copies++; }, drawArrays() { draws++; },
    }, { get: (object, key) => object[key] ?? (() => true) });
    const display = createCompositor(gl);
    assert.equal(resources.size, 4);
    for (const mode of ["overlay", "diff", "diff"]) {
        display.capture();
        display.present(mode, 0.5);
    }
    assert.deepEqual([copies, draws, resources.size], [6, 3, 4]);
    display.dispose();
    assert.equal(resources.size, 0);
    gl.getShaderParameter = () => false;
    assert.throws(() => createCompositor(gl));
    assert.equal(resources.size, 0);
});
