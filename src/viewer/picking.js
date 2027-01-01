import { items as mounts } from "./spine-attachments.js";
import { attachmentAxes } from "./attachment-renderer.js";
import { hitSlot, localDelta, pageImage, slotGeometry } from "./picking-geometry.js";

window.registerStrings({
    "pick.bone": "骨骼", "pick.slot": "插槽", "pick.part": "附件", "pick.region": "图集区域",
    "pick.drag": "拖动挂件调整偏移", "pick.focus": "聚焦", "pick.atlas": "定位图集",
    "pick.main": "主体", "pick.copy": "副本", "pick.clear": "取消选中",
    "pick.tip": "悬停查看部件，点击选中，双击聚焦，拖动挂件调整位置"
}, {
    "pick.bone": "Bone", "pick.slot": "Slot", "pick.part": "Attachment", "pick.region": "Region",
    "pick.drag": "Drag the mount to adjust its offset", "pick.focus": "Focus", "pick.atlas": "Find in atlas",
    "pick.main": "Main", "pick.copy": "Copy", "pick.clear": "Clear selection",
    "pick.tip": "Hover to inspect, click to select, double-click to focus. Drag mounts to reposition."
});

const t = key => window.t("pick." + key);
const button = document.getElementById("tool-pick");
const coords = document.getElementById("stage-coordinates");
const wrapper = document.getElementById("canvas-wrapper");
const tooltip = document.createElement("div");
tooltip.id = "pick-tooltip";
const card = document.createElement("section");
card.id = "pick-card";
card.innerHTML = `<div class="pick-heading"><strong></strong><button type="button">×</button></div>
    <p></p><div class="pick-actions"><button type="button" data-i18n="pick.focus"></button>
    <button type="button" data-i18n="pick.atlas"></button></div>`;
card.hidden = tooltip.hidden = true;
document.body.append(tooltip, card);
const [dismiss, focus, locate] = card.querySelectorAll("button");

let active = false;
let selected = null;
let dragging = null;
const clean = () => document.body.classList.contains("clean-view");
const invalidate = () => window.animControl.invalidate();
const world = e => window.stageCamera.worldAt(e.clientX, e.clientY);

// 每张贴图最多缓存 16 个 64×64 采样块，叠层间移动鼠标时也不必重复读图。
const tileSize = 64;
const tile = document.createElement("canvas");
tile.width = tile.height = tileSize;
const ctx = tile.getContext("2d", { willReadFrequently: true });
const samples = new WeakMap();
function opaque(region, u, v) {
    const image = pageImage(region.page);
    const x = Math.max(0, Math.min(image.width - 1, Math.floor(u * image.width)));
    const y = Math.max(0, Math.min(image.height - 1, Math.floor(v * image.height)));
    const tx = x - x % tileSize, ty = y - y % tileSize;
    let cache = samples.get(image);
    if (!cache) samples.set(image, cache = new Map());
    const key = ty * image.width + tx;
    let pixels = cache.get(key);
    if (!pixels) {
        ctx.clearRect(0, 0, tileSize, tileSize);
        ctx.drawImage(image, tx, ty, tileSize, tileSize, 0, 0, tileSize, tileSize);
        pixels = ctx.getImageData(0, 0, tileSize, tileSize).data;
        if (cache.size >= 16) cache.delete(cache.keys().next().value);
        cache.set(key, pixels);
    }
    return pixels[((y - ty) * tileSize + x - tx) * 4 + 3] > 0;
}

// 与适配器中的顺序一致。返回的层描述不跨资源切换缓存。
export function stageLayers() {
    if (!window.skeleton) return [];
    const layers = [];
    const addMounts = layer => {
        for (const mount of mounts) {
            if (!mount.config.visible || mount.bone.active === false || mount.config.layer !== layer) continue;
            layers.push({ skeleton: mount.player.skeleton, mount, label: mount.config.resource, atlas: mount.asset.source.atlas });
        }
    };
    addMounts("back");
    layers.push({ skeleton: window.skeleton, label: t("main"), atlas: window.spineInstance.atlas });
    addMounts("front");
    for (const copy of window.stageCompare.visibleExtras()) {
        layers.push({ skeleton: copy.skeleton, label: copy.label || t("copy"), atlas: copy.atlas });
    }
    return layers;
}

