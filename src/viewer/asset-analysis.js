import { regionRect } from "./picking-geometry.js";

// Union of packed rectangles, excluding padding and counting atlas aliases just once.
function packedArea(rects) {
    const edges = [];
    for (const rect of rects) {
        edges.push([rect.left, 1, rect], [rect.right, -1, rect]);
    }
    edges.sort((a, b) => a[0] - b[0]);
    const active = new Set();
    let area = 0, last = 0;
    for (const [x, sign, rect] of edges) {
        if (x > last) {
            let bottom = 0;
            for (const r of [...active].sort((a, b) => a.top - b.top)) {
                area += (x - last) * Math.max(0, r.bottom - Math.max(r.top, bottom));
                bottom = Math.max(bottom, r.bottom);
            }
            last = x;
        }
        if (sign > 0) active.add(rect);
        else active.delete(rect);
    }
    return area;
}

function textureInfo(atlas, page, issues) {
    const image = page.texture?.getImage?.();
    const width = image?.naturalWidth || image?.width || page.width;
    const height = image?.naturalHeight || image?.height || page.height;
    if (!page.texture || !(width && height)) issues.push(["missing", page.name]);
    if (width > 4096 || height > 4096) issues.push(["large", page.name + " · " + width + " × " + height]);
    if ((page.width && page.width !== width) || (page.height && page.height !== height)) {
        issues.push(["dimensions", page.name]);
    }
    const regions = atlas.regions.filter(r => r.page === page);
    const rects = [];
    for (const r of regions) {
        const rect = regionRect(r);
        const { x, y } = rect;
        const right = x + rect.width;
        const bottom = y + rect.height;
        if (!(x >= 0 && y >= 0 && right > x && bottom > y && right <= width && bottom <= height)) {
            issues.push(["invalidRegion", page.name + " / " + r.name]);
            continue;
        }
        rects.push({ left: x, top: y, right, bottom });
    }
    const pixels = width * height || 0;
    return {
        name: page.name, width, height, regions: regions.length, bytes: pixels * 4,
        utilization: pixels ? packedArea(rects) / pixels : 0,
        min: page.minFilter, mag: page.magFilter, pma: page.pma
    };
}

// 4.0 把纹理挂在 page 上，其他运行时可直接从 region 读取。
function invalidAttachment(attachment, info) {
    const region = attachment.region;
    return info.invalid || !(region?.texture || region?.page?.texture);
}

function geometry(attachment) {
    if (!attachment) return null;
    if (attachment.triangles) {
        const vertices = attachment.worldVerticesLength / 2;
        const bones = attachment.bones;
        let weights = 0, maxWeights = 0;
        if (bones) {
            for (let i = 0; i < bones.length;) {
                const count = bones[i++];
                if (!Number.isInteger(count) || count <= 0 || i + count > bones.length) return { invalid: true };
                weights += count;
                maxWeights = Math.max(maxWeights, count);
                i += count;
            }
        }
        const indices = attachment.triangles;
        const invalid = !(vertices >= 3) || !indices.length || indices.length % 3 !== 0 ||
            indices.some(i => i < 0 || i >= vertices) || !attachment.uvs?.length;
        return { type: "mesh", vertices, triangles: indices.length / 3, weights, maxWeights, invalid };
    }
    if (attachment.region || attachment.offset?.length === 8) {
        return { type: "region", vertices: 4, triangles: 2, weights: 0, maxWeights: 0 };
    }
    return null;
}

function animationInfo(anim) {
    let keys = 0, deforms = 0, events = 0;
    for (const timeline of anim.timelines) {
        const count = timeline.getFrameCount?.() ?? timeline.frames?.length ?? 0;
        keys += count;
        if (timeline.frameVertices || timeline.vertices) deforms += count;
        events += timeline.events?.length || 0;
    }
    return { name: anim.name, duration: anim.duration, tracks: anim.timelines.length, keys, deforms, events };
}

