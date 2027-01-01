import { describe, traceDraws } from "../viewer/asset-analysis.js";

const labels = {
    title: ["资源分析", "Asset analysis"], refresh: ["重新采样", "Resample"],
    save: ["导出报告", "Save report"], close: ["关闭", "Close"], overview: ["概览", "Overview"],
    version: ["运行数据版本", "Data version"], source: ["骨架文件", "Skeleton file"],
    bones: ["骨骼", "Bones"], slots: ["插槽", "Slots"], skins: ["皮肤", "Skins"],
    vertices: ["顶点", "Vertices"], triangles: ["三角面", "Triangles"], weights: ["权重数", "Influences"],
    maxWeights: ["单点最多权重", "Max per vertex"], bounds: ["当前包围盒", "Current bounds"],
    textureBytes: ["估算纹理显存", "Texture memory (est.)"], calls: ["实际 DrawCall", "Draw calls"],
    textureChanges: ["纹理切换", "Texture switches"], blendChanges: ["混合切换", "Blend switches"],
    pages: ["图集", "Atlases"], name: ["名称", "Name"], size: ["尺寸", "Size"], regions: ["区域数", "Regions"],
    usage: ["面积利用率", "Area used"], filter: ["过滤", "Filtering"], fileBytes: ["文件大小", "File size"],
    animations: ["动画", "Animations"], duration: ["时长 (秒)", "Seconds"], tracks: ["时间线", "Timelines"],
    keys: ["关键帧", "Keys"], deforms: ["变形帧", "Deform keys"], events: ["事件", "Events"],
    attachments: ["当前附件", "Attachments"], blend: ["混合模式", "Blending"], slot: ["插槽", "Slot"],
    issues: ["检查结果", "Checks"], visible: ["显示", "Visible"], yes: ["是", "Yes"], no: ["否", "No"],
    missingRegion: ["图集缺少区域", "Missing region"], missing: ["缺少纹理", "Missing texture"],
    dimensions: ["声明尺寸与贴图不符", "Page size mismatch"], invalidRegion: ["区域越界或为空", "Invalid region"],
    invalidAttachment: ["无效网格或纹理引用", "Invalid mesh or texture reference"],
    large: ["纹理边长超过 4096", "Texture over 4096 px"], emptyBounds: ["当前姿势无有效边界", "Empty pose bounds"],
    largeBounds: ["包围盒边长超过 8192", "Bounds over 8192 px"],
    ok: ["本次检查未发现异常", "No issues detected in this sample"],
    scope: ["几何统计取主骨架当前可见附件，按裁剪前计数。显存按 RGBA8 基础层估算。绘制与切换次数取本次舞台 WebGL 调用，包含挂件及同台副本，不含 2D 叠加层。", "Geometry counts visible primary attachments before clipping. Texture memory assumes base-level RGBA8. Calls and state switches cover the sampled WebGL stage including mounts and comparisons, excluding 2D overlays."],
    checkScope: ["检查已加载的图集、附件引用和当前姿势边界。", "Checks loaded atlases, attachment references and the current pose."],
    empty: ["无数据", "No data"], sampling: ["采样中…", "Sampling…"]
};
const t = key => labels[key][window.viewerLang === "en" ? 1 : 0];
const bytes = value => value >= 1048576 ? (value / 1048576).toFixed(2) + " MiB" : (value / 1024).toFixed(1) + " KiB";
const blendNames = ["Normal", "Additive", "Multiply", "Screen"];
function filterLabel(value) {
    return ({ 9728: "Nearest", 9729: "Linear", 9984: "Mip NN", 9985: "Mip LN", 9986: "Mip NL", 9987: "Mip LL" })[value] ?? value ?? "—";
}
function tables(data) {
    const { bounds, files, trace } = data;
    const summary = [
        ["version", data.version], ["source", files[0]?.name], ["fileBytes", bytes(files[0]?.size || 0)],
        ["bones", data.bones], ["slots", data.slots], ["skins", data.skins.length + " · " + data.skins.join(", ")],
        ["animations", data.animations.length], ["pages", data.pages.length],
        ["vertices", data.vertices], ["triangles", data.triangles], ["weights", data.weights],
        ["textureBytes", bytes(data.textureBytes)], ["bounds", bounds.width > 0 ? Math.ceil(bounds.width) + " × " + Math.ceil(bounds.height) : "—"],
        ["calls", trace.calls], ["textureChanges", trace.textureChanges], ["blendChanges", trace.blendChanges],
    ];
    return {
        overview: { rows: summary.map(([key, value]) => [t(key), value ?? "—"]), hint: t("scope") },
        pages: {
            head: ["name", "size", "regions", "usage", "filter", "textureBytes"],
            rows: data.pages.map(p => [p.name, p.width + " × " + p.height, p.regions, (p.utilization * 100).toFixed(1) + "%",
                filterLabel(p.min) + " / " + filterLabel(p.mag), bytes(p.bytes)])
        },
        animations: {
            head: ["name", "duration", "tracks", "keys", "deforms", "events"],
            rows: data.animations.map(a => [a.name, a.duration.toFixed(3), a.tracks, a.keys, a.deforms, a.events])
        },
        attachments: {
            head: ["slot", "name", "blend", "vertices", "triangles", "weights", "maxWeights", "visible"],
            rows: data.attachments.map(a => [a.slot, a.name, blendNames[a.blend] ?? "—",
                a.vertices, a.triangles, a.weights, a.maxWeights, t(a.visible ? "yes" : "no")])
        },
        issues: {
            head: ["issues", "name"], hint: t("checkScope"),
            rows: data.issues.map(([key, value]) => [t(key), value])
        }
    };
}

