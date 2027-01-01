const timeline = document.getElementById("timeline");
const timeText = document.getElementById("time-text");

window.animControl = {
    isPlaying: true,
    isScrubbing: false,
    targetTime: -1,
    duration: 0,
    currentTime: 0,

    resetClock() {
        this.lastFrame = null;
    },

    invalidate() {
        window.stageFrames?.invalidate();
    },

    // 限帧只影响下次绘制时机。动画增量始终从实际绘制的上一帧算起。
    nextDelta(now) {
        const { targetFps, speed, isExporting } = window.viewerConfig;
        if (isExporting || !this.isPlaying || this.isScrubbing) {
            this.resetClock();
            return 0;
        }
        const interval = 1000 / targetFps;
        if (this.lastFrame == null || interval !== this.interval) {
            this.interval = interval;
            this.due = now;
        }
        // RAF 时间戳可能被浏览器舍入到毫秒。
        const late = now + 0.5 - this.due;
        if (late < 0) return null;
        this.due += (1 + Math.floor(late / interval)) * interval;
        const delta = now - (this.lastFrame ?? now);
        this.lastFrame = now;
        return delta * speed / 1000;
    },

    // 六个版本共用同一播放顺序，导出只操作独立的骨架和轨道。
    applyFrame(skeleton, state, dt) {
        const { isExporting, exportScene } = window.viewerConfig;
        const playing = this.isPlaying && !this.isScrubbing && !isExporting;
        if (isExporting) {
            // 单帧模式直接绘制当前已应用的姿势，兼容初始姿势、混合过渡和物理约束。
            if (exportScene.still) return exportScene.skeleton;
            skeleton = exportScene.skeleton;
            state = exportScene.state;
            state.getCurrent(0).trackTime = this.targetTime;
        } else {
            // 暂停和逐帧仍需同步上一帧时间，否则每次重绘都会重复发出同一事件。
            state.update(playing ? dt : 0);
            const track = state.getCurrent(0);
            window.animDirector.tick(track);
            this.showTrack(track);
        }
        state.apply(skeleton);
        window.debugTools?.afterApply(skeleton);
        const physics = window.spine.Physics;
        if (physics) {
            if (playing) skeleton.update(dt);
            skeleton.updateWorldTransform(physics.update);
        } else {
            skeleton.updateWorldTransform();
        }
        if (!isExporting) window.effectSystem?.syncFrame?.(skeleton, playing ? dt : 0);
        return skeleton;
    },

    showTrack(track) {
        const duration = track?.animation.duration || 0;
        const time = track ? Math.max(0, track.getAnimationTime()) : 0;
        this.updateUI(track?.reverse ? duration - time : time, duration);
    },

    togglePlay() {
        this.isPlaying = !this.isPlaying;
        this.resetClock();
        this.invalidate();
        if (this.isPlaying) {
            this.releaseHold();
            // 初始姿势会清空所有轨道，单动画素材无法通过切换选项重新播放。
            if (!window.animationState?.getCurrent(0)) {
                window.animDirector.playPrimary(document.getElementById("anim-select").value);
            }
        }
        document.getElementById("btn-play").innerText = this.isPlaying ? "⏸" : "▶";
    },

    releaseHold() {
        this.isScrubbing = false;
        this.targetTime = -1;
        this.invalidate();
    },

    pauseForStep() {
        if (!this.isPlaying) return;
        this.isPlaying = false;
        this.resetClock();
        this.invalidate();
        document.getElementById("btn-play").innerText = "▶";
    },

    seek(time) {
        const track = window.animationState?.getCurrent(0);
        if (!track || !(this.duration > 0)) return;
        // 快速点击和键盘输入都可能在下一帧之前结束，立即更新轨道。
        track.trackTime = track.reverse ? this.duration - time : time;
        this.targetTime = this.isScrubbing ? track.trackTime : -1;
        this.updateUI(time, this.duration);
        this.invalidate();
    },

    step(direction) {
        const duration = this.duration;
        if (!(duration > 0)) return;
        this.pauseForStep();
        const next = this.currentTime + direction / window.viewerConfig.targetFps;
        this.isScrubbing = true;
        this.seek(((next % duration) + duration) % duration);
    },

    updateUI(current, total) {
        this.duration = total;
        this.currentTime = current;
        const position = total > 0 ? Math.round(current / total * 1000) : 0;
        if (Number(timeline.value) !== position) timeline.value = position;
        window.revealPlayhead?.(position / 1000);
        const { timeMode, targetFps } = window.viewerConfig;
        const text = timeMode === "frames"
            ? `${Math.floor(current * targetFps + 1e-6)} / ${Math.floor(total * targetFps + 1e-6)}`
            : `${current.toFixed(2)} / ${total.toFixed(2)}`;
        if (timeText.textContent !== text) timeText.textContent = text;
    },

    refresh() {
        this.updateUI(this.currentTime, this.duration);
    }
};

document.addEventListener("visibilitychange", () => {
    window.animControl.resetClock();
    if (!document.hidden) window.animControl.invalidate();
});
// 覆盖面板内的换皮、颜色、调试复选框等同步修改；同一帧多次操作只重绘一次。
for (const type of ["click", "input", "change"]) {
    document.addEventListener(type, () => window.animControl.invalidate(), true);
}
window.addEventListener?.("resize", () => window.stageCamera.resize());
window.visualViewport?.addEventListener("resize", () => window.stageCamera.resize());
document.getElementById("bg-color").addEventListener("input", e => window.setBgColor(e.target.value));

timeline.addEventListener("pointerdown", () => { window.animControl.isScrubbing = true; });
for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    timeline.addEventListener(event, () => window.animControl.releaseHold());
}
timeline.addEventListener("input", e => window.animControl.seek(e.target.value / 1000 * window.animControl.duration));
