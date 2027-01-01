import { loadAttachmentAsset } from "../loader/attachment-assets.js";
import { createAttachmentPlayer, drawAttachments } from "./attachment-renderer.js";

export const defaults = {
    bone: "", resource: "", animation: "", skin: "",
    origin: "bone", x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0,
    followRotation: true, followScale: true, loop: true, sync: true,
    layer: "front", visible: true
};

// One copy of each atlas per main WebGL context. Players never share a pose or track.
const assets = new Map();
export const items = [];
let drawing = items;

export function primaryGroup() {
    return window.spineFileGroups?.find(group => group.files === window.currentSpineFiles);
}

export async function acquire(group) {
    let asset = assets.get(group);
    if (!asset) {
        asset = { group, refs: 0, loading: loadAttachmentAsset(group) };
        assets.set(group, asset);
    }
    asset.refs++;
    try {
        asset.source = await asset.loading;
        if (assets.get(group) !== asset) throw new DOMException("Skeleton changed", "AbortError");
        return asset;
    } catch (error) {
        release(asset);
        throw error;
    }
}

export function release(asset) {
    if (--asset.refs > 0) return;
    if (assets.get(asset.group) === asset) assets.delete(asset.group);
    asset.source?.dispose();
}

function findAnchor(name) {
    const bone = window.skeleton.findBone(name);
    if (!bone) throw new Error(window.t("attachment.missingBone", { name }));
    return bone;
}

// Capture once in the main skeleton's axes. The animated root bone may be offset
// from the origin shown by the viewer.
function originOffset(bone) {
    return { x: bone.skeleton.x - bone.worldX, y: bone.skeleton.y - bone.worldY };
}

export function originOffsetFor(name) {
    return originOffset(findAnchor(name));
}

export function makeItem(asset, config, previous) {
    const bone = findAnchor(config.bone);
    if (config.origin === "skeleton") config.originOffset ??= originOffset(bone);
    const { data } = asset.source;
    if ((config.animation && !data.findAnimation(config.animation)) || (config.skin && !data.findSkin(config.skin))) {
        throw new Error(window.t("attachment.missingTrack", { name: config.resource }));
    }
    const reuse = previous && ["animation", "skin", "loop"].every(key => previous.config[key] === config[key]);
    const player = reuse ? previous.player : createAttachmentPlayer(data, config);
    return { asset, config, bone, player };
}

export function preview(draft, original) {
    window.animControl?.invalidate?.();
    drawing = draft ? items.slice() : items;
    if (draft) drawing[original ? items.indexOf(original) : items.length] = draft;
}

export function replace(original, item) {
    window.animControl?.invalidate?.();
    if (original) {
        const index = items.indexOf(original);
        if (item) items[index] = item;
        else items.splice(index, 1);
        release(original.asset);
    } else {
        items.push(item);
    }
    drawing = items;
}

export function draw(layer, drawOne, dt) {
    drawAttachments(drawing, layer, drawOne, dt);
}

export function clear() {
    // Also invalidate reads which may finish after a list or context change.
    for (const asset of assets.values()) asset.source?.dispose();
    assets.clear();
    items.length = 0;
    drawing = items;
}

function identify(group) {
    const file = group.files[0];
    // 同一骨架可携带不同版本的图集或贴图。仅记录文件名和元数据，不写入本机目录。
    const assets = group.files.slice(1).map(f => [f.name, f.size, f.lastModified]).sort();
    return { name: file.name, size: file.size, modified: file.lastModified, assets };
}

function resolveGroup(label, file) {
    const groups = window.spineFileGroups;
    const byName = groups.find(g => g.displayName === label);
    if (!file) return byName;
    // The same files can be selected individually or via a folder. Display suffixes
    // such as "(2)" depend on import order and are not reliable identifiers.
    const leaf = label.split("/").pop();
    const candidates = groups.filter(g => g.files[0].name === file.name
        && (leaf === g.name || leaf.replace(/ \(\d+\)$/, "") === g.name));
    if (candidates.length === 1) return candidates[0];
    const exact = candidates.filter(g => g.files[0].size === file.size && g.files[0].lastModified === file.modified);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1 && Array.isArray(file.assets)) {
        const saved = JSON.stringify(file.assets);
        const matching = exact.filter(g => JSON.stringify(identify(g).assets) === saved);
        if (matching.length === 1) return matching[0];
    }
    if (candidates.includes(byName) && byName.identityName === label && label.includes("/")) return byName;
    return null;
}

export function saveSetup() {
    const primary = primaryGroup();
    return {
        version: 1, primary: primary.displayName, file: identify(primary),
        attachments: items.map(item => ({ ...item.config, file: identify(item.asset.group) }))
    };
}

function parseConfig(raw) {
    const config = {};
    for (const [key, fallback] of Object.entries(defaults)) {
        // Earlier version 1 files always positioned attachments at the bone.
        const value = key === "origin" && raw?.origin === undefined ? fallback : raw?.[key];
        if (typeof value !== typeof fallback || (typeof value === "number" && !Number.isFinite(value))) {
            throw new Error(window.t("attachment.invalid"));
        }
        config[key] = value;
    }
    if (!["front", "back"].includes(config.layer) || !["bone", "skeleton"].includes(config.origin)) {
        throw new Error(window.t("attachment.invalid"));
    }
    if (config.origin === "skeleton") {
        const offset = raw.originOffset === undefined ? originOffsetFor(config.bone) : raw.originOffset;
        if (!Number.isFinite(offset?.x) || !Number.isFinite(offset?.y)) {
            throw new Error(window.t("attachment.invalid"));
        }
        config.originOffset = { x: offset.x, y: offset.y };
    }
    return config;
}

export async function restoreSetup(setup) {
    if (setup?.version !== 1 || typeof setup.primary !== "string" || !Array.isArray(setup.attachments)) {
        throw new Error(window.t("attachment.invalid"));
    }
    if (resolveGroup(setup.primary, setup.file) !== primaryGroup()) {
        throw new Error(window.t("attachment.wrongPrimary", { name: setup.primary }));
    }
    // Stage the entire replacement so one missing file cannot erase a working setup.
    // Resolve legacy offsets in one pose, before loading any attachment files.
    const configs = setup.attachments.map(parseConfig);
    const pending = [];
    try {
        for (const [index, config] of configs.entries()) {
            const group = resolveGroup(config.resource, setup.attachments[index].file);
            if (!group) throw new Error(window.t("attachment.missing", { name: config.resource }));
            config.resource = group.displayName;
            const asset = await acquire(group);
            try {
                pending.push(makeItem(asset, config));
            } catch (error) {
                release(asset);
                throw error;
            }
        }
    } catch (error) {
        for (const item of pending) release(item.asset);
        throw error;
    }
    for (const item of items) release(item.asset);
    items.splice(0, items.length, ...pending);
    window.animControl?.invalidate?.();
}
