import { items } from "../viewer/spine-attachments.js";
import { createAttachmentPlayer, placeSkeleton } from "../viewer/attachment-renderer.js";

// 单帧复用已绘制的姿势。序列另建播放器，避免预扫描和采帧改动挂件进度。
export function prepareLayers(scene, options, firstTime) {
    const { skeleton, state, still } = scene;
    const mounts = options.mounts ? items.filter(item => item.config.visible).map(item => ({
        config: item.config,
        bone: skeleton.findBone(item.config.bone),
        player: still ? item.player : createAttachmentPlayer(item.asset.source.data, item.config),
        start: item.player.state.getCurrent(0)?.trackTime || 0,
    })) : [];
    let previous;
    scene.effects = [];
    scene.sampleLayers = time => {
        if (time === previous) return;
        const dt = previous === undefined ? 0 : time - previous;
        previous = time;
        if (options.effects) scene.effects = window.effectSystem.sampleBindings(skeleton, state, time);
        if (still) return;
        for (const { config, bone, player, start } of mounts) {
            if (bone.active === false) continue;
            const track = player.state.getCurrent(0);
            if (track) track.trackTime = config.sync ? time : start + time - firstTime;
            const model = player.skeleton;
            player.state.apply(model);
            const physics = window.spine.Physics;
            if (physics) {
                model.update(dt);
                model.updateWorldTransform(dt ? physics.update : physics.reset);
            } else model.updateWorldTransform();
            placeSkeleton(model, bone, config);
        }
    };
    scene.drawAttachments = (layer, draw) => {
        scene.sampleLayers(window.animControl.targetTime);
        for (const { config, player, bone } of mounts) {
            if (bone.active !== false && config.layer === layer) draw(player.skeleton);
        }
    };
}

// 与 drawEffectFrame 的局部矩形保持一致：图片下边距本地原点 20 个单位。
export function effectBounds(instances, include) {
    for (const instance of instances) {
        const fx = window.effectSystem.effects[instance.effectId];
        const image = fx.sheet || fx.frames[instance.frameIndex];
        const w = fx.width ?? image.width;
        const h = fx.height ?? image.height;
        const a = fx.rotation * Math.PI / 180;
        const c = Math.cos(a), s = Math.sin(a);
        for (const x of [-w / 2, w / 2]) {
            for (const y of [-20, h - 20]) {
                const dx = x * fx.scaleX, dy = y * fx.scaleY;
                include(instance.x + fx.offsetX + c * dx - s * dy,
                    instance.y + fx.offsetY + s * dx + c * dy);
            }
        }
    }
}

export function paintEffects(ctx, instances, bounds, scale) {
    ctx.save();
    ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
    ctx.scale(scale, -scale);
    ctx.translate(-bounds.x, -bounds.y);
    // 已有主骨架和挂件，背景层需从近到远往后叠，前景按绑定顺序绘制。
    ctx.globalCompositeOperation = "destination-over";
    for (let i = instances.length - 1; i >= 0; i--) {
        if (instances[i].zIndex < 0) window.effectSystem.drawInstance(ctx, instances[i]);
    }
    ctx.globalCompositeOperation = "source-over";
    for (const item of instances) {
        if (item.zIndex >= 0) window.effectSystem.drawInstance(ctx, item);
    }
    ctx.restore();
}
