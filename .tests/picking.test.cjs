const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const geometry = import("../src/viewer/picking-geometry.js");
const atlasText = ["demo.png", "size: 64,32", "format: RGBA8888", "filter: Linear,Linear", "repeat: none",
    "fx", "  rotate: true", "  xy: 8,4", "  size: 6,8", "  orig: 10,14", "  offset: 1,2", "  index: -1", ""].join("\n");

for (const version of ["3.6", "3.7", "3.8", "4.0", "4.1", "4.2"]) {
    test(version + " 真实运行时拾取变形网格、透明穿透与旋转区域还原", async () => {
        const { slotGeometry, hitSlot, regionRect, restoreRegion, pageImage } = await geometry;
        const context = vm.createContext({});
        context.self = context.window = context;
        const run = path => vm.runInContext(readFileSync(join(__dirname, "..", path), "utf8"), context);
        run("public/vendor/spine/" + version + "/spine-webgl.js");
        run("src/loader/atlas-pages.js");
        const { spine } = context;
        const image = { width: 64, height: 32 };
        const texture = { getImage: () => image, setFilters() {}, setWraps() {} };
        const atlas = context.makeSpineAtlas(spine, atlasText, [{ name: "demo.png", image }], [texture]);
        const parts = {
            bottom: { fx: { width: 10, height: 14 } },
            top: { fx: { type: "mesh", uvs: [0, 0, 1, 0, 0, 1], vertices: [-3,-4, 3,-4, -3,4],
                triangles: [0, 1, 2], hull: 3, width: 10, height: 14 } }
        };
        const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData({
            skeleton: { spine: version + ".00" }, bones: [{ name: "root", x: 8, y: 4 }],
            slots: ["bottom", "top"].map(name => ({ name, bone: "root", attachment: "fx" })),
            skins: ["3.6","3.7"].includes(version) ? { default: parts } : [{ name: "default", attachments: parts }],
        });
        const skeleton = new spine.Skeleton(data);
        skeleton.updateWorldTransform(spine.Physics?.pose);
        const [bottom, top] = skeleton.slots;
        const mesh = slotGeometry(top);
        assert.equal(mesh.points.length, 6);
        assert.ok(slotGeometry(bottom).points.every(Number.isFinite));
        const point = { x: 6, y: 3 };
        let samples = 0;
        assert.equal(hitSlot(skeleton, point, (region, u, v) => {
            assert.equal(region.name, "fx");
            assert.ok(u >= region.u && u <= region.u2 && v >= region.v && v <= region.v2);
            return ++samples === 2;
        }), bottom);
        assert.equal(hitSlot(skeleton, point, () => true), top);
        assert.equal(hitSlot(skeleton, { x: 60, y: 30 }, () => true), null);
        top.color.a = 0;
        assert.equal(hitSlot(skeleton, point, () => true), bottom);
        top.color.a = 1;
        top.getAttachment().vertices[0] += 20;
        assert.equal(hitSlot(skeleton, point, () => true), bottom);
        const region = atlas.regions[0];
        assert.equal(pageImage(region.page), image);
        assert.deepEqual(regionRect(region), { x: 8, y: 4, width: 8, height: 6, degrees: 90 });
        const calls = [];
        const ctx = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]) });
        restoreRegion(ctx, region, image);
        assert.deepEqual(calls, [["save"], ["translate", 4, 8], ["rotate", Math.PI / 2],
            ["drawImage", image, 8, 4, 8, 6, -4, -3, 8, 6], ["restore"]]);
    });
}

test("拾取遵守裁剪起止插槽和网格内的透明像素", async () => {
    const { hitSlot } = await geometry;
    const bone = {};
    const patch = {
        region: {}, color: { a: 1 }, uvs: [0,0, 1,0, 1,1, 0,1],
        computeWorldVertices(_, out) { out.push(0,0, 10,0, 10,10, 0,10); },
    };
    const base = { bone, color: { a: 1 }, data: {}, getAttachment: () => patch };
    const front = { ...base, data: {} };
    const clip = {
        endSlot: front.data, worldVerticesLength: 8,
        computeWorldVertices(_, start, count, out) { out.push(0,0, 5,0, 5,10, 0,10); },
    };
    const scene = { color: { a: 1 }, drawOrder: [base, { bone, data: {}, getAttachment: () => clip }, front] };
    assert.equal(hitSlot(scene, { x: 3, y: 5 }, () => true), front);
    assert.equal(hitSlot(scene, { x: 8, y: 5 }, () => true), base);
    assert.equal(hitSlot(scene, { x: 3, y: 5 }, () => false), null);
});

test("拖拽位移能从镜像、旋转、缩放、斜切的骨骼坐标系中反解", async () => {
    const { localDelta } = await geometry;
    const { attachmentAxes } = await import("../src/viewer/attachment-renderer.js");
    const bone = { a: 0, b: 3, c: 2, d: -1 };
    for (const followScale of [true, false]) for (const followRotation of [true, false]) {
        const axes = attachmentAxes(bone, { followScale, followRotation });
        const delta = localDelta(axes, 8, -19);
        assert.ok(Math.abs(axes.a * delta.x + axes.b * delta.y - 8) < 1e-8);
        assert.ok(Math.abs(axes.c * delta.x + axes.d * delta.y + 19) < 1e-8);
    }
    assert.equal(localDelta({ a: 1, b: 2, c: 2, d: 4 }, 10, 9), null);
});
