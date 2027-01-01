// Each mount owns its pose and tracks, even when several use the same skeleton data.
export function createAttachmentPlayer(data, config) {
    const spine = window.spine;
    const skeleton = new spine.Skeleton(data);
    if (config.skin) skeleton.setSkinByName(config.skin);
    skeleton.setToSetupPose();
    const state = new spine.AnimationState(new spine.AnimationStateData(data));
    if (config.animation) state.setAnimation(0, config.animation, config.loop);
    return { skeleton, state };
}

function primaryTime() {
    // Read the pose just applied by the adapter, after queue changes and seeking.
    const track = window.animationState?.getCurrent(0);
    if (!track) return 0;
    const t = track.getAnimationTime();
    return Math.max(0, track.reverse ? track.animation.duration - t : t);
}

function updatePose(player, config, step, time) {
    const { skeleton, state } = player;
    state.update(config.sync ? 0 : step);
    const track = state.getCurrent(0);
    if (config.sync && track) track.trackTime = time;
    state.apply(skeleton);

    const physics = window.spine.Physics;
    if (physics) {
        // Discontinuous seeks must not integrate the previous frame's momentum.
        const seeking = config.sync && window.animControl.isScrubbing;
        skeleton.update(step);
        skeleton.updateWorldTransform(seeking ? physics.reset : physics.update);
    } else {
        skeleton.updateWorldTransform();
    }
}

export function attachmentAxes(bone, config) {
    let { a, b, c, d } = bone;
    if (!config.followRotation) {
        const mirror = a * d - b * c < 0 ? -1 : 1;
        a = config.followScale ? Math.hypot(a, c) : 1;
        d = config.followScale ? Math.hypot(b, d) * mirror : 1;
        b = c = 0;
    } else if (!config.followScale) {
        const angle = a || c ? Math.atan2(c, a) : Math.atan2(-b, d);
        a = d = Math.cos(angle);
        c = Math.sin(angle);
        b = -c;
    }

    return { a, b, c, d };
}

export function placeSkeleton(skeleton, bone, config) {
    const { a, b, c, d } = attachmentAxes(bone, config);
    // The saved world-space offset moves with the anchor without orbiting it.
    const offset = config.origin === "skeleton" ? config.originOffset : null;
    const x = bone.worldX + (offset ? offset.x + config.x : a * config.x + b * config.y);
    const y = bone.worldY + (offset ? offset.y + config.y : c * config.x + d * config.y);
    const angle = config.rotation * Math.PI / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const ma = (a * cos + b * sin) * config.scaleX;
    const mb = (b * cos - a * sin) * config.scaleY;
    const mc = (c * cos + d * sin) * config.scaleX;
    const md = (d * cos - c * sin) * config.scaleY;

    // The runtime rebuilds these world matrices before every draw. Transform
    // them only after constraints, leaving local animation and the root intact.
    for (const child of skeleton.bones) {
        if (child.active === false) continue;
        const { a, b, c, d, worldX, worldY } = child;
        child.a = ma * a + mb * c;
        child.b = ma * b + mb * d;
        child.c = mc * a + md * c;
        child.d = mc * b + md * d;
        child.worldX = x + ma * worldX + mb * worldY;
        child.worldY = y + mc * worldX + md * worldY;
    }
}

export function drawAttachments(items, layer, drawOne, dt) {
    if (window.viewerConfig.isExporting) {
        window.viewerConfig.exportScene?.drawAttachments?.(layer, drawOne);
        return;
    }
    if (!items.length) return;
    const ctrl = window.animControl;
    const step = ctrl.isPlaying && !ctrl.isScrubbing ? dt : 0;
    const time = primaryTime();
    for (const { config, player, bone } of items) {
        if (config.layer !== layer || !config.visible || bone.active === false) continue;
        updatePose(player, config, step, time);
        placeSkeleton(player.skeleton, bone, config);
        drawOne(player.skeleton);
    }
}
