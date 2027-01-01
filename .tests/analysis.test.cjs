const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const modulePromise = import("../src/viewer/asset-analysis.js");

for (const version of ["3.6", "3.7", "3.8", "4.0", "4.1", "4.2"]) {
    test(version + " 分析模型的可见网格、权重、帧数、图集占比及损坏区域", async () => {
        const { describe } = await modulePromise;
        const scope = vm.createContext({});
        scope.window = scope.self = scope;
        for (const name of ["public/vendor/spine/" + version + "/spine-webgl.js", "src/loader/atlas-pages.js"]) {
            vm.runInContext(readFileSync(join(__dirname, "..", name), "utf8"), scope);
        }
        const { spine } = scope;
        const image = { width: 16, height: 8 };
        const atlas = scope.makeSpineAtlas(spine, [
            "page.png", "size: 16,8", "format: RGBA8888", "filter: Linear,Linear", "repeat: none",
            "face", "  rotate: true", "  xy: 8,0", "  size: 6,8", "  orig: 6,8", "  offset: 0,0", "  index: -1", ""
        ].join("\n"), [{ name: "page.png", image }], [{ getImage: () => image, setFilters() {}, setWraps() {} }]);
        const parts = {
            head: { face: { width: 6, height: 8 } },
            fx: { face: { type: "mesh", uvs: [0,0,1,0,0,1], triangles: [0,1,2],
                vertices: [1,0,0,0,1, 1,0,1,0,1, 1,0,0,1,1], hull: 3, width: 6, height: 8 } },
        };
        const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData({
            skeleton: { spine: version + ".00" }, bones: [{ name: "root" }],
            slots: Object.keys(parts).map(name => ({ name, bone: "root", attachment: "face" })),
            skins: ["3.6", "3.7"].includes(version) ? { default: parts } : [{ name: "default", attachments: parts }],
            animations: { walk: { bones: { root: { translate: [{ time: 0 }, { time: 1, x: 3 }] } } } }
        });
        const sk = new spine.Skeleton(data);
        sk.updateWorldTransform(spine.Physics?.pose);
        const report = describe(sk, atlas);
        assert.deepEqual(report.issues, []);
        assert.equal(report.vertices, 7);
        assert.equal(report.triangles, 3);
        assert.equal(report.weights, 3);
        assert.equal(report.textureBytes, 512);
        assert.equal(report.animations[0].keys, 2);
        assert.equal(report.pages[0].utilization, 48 / 128);
        sk.slots[1].color.a = 0;
        atlas.regions.push({ ...atlas.regions[0] }, { ...atlas.regions[0], x: 15 });
        const changed = describe(sk, atlas, ["lost"]);
        assert.equal(changed.vertices, 4);
        assert.equal(changed.pages[0].utilization, 48 / 128);
        assert.deepEqual(changed.issues.map(row => row[0]), ["missingRegion", "invalidRegion"]);
    });
}

test("WebGL 单帧分析只记绘制时生效的状态，异常后恢复实例及原型方法", async () => {
    const { traceDraws } = await modulePromise;
    const gl = Object.assign(Object.create({ drawElements() {} }), {
        TEXTURE_BINDING_2D: 0, BLEND_SRC_RGB: 1, BLEND_DST_RGB: 2, BLEND_SRC_ALPHA: 3, BLEND_DST_ALPHA: 4,
        values: ["a", 1, 2, 3, 4], getParameter(key) { return this.values[key]; }, drawArrays() {}
    });
    const saved = gl.drawArrays;
    const trace = traceDraws(gl, () => {
        gl.drawElements();
        gl.values[0] = "b";
        gl.drawArrays();
        gl.values[1] = 5;
        gl.drawElements();
    });
    assert.deepEqual(trace, { calls: 3, textureChanges: 1, blendChanges: 1 });
    assert.throws(() => traceDraws(gl, () => { throw Error("interrupted"); }), /interrupted/);
    assert.equal(gl.drawArrays, saved);
    assert.equal(Object.hasOwn(gl, "drawElements"), false);
});