function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
}
function button(label, action) {
    const el = node("button", label);
    el.type = "button";
    el.onclick = action;
    return el;
}
const dialog = node("dialog");
dialog.id = "asset-analysis";
document.body.appendChild(dialog);
let snapshot;
let tab = "overview";
function drawPanel() {
    const head = node("header");
    const title = node("div");
    title.append(node("h2", t("title")), node("p", snapshot?.label ?? t("sampling")));
    const refresh = button(t("refresh"), requestFrame);
    const save = button(t("save"), download);
    save.disabled = !snapshot;
    refresh.disabled = window.spineAnalysis.pending;
    const close = button("×", () => dialog.close());
    close.setAttribute("aria-label", t("close"));
    head.append(title, refresh, save, close);
    dialog.setAttribute("aria-label", t("title"));
    dialog.replaceChildren(head);
    if (!snapshot) return;
    const sections = tables(snapshot);
    const nav = node("nav");
    for (const key of Object.keys(sections)) {
        const count = sections[key].rows.length;
        const item = button(t(key) + (key === "overview" ? "" : " · " + count), () => {
            tab = key;
            drawPanel();
            dialog.querySelector("nav [aria-pressed=true]").focus();
        });
        item.setAttribute("aria-pressed", String(tab === key));
        if (key === "issues" && count) item.className = "has-issues";
        nav.append(item);
    }
    const section = sections[tab];
    const content = node("section");
    if (!section.head) {
        const list = node("dl");
        for (const [k, v] of section.rows) {
            const pair = node("div");
            pair.append(node("dt", k), node("dd", v));
            list.appendChild(pair);
        }
        content.append(list);
    } else if (!section.rows.length) {
        content.append(node("p", t(tab === "issues" ? "ok" : "empty")));
    } else {
        const table = node("table");
        const header = table.createTHead().insertRow();
        for (const key of section.head) header.appendChild(node("th", t(key)));
        const tbody = table.createTBody();
        for (const row of section.rows) {
            const tr = tbody.insertRow();
            for (const value of row) tr.insertCell().textContent = value ?? "—";
        }
        content.append(table);
    }
    dialog.append(nav, content);
    if (section.hint) dialog.append(node("footer", section.hint));
}

function download() {
    const cell = value => String(value ?? "—").replaceAll("|", "\\|").replace(/[\r\n]+/g, " ").replaceAll("<", "&lt;");
    const text = ["# " + t("title"), "", cell(snapshot.label), ""];
    for (const [key, section] of Object.entries(tables(snapshot))) {
        text.push("## " + t(key), "");
        if (section.hint) text.push(section.hint, "");
        if (section.head && section.rows.length) {
            text.push("| " + section.head.map(t).join(" | ") + " |", "|" + "---|".repeat(section.head.length));
            for (const row of section.rows) text.push("| " + row.map(cell).join(" | ") + " |");
        } else if (!section.head) {
            for (const [k, v] of section.rows) text.push("- **" + k + "** " + cell(v));
        } else text.push(t(key === "issues" ? "ok" : "empty"));
        text.push("");
    }
    const link = node("a");
    link.href = URL.createObjectURL(new Blob([text.join("\n")], { type: "text/markdown;charset=utf-8" }));
    link.download = snapshot.files[0].name + ".analysis.md";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function requestFrame() {
    if (!window.skeleton || window.viewerConfig.isExporting) return;
    window.spineAnalysis.pending = true;
    if (!dialog.open) {
        tab = "overview";
        dialog.showModal();
    }
    drawPanel();
    window.animControl.invalidate();
}
window.spineAnalysis = {
    describe, pending: false,
    capture(draw, dt) {
        this.pending = false;
        const { gl, skeleton, atlas } = window.spineInstance;
        const trace = traceDraws(gl, () => draw(dt));
        const info = describe(skeleton, atlas, window.__reportedMissingAtlasRegions);
        const current = window.animationState.getCurrent(0);
        const files = window.currentSpineFiles;
        const name = window.spineFileGroups?.find(g => g.files === files)?.displayName || files[0].name;
        const label = [name, current?.animation?.name, window.animControl.currentTime.toFixed(3) + " s"].filter(Boolean).join(" · ");
        snapshot = { ...info, trace, label, files };
        drawPanel();
    }
};
document.getElementById("tool-analysis").onclick = requestFrame;
function release() {
    window.spineAnalysis.pending = false;
    snapshot = null;
    dialog.replaceChildren();
}
dialog.onclose = release;
window.addEventListener("viewer-cleared", () => { dialog.close(); release(); });
window.addEventListener("viewer-language", () => { if (dialog.open) drawPanel(); });
