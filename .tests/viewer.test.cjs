const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

function run(page, ...files) {
    for (const file of files) {
        const filename = join(__dirname, "../src", file + ".js");
        vm.runInContext(readFileSync(filename, "utf8"), page, { filename });
    }
}

function context() {
    const page = vm.createContext({ URL, t: key => key, addEventListener() {} });
    page.window = page;
    return page;
}

function file(path, lastModified = 1) {
    return { name: path.split("/").pop(), webkitRelativePath: path, size: 12, lastModified };
}

const atlas = ["a/page.png", "b/page.png"].map(name => name + "\nsize: 16,16\n").join("\n");

test("同名图集页按相对路径分组、解码和绑定，缺页不能复用另一个目录的贴图", () => {
    const page = context();
    run(page, "loader/atlas-pages", "files/file-handler");
    const data = file("root/demo.skel");
    const sheet = file("root/demo.atlas");
    const a = file("root/a/page.png");
    const b = file("root/b/page.png");
    const groups = page.groupSpineFiles([data, sheet, b, a, file("other/page.png")], new Map([[sheet, atlas]]));
    assert.equal(groups.length, 1);
    assert.equal(groups[0].files.length, 4);
    const pairs = page.pairAtlasPages(atlas, groups[0].files);
    assert.equal(pairs[0].file, a);
    assert.equal(pairs[1].file, b);
    assert.equal(page.textureForAtlasPath(pairs, [101, 102], "b/page.png"), 102);
    assert.equal(page.textureForAtlasPath([{ name: "page.png" }, { name: "../page.png" }], [1, 2], "../page.png"), 2);
    assert.equal(page.pairAtlasPages(atlas, [sheet, a])[1].file, null);
    assert.equal(page.pairAtlasPages(atlas.replace("a/page", "page"), [sheet, file("root/page.png")])[1].file, null);
});

test("远程资源显式查询串优先，普通相对地址继承入口查询串", () => {
    const page = context();
    run(page, "loader/atlas-pages", "loader/remote-spine");
    const base = "https://example.org/a/hero.atlas?ts=10";
    assert.equal(page.resolveAtlasPageUrl(base, "hero.png?ts=20"), "https://example.org/a/hero.png?ts=20");
    assert.equal(page.resolveAtlasPageUrl(base, "hero.png"), "https://example.org/a/hero.png?ts=10");
});

test("多页纹理分批解码，乱序完成后仍按图集顺序绑定", async () => {
    const page = context();
    const pending = new Map();
    page.URL = { createObjectURL: f => f.name, revokeObjectURL: url => pending.delete(url) };
    page.Image = class { set src(name) { this.name = name; pending.set(name, this); } };
    run(page, "loader/atlas-pages");
    const names = Array.from({ length: 6 }, (_, i) => i + ".png");
    const loading = page.loadAtlasPageImages(names.map(n => file(n)), names.map(n => n + "\nsize: 4,4\n").join("\n"));
    assert.equal(pending.size, 4);
    for (const image of [...pending.values()].reverse()) image.onload();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(pending.size, 2);
    for (const image of [...pending.values()].reverse()) image.onload();
    assert.deepEqual(Array.from(await loading, p => p.image.name), names);
    assert.equal(pending.size, 0);
});

test("追加时跳过重复素材，单独更新贴图仍可导入，清空后丢弃未完成的读取", async () => {
    const page = context();
    run(page, "loader/atlas-pages", "files/file-handler");
    page.renderSpineFileList = page.log = page.loadSpineGroup = () => {};
    const search = { value: "old" };
    page.document = { getElementById: id => id === "spine-file-search" ? search : null };
    const files = [file("demo.json"), file("demo.atlas"), file("demo.png")];
    page.readFileAsText = async () => "demo.png\nsize: 16,16";
    await page.handleFiles(files);
    await page.handleFiles(files.slice().reverse());
    await page.handleFiles([files[0], files[1], file("demo.png", 2)]);
    assert.deepEqual(Array.from(page.spineFileGroups, group => group.displayName), ["demo", "demo (2)"]);
    let done;
    page.readFileAsText = () => new Promise(resolve => { done = resolve; });
    const pending = page.handleFiles(files);
    page.clearSpineList();
    done("");
    await pending;
    assert.equal(page.spineFileGroups.length, 0);
    assert.equal(search.value, "");
});

