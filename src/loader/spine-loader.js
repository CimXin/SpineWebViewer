import { binaryVersion } from "./attachment-assets.js";

const runtimeEntries = {
    "3.6": "startSpine36", "3.7": "startSpine37", "3.8": "startSpine38",
    "4.0": "startSpine40", "4.1": "startSpine41", "4.2": "startSpine42",
};
const pendingRuntimes = new Map();
const pendingAdapters = new Map();
let stageGl = null;
let stageTextures = [];

// 保存已创建的上下文。清理时直接调用 getContext 会给空画布额外创建上下文。
function releaseStage() {
    const config = window.viewerConfig;
    window.stageFrames.stop();
    window.dispatchEvent?.(new Event("viewer-cleared"));
    config.isExporting = false;
    config.exportScene = null;
    window.eventSystem?.detach?.();
    window.effectSystem?.stopAll?.();
    window.spineAttachments?.clear();
    window.stageCompare?.clear();
    for (const texture of stageTextures) texture.dispose();
    stageTextures = [];
    stageGl?.getExtension("WEBGL_lose_context")?.loseContext();
    stageGl = null;
    document.getElementById("canvas")?.remove();
    document.getElementById("btn-reset-phy")?.remove();

    // 3.x 和 4.0/4.1 使用经典脚本的全局变量，4.2 的输入回调还会闭包持有骨架。
    window.canvas = window.gl = window.shader = window.batcher = window.mvp = null;
    window.renderer = window.skeletonRenderer = null;
    window.camX = window.camY = window.camZoom = undefined;
    window.cam42 = null;
    window.skeleton = window.animationState = window.spineInstance = null;
    window.spine = undefined;
    window.onmouseup = window.onmousemove = null;
    window.resetView = window.updateMixSkin = null;
    document.getElementById("posX").oninput = null;
    document.getElementById("posY").oninput = null;
    document.getElementById("anim-select").onchange = null;
    document.getElementById("anim-select").replaceChildren();
    document.getElementById("skin-list").replaceChildren();
    document.getElementById("extra-tracks-container").replaceChildren();
    window.trackCounter = 1;
    document.getElementById("ui").style.display = "none";
    document.getElementById("controls").style.display = "none";

    window.animControl?.releaseHold();
    window.resetMissingAtlasRegions?.();
    window.debugRenderer?.drawBones(null, 0, 0, 1, 0);
    if (window.debugTools) window.debugTools.refresh();
    else window.refreshBoneTree?.();
}

window.unloadSpine = function() {
    const config = window.viewerConfig;
    window.spineAttachments?.remember?.();
    config.currentLoadId = (config.currentLoadId || 0) + 1;
    window.currentSpineFiles = null;
    releaseStage();
    document.getElementById("version-label").style.display = "none";
    const select = document.getElementById("version-select");
    select.value = "";
    const auto = select.options[0];
    if (auto.dataset.detected) {
        delete auto.dataset.detected;
        auto.setAttribute("data-i18n", "version.auto");
        auto.textContent = window.t("version.auto");
    }
};

function showFilePanel() {
    document.getElementById("file-panel").style.display = "flex";
    const dropZone = document.getElementById("drop-zone");
    if (!dropZone || dropZone.style.display === "none") return;
    dropZone.style.opacity = 0;
    const token = window.__dropZoneToken = (window.__dropZoneToken || 0) + 1;
    setTimeout(() => {
        if (window.__dropZoneToken === token) dropZone.style.display = "none";
    }, 200);
}

function showVersion(version, key) {
    const label = document.getElementById("version-label");
    label.style.display = "block";
    label.innerText = "Ver: " + version;
    const select = document.getElementById("version-select");
    if (key) {
        select.value = key;
    } else {
        const auto = select.options[0];
        auto.dataset.detected = version;
        auto.removeAttribute("data-i18n");
        auto.textContent = window.t("version.detected", { v: version });
    }
}

