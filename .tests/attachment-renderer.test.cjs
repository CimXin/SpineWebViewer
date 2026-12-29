const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

function near(actual, expected) {
    assert.equal(actual.length, expected.length);
    actual.forEach((value, i) => {
        assert.ok(Math.abs(value - expected[i]) < 1e-4, `[${actual}] ≈ [${expected}]`);
    });
}

test("挂件配置随文件恢复，重复挂载只加载一次，失败回滚后按引用释放", async t => {
    const mounts = await import("../src/viewer/spine-attachments.js");
    const filename = join(__dirname, "..", "public/vendor/spine/3.8/spine-webgl.js");
    const runtime = {};
    vm.runInNewContext(readFileSync(filename, "utf8"), runtime, { filename });
    const { spine } = runtime;
    let uploads = 0, releases = 0;
    spine.webgl.GLTexture = class {
        constructor() { uploads++; }
        dispose() { releases++; }
    };
    const main = { name: "arm", displayName: "arm", files: [{ name: "arm.json" }] };
    const fx = { name: "fx", displayName: "fx", files: [{ name: "fx.json" }, { name: "fx.atlas" }] };
    const data = { skeleton: { spine: "3.8.95" }, bones: [{ name: "grip" }] };
    const skeleton = new spine.Skeleton(new spine.SkeletonJson({}).readSkeletonData(data));
    Object.assign(skeleton, { x: 13, y: -4 });
    Object.assign(skeleton.bones[0], { x: 8, y: -3 });
    skeleton.updateWorldTransform();
    global.window = {
        spine, skeleton, viewerConfig: {}, currentSpineFiles: main.files, spineFileGroups: [main, fx],
        spineInstance: { gl: { isContextLost: () => false, getParameter: () => false, pixelStorei() {} } },
        readFileAsText: async () => JSON.stringify(data),
        loadAtlasPageImages: async () => [{}, {}], makeSpineAtlas: () => ({}), t: key => key
    };
    t.after(() => { mounts.clear(); delete global.window; });
    assert.equal(mounts.defaults.origin, "bone");
    for (const [x, origin] of [[2, "bone"], [3, "skeleton"]]) {
        const asset = await mounts.acquire(fx);
        mounts.replace(null, mounts.makeItem(asset, { ...mounts.defaults, bone: "grip", resource: "fx", x, origin }));
    }
    assert.equal(uploads, 2);
    // 绑定后再挪动骨骼，保存和恢复都不应重新采样。
    Object.assign(skeleton.bones[0], { x: 28, y: 7 });
    skeleton.updateWorldTransform();
    const setup = JSON.parse(JSON.stringify(mounts.saveSetup()));
    assert.deepEqual(setup.attachments.map(item => item.origin), ["bone", "skeleton"]);
    assert.equal(setup.attachments[0].originOffset, undefined);
    assert.deepEqual(setup.attachments[1].originOffset, { x: -8, y: 3 });
    delete setup.attachments[0].origin; // 旧版配置没有原点字段。
    mounts.replace(mounts.items[0], null);
    assert.equal(releases, 0);
    mounts.replace(mounts.items[0], null);
    assert.equal(releases, 2);
    main.displayName = "folder/arm";
    fx.displayName = "folder/fx";
    await mounts.restoreSetup(setup);
    assert.deepEqual(mounts.items.map(item => item.config.x), [2, 3]);
    assert.deepEqual(mounts.items.map(item => item.config.origin), ["bone", "skeleton"]);
    assert.equal(mounts.items[0].config.resource, "folder/fx");
    const raw = setup.attachments[1];
    assert.deepEqual(mounts.items[1].config.originOffset, { x: -8, y: 3 });
    delete raw.originOffset;
    await mounts.restoreSetup(setup);
    assert.deepEqual(mounts.items[1].config.originOffset, { x: -28, y: -7 });
    raw.originOffset = { x: 0, y: 0 };
    await mounts.restoreSetup(setup);
    assert.deepEqual(mounts.items[1].config.originOffset, { x: 0, y: 0 });
    const first = mounts.items[0];
    for (const value of ["world", null]) {
        raw.origin = value;
        await assert.rejects(mounts.restoreSetup(setup), /attachment\.invalid/);
        assert.equal(mounts.items[0], first);
    }
    raw.origin = "skeleton";
    for (const value of [null, { x: 1 }, { x: 0, y: "2" }, { x: Infinity, y: 0 }]) {
        raw.originOffset = value;
        await assert.rejects(mounts.restoreSetup(setup), /attachment\.invalid/);
        assert.equal(mounts.items[0], first);
    }
    raw.originOffset = { x: 0, y: 0 };
    raw.bone = "absent";
    await assert.rejects(mounts.restoreSetup(setup), /missingBone/);
    assert.equal(mounts.items[0], first);
    mounts.replace(first, null);
    mounts.replace(mounts.items[0], null);
    assert.equal(releases, 4);
    data.skeleton.spine = "4.2.43";
    await assert.rejects(mounts.acquire(fx), /versionMismatch/);
    assert.equal(uploads, 4);
});