function element() {
    return {
        children: [], dataset: {}, style: {}, classList: { toggle() {} },
        addEventListener() {}, appendChild(child) { this.children.push(child); },
        replaceChildren(...children) { this.children = children; },
        set innerHTML(_) { throw new Error("事件不得作为 HTML 插入"); },
    };
}

test("存储被禁用或收藏损坏时仍能使用收藏、颜色和配置", () => {
    const page = context();
    const fields = {};
    const field = key => fields[key] ||= element();
    page.document = { getElementById: field, addEventListener() {} };
    page.localStorage = { getItem: () => "{", setItem() { throw new Error("QuotaExceededError"); } };
    run(page, "state/globals", "ui/ui-utils", "viewer/view-manager");
    assert.equal(page.readFavorites().size, 0);
    Object.defineProperty(page, "localStorage", { get() { throw new Error("SecurityError"); } });
    page.toggleFav("hero", element(), element());
    assert.deepEqual([...page.readFavorites()], ["hero"]);
    run(page, "config/config-manager");
    page.setBgCheckerboard();
    page.saveConfig();
    const key = "spine_viewer_config_v1";
    const config = JSON.parse(page.viewerStorage.getItem(key));
    assert.equal(config.bgType, "checkerboard");
    page.setBgColor("#223344");
    assert.equal(page.viewerConfig.bgType, "color");
    assert.equal(page.viewerConfig.bgColor[3], 0);
    for (const [id, value] of Object.entries({
        "speed-select": "1.0", "fps-select": "60", "export-format": "png", "export-digits": "3",
    })) Object.assign(field(id), { value, options: [{ value }] });
    page.viewerStorage.setItem(key, JSON.stringify({ ...config, speed: "bad", fps: "-1" }));
    page.loadConfig();
    assert.equal(page.viewerConfig.bgType, "checkerboard");
    assert.equal(page.viewerConfig.speed, 1);
    assert.equal(page.viewerConfig.targetFps, 60);
    let rgba;
    page.skeleton = { color: { set(...values) { rgba = values; } } };
    page.updateSkeletonTint("#ff6600");
    assert.deepEqual(rgba, [1, 0.4, 0, 1]);
    assert.equal(field("skeleton-tint").value, "#ff6600");
});

test("首帧事件立即可用，事件内容按原文显示，切换和清空时解绑", () => {
    const page = context();
    const log = element();
    page.document = { getElementById: () => log, createElement: element, querySelectorAll: () => [] };
    const listeners = new Set();
    const makeState = () => ({
        addListener: l => listeners.add(l), removeListener: l => listeners.delete(l),
    });
    run(page, "effects/event-system");
    page.eventSystem.showToasts = false;
    const first = makeState();
    page.eventSystem.attach(first);
    page.eventSystem.attach(first);
    assert.equal(listeners.size, 1);
    const [listener] = listeners;
    listener.event(null, { data: { name: "x<b>y</b>" }, stringValue: "<br>" });
    assert.equal(log.children[0].children.map(el => el.textContent).join(""), '⚡ x<b>y</b> Str:"<br>"');
    page.eventSystem.attach(makeState());
    assert.equal(listeners.has(listener), false);
    page.eventSystem.detach();
    assert.equal(listeners.size, 0);
});