function adaptSpineBlending(runtime, gl) {
    // 4.x 的 PolygonBatcher 已分开设置 RGB 和 Alpha。3.x 在开始绘制和
    // 切换插槽混合模式时都会调用 blendFunc，只适配当前舞台的 WebGL 实例。
    if (!runtime.webgl?.PolygonBatcher) return;
    const blendFunc = gl.blendFunc.bind(gl);
    gl.blendFunc = (src, dst) => {
        // 仅普通直通贴图使用这对系数。Alpha 再乘一次自身会让不透明底层透出背景。
        if (src === gl.SRC_ALPHA && dst === gl.ONE_MINUS_SRC_ALPHA) {
            gl.blendFuncSeparate(src, dst, gl.ONE, dst);
        } else {
            blendFunc(src, dst);
        }
    };
}

function startStage(runtime, start, source, binary, atlasText, pages) {
    const canvas = document.createElement("canvas");
    canvas.id = "canvas";
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;z-index:5";
    document.getElementById("canvas-wrapper").insertBefore(canvas, document.getElementById("effect-canvas"));
    window.syncStageCanvas(canvas);
    const gl = stageGl = canvas.getContext("webgl", {
        alpha: true, preserveDrawingBuffer: true, premultipliedAlpha: false,
    });
    if (!gl) throw new Error(window.t("status.webglOff"));
    if (gl.isContextLost()) throw new Error(window.t("status.webglLost"));

    window.spine = runtime;
    adaptSpineBlending(runtime, gl);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!window.viewerConfig.unpackEnabled);
    const Texture = runtime.GLTexture || runtime.webgl.GLTexture;
    const { atlas, textures } = window.buildSpineAtlas(runtime, gl, atlasText, pages, Texture);
    stageTextures = textures;
    const Reader = binary ? runtime.SkeletonBinary : runtime.SkeletonJson;
    const data = new Reader(new runtime.AtlasAttachmentLoader(atlas)).readSkeletonData(source);

    document.getElementById("skin-select").style.display = "none";
    document.getElementById("skin-list").style.display = "block";
    const draw = start(canvas, gl, data);
    window.spineInstance.atlas = atlas;
    document.getElementById("ui").style.display = "block";
    document.getElementById("controls").style.display = "flex";
    window.applyViewerColors?.();
    window.effectSystem?.scanEvents();
    if (window.debugTools) window.debugTools.refresh();
    else window.refreshBoneTree?.();
    window.log(null, data.version ? "status.version" : "status.loaded", { v: data.version });
    window.stageFrames.start(draw);
    window.dispatchEvent?.(new Event("viewer-loaded"));
    window.spineAttachments?.resume?.();
}

function reportFailure(key, vars) {
    window.log(null, key, vars);
    alert(window.t(key, vars));
}

function detectBinaryVersion(bytes) {
    // 部分旧导出文件的头部布局不同，保留原查看器在前 1 KB 查找版本的兼容逻辑。
    return binaryVersion(bytes) || new TextDecoder().decode(bytes.subarray(0, 1024)).match(/\d+\.\d+(?:\.\d+)?/)?.[0];
}

