const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

function element(value = "") {
    return {
        value, children: [], style: {}, addEventListener() {},
        appendChild(el) { this.children.push(el); },
        replaceChildren() { this.children.length = 0; },
    };
}

function makeScene(version) {
    const nodes = {
        "play-mode": element("loop"), "anim-select": element("walk"),
        "stage-list": element(), "btn-play": element(), "bg-color": element(),
        timeline: element(), "time-text": element(),
    };
    const pending = new Map();
    const page = vm.createContext({
        document: { createElement: () => element(), getElementById: id => nodes[id], addEventListener() {} },
        viewerConfig: { targetFps: 30, speed: 1 }, now: 0,
        requestAnimationFrame(fn) { pending.set(1, fn); return 1; },
        cancelAnimationFrame(id) { pending.delete(id); },
        performance: { now: () => page.now },
    });
    page.self = page.window = page;
    for (const path of ["public/vendor/spine/" + version + "/spine-webgl.js", "src/viewer/anim-control.js",
        "src/viewer/anim-director.js", "src/effects/effect-system.js"]) {
        const code = readFileSync(join(__dirname, "..", path), "utf8");
        // 此处只用同一骨架创建副本，不加载额外资源。
        vm.runInContext(code.replace(/^import .+/m, ""), page, { filename: path });
    }
    const { spine, animDirector, animControl, effectSystem, stageCompare } = page;
    const move = x => ({ root: { translate: [{ time: 0 }, { time: 2, x }] } });
    const data = new spine.SkeletonJson({}).readSkeletonData({
        skeleton: { spine: version + ".0" }, bones: [{ name: "root" }],
        events: { spark: {} },
        animations: {
            walk: { bones: move(10), events: [{ time: 0.25, name: "spark" }, { time: 1.75, name: "spark" }] },
            run: { bones: move(20) },
        },
    });
    const skeleton = page.skeleton = new spine.Skeleton(data);
    const state = page.animationState = new spine.AnimationState(new spine.AnimationStateData(data));
    state.setAnimation(0, "walk", true);
    animDirector.attach();
    effectSystem.currentEvents = ["spark"];
    effectSystem.effects.flash = { frameCount: 10, fps: 10 };
    effectSystem.bindings.spark = [{ id: "flash", zIndex: -1 }];
    function frame(dt = 0) {
        animControl.applyFrame(skeleton, state, dt);
        let copy;
        stageCompare.draw(sk => { copy = sk; }, dt);
        return copy;
    }
    return { page, nodes, frame, pending, skeleton, animControl, animDirector, effectSystem, stageCompare };
}

for (const version of ["3.6", "3.7", "3.8", "4.0", "4.1", "4.2"]) {
    test("Spine " + version + " 副本、绑定特效按主轨定位，暂停后手动预览仍独立", () => {
        const { page, nodes, frame, pending, skeleton, animControl, animDirector, effectSystem, stageCompare } = makeScene(version);
        const spark = () => effectSystem.activeEffects.find(e => e.sourceEvent === "spark");
        const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + " vs " + b);
        frame(0.45);
        stageCompare.addClone();
        animControl.pauseForStep();
        near(frame(1).bones[0].x, 2.25);
        assert.equal(spark().frameIndex, 2);
        assert.equal(pending.size, 0);
        animControl.seek(1.5);
        near(frame().bones[0].x, 7.5);
        assert.equal(spark(), undefined);
        animControl.step(1);
        near(frame().bones[0].x, skeleton.bones[0].x);
        animControl.seek(0.1);
        frame();
        assert.equal(spark(), undefined);
        animControl.seek(0.35);
        frame();
        assert.equal(spark().frameIndex, 1);
        const selector = nodes["stage-list"].children[0].children[1];
        selector.value = "run";
        selector.onchange();
        near(frame().bones[0].x, 3.5);
        near(skeleton.bones[0].x, 1.75);
        const id = effectSystem.play("flash", 0, 0, 1, { maxLoop: -1, isPreview: true });
        page.now = 550;
        pending.get(1)();
        assert.equal(effectSystem.activeEffects.find(e => e.id === id).frameIndex, 5);
        assert.equal(spark().frameIndex, 1);
        effectSystem.stop(id);
        pending.get(1)();
        assert.equal(effectSystem.frameId, null);
        animControl.togglePlay();
        frame(0.2); // 0.4 秒墙钟时间的 0.5 倍速
        assert.equal(spark().frameIndex, 3);
        frame(1.5); // 上一轮末尾的事件延续到下一轮
        assert.equal(spark().frameIndex, 3);
        animDirector.playPrimary("run");
        frame();
        assert.equal(spark(), undefined);
    });
}
