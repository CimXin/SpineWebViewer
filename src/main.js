import "./styles/app.css";
import "./styles/workbench.css";
import "./styles/atlas.css";
import "./styles/compare.css";
import "./styles/export.css";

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
import "./loader/spine-loader.js";
import "./files/file-handler.js";
import "./viewer/animation-manager.js";
import "./effects/effect-system.js";
import "./effects/event-system.js";
import "./config/config-manager.js";
import "./boot.js";
import "./ui/workbench.js";
import "./ui/analysis-panel.js";
import "./viewer/picking.js";
import "./ui/atlas-view.js";
import "./viewer/compare.js";
import "./export/export-ui.js";

window.__ASSET_BASE__ = import.meta.env.BASE_URL;
window.applyI18n(document);

if (!document.getElementById("log").dataset.touched) window.log(null, "status.wait");
window.enableFileImports();

if (location.search) {
    const generation = window.fileListGeneration;
    import("./loader/remote-spine.js")
        .then(() => window.autoLoadSpineFromQuery(generation))
        .catch(err => window.log(null, "status.script", { msg: err.message }));
}
