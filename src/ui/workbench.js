const id = name => document.getElementById(name);
const root = document.body;
const key = "spine-workspace-v1";
let saved;
try { saved = JSON.parse(window.viewerStorage.getItem(key)); } catch { /* use defaults */ }
const prefs = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
const save = () => window.viewerStorage.setItem(key, JSON.stringify(prefs));
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

window.registerStrings({
    "tools.title": "舞台工具", "tools.pick": "拾取", "tools.atlas": "图集", "tools.analysis": "分析",
    "tools.compare": "对比", "tools.files": "文件栏", "tools.inspector": "检查器",
    "tools.clean": "纯净预览 (H)，Esc 退出", "tools.exit": "退出纯净预览 · Esc",
    "tools.search": "搜索动画，↑ ↓ 选择，回车播放", "tools.empty": "无匹配动画",
    "tools.fit": "适应", "tools.actual": "恢复原始尺寸 (100%)",
    "tools.timeline": "时间轴", "tools.timeOut": "缩小时间轴", "tools.timeIn": "放大时间轴"
}, {
    "tools.title": "Stage tools", "tools.pick": "Pick", "tools.atlas": "Atlas", "tools.analysis": "Analyze",
    "tools.compare": "Compare", "tools.files": "Files", "tools.inspector": "Inspector",
    "tools.clean": "Clean preview (H), Esc to exit", "tools.exit": "Exit preview · Esc",
    "tools.search": "Find animation · ↑ ↓ to select, Enter to play", "tools.empty": "No matches",
    "tools.fit": "Fit", "tools.actual": "Actual size (100%)",
    "tools.timeline": "Timeline", "tools.timeOut": "Zoom out timeline", "tools.timeIn": "Zoom in timeline"
});

const sides = [
    { name: "files", panel: id("file-panel"), min: 276, width: 354 },
    { name: "inspector", panel: id("ui"), min: 300, width: 362 }
];
function layout() {
    let available = innerWidth - 32;
    for (const side of sides) {
        const { name, panel, min, width } = side;
        const size = clamp(Number(prefs[name]) || width, min, Math.min(480, innerWidth - 32));
        const closed = !!prefs[name + "Closed"];
        root.classList.toggle(name + "-closed", closed);
        root.style.setProperty("--" + name + "-size", size + "px");
        id("toggle-" + name).setAttribute("aria-expanded", String(!closed));
        const grip = id(name + "-grip");
        grip.setAttribute("aria-valuenow", size);
        grip.setAttribute("aria-valuemin", min);
        grip.setAttribute("aria-valuemax", 480);
        if (!closed) available -= size;
        panel.style.maxWidth = "calc(100vw - 32px)";
    }
    root.classList.toggle("compact-stage", available < 540);
    root.style.setProperty("--work-width", Math.max(300, available - 24) + "px");
    window.stageCamera.resize();
}
function setClosed(name, closed) {
    prefs[name + "Closed"] = closed;
    if (!closed && innerWidth < 860) prefs[name === "files" ? "inspectorClosed" : "filesClosed"] = true;
    save();
    layout();
}
window.openInspector = () => setClosed("inspector", false);
for (const { name, panel } of sides) {
    id("toggle-" + name).onclick = () => setClosed(name, !prefs[name + "Closed"]);
    const grip = id(name + "-grip");
    const sign = name === "files" ? 1 : -1;
    let drag;
    grip.onpointerdown = e => {
        drag = { x: e.clientX, width: panel.offsetWidth };
        grip.setPointerCapture(e.pointerId);
    };
    grip.onpointermove = e => {
        if (!drag) return;
        prefs[name] = Math.round(drag.width + (e.clientX - drag.x) * sign);
        layout();
    };
    grip.onlostpointercapture = () => {
        drag = null;
        prefs[name] = panel.offsetWidth;
        save();
    };
    grip.onkeydown = e => {
        if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        prefs[name] = panel.offsetWidth + (e.key === "ArrowLeft" ? -12 : 12) * sign;
        layout();
        save();
    };
    grip.ondblclick = () => { delete prefs[name]; layout(); save(); };
}
if (innerWidth < 860 && prefs.filesClosed == null && prefs.inspectorClosed == null) prefs.filesClosed = true;
window.addEventListener("resize", layout);
layout();

// 区块使用稳定的文案 key，不依赖语言或分组顺序。
for (const group of document.querySelectorAll("#ui > .ui-group")) {
    const title = group.querySelector(".ui-title[data-i18n]");
    const name = group.id || title?.dataset.i18n;
    if (!name) continue;
    const pref = "group." + name;
    if (typeof prefs[pref] === "boolean") group.classList.toggle("open", prefs[pref]);
    if (group.id === "bone-group") id("bone-group-toggle").setAttribute("aria-expanded", group.classList.contains("open"));
    new MutationObserver(() => {
        prefs[pref] = group.classList.contains("open");
        save();
    }).observe(group, { attributes: true, attributeFilter: ["class"] });
}

