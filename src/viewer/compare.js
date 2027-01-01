import { createCompositor } from "./compare-renderer.js";
import { compareData, pairPages, countPixelChanges } from "./compare-data.js";

window.registerStrings({
    "compare.hint": "从文件列表添加其他骨架，或用当前骨架创建副本。每个副本可单独选择动作。",
    "compare.clear": "清空对比", "compare.side": "并排", "compare.overlay": "叠加", "compare.diff": "像素差异",
    "compare.clock": "时间轴", "compare.time": "同步秒数", "compare.progress": "同步进度", "compare.independent": "独立播放",
    "compare.target": "对照资源", "compare.opacity": "对照占比", "compare.details": "分析资源差异",
    "compare.sideHint": "并排显示全部副本，共用镜头。仅分析选中的对照资源。",
    "compare.overlayHint": "按骨架原点对齐。0% 只显示主体，100% 只显示对照。",
    "compare.diffHint": "粉橙色标记渲染像素不同的位置，相同位置显示灰色。比较时主体包含可见挂件。",
    "compare.gpuFail": "画面合成失败，已切回并排。{msg}",
    "compare.order": "主体 → 对照", "compare.vertices": "顶点", "compare.triangles": "三角形",
    "compare.textureBytes": "纹理显存估算", "compare.animations": "动作与时长", "compare.bones": "骨骼",
    "compare.slots": "插槽", "compare.skins": "皮肤名称", "compare.regions": "图集区域",
    "compare.pages": "贴图尺寸与像素", "compare.equal": "相同", "compare.count": "{n} 项差异",
    "compare.pixels": "{n} 个像素不同", "compare.checking": "正在比较像素…",
    "compare.bonesLegend": "父级、X、Y、旋转、缩放 XY、倾斜 XY、长度、继承模式",
    "compare.slotsLegend": "顺序、骨骼、附件、混合模式、RGBA",
    "compare.regionsLegend": "贴图、XY、宽高、旋转、偏移 XY、原始宽高",
}, {
    "compare.hint": "Add another file from the list or create a copy. Each copy can play a different animation.",
    "compare.clear": "Clear", "compare.side": "Side by side", "compare.overlay": "Overlay", "compare.diff": "Pixel diff",
    "compare.clock": "Timeline", "compare.time": "Match seconds", "compare.progress": "Match progress", "compare.independent": "Independent",
    "compare.target": "Compare to", "compare.opacity": "Mix", "compare.details": "Compare assets",
    "compare.sideHint": "All copies share one camera. Asset analysis uses just the selected copy.",
    "compare.overlayHint": "Aligned by skeleton origin. 0% shows the main skeleton and 100% shows the copy.",
    "compare.diffHint": "Pink and orange highlight changed pixels. Matches appear in gray. The main skeleton includes visible attachments.",
    "compare.gpuFail": "Could not composite. Switched to side by side. {msg}",
    "compare.order": "Main → Copy", "compare.vertices": "Vertices", "compare.triangles": "Triangles",
    "compare.textureBytes": "Est. texture memory", "compare.animations": "Animations and lengths", "compare.bones": "Bones",
    "compare.slots": "Slots", "compare.skins": "Skin names", "compare.regions": "Atlas regions",
    "compare.pages": "Texture sizes and pixels", "compare.equal": "Identical", "compare.count": "{n} changes",
    "compare.pixels": "{n} pixels differ", "compare.checking": "Comparing pixels…",
    "compare.bonesLegend": "Parent, X, Y, rotation, scale XY, shear XY, length, inherit",
    "compare.slotsLegend": "Order, bone, attachment, blend mode, RGBA",
    "compare.regionsLegend": "Page, XY, width and height, rotation, offsets, original dimensions",
});

const stage = window.stageCompare;
const byId = id => document.getElementById("compare-" + id);
const t = (key, args) => window.t("compare." + key, args);
const report = byId("report");
const modes = byId("group").querySelectorAll("[data-compare]");
let compositor;
let generation = 0;

function displayMode() {
    for (const button of modes) {
        button.setAttribute("aria-pressed", String(stage.presentation === button.dataset.compare));
    }
    byId("opacity-row").hidden = stage.presentation !== "overlay";
    byId("hint").textContent = t(stage.presentation + "Hint");
}

function clearReport() {
    ++generation;
    report.replaceChildren();
    byId("details").disabled = false;
}