function pick(point) {
    for (const layer of stageLayers().reverse()) {
        const slot = hitSlot(layer.skeleton, point, opaque);
        if (slot) return { ...layer, slot };
    }
    return null;
}

function description(hit) {
    const att = hit.slot.getAttachment();
    const lines = [
        t("part") + "  " + (att?.name || "—"),
        t("slot") + "  " + hit.slot.data.name,
        t("bone") + "  " + hit.slot.bone.data.name,
        t("region") + "  " + (att?.region?.name || "—")
    ];
    if (hit.mount) {
        const { x, y } = hit.mount.config;
        lines.push("X " + x.toFixed(1) + "   Y " + y.toFixed(1) + "  ·  " + t("drag"));
    }
    return lines.join("\n");
}

function updateCard() {
    card.hidden = !selected;
    if (!selected) return;
    card.querySelector("strong").textContent = selected.skeleton === window.skeleton ? t("main") : selected.label;
    card.querySelector("p").textContent = description(selected);
    locate.disabled = !selected.slot.getAttachment()?.region || !selected.atlas;
    const view = window.stageCamera.viewport();
    const maxWidth = Math.max(180, Math.min(view.width - 16, 288));
    card.style.width = maxWidth + "px";
    card.style.left = Math.max(4, Math.min(innerWidth - maxWidth - 4, view.left + 8)) + "px";
    card.style.top = Math.max(4, Math.min(innerHeight - card.offsetHeight - 4, view.top + 8)) + "px";
}

function select(hit) {
    selected = hit;
    tooltip.hidden = true;
    if (hit?.mount) window.selectViewerBone(hit.mount.bone);
    else if (hit && hit.skeleton === window.skeleton) window.selectViewerBone(hit.slot.bone);
    else window.selectViewerBone(null);
    updateCard();
    invalidate();
}

function setActive(value) {
    active = value;
    button.setAttribute("aria-pressed", String(active));
    wrapper.classList.toggle("pick-mode", active);
    if (!active) {
        tooltip.hidden = true;
        if (selected) select(null);
    }
}

function focusBone(bone) {
    if (bone.skeleton === window.skeleton) window.selectViewerBone(bone);
    const camera = window.stageCamera;
    const view = camera.viewport();
    const canvas = window.spineInstance.gl.canvas;
    const length = Math.hypot(bone.a, bone.c) * bone.data.length;
    const zoom = Math.min(10, Math.max(camera.read().zoom, Math.min(view.width, view.height) / Math.max(100, length * 3)));
    camera.write({
        x: bone.worldX - (view.centerX - canvas.width / 2) / zoom,
        y: bone.worldY + (view.centerY - canvas.height / 2) / zoom,
        zoom
    });
}

function finishDrag(cancel = false) {
    if (!dragging) return;
    const { config, x, y, resume } = dragging;
    dragging = null;
    if (cancel) Object.assign(config, { x, y });
    if (resume && !window.animControl.isPlaying) window.animControl.togglePlay();
    updateCard();
    invalidate();
}

wrapper.addEventListener("mousedown", e => {
    if (!active || clean() || e.button !== 0 || e.target.id !== "canvas" || window.viewerConfig.isExporting) return;
    const point = world(e);
    const hit = pick(point);
    select(hit);
    if (!hit) return; // 空白处仍可平移
    e.preventDefault();
    e.stopPropagation();
    if (e.detail === 2) return focusBone(hit.slot.bone);
    if (!hit.mount) return;
    const { config, bone } = hit.mount;
    const { x, y } = config;
    dragging = { config, point, x, y, axes: attachmentAxes(bone, config), resume: window.animControl.isPlaying };
    window.animControl.pauseForStep();
}, true);