test("隐藏统计时不建表，开启后重用节点，帧率按经过的总时间计算", () => {
    const page = context();
    const hud = element();
    let now = 1;
    page.performance = { now: () => now };
    page.viewerConfig = {};
    page.document = { getElementById: id => id === "stats-hud" ? hud : null, createElement: element };
    page.skeleton = { bones: [], slots: [] };
    run(page, "viewer/debug-tools");
    const tick = () => page.debugTools.tick(page.skeleton);
    tick();
    for (let i = 0; i < 6; i++) {
        now += 1000 / 30;
        tick();
        now += 1000 / 60;
        tick();
    }
    assert.equal(hud.children.length, 0);
    assert.ok(Math.abs(page.debugTools.stats.fps - 40) < 2);
    page.viewerConfig.showStats = true;
    page.debugTools.paintStats();
    const fps = hud.children[1];
    assert.ok(fps);
    page.debugTools.paintStats();
    assert.equal(hud.children[1], fps);
});

test("精灵图复用同一张源图，校验网格，按行定位每帧，取消释放预览", () => {
    const page = context();
    const fields = { "sheet-rows": { value: "2" }, "sheet-cols": { value: "3" },
        "sheet-total": { value: "7" }, "sheet-modal": element() };
    const alerts = [];
    page.alert = key => alerts.push(key);
    page.document = { getElementById: key => fields[key] };
    run(page, "effects/effect-system");
    const effects = page.effectSystem;
    effects.updateResList = () => {};
    const sheet = { width: 60, height: 24 };
    effects.pendingSheet = { name: "spark", sheet };
    effects.confirmSlice();
    assert.deepEqual(alerts, ["sheet.invalid"]);
    assert.equal(effects.effects.spark, undefined);
    fields["sheet-total"].value = "5";
    effects.confirmSlice();
    assert.equal(effects.pendingSheet, null);
    const effect = effects.effects.spark;
    assert.equal(effect.frameCount, 5);
    assert.equal(effect.sheet, sheet);
    const draws = [];
    page.drawEffectFrame({ drawImage: (...args) => draws.push(args) }, effect, 4);
    assert.deepEqual(draws, [[sheet, 20, 12, 20, 12, -10, 8, 20, 12]]);
    effects.pendingSheet = { name: "next", sheet };
    effects.closeSheet();
    assert.equal(effects.pendingSheet, null);
});

test("导入损坏的序列帧会退出加载并回收临时 URL", async () => {
    const page = context();
    const revoked = [], alerts = [];
    let removed = false;
    page.document = {
        createElement: () => ({ style: {}, remove() { removed = true; } }),
        body: { appendChild() {} },
    };
    page.URL = { createObjectURL: f => f.name, revokeObjectURL: url => revoked.push(url) };
    page.Image = class { set src(path) { if (path === "2.png") this.onerror(); else this.onload(); } };
    page.alert = key => alerts.push(key);
    run(page, "loader/atlas-pages", "effects/effect-system");
    await page.effectSystem.loadEffectFromFiles([file("2.png"), file("1.png")]);
    assert.deepEqual(revoked, ["1.png", "2.png"]);
    assert.deepEqual(alerts, ["fx.loadFail"]);
    assert.ok(removed);
});

test("挂件配置按图集和贴图恢复同一骨架的不同素材版本", async t => {
    const mounts = await import("../src/viewer/spine-attachments.js");
    const variant = modified => ({
        name: "hero", displayName: "hero",
        files: [file("hero.json"), file("hero.atlas"), file("hero.png", modified)],
    });
    const first = variant(1), second = variant(2);
    second.displayName = "hero (2)";
    global.window = { spineFileGroups: [first, second], currentSpineFiles: second.files, t: key => key };
    t.after(() => { mounts.clear(); delete global.window; });
    const saved = JSON.parse(JSON.stringify(mounts.saveSetup()));
    [first.displayName, second.displayName] = [second.displayName, first.displayName];
    await mounts.restoreSetup(saved);
    window.currentSpineFiles = first.files;
    await assert.rejects(mounts.restoreSetup(saved), /wrongPrimary/);
});