function clean(enabled) {
    root.classList.toggle("clean-view", enabled);
    if (enabled) {
        document.activeElement?.blur();
        id("exit-clean").classList.add("hint");
        setTimeout(() => id("exit-clean").classList.remove("hint"), 1600);
    }
    window.stageCamera.resize();
    window.animControl.invalidate();
}
id("clean-view").onclick = () => clean(true);
id("exit-clean").onclick = () => clean(false);
window.addEventListener("keydown", e => {
    if (!window.skeleton || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || window.viewerConfig.isExporting
        || document.querySelector("dialog[open]") || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    if (e.code === "KeyH" && !e.repeat) clean(!root.classList.contains("clean-view"));
    if (e.key === "Escape" && root.classList.contains("clean-view")) clean(false);
});
window.updateCameraZoom = () => {
    const percent = window.stageCamera.read().zoom * 100;
    id("camera-zoom").textContent = Number(percent.toFixed(percent < 10 ? 1 : 0)) + "%";
};
id("fit-camera").onclick = () => window.stageCamera.fit(true);
id("actual-camera").onclick = () => window.stageCamera.write({ zoom: 1 });

const wrap = document.querySelector(".timeline-wrap");
const track = id("timeline-track");
let scale = 1;
function zoomTimeline(factor, anchor = wrap.clientWidth / 2) {
    const before = scale;
    scale = clamp(scale * factor, 1, 16);
    const offset = wrap.scrollLeft + anchor;
    track.style.width = scale * 100 + "%";
    wrap.scrollLeft = offset * scale / before - anchor;
    id("time-zoom").textContent = scale + "×";
    id("time-minus").disabled = scale === 1;
    id("time-plus").disabled = scale === 16;
}
id("time-minus").onclick = () => zoomTimeline(0.5);
id("time-plus").onclick = () => zoomTimeline(2);
wrap.addEventListener("wheel", e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomTimeline(e.deltaY < 0 ? 2 : 0.5, e.clientX - wrap.getBoundingClientRect().left);
}, { passive: false });
window.revealPlayhead = fraction => {
    if (scale === 1 || wrap.matches(":active")) return;
    const w = wrap.clientWidth;
    const position = fraction * track.offsetWidth;
    if (position < wrap.scrollLeft || position > wrap.scrollLeft + w) wrap.scrollLeft = position - w / 2;
};

const search = id("anim-search");
const matches = id("anim-matches");
const animations = id("anim-select");
let cursor = 0;
function selectMatch(button) {
    if (!button) return;
    animations.value = button.value;
    animations.dispatchEvent(new Event("change", { bubbles: true }));
    search.value = "";
    matches.hidden = true;
    search.blur();
}
function showMatches() {
    const query = search.value.trim().toLowerCase();
    cursor = 0;
    matches.replaceChildren();
    for (const option of animations.options) {
        if (!option.value.toLowerCase().includes(query)) continue;
        const row = document.createElement("button");
        row.type = "button";
        row.value = row.textContent = option.value;
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", !matches.children.length);
        row.onclick = () => selectMatch(row);
        matches.append(row);
    }
    if (!matches.children.length) matches.textContent = window.t("tools.empty");
    matches.hidden = false;
}
search.oninput = search.onfocus = showMatches;
search.onblur = e => {
    if (!matches.contains(e.relatedTarget)) matches.hidden = true;
};
search.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === "Escape") { matches.hidden = true; search.blur(); }
    const rows = matches.children;
    if (e.key === "Enter") {
        e.preventDefault();
        selectMatch(rows[cursor]);
    }
    if (rows.length && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        rows[cursor].setAttribute("aria-selected", false);
        cursor = (cursor + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
        rows[cursor].setAttribute("aria-selected", true);
        rows[cursor].scrollIntoView({ block: "nearest" });
    }
};
document.addEventListener("pointerdown", e => {
    if (e.target !== search && !matches.contains(e.target)) matches.hidden = true;
});
window.addEventListener("viewer-loaded", () => {
    root.classList.add("has-stage");
    search.hidden = animations.options.length < 2;
    window.updateCameraZoom();
    zoomTimeline(1 / scale);
    layout();
});
window.addEventListener("viewer-cleared", () => {
    root.classList.remove("has-stage", "clean-view");
    search.value = "";
    matches.hidden = true;
    matches.replaceChildren();
});