window.addEventListener("mousemove", e => {
    if (!dragging) return;
    if (!(e.buttons & 1)) return finishDrag();
    const point = world(e);
    const { config, axes, x, y } = dragging;
    const dx = point.x - dragging.point.x, dy = point.y - dragging.point.y;
    const delta = config.origin === "skeleton" ? { x: dx, y: dy } : localDelta(axes, dx, dy);
    if (!delta) return;
    config.x = x + delta.x;
    config.y = y + delta.y;
    updateCard();
    invalidate();
});
window.addEventListener("mouseup", () => finishDrag());
window.addEventListener("blur", () => finishDrag(true));
window.addEventListener("keydown", e => {
    if (e.key !== "Escape" || !active || clean() || document.querySelector("dialog[open]")) return;
    if (dragging) finishDrag(true);
    else if (selected) select(null);
    else setActive(false);
});

let pendingHover = 0;
function leave() {
    cancelAnimationFrame(pendingHover);
    pendingHover = 0;
    tooltip.hidden = true;
    coords.textContent = "";
}
wrapper.addEventListener("mouseleave", leave);
wrapper.addEventListener("mousemove", e => {
    if (!window.skeleton || clean() || window.viewerConfig.isExporting) return;
    cancelAnimationFrame(pendingHover);
    pendingHover = requestAnimationFrame(() => {
        if (!window.skeleton) return;
        const pt = world(e);
        coords.textContent = "X " + pt.x.toFixed(1) + "   Y " + pt.y.toFixed(1);
        const hit = active && !e.buttons && pick(pt);
        tooltip.hidden = !hit;
        if (hit) {
            tooltip.textContent = description(hit);
            tooltip.style.left = Math.max(4, Math.min(innerWidth - tooltip.offsetWidth - 4, e.clientX + 16)) + "px";
            tooltip.style.top = (e.clientY + tooltip.offsetHeight + 20 < innerHeight
                ? e.clientY + 16 : e.clientY - tooltip.offsetHeight - 10) + "px";
        }
    });
});

window.stagePicker = {
    get selection() { return selected; },
    layout: updateCard,
    clearPart() {
        selected = null;
        card.hidden = true;
    },
    focusBone,
    selectRegion(layer, region) {
        const slot = layer.skeleton.drawOrder.find(s => s.bone.active !== false && s.color.a > 0 && s.getAttachment()?.region === region);
        if (slot) setActive(true);
        select(slot ? { ...layer, slot } : null);
        return !!slot;
    },
    draw(context, zoom) {
        if (!selected || clean()) return;
        if (!stageLayers().some(layer => layer.skeleton === selected.skeleton)) {
            select(null);
            return;
        }
        const mesh = slotGeometry(selected.slot);
        if (selected.attachment !== mesh?.attachment || selected.region !== mesh?.attachment.region) {
            selected.attachment = mesh?.attachment;
            selected.region = mesh?.attachment.region;
            updateCard();
        }
        if (!mesh) return;
        const { points, triangles } = mesh;
        context.save();
        context.fillStyle = "rgba(0,255,221,0.16)";
        context.strokeStyle = "#00ffdd";
        context.lineWidth = 1 / zoom;
        context.beginPath();
        for (let i = 0; i < triangles.length; i += 3) {
            const a = triangles[i] * 2, b = triangles[i + 1] * 2, c = triangles[i + 2] * 2;
            context.moveTo(points[a], points[a + 1]);
            context.lineTo(points[b], points[b + 1]);
            context.lineTo(points[c], points[c + 1]);
            context.closePath();
        }
        context.fill();
        context.stroke();
        context.restore();
    }
};

function translate() {
    window.applyI18n(card);
    dismiss.title = dismiss.ariaLabel = t("clear");
    button.title = t("tip");
    updateCard();
}

button.onclick = () => setActive(!active);
dismiss.onclick = () => select(null);
focus.onclick = () => focusBone(selected.slot.bone);
locate.onclick = () => window.atlasView.open(selected);
window.addEventListener("viewer-language", translate);
window.addEventListener("resize", updateCard);
window.addEventListener("viewer-cleared", () => {
    finishDrag(true);
    leave();
    setActive(false);
});
translate();
