// 舞台拾取和高亮使用当前姿势的世界顶点，包含蒙皮、网格变形和挂件变换。
const quad = [0, 1, 2, 2, 3, 0];

export function slotGeometry(slot) {
    const attachment = slot.getAttachment();
    if (!attachment?.region || !attachment.uvs || slot.bone.active === false
        || slot.color.a <= 0 || attachment.color.a <= 0) return null;
    const points = [];
    if (attachment.triangles) {
        attachment.computeWorldVertices(slot, 0, attachment.worldVerticesLength, points, 0, 2);
    } else {
        // 4.1 起 RegionAttachment 需要 slot 选择序列帧。旧版接受 bone。
        attachment.computeWorldVertices(attachment.updateRegion ? slot : slot.bone, points, 0, 2);
    }
    return { points, attachment, triangles: attachment.triangles || quad };
}

// 用重心坐标把命中位置映射回贴图，透明区域继续检查下方插槽。
export function hitGeometry({ points, triangles, attachment }, point, opaque) {
    const uvs = attachment.uvs;
    for (let i = 0; i < triangles.length; i += 3) {
        const a = triangles[i] * 2, b = triangles[i + 1] * 2, c = triangles[i + 2] * 2;
        const x1 = points[b] - points[a], y1 = points[b + 1] - points[a + 1];
        const x2 = points[c] - points[a], y2 = points[c + 1] - points[a + 1];
        const det = x1 * y2 - x2 * y1;
        if (Math.abs(det) < 1e-10) continue;
        const x = point.x - points[a], y = point.y - points[a + 1];
        const k1 = (x * y2 - y * x2) / det, k2 = (x1 * y - y1 * x) / det;
        const k0 = 1 - k1 - k2;
        if (k0 < -1e-6 || k1 < -1e-6 || k2 < -1e-6) continue;
        const u = k0 * uvs[a] + k1 * uvs[b] + k2 * uvs[c];
        const v = k0 * uvs[a + 1] + k1 * uvs[b + 1] + k2 * uvs[c + 1];
        if (opaque(attachment.region, u, v)) return true;
    }
    return false;
}

function insidePolygon(point, vertices) {
    let inside = false;
    for (let i = 0, j = vertices.length - 2; i < vertices.length; j = i, i += 2) {
        const xi = vertices[i], yi = vertices[i + 1], xj = vertices[j], yj = vertices[j + 1];
        if ((yi > point.y) !== (yj > point.y)
            && point.x < (xj - xi) * (point.y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

export function hitSlot(skeleton, point, opaque) {
    if (skeleton.color.a <= 0) return null;
    const visible = [];
    let clip = null, outside = false;
    for (const slot of skeleton.drawOrder) {
        const a = slot.getAttachment();
        if (a && slot.bone.active !== false) {
            if (a.region) {
                if (!outside) visible.push(slot);
            } else if (!clip && "endSlot" in a) {
                clip = a;
                const points = [];
                a.computeWorldVertices(slot, 0, a.worldVerticesLength, points, 0, 2);
                outside = !insidePolygon(point, points);
            }
        }
        if (clip?.endSlot === slot.data) {
            clip = null;
            outside = false;
        }
    }
    for (let i = visible.length - 1; i >= 0; i--) {
        const geometry = slotGeometry(visible[i]);
        if (geometry && hitGeometry(geometry, point, opaque)) return visible[i];
    }
    return null;
}

export function regionRect(region) {
    const degrees = ((region.degrees ?? (region.rotate ? 90 : 0)) % 360 + 360) % 360;
    const rotated = degrees === 90 || degrees === 270;
    return {
        x: region.x, y: region.y,
        width: rotated ? region.height : region.width,
        height: rotated ? region.width : region.height,
        degrees,
    };
}

export function pageImage(page) {
    return page.texture.getImage();
}

// Spine offsetY 从原图下边缘起算，图集的逆时针旋转需在 Canvas 上顺时针还原。
export function restoreRegion(ctx, region, image) {
    const rect = regionRect(region);
    const left = region.offsetX, top = region.originalHeight - region.offsetY - region.height;
    ctx.save();
    ctx.translate(left + region.width / 2, top + region.height / 2);
    ctx.rotate(rect.degrees * Math.PI / 180);
    ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height,
        -rect.width / 2, -rect.height / 2, rect.width, rect.height);
    ctx.restore();
}

export function localDelta(axes, dx, dy) {
    const { a, b, c, d } = axes;
    const det = a * d - b * c;
    if (Math.abs(det) < 1e-8) return null;
    return { x: (dx * d - dy * b) / det, y: (dy * a - dx * c) / det };
}
