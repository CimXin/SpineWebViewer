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

    // 限帧只影响下次绘制时机。动画增量始终从实际绘制的上一帧算起。
    nextDelta(now) {
        const { targetFps, speed, isExporting } = window.viewerConfig;
        if (isExporting) {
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
        return skeleton;
    },

    showTrack(track) {
        const duration = track?.animation.duration || 0;
        const time = track ? Math.max(0, track.getAnimationTime()) : 0;
        this.updateUI(track?.reverse ? duration - time : time, duration);
    },

    togglePlay() {
        this.isPlaying = !this.isPlaying;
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
    },

    pauseForStep() {
        if (!this.isPlaying) return;
        this.isPlaying = false;
        document.getElementById("btn-play").innerText = "▶";
    },

    seek(time) {
        const track = window.animationState?.getCurrent(0);
        if (!track || !(this.duration > 0)) return;
        // 快速点击和键盘输入都可能在下一帧之前结束，立即更新轨道。
        track.trackTime = track.reverse ? this.duration - time : time;
        this.targetTime = this.isScrubbing ? track.trackTime : -1;
        this.updateUI(time, this.duration);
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

document.addEventListener("visibilitychange", () => window.animControl.resetClock());
document.getElementById("bg-color").addEventListener("input", e => window.setBgColor(e.target.value));

timeline.addEventListener("pointerdown", () => { window.animControl.isScrubbing = true; });
for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    timeline.addEventListener(event, () => window.animControl.releaseHold());
}
timeline.addEventListener("input", e => window.animControl.seek(e.target.value / 1000 * window.animControl.duration));