function boundsOf(skeleton) {
    const vector = () => ({ set(x, y) { this.x = x; this.y = y; } });
    const offset = vector(), size = vector();
    skeleton.getBounds(offset, size, []);
    return { x: offset.x, y: offset.y, width: size.x, height: size.y };
}

export function describe(skeleton, atlas, missingRegions = []) {
    const data = skeleton.data;
    const issues = missingRegions.map(name => ["missingRegion", name]);
    const pages = (atlas?.pages || []).map(page => textureInfo(atlas, page, issues));
    const textureBytes = pages.reduce((sum, p) => sum + p.bytes, 0);
    const animations = data.animations.map(animationInfo);
    const attachments = [];
    let vertices = 0, triangles = 0, weights = 0;
    const order = new Map(skeleton.drawOrder.map((slot, i) => [slot, i]));
    for (const slot of skeleton.slots) {
        const a = slot.getAttachment?.() ?? slot.attachment;
        const info = geometry(a);
        if (!info) continue;
        const name = slot.data.name;
        if (invalidAttachment(a, info)) issues.push(["invalidAttachment", name + " / " + a.name]);
        const visible = slot.bone?.active !== false && slot.color?.a !== 0 && a.color?.a !== 0 && order.has(slot);
        attachments.push({ ...info, visible, slot: name, name: a.name, blend: slot.data.blendMode, order: order.get(slot) });
        if (visible && !info.invalid) {
            vertices += info.vertices;
            triangles += info.triangles;
            weights += info.weights;
        }
    }
    attachments.sort((a, b) => a.order - b.order);
    // Inspect other skins too, without changing the live pose.
    const scanned = new Set(skeleton.slots.map(s => s.attachment));
    for (const skin of data.skins) {
        for (const slotMap of skin.attachments || []) {
            if (!slotMap) continue;
            for (const attachment of Object.values(slotMap)) {
                if (!attachment || scanned.has(attachment)) continue;
                scanned.add(attachment);
                const info = geometry(attachment);
                if (info && invalidAttachment(attachment, info)) {
                    issues.push(["invalidAttachment", skin.name + " / " + attachment.name]);
                }
            }
        }
    }
    const bounds = boundsOf(skeleton);
    if (!Object.values(bounds).every(Number.isFinite) || bounds.width <= 0 || bounds.height <= 0) {
        issues.push(["emptyBounds", ""]);
    } else if (bounds.width > 8192 || bounds.height > 8192) {
        issues.push(["largeBounds", Math.ceil(bounds.width) + " × " + Math.ceil(bounds.height)]);
    }
    return {
        version: data.version, bones: data.bones.length, slots: data.slots.length, skins: data.skins.map(s => s.name),
        pages, textureBytes, animations, attachments, vertices, triangles, weights, bounds, issues
    };
}

// Profile one actual stage draw. Only inspect WebGL state on request, never on ordinary frames.
export function traceDraws(gl, draw) {
    const trace = { calls: 0, textureChanges: 0, blendChanges: 0 };
    let lastTexture, lastBlend;
    const methods = ["drawElements", "drawArrays"];
    const original = methods.map(name => Object.getOwnPropertyDescriptor(gl, name));
    try {
        for (const method of methods) {
            const submit = gl[method];
            gl[method] = function (...args) {
                const texture = gl.getParameter(gl.TEXTURE_BINDING_2D);
                const blend = [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA]
                    .map(key => gl.getParameter(key)).join("/");
                if (trace.calls && texture !== lastTexture) trace.textureChanges++;
                if (trace.calls && blend !== lastBlend) trace.blendChanges++;
                trace.calls++;
                lastTexture = texture;
                lastBlend = blend;
                return submit.apply(gl, args);
            };
        }
        draw();
    } finally {
        methods.forEach((name, i) => {
            if (original[i]) Object.defineProperty(gl, name, original[i]);
            else delete gl[name];
        });
    }
    return trace;
}