window.compareTools = {
    refresh() {
        clearReport();
        const empty = !stage.items.length;
        byId("clear").disabled = empty;
        byId("controls").hidden = empty;
        const target = byId("target");
        target.replaceChildren();
        stage.items.forEach((item, i) => target.add(new Option(item.label, i)));
        target.value = stage.selected;
        displayMode();
    },
    capture(gl) {
        try {
            if (!compositor || compositor.gl !== gl || compositor.width !== gl.canvas.width
                || compositor.height !== gl.canvas.height) {
                this.release();
                compositor = createCompositor(gl);
            }
            compositor.capture();
            return compositor;
        } catch (error) {
            stage.setPresentation("side");
            displayMode();
            window.log(null, "compare.gpuFail", { msg: error.message });
            return null;
        }
    },
    release() {
        compositor?.dispose();
        compositor = null;
    },
};

function row(parent, tag, text, className = "") {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = className;
    parent.appendChild(el);
    return el;
}

function describeMetrics(primary, other) {
    const a = window.spineAnalysis.describe(primary.skeleton, primary.atlas);
    const b = window.spineAnalysis.describe(other.skeleton, other.atlas);
    const table = row(report, "div", "", "compare-values");
    const mib = bytes => (bytes / 1048576).toFixed(2) + " MiB";
    for (const key of ["vertices", "triangles", "textureBytes"]) {
        const format = key === "textureBytes" ? mib : n => n.toLocaleString();
        const delta = b[key] - a[key];
        const change = delta ? " (" + (delta > 0 ? "+" : "−") + format(Math.abs(delta)) + ")" : "";
        row(table, "span", t(key));
        row(table, "span", format(a[key]) + " → " + format(b[key]) + change, delta ? "compare-changed" : "");
    }
}

function describeChanges(key, { before, after, changes }) {
    const box = row(report, "details", "");
    const count = changes.length ? t("count", { n: changes.length }) : t("equal");
    row(box, "summary", t(key) + " " + before + " → " + after + " · " + count);
    if (changes.some(hit => hit.kind === "changed") && ["bones", "slots", "regions"].includes(key)) {
        row(box, "p", t(key + "Legend"), "debug-hint");
    }
    for (const item of changes) {
        const sign = { added: "+ ", removed: "− ", changed: "Δ " }[item.kind];
        const values = item.kind === "changed" ? " · " + item.before + " → " + item.after : "";
        row(box, "p", sign + item.name + values, "compare-" + item.kind);
    }
}

async function describePages(left, right, cancelled) {
    const details = row(report, "details", "");
    details.open = true;
    row(details, "summary", t("pages"));
    const size = p => p ? p.width + "×" + p.height : "—";
    for (const { a, b } of pairPages(left, right)) {
        const name = a?.name === b?.name ? a.name : (a?.name || "—") + " → " + (b?.name || "—");
        row(details, "p", name + " · " + size(a) + " → " + size(b));
        const pixels = row(details, "p", t("checking"));
        const changed = await countPixelChanges(a, b, cancelled);
        if (cancelled()) return;
        pixels.textContent = changed ? t("pixels", { n: changed.toLocaleString() }) : t("equal");
        if (changed) pixels.className = "compare-changed";
    }
}

byId("details").onclick = async () => {
    clearReport();
    const primary = window.spineInstance;
    const other = stage.items[stage.selected];
    if (!primary || !other) return;
    const request = generation;
    const cancelled = () => request !== generation;
    byId("details").disabled = true;
    try {
        row(report, "p", t("order") + " · " + primary.skeleton.data.version + " → " + other.skeleton.data.version);
        describeMetrics(primary, other);
        const changes = compareData({ data: primary.skeleton.data, atlas: primary.atlas },
            { data: other.skeleton.data, atlas: other.atlas });
        for (const [key, change] of Object.entries(changes)) describeChanges(key, change);
        await describePages(primary.atlas, other.atlas, cancelled);
    } catch (error) {
        if (!cancelled()) row(report, "p", error.message, "compare-removed");
    } finally {
        if (!cancelled()) byId("details").disabled = false;
    }
};

document.getElementById("tool-compare").onclick = () => {
    if (!window.skeleton) return;
    window.openInspector();
    if (document.getElementById("ui").classList.contains("bone-maximized")) {
        document.getElementById("bone-maximize").click();
    }
    byId("group").classList.add("open");
    byId("group").scrollIntoView({ block: "start" });
};
byId("add").onclick = () => stage.addClone();
byId("clear").onclick = () => stage.clear();
for (const button of modes) {
    button.onclick = () => {
        stage.setPresentation(button.dataset.compare);
        displayMode();
    };
}
byId("sync").onchange = event => {
    stage.sync = event.target.value;
    window.animControl.invalidate();
};
byId("target").onchange = event => {
    stage.selected = event.target.selectedIndex;
    clearReport();
    window.animControl.invalidate();
};
byId("opacity").oninput = event => {
    stage.opacity = Number(event.target.value) / 100;
    byId("percent").value = event.target.value + "%";
    window.animControl.invalidate();
};
window.compareTools.refresh();
