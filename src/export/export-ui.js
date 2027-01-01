window.registerStrings({
    "export.scaleShort": "缩放",
    "export.formatShort": "格式",
    "export.advanced": "帧范围与合成",
    "export.start": "起始帧",
    "export.end": "结束帧",
    "export.last": "末帧",
    "export.rangeHint": "从 0 开始，包含结束帧。留空导出到末帧。",
    "export.digits": "PNG 编号位数",
    "export.mounts": "包含挂件",
    "export.effects": "包含事件特效",
    "export.safeHint": "重名自动加序号，保留已有文件。",
    "export.estimate": "预估",
    "export.still": "当前帧 PNG",
    "export.measuring": "正在测量画面…",
    "export.summary": "最大画面 {w} × {h} px · 共 {n} 帧 · 像素缓冲约 {mb} MiB",
    "export.cancel": "取消",
    "export.canceled": "已取消，已完成的文件保留。",
    "export.fpsError": "帧率须为 1 到 60 的整数。",
    "export.rangeError": "请输入从 0 开始的帧号，结束帧不能早于起始帧。",
    "export.noRange": "所选帧范围内没有可导出的动作。",
}, {
    "export.scaleShort": "Scale",
    "export.formatShort": "Format",
    "export.advanced": "Frame range and layers",
    "export.start": "First",
    "export.end": "Last",
    "export.last": "End",
    "export.rangeHint": "Frame numbers start at 0. Both ends are included. Leave Last empty to use the final frame.",
    "export.digits": "PNG number digits",
    "export.mounts": "Attachments",
    "export.effects": "Event effects",
    "export.safeHint": "Name conflicts get a suffix. Existing files are kept.",
    "export.estimate": "Estimate",
    "export.still": "Current frame PNG",
    "export.measuring": "Measuring bounds…",
    "export.summary": "Largest frame {w} × {h} px · {n} frames · Pixel buffers ≈ {mb} MiB",
    "export.cancel": "Cancel",
    "export.canceled": "Canceled. Completed files were kept.",
    "export.fpsError": "Enter a whole frame rate from 1 to 60.",
    "export.rangeError": "Enter nonnegative frame numbers. Last must be at least First.",
    "export.noRange": "No animation contains frames in this range.",
});

const field = name => document.getElementById("export-" + name);
const summary = field("summary");
const modal = field("modal");
const cancel = field("cancel");
let task;

function clearSummary() { summary.hidden = true; }
field("settings").addEventListener("input", clearSummary);
document.getElementById("anim-select").addEventListener("change", clearSummary);
window.addEventListener("viewer-language", clearSummary);
window.addEventListener("viewer-cleared", () => {
    clearSummary();
    task?.abort();
});
field("still").onclick = () => window.exportSequence("still");
field("estimate").onclick = () => window.exportSequence("estimate");
cancel.onclick = () => task?.abort();
window.addEventListener("keydown", event => {
    if (task && event.key === "Escape") {
        event.stopPropagation();
        task.abort();
    }
}, true);

window.exportSequence = async function (action = "sequence") {
    if (task || window.viewerConfig.isExporting) return;
    const { skeleton, animControl: ctrl } = window;
    if (!skeleton || !window.animationState) return alert(window.t("export.noSkel"));
    const estimate = action === "estimate", still = action === "still";
    if (!estimate && !window.showDirectoryPicker) return alert(window.t("export.noPicker"));
    const format = still ? "png" : field("format").value || "png";
    const trigger = document.activeElement;
    const scrubbing = ctrl.isScrubbing;
    task = new AbortController();
    const { signal } = task;
    // 打开目录选择器前冻结当前姿势，不让选择目录耗时改变所选帧。
    if (still) ctrl.isScrubbing = true;
    clearSummary();
    try {
        const directory = estimate ? null : await window.showDirectoryPicker({ mode: "readwrite" });
        signal.throwIfAborted();
        modal.querySelector("h2").textContent = window.t("export.init");
        field("progress-fill").style.width = "0%";
        field("status").textContent = "";
        modal.style.display = "flex";
        cancel.focus();
        const manager = await import("./export-manager.js");
        signal.throwIfAborted();
        const result = await manager.exportSequence(directory, format, { estimate, still, signal });
        summary.textContent = estimate ? result.summary : window.t("export.done") + " · " + result.summary;
        summary.hidden = false;
    } catch (error) {
        if (signal.aborted) {
            if (window.skeleton === skeleton) {
                summary.textContent = window.t("export.canceled");
                summary.hidden = false;
            }
        } else if (error.name !== "AbortError") {
            alert(window.t("export.fail", { msg: error.message || String(error) }));
        }
    } finally {
        modal.style.display = "none";
        task = null;
        if (window.skeleton === skeleton) {
            if (still) {
                ctrl.isScrubbing = scrubbing;
                ctrl.resetClock();
                ctrl.invalidate();
            }
            trigger?.focus({ preventScroll: true });
        }
    }
};
