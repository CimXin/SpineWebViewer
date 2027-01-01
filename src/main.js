import "./styles/app.css";

// 依赖按导入顺序初始化，生产构建由 Vite 合并为一个入口。
import "./i18n/i18n.js";
import "./state/globals.js";
import "./viewer/stage.js";
import "./ui/ui-utils.js";
import "./viewer/debug-renderer.js";
import "./viewer/debug-tools.js";
import "./viewer/bone-tree.js";
import "./viewer/anim-control.js";
import "./viewer/anim-director.js";
import "./ui/attachment-editor.js";
import "./viewer/view-manager.js";
import "./loader/atlas-pages.js";
import "./loader/missing-regions.js";
import { loadClassicScript } from "./loader/spine-loader.js";
import "./files/file-handler.js";
import "./viewer/animation-manager.js";
import "./effects/effect-system.js";
import "./effects/event-system.js";
import "./config/config-manager.js";
import "./boot.js";

window.__ASSET_BASE__ = import.meta.env.BASE_URL;

if (!document.getElementById("log").dataset.touched) window.log(null, "status.wait");
window.enableFileImports();

if (location.search) {
    const generation = window.fileListGeneration;
    import("./loader/remote-spine.js")
        .then(() => window.autoLoadSpineFromQuery(generation))
        .catch(err => window.log(null, "status.script", { msg: err.message }));
}

window.exportSequence = async function () {
    if (window.viewerConfig.isExporting) return;
    const skeleton = window.skeleton;
    if (!skeleton || !window.animationState) return alert(window.t("export.noSkel"));
    if (!window.showDirectoryPicker) return alert(window.t("export.noPicker"));

    // 选择目录需要用户激活，必须在等待导出模块下载前调用。
    let directory;
    try {
        directory = await window.showDirectoryPicker({ mode: "readwrite" });
    } catch (err) {
        if (err.name !== "AbortError") alert(window.t("export.fail", { msg: err.message }));
        return;
    }

    const format = document.getElementById("export-format").value || "png";
    const modal = document.getElementById("export-modal");
    modal.querySelector("h2").textContent = window.t("export.init");
    document.getElementById("export-progress-fill").style.width = "0%";
    document.getElementById("export-status").textContent = "";
    modal.style.display = "flex";
    try {
        const [manager] = await Promise.all([
            import("./export/export-manager.js"),
            format === "gif" && !window.GIF && loadClassicScript(window.__ASSET_BASE__ + "vendor/gif/gif.js"),
        ]);
        if (window.skeleton !== skeleton) throw new Error(window.t("export.interrupted"));
        await manager.exportSequence(directory, format);
    } catch (err) {
        if (window.skeleton !== skeleton && window.viewerConfig.isExporting) return;
        modal.style.display = "none";
        alert(window.t("export.fail", { msg: err.message || String(err) }));
    }
};
