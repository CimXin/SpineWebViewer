const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const versions = ["3.6", "3.7", "3.8", "4.0", "4.1", "4.2"];
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} ≈ ${b}`);

function element(value = "") {
    return {
        value, children: [], style: {},
        addEventListener(key, listener) { this[key] = listener; },
        replaceChildren() { this.children.length = 0; },
        appendChild(child) { this.children.push(child); },
    };
}

async function page(t, id) {
    const elements = {
        "play-mode": element("once"), "anim-select": element("move"),
        "queue-anim": element("move"), "queue-list": element(),
        "extra-tracks-container": element(), "btn-play": element(),
        "bg-color": element(), "time-text": element(), timeline: element(),
    };
    global.document = {
        getElementById: key => elements[key],
        createElement: () => element(), addEventListener() {},
    };
    global.window = {
        viewerConfig: { targetFps: 60, speed: 1, timeMode: "seconds" },
        addEventListener() {},
    };
    t.after(() => { delete global.window; delete global.document; });
    await import("../src/viewer/anim-control.js?" + id);
    await import("../src/viewer/anim-director.js?" + id);
    await import("../src/viewer/debug-renderer.js?" + id);
    return elements;
}

test("预览用实际绘制间隔计时，导出不受刷新率、倍速和预览帧率限制", async t => {
    await page(t, "clock");
    const { animControl: ctrl, viewerConfig: config } = window;
    for (const hz of [60, 120, 144]) {
        for (const targetFps of [24, 30, 60]) {
            for (const speed of [0.5, 1, 2]) {
                Object.assign(config, { speed, targetFps });
                ctrl.resetClock();
                let seconds = 0, frames = 0;
                for (let i = 0; i <= hz * 10; i++) {
                    const dt = ctrl.nextDelta(Math.round(i * 1000 / hz));
                    if (dt === null) continue;
                    seconds += dt;
                    frames++;
                }
                near(seconds, speed * 10);
                assert.equal(frames, 1 + targetFps * 10);
            }
        }
    }
    config.isExporting = true;
    for (let i = 1; i <= 10; i++) assert.equal(ctrl.nextDelta(10000 + i * 4), 0);
    config.isExporting = false;
    assert.equal(ctrl.nextDelta(30000), 0);
});

for (const version of versions) {
    test(`Spine ${version} 时间轴、队列、独立导出与调试骨骼`, async t => {
        const ui = await page(t, version);
        const runtime = {};
        const file = join(__dirname, "..", "public/vendor/spine", version, "spine-webgl.js");
        vm.runInNewContext(readFileSync(file, "utf8"), runtime);
        const { spine } = runtime;
        const data = new spine.SkeletonJson({}).readSkeletonData({
            skeleton: { spine: version + ".0" },
            bones: [{ name: "root", x: 2, y: 3, rotation: 90, scaleX: 2, length: 10 }],
            events: { ping: {} },
            animations: {
                move: {
                    bones: { root: { translate: [{ time: 0 }, { time: 2, x: 10 }] } },
                    events: [{ time: 0.25, name: "ping" }],
                },
                idle: { bones: { root: { translate: [{ time: 0 }, { time: 1 }] } } },
            },
        });
        const makeState = () => new spine.AnimationState(new spine.AnimationStateData(data));
        const state = makeState();
        const skeleton = new spine.Skeleton(data);
        const track = state.setAnimation(0, "move", true);
        Object.assign(window, { spine, skeleton, animationState: state });
        const { animControl: ctrl, animDirector: director, viewerConfig: config } = window;
        const frame = dt => ctrl.applyFrame(skeleton, state, dt);
        let events = 0;
        window.eventSystem = { attach(st) { st.addListener({ event() { events++; } }); } };
        director.attach();
        assert.equal(track.loop, false);
        frame(0.2);
        ctrl.togglePlay();
        ui.timeline.pointerdown();
        ui.timeline.input({ target: { value: 200 } });
        for (let i = 0; i < 5; i++) frame(0.1);
        assert.equal(events, 1);
        ui.timeline.pointercancel();
        assert.equal(ctrl.isScrubbing, false);
        ui.timeline.pointerdown();
        ui.timeline.input({ target: { value: 750 } });
        ui.timeline.pointerup();
        frame(0.1);
        near(track.trackTime, 1.5);
        near(skeleton.bones[0].x, 9.5);
        ui.timeline.input({ target: { value: 500 } });
        frame(0.1);
        near(track.trackTime, 1);
        ctrl.togglePlay();
        frame(4.5);
        assert.equal(ui["time-text"].textContent, "2.00 / 2.00");
        assert.equal(Number(ui.timeline.value), 1000);
        ui["play-mode"].value = "pingpong";
        director.setMode("pingpong");
        frame(0.5);
        near(ctrl.currentTime, 1.5);
        ui["play-mode"].value = "once";
        director.setMode("once");
        frame(0.5);
        ctrl.step(-1);
        near(track.trackTime, 2 - 1 / 60);
        ctrl.togglePlay();

        ui["play-mode"].value = "pingpong";
        director.playPrimary("move");
        for (const [index, time] of [0, 0.5, 1, 1.5, 2, 1.5, 1, 0.5, 0, 0.5].entries()) {
            frame(index === 0 ? 0 : 0.5);
            near(ctrl.currentTime, time);
            near(skeleton.bones[0].x, 2 + time * 5);
        }
        ui.timeline.pointerdown();
        ui.timeline.input({ target: { value: 1000 } });
        for (let i = 0; i < 3; i++) {
            frame(0.1);
            near(ctrl.currentTime, 2);
        }
        ui.timeline.pointerup();
        frame(0.5);
        near(ctrl.currentTime, 1.5);
        ui["queue-anim"].value = "idle";
        director.enqueue();
        for (let i = 0; i < 4; i++) frame(0.5);
        assert.equal(ui["anim-select"].value, "idle");
        ui["play-mode"].value = "loop";
        ui["queue-anim"].value = "move";
        director.playPrimary("move");
        frame(0);
        director.enqueue();
        ui["queue-anim"].value = "idle";
        director.enqueue();
        assert.equal(ui["queue-list"].children.length, 2);
        frame(2);
        frame(0.1);
        assert.equal(ui["queue-list"].children.length, 1);
        frame(2);
        frame(0.1);
        assert.equal(ui["anim-select"].value, "idle");

        ui["extra-tracks-container"].appendChild(element());
        director.setupPose();
        assert.equal(ui["extra-tracks-container"].children.length, 0);
        assert.equal(state.getCurrent(0), null);
        ctrl.togglePlay();
        frame(0.1);
        assert.equal(state.getCurrent(0).animation.name, "idle");

        const scene = { state: makeState(), skeleton: new spine.Skeleton(data) };
        scene.state.setAnimation(0, "move", true);
        Object.assign(config, { isExporting: true, exportScene: scene });
        Object.assign(ctrl, { isScrubbing: true, targetTime: 1.25 });
        assert.equal(frame(0), scene.skeleton);
        near(scene.skeleton.bones[0].x, 8.25);
        near(state.getCurrent(0).trackTime, 0.1);
        near(skeleton.bones[0].x, 2);
        Object.assign(config, { isExporting: false, exportScene: null });

        const lines = [];
        const ctx = new Proxy({ lineTo: (x, y) => lines.push([x, y]) }, {
            get: (obj, key) => obj[key] ?? (() => {}),
        });
        Object.assign(config, {
            debugCtx: ctx, debugCanvas: { width: 800, height: 600 },
            showOrigin: false, showBones: true, boneColor: "#00ff00", boneScale: 1,
        });
        window.debugRenderer.drawBones(skeleton, 0, 0, 1, 600);
        assert.equal(lines.length, 3);
        assert.ok(lines.flat().every(Number.isFinite));
        near(lines[1][0], 2);
        near(lines[1][1], 23);
        window.debugRenderer.drawBoneHighlight(ctx, skeleton, "root", 1);
        near(lines.at(-1)[1], 23);
    });
}
