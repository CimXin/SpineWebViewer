import "./styles/app.css";

// 依赖按导入顺序初始化，生产构建由 Vite 合并为一个入口。
import "./i18n/i18n.js";
import "./state/globals.js";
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
    import("./loader/remote-spine.js")
        .then(() => window.autoLoadSpineFromQuery())
        .catch(err => window.log(null, "status.script", { msg: err.message }));
}

window.exportSequence = async function () {
    if (!window.skeleton) return alert(window.t("export.noSkel"));

    // 选择目录需要用户激活，必须在等待导出模块下载前调用。
    let directory;
    try {
        directory = await window.showDirectoryPicker();
    } catch (err) {
        if (err.name !== "AbortError") alert(window.t("export.fail", { msg: err.message }));
        return;
    }

    const format = document.getElementById("export-format").value;
    const modal = document.getElementById("export-modal");
    modal.querySelector("h2").textContent = window.t("export.init");
    modal.style.display = "flex";
    try {
        const [manager] = await Promise.all([
            import("./export/export-manager.js"),
            format === "gif" && !window.GIF && loadClassicScript(window.__ASSET_BASE__ + "vendor/gif/gif.js"),
        ]);
        await manager.exportSequence(directory, format);
    } catch (err) {
        modal.style.display = "none";
        alert(window.t("export.fail", { msg: err.message || String(err) }));
    }
};
