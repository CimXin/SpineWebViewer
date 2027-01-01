// 3.x 的二进制头使用短字符串保存 hash，4.x 固定为 8 字节。后面紧跟版本字符串。
export function binaryVersion(bytes) {
    for (const offset of [8, bytes[0] || 1]) {
        if (offset >= bytes.length) continue;
        const length = bytes[offset] - 1;
        if (length <= 0 || offset + 1 + length > bytes.length) continue;
        const version = new TextDecoder().decode(bytes.subarray(offset + 1, offset + 1 + length));
        if (/^\d+\.\d+(?:\.\d+)?(?:[-+ ].*)?$/.test(version)) return version;
    }
    return null;
}

function majorMinor(version) {
    return /^(\d+\.\d+)(?:\.|$)/.exec(version)?.[1];
}

function runtimeVersion(runtime, primary) {
    const runtimes = window.__spineRuntimes || {};
    return Object.keys(runtimes).find(key => runtimes[key] === runtime)
        || majorMinor(primary.data.version);
}

function checkVersion(expected, version) {
    const actual = majorMinor(version);
    if (!actual) throw new Error(window.t("attachment.versionUnknown", { expected }));
    if (actual !== expected) throw new Error(window.t("attachment.versionMismatch", { expected, actual }));
    // 本项目打包的 3.8 运行时明确拒绝 3.8.75 的 JSON 和二进制。
    if (version === "3.8.75") throw new Error(window.t("attachment.versionUnsupported", { actual: version }));
}

export async function loadAttachmentAsset(group) {
    return loadExtraAsset(group, { requireSameVersion: true });
}

// 同台对比仍允许尝试当前运行时可解析的其他版本。挂载则要求主次版本相同。
export async function loadExtraAsset(group, { requireSameVersion = false } = {}) {
    const { skeleton: primary, spine, viewerConfig } = window;
    const gl = window.spineInstance?.gl;
    if (!primary || !spine || !gl) throw new Error(window.t("anim.needModel"));
    const loadId = viewerConfig.currentLoadId;
    function assertCurrent() {
        if (viewerConfig.currentLoadId !== loadId || window.skeleton !== primary
            || window.spine !== spine || window.spineInstance?.gl !== gl) {
            throw new DOMException("Skeleton changed", "AbortError");
        }
        if (gl.isContextLost()) throw new Error(window.t("status.webglLost"));
    }

    assertCurrent();
    const files = group.files;
    if (files === window.currentSpineFiles) return { data: primary.data, atlas: window.spineInstance.atlas, dispose() {} };
    const main = files.find(file => /\.(?:skel(?:\.bytes)?|json(?:\.txt)?)$/i.test(file.name));
    const atlasFile = files.find(file => /\.atlas(?:\.txt)?$/i.test(file.name));
    if (!main || !atlasFile) throw new Error(window.t("status.missingFiles"));
    const binary = /\.skel(?:\.bytes)?$/i.test(main.name);
    const expected = runtimeVersion(spine, primary);
    if (binary && !spine.SkeletonBinary) {
        throw new Error(window.t(expected === "3.6" ? "status.bin36log" : "status.bin37log"));
    }

    const textures = [];
    function dispose() {
        for (const texture of textures) texture.dispose();
        textures.length = 0;
    }

    try {
        const source = binary ? new Uint8Array(await window.readFileAsArrayBuffer(main))
            : JSON.parse(await window.readFileAsText(main));
        assertCurrent();
        if (requireSameVersion) checkVersion(expected, binary ? binaryVersion(source) : source.skeleton?.spine);

        const atlasText = await window.readFileAsText(atlasFile);
        const pages = await window.loadAtlasPageImages(files, atlasText);
        // 所有异步读取结束后再创建纹理，避免切换主骨架时还在向旧上下文上传。
        assertCurrent();
        const Texture = spine.GLTexture || spine.webgl.GLTexture;
        const unpack = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
        try {
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!viewerConfig.unpackEnabled);
            for (const page of pages) textures.push(new Texture(gl, page.image));
        } finally {
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, unpack);
        }
        const atlas = window.makeSpineAtlas(spine, atlasText, pages, textures);
        const loader = new spine.AtlasAttachmentLoader(atlas);
        const Reader = binary ? spine.SkeletonBinary : spine.SkeletonJson;
        const reader = new Reader(loader);
        if (requireSameVersion) reader.attachmentMissingRegions = [];
        const data = reader.readSkeletonData(source);
        assertCurrent();
        return { data, atlas, dispose, missingRegions: reader.attachmentMissingRegions };
    } catch (error) {
        dispose();
        assertCurrent();
        if (error.missingPages) throw new Error(window.t("status.missingPages", { pages: error.missingPages.join(", ") }));
        if (error.textureFailed) throw new Error(window.t("status.textureFail"));
        throw error;
    }
}