window.loadSpineGroup = async function(files, forceVersion = null) {
    window.unloadSpine();
    window.currentSpineFiles = files;
    const loadId = window.viewerConfig.currentLoadId;
    showFilePanel();
    window.log(null, "status.prepare");

    const main = files.find(file => /\.(?:skel(?:\.bytes)?|json(?:\.txt)?)$/i.test(file.name));
    const atlas = files.find(file => /\.atlas(?:\.txt)?$/i.test(file.name));
    if (!main || !atlas) return reportFailure("status.missingFiles");
    const binary = /\.skel(?:\.bytes)?$/i.test(main.name);
    try {
        // 同一份数据用于检测版本和解析，避免先读文件头再读整个文件。
        const [raw, atlasText] = await Promise.all([
            binary ? window.readFileAsArrayBuffer(main) : window.readFileAsText(main),
            window.readFileAsText(atlas),
        ]);
        if (loadId !== window.viewerConfig.currentLoadId) return;
        const source = binary ? new Uint8Array(raw) : JSON.parse(raw);
        const version = String(forceVersion || (binary ? detectBinaryVersion(source) : source.skeleton?.spine) || "4.1");
        const majorMinor = version.match(/^\d+\.\d+/)?.[0];
        const key = runtimeEntries[majorMinor] ? majorMinor : null;
        showVersion(version, key);
        window.log(null, "status.loadingSpine", { v: version });

        const runtimeKey = key || "4.1";
        let runtime, start;
        try {
            [runtime, start] = await Promise.all([ensureSpineRuntime(runtimeKey), ensureSpineLogic(runtimeKey)]);
        } catch (err) {
            if (loadId === window.viewerConfig.currentLoadId) {
                reportFailure("status.script", { msg: err.message || String(err) });
            }
            return;
        }
        if (loadId !== window.viewerConfig.currentLoadId) return;
        if (binary && !runtime.SkeletonBinary) {
            return reportFailure(runtimeKey === "3.6" ? "status.bin36" : "status.bin37");
        }
        const pages = await window.readAtlasPagesOrReport(files, atlasText, loadId);
        if (!pages || loadId !== window.viewerConfig.currentLoadId) return;

        // 从创建 WebGL 到注册首帧之间没有异步边界，旧任务无法写回新舞台。
        startStage(runtime, start, source, binary, atlasText, pages);
    } catch (err) {
        if (loadId !== window.viewerConfig.currentLoadId) return;
        // 保留文件和版本选择，允许手动切换版本重试。
        if (stageGl || document.getElementById("canvas")) releaseStage();
        if (window.reportAtlasImageError?.(err)) return;
        reportFailure("status.loadFail", { msg: err.message || String(err) });
    }
};

export function loadClassicScript(src) {
    return new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        script.onload = () => resolve();
        script.onerror = () => {
            script.remove();
            reject(new Error(src));
        };
        document.head.appendChild(script);
    });
}

function ensureSpineRuntime(key) {
    const runtimes = window.__spineRuntimes ||= {};
    if (runtimes[key]) return runtimes[key];
    if (!pendingRuntimes.has(key)) {
        const url = (window.__ASSET_BASE__ || "/") + "vendor/spine/" + key + "/spine-webgl.js";
        const request = fetch(url).then(res => {
            if (!res.ok) throw new Error(url);
            return res.text();
        }).then(code => {
            // 官方脚本均声明 var spine，3.x 还会声明 __extends。用局部作用域隔离，
            // 确保晚到的脚本不会改写正在播放的运行时或复用另一个版本的辅助函数。
            const script = document.createElement("script");
            script.textContent = "window.__spineRuntimes[" + JSON.stringify(key) + "] = (function () {\n"
                + code + "\nreturn spine;\n}).call({});";
            try {
                document.head.appendChild(script);
                const runtime = runtimes[key];
                if (!runtime?.SkeletonJson) throw new Error(url);
                window.installMissingRegionGuard?.(runtime);
                return runtime;
            } catch (error) {
                delete runtimes[key];
                throw error;
            } finally {
                script.remove();
            }
        }).finally(() => pendingRuntimes.delete(key));
        pendingRuntimes.set(key, request);
    }
    return pendingRuntimes.get(key);
}

function ensureSpineLogic(key) {
    const entry = runtimeEntries[key];
    if (typeof window[entry] === "function") return window[entry];
    if (!pendingAdapters.has(key)) {
        const src = (window.__ASSET_BASE__ || "/") + "runtime/logic/logic_" + key + ".js";
        const request = loadClassicScript(src).then(() => {
            if (typeof window[entry] !== "function") throw new Error(window.t("status.missingAdapter", { entry }));
            return window[entry];
        }).finally(() => pendingAdapters.delete(key));
        pendingAdapters.set(key, request);
    }
    return pendingAdapters.get(key);
}

window.loadScript = function(src, callback) {
    loadClassicScript(src).then(callback, () => alert(window.t("status.script", { msg: src })));
};