for (const version of ["3.6", "3.7", "3.8", "4.0", "4.1", "4.2"]) {
    test(`Spine ${version} 挂点变换、动画采样与绘制层级`, async t => {
        const filename = join(__dirname, "..", "public/vendor/spine", version, "spine-webgl.js");
        const runtime = {};
        vm.runInNewContext(readFileSync(filename, "utf8"), runtime, { filename });
        const { spine } = runtime;
        const read = json => new spine.SkeletonJson({}).readSkeletonData({
            skeleton: { spine: version + ".0" }, ...json,
        });
        const main = read({
            bones: [{ name: "grip", x: 100, y: -20, rotation: 90, scaleX: 2, scaleY: -3 }],
            animations: { idle: { bones: { grip: { translate: [{ time: 0 }, { time: 2 }] } } } },
        });
        const skeleton = new spine.Skeleton(main);
        skeleton.updateWorldTransform(spine.Physics?.pose);
        const bone = skeleton.bones[0];
        const animationState = new spine.AnimationState(new spine.AnimationStateData(main));
        const track = animationState.setAnimation(0, "idle", true);
        const animControl = { isPlaying: true, isScrubbing: false, targetTime: -1 };
        const viewerConfig = { isExporting: false };
        global.window = { spine, skeleton, animationState, animControl, viewerConfig };
        t.after(() => { delete global.window; });
        const { createAttachmentPlayer, drawAttachments } = await import("../src/viewer/attachment-renderer.js");
        const { originOffsetFor } = await import("../src/viewer/spine-attachments.js");
        const child = read({
            bones: [{ name: "root" }, { name: "tip", parent: "root", x: 3, y: 5 }],
            skins: ["3.6", "3.7"].includes(version) ? { red: {} } : [{ name: "red", attachments: {} }],
            animations: { move: { bones: { tip: { translate: [{ time: 0 }, { time: 1, x: 12 }] } } } },
        });
        function mount(options = {}) {
            const config = {
                animation: "move", skin: "red", x: 4, y: -1, scaleX: 2, scaleY: 0.5, rotation: 90,
                followRotation: true, followScale: true, loop: true, sync: true,
                visible: true, layer: "front", ...options,
            };
            return { config, bone, player: createAttachmentPlayer(child, config) };
        }
        const front = mount();
        const back = mount({ sync: false, layer: "back" });
        const items = [front, back, mount({ visible: false })];
        function draw(layer, dt = 0.25) {
            const drawn = [];
            drawAttachments(items, layer, sk => drawn.push(sk), dt);
            return drawn;
        }
        const tip = item => item.player.skeleton.findBone("tip").x;
        const root = front.player.skeleton.bones[0];
        assert.equal(front.player.skeleton.skin.name, "red");
        assert.notEqual(front.player.state, back.player.state);
        track.trackTime = 0.25;
        for (let i = 0; i < 3; i++) {
            // 父级含镜像和非均匀缩放，叠加局部偏移、旋转和缩放，重复绘制不得累积。
            const drawn = draw("front");
            assert.equal(drawn.length, 1);
            assert.equal(drawn[0], front.player.skeleton);
            near([root.worldX, root.worldY, root.a, root.b, root.c, root.d], [97, -12, 6, 0, 0, -1]);
            const end = drawn[0].findBone("tip");
            near([end.worldX, end.worldY], [133, -17]);
        }
        const rear = draw("back");
        assert.equal(rear.length, 1);
        assert.equal(rear[0], back.player.skeleton);
        near([tip(back)], [6]);
        animControl.isPlaying = false;
        draw("back");
        near([tip(back)], [6]);
        animControl.isPlaying = true;
        animControl.isScrubbing = true;
        for (const [time, x] of [[0.75, 12], [0.125, 4.5], [1.25, 6]]) {
            track.trackTime = animControl.targetTime = time;
            draw("front");
            draw("back");
            near([tip(front), tip(back)], [x, 6]);
        }
        skeleton.x = 25;
        skeleton.y = -10;
        skeleton.updateWorldTransform(spine.Physics?.pose);
        const offset = originOffsetFor("grip");
        assert.deepEqual(offset, { x: -100, y: 20 });
        for (const [rotate, scale, x, y] of [
            [true, true, 97, -12], [true, false, 101, -16], [false, true, 108, -17], [false, false, 104, -21],
        ]) {
            Object.assign(front.config, { origin: "bone", followRotation: rotate, followScale: scale });
            delete front.config.originOffset;
            draw("front");
            near([root.worldX, root.worldY], [skeleton.x + x, skeleton.y + y]);
            // 绑定帧对齐主骨架原点，保留挂件原来的旋转和缩放。
            const axes = [root.a, root.b, root.c, root.d];
            front.config.origin = "skeleton";
            front.config.originOffset = offset;
            draw("front");
            near([root.worldX, root.worldY, root.a, root.b, root.c, root.d], [29, -11, ...axes]);
        }
        // 骨骼平移 (+12, -7)，后续旋转、缩放和镜像只影响朝向与尺寸。
        Object.assign(front.config, { followRotation: true, followScale: true });
        Object.assign(bone, { x: 112, y: -27, rotation: 0, scaleX: -1, scaleY: 2 });
        skeleton.updateWorldTransform(spine.Physics?.pose);
        draw("front");
        near([root.worldX, root.worldY, root.a, root.b, root.c, root.d], [41, -18, 0, 0.5, 4, 0]);
        skeleton.x += 9;
        skeleton.y += 15;
        skeleton.updateWorldTransform(spine.Physics?.pose);
        draw("front");
        near([root.worldX, root.worldY], [50, -3]);
        assert.deepEqual(front.config.originOffset, { x: -100, y: 20 });
        // 零偏移仍按世界轴应用手调值，不退回骨骼局部坐标。
        bone.x = bone.y = 0;
        skeleton.updateWorldTransform(spine.Physics?.pose);
        front.config.originOffset = originOffsetFor("grip");
        draw("front");
        near([root.worldX, root.worldY], [38, 4]);
        // 主轨处于 1.25 秒，1 秒的挂件分别循环、停在末帧、保持初始姿势。
        const once = mount({ loop: false });
        const setup = mount({ animation: "", skin: "" });
        items.push(once, setup);
        assert.equal(draw("front").length, 3);
        near([tip(front), tip(once), tip(setup)], [6, 15, 3]);
        animationState.clearTracks();
        draw("front");
        near([tip(front), tip(once)], [3, 3]);
        viewerConfig.isExporting = true;
        assert.equal(draw("front").length, 0);
    });
}
