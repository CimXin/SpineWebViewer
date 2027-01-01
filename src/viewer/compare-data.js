// 名称用于配对。动画对比时长，骨骼与插槽对比初始姿势，图集对比实际打包位置。
function compareRows(left, right, describe) {
    const a = new Map(left.map((item, i) => [item.name, describe(item, i)]));
    const b = new Map(right.map((item, i) => [item.name, describe(item, i)]));
    const changes = [];
    for (const [name, value] of a) {
        if (!b.has(name)) changes.push({ kind: "removed", name, before: value });
        else if (b.get(name) !== value) changes.push({ kind: "changed", name, before: value, after: b.get(name) });
    }
    for (const [name, value] of b) {
        if (!a.has(name)) changes.push({ kind: "added", name, after: value });
    }
    return { before: left.length, after: right.length, changes };
}

const round = n => typeof n === "number" ? Math.round(n * 10000) / 10000 : n;
const fields = (...args) => args.map(round).join(" · ");

export function compareData(a, b) {
    return {
        animations: compareRows(a.data.animations, b.data.animations, anim => round(anim.duration) + " s"),
        bones: compareRows(a.data.bones, b.data.bones, bone => fields(
            bone.parent?.name || "—", bone.x, bone.y, bone.rotation, bone.scaleX, bone.scaleY,
            bone.shearX, bone.shearY, bone.length, bone.transformMode ?? bone.inherit
        )),
        slots: compareRows(a.data.slots, b.data.slots, (slot, i) => fields(
            i + 1, slot.boneData.name, slot.attachmentName || "—", slot.blendMode,
            slot.color.r, slot.color.g, slot.color.b, slot.color.a
        )),
        skins: compareRows(a.data.skins, b.data.skins, skin => skin.name),
        regions: compareRows(a.atlas.regions, b.atlas.regions, region => fields(
            region.page.name, region.x, region.y, region.width, region.height, region.degrees,
            region.offsetX, region.offsetY, region.originalWidth, region.originalHeight
        )),
    };
}

function pages(atlas) {
    return atlas.pages.map(page => {
        const image = page.texture.getImage();
        return { name: page.name, image, width: image.width, height: image.height };
    });
}

// 优先按文件名配对，再按图集顺序比较改过文件名的贴图。
export function pairPages(left, right) {
    const pending = pages(right);
    const pairs = pages(left).map(a => {
        const i = pending.findIndex(p => p.name === a.name);
        return { a, b: i >= 0 ? pending.splice(i, 1)[0] : null };
    });
    for (const pair of pairs) if (!pair.b && pending.length) pair.b = pending.shift();
    for (const b of pending) pairs.push({ a: null, b });
    return pairs;
}

// 只在用户点击分析时回读原图。分片避免为两张大图额外保留完整 RGBA 缓冲。
export async function countPixelChanges(a, b, cancelled) {
    if (!a || !b) return (a || b).width * (a || b).height;
    if (a.image === b.image) return 0;
    const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height);
    let changes = a.width * a.height + b.width * b.height - 2 * w * h;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = Math.min(64, h);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const pixels = (image, y, rows) => {
        context.clearRect(0, 0, w, rows);
        context.drawImage(image, 0, y, w, rows, 0, 0, w, rows);
        return new Uint32Array(context.getImageData(0, 0, w, rows).data.buffer);
    };
    let start = performance.now();
    for (let y = 0; y < h; y += canvas.height) {
        if (cancelled()) return null;
        const rows = Math.min(canvas.height, h - y);
        const first = pixels(a.image, y, rows), second = pixels(b.image, y, rows);
        for (let i = 0; i < first.length; ++i) if (first[i] !== second[i]) changes++;
        if (performance.now() - start > 10) {
            await new Promise(resolve => requestAnimationFrame(resolve));
            start = performance.now();
        }
    }
    return changes;
}
