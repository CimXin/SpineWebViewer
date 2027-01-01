import { loadExtraAsset } from "../loader/attachment-assets.js";

/* Track 0 mix, queue, loop / once / ping-pong, timeline marks, setup pose, and side-by-side skeletons. */
(function () {
    var mode = "loop";
    var extras = [];

    function t(key, vars) {
        return window.t ? window.t(key, vars) : key;
    }

    function state() {
        return window.animationState || null;
    }

    function skeleton() {
        return window.skeleton || null;
    }

    function currentEntry() {
        var st = state();
        if (!st) return null;
        try {
            if (typeof st.getCurrent === "function") return st.getCurrent(0);
        } catch (e) {}
        return st.tracks ? st.tracks[0] : null;
    }

    function mixSeconds() {
        var el = document.getElementById("mix-duration");
        var n = el ? parseFloat(el.value) : 0;
        if (!isFinite(n) || n < 0) n = 0;
        if (n > 5) n = 5;
        return n;
    }

    function readMode() {
        var el = document.getElementById("play-mode");
        mode = el && el.value ? el.value : "loop";
        return mode;
    }

    function loopFor(kind) {
        return (kind || mode) === "loop";
    }

    function applyMix(entry) {
        if (!entry) return entry;
        var mix = mixSeconds();
        if (isFinite(mix) && mix >= 0) entry.mixDuration = mix;
        return entry;
    }

    function animationNames(data) {
        var list = data && data.animations ? data.animations : [];
        var names = [];
        for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].name) names.push(list[i].name);
        }
        return names;
    }

    function fillSelect(el, names, selected) {
        if (!el) return;
        var keep = selected != null ? selected : el.value;
        el.replaceChildren();
        for (var i = 0; i < names.length; i++) {
            var opt = document.createElement("option");
            opt.value = names[i];
            opt.textContent = names[i];
            el.appendChild(opt);
        }
        if (keep && names.indexOf(keep) >= 0) el.value = keep;
    }

    function fillQueueSelect() {
        var sk = skeleton();
        fillSelect(document.getElementById("queue-anim"), animationNames(sk && sk.data));
    }

    function refreshQueue() {
        var el = document.getElementById("queue-list");
        if (!el) return;
        el.replaceChildren();
        var entry = currentEntry();
        var next = entry && entry.next;
        var any = false;
        while (next) {
            any = true;
            var row = document.createElement("div");
            row.className = "queue-name";
            var anim = next.animation;
            row.textContent = anim && anim.name ? anim.name : "";
            el.appendChild(row);
            next = next.next;
        }
        if (!any) {
            var empty = document.createElement("p");
            empty.className = "debug-hint";
            empty.textContent = t("anim.queueEmpty");
            el.appendChild(empty);
        }
    }

    function refreshTrack(entry) {
        // TrackEntry 属于当前动画状态，跨骨架切换时不保留旧动画的引用。
        var st = state();
        if (st) st.__markedEntry = entry;
        var select = document.getElementById("anim-select");
        if (entry && select) select.value = entry.animation.name;
        refreshMarks();
        refreshQueue();
    }

    function addMark(box, pct, kind, title) {
        var el = document.createElement("span");
        el.className = "tl-mark " + kind;
        var p = Math.max(0, Math.min(1, pct)) * 100;
        el.style.left = p + "%";
        if (title) el.title = title;
        box.appendChild(el);
    }

    function refreshMarks() {
        var box = document.getElementById("timeline-marks");
        if (!box) return;
        box.replaceChildren();
        var entry = currentEntry();
        var anim = entry && entry.animation;
        if (!anim || !(anim.duration > 0) || !anim.timelines) return;
        var duration = anim.duration;
        var seen = {};
        var n = 0;
        var timelines = anim.timelines;
        for (var ti = 0; ti < timelines.length && n < 140; ti++) {
            var tl = timelines[ti];
            if (!tl) continue;
            if (tl.events && tl.events.length) {
                for (var ei = 0; ei < tl.events.length && n < 140; ei++) {
                    var ev = tl.events[ei];
                    if (!ev) continue;
                    var et = typeof ev.time === "number" ? ev.time : (tl.frames ? tl.frames[ei] : null);
                    if (typeof et !== "number") continue;
                    var en = (ev.data && ev.data.name) || "";
                    addMark(box, et / duration, "event", en);
                    n++;
                }
                continue;
            }
            var frames = tl.frames;
            if (!frames || !frames.length) continue;
            var entries = 1;
            if (typeof tl.getFrameEntries === "function") {
                try { entries = tl.getFrameEntries() || 1; } catch (e) { entries = 1; }
            } else if (typeof tl.getFrameCount === "function") {
                var countGuess = 0;
                try { countGuess = tl.getFrameCount(); } catch (e2) { countGuess = 0; }
                if (countGuess > 0 && frames.length >= countGuess) entries = Math.max(1, Math.round(frames.length / countGuess));
            }
            var count = Math.floor(frames.length / entries);
            for (var f = 0; f < count && n < 140; f++) {
                var time = frames[f * entries];
                if (typeof time !== "number" || time < 0 || time > duration + 0.02) continue;
                var key = Math.round((time / duration) * 1000);
                if (seen[key]) continue;
                seen[key] = 1;
                addMark(box, time / duration, "key", "");
                n++;
            }
        }
    }

    function updateWorld(sk) {
        if (!sk || typeof sk.updateWorldTransform !== "function") return;
        try {
            if (window.spine && spine.Physics) {
                var pose = spine.Physics.pose != null ? spine.Physics.pose : spine.Physics.update;
                sk.updateWorldTransform(pose);
                return;
            }
        } catch (e) {}
        try { sk.updateWorldTransform(); } catch (e2) {}
    }

    // 仅在阵容变化或重新取景时测量初始姿势，避免动作中的粒子导致镜头抖动。
    let layout = null;
    let comparisonGeneration = 0;
    function setupBounds(sk) {
        const probe = new spine.Skeleton(sk.data);
        if (sk.skin) probe.setSkin(sk.skin);
        probe.setToSetupPose();
        updateWorld(probe);
        const offset = new spine.Vector2(), size = new spine.Vector2();
        probe.getBounds(offset, size, []);
        if (size.x > 0 && size.y > 0) return { x: offset.x, y: offset.y, width: size.x, height: size.y };
        const { x, y, width, height } = sk.data;
        if (width > 0 && height > 0) return { x: x || 0, y: y || 0, width, height };
        return { x: -90, y: -90, width: 180, height: 180 };
    }

    function ensureLayout() {
        const primary = skeleton();
        if (layout && layout.skin === primary.skin) return layout;
        const first = setupBounds(primary);
        let right = first.x + first.width;
        let bottom = first.y, top = first.y + first.height;
        const offsets = [];
        for (const extra of extras) {
            const box = setupBounds(extra.skeleton);
            const gap = Math.max(24, Math.min(first.width, box.width) * 0.12);
            offsets.push(right + gap - box.x);
            right += gap + box.width;
            bottom = Math.min(bottom, box.y);
            top = Math.max(top, box.y + box.height);
        }
        layout = {
            skin: primary.skin, offsets,
            bounds: { x: first.x, y: bottom, width: right - first.x, height: top - bottom },
        };
        return layout;
    }
    function pushExtra(item) {
        if (extras.length >= 4) extras.shift().dispose?.();
        extras.push(item);
        window.stageCompare.selected = extras.length - 1;
        window.stageCompare.relock();
        refreshStage();
    }

    function refreshStage() {
        window.animControl?.invalidate?.();
        extras.forEach((extra, i) => {
            if (extra.clone) extra.label = t("stage.copy", { n: i + 1 });
        });
        window.compareTools?.refresh();
        var el = document.getElementById("stage-list");
        if (!el) return;
        el.replaceChildren();
        if (!extras.length) {
            var empty = document.createElement("p");
            empty.className = "debug-hint";
            empty.textContent = t("stage.empty");
            el.appendChild(empty);
            return;
        }
        for (var i = 0; i < extras.length; i++) {
            (function (extra, index) {
                var row = document.createElement("div");
                row.className = "stage-row";
                var label = document.createElement("span");
                label.className = "debug-name";
                label.textContent = extra.label || t("stage.copy", { n: index + 1 });
                label.title = label.textContent;
                var sel = document.createElement("select");
                var names = animationNames(extra.skeleton && extra.skeleton.data);
                fillSelect(sel, names, extra.anim);
                sel.onchange = function () {
                    extra.anim = sel.value;
                    if (!extra.state) return;
                    extra.state.setAnimation(0, sel.value, loopFor(readMode()));
                    window.animControl.invalidate?.();
                };
                var btn = document.createElement("button");
                btn.type = "button";
                btn.textContent = t("stage.remove");
                btn.onclick = function () {
                    extras.splice(index, 1);
                    extra.dispose?.();
                    const stage = window.stageCompare;
                    if (index < stage.selected) stage.selected--;
                    stage.selected = Math.max(0, Math.min(stage.selected, extras.length - 1));
                    if (!extras.length) stage.clear();
                    else {
                        stage.relock();
                        refreshStage();
                    }
                };
                row.appendChild(label);
                row.appendChild(sel);
                row.appendChild(btn);
                el.appendChild(row);
            })(extras[i], i);
        }
    }

    function makeSkeleton(data) {
        const sk = new spine.Skeleton(data);
        const primary = skeleton();
        if (primary.data === data && primary.skin) sk.setSkin(primary.skin);
        sk.setToSetupPose();
        updateWorld(sk);
        const animState = new spine.AnimationState(new spine.AnimationStateData(data));
        const names = animationNames(data);
        const selected = document.getElementById("anim-select")?.value;
        const anim = names.includes(selected) ? selected : names[0] || "";
        if (anim) animState.setAnimation(0, anim, loopFor());
        return { skeleton: sk, state: animState, anim };
    }

    function onComplete(entry) {
        if (readMode() !== "pingpong" || !entry || entry.trackIndex) return;
        if (entry.next) return;
        var anim = entry.animation;
        if (!anim || !(anim.duration > 0)) return;
        var live = currentEntry();
        if (live && live !== entry) return;
        if ("reverse" in entry) {
            entry.reverse = !entry.reverse;
            entry.loop = false;
            entry.trackTime = 0;
            entry.trackLast = -1;
            entry.animationLast = -1;
            if ("nextAnimationLast" in entry) entry.nextAnimationLast = -1;
            return;
        }
        var scale = Math.abs(entry.timeScale || 1) || 1;
        if ((entry.timeScale || 1) >= 0) {
            entry.timeScale = -scale;
            entry.trackTime = anim.duration;
            entry.animationLast = anim.duration;
            entry.trackLast = anim.duration;
        }
    }

    function pingpongTick(entry) {
        var ctrl = window.animControl;
        if (!ctrl || !ctrl.isPlaying || ctrl.isScrubbing) return;
        if (mode !== "pingpong" || !entry) return;
        if ("reverse" in entry) return;
        if ((entry.timeScale || 1) < 0 && entry.trackTime <= 0.0001) {
            entry.timeScale = Math.abs(entry.timeScale || 1) || 1;
            entry.trackTime = 0;
            entry.animationLast = -1;
            entry.trackLast = 0;
            // 3.x 用负倍速倒放，回到起点才能接上倒放期间新排入的动画。
            if (entry.next) entry.next.delay = 0;
        }
    }

    var api = {
        mixSeconds: mixSeconds,
        attach: function () {
            var st = state();
            if (st && !st.__animDirector && typeof st.addListener === "function") {
                st.__animDirector = true;
                st.addListener({ complete: onComplete });
                window.eventSystem?.attach(st);
            }
            var entry = currentEntry();
            if (entry) entry.loop = loopFor(readMode());
            window.animControl.resetClock();
            window.animControl.releaseHold();
            window.animControl.showTrack(entry);
            fillQueueSelect();
            refreshStage();
            refreshTrack(entry);
        },
        playPrimary: function (name) {
            var st = state();
            if (!st || !name) return null;
            readMode();
            var entry = null;
            try { entry = st.setAnimation(0, name, loopFor()); }
            catch (e) { return null; }
            applyMix(entry);
            if (mode === "pingpong" && entry) {
                entry.loop = false;
                if ("reverse" in entry) entry.reverse = false;
                if (entry.timeScale < 0) entry.timeScale = Math.abs(entry.timeScale || 1);
            }
            window.animControl.releaseHold();
            window.animControl.showTrack(entry);
            refreshTrack(entry);
            return entry;
        },
        enqueue: function () {
            var st = state();
            var sel = document.getElementById("queue-anim");
            if (!st || !sel || !sel.value) return;
            readMode();
            var entry = null;
            try { entry = st.addAnimation(0, sel.value, loopFor(), 0); }
            catch (e) { return; }
            applyMix(entry);
            if (mode === "pingpong" && entry) entry.loop = false;
            refreshQueue();
        },
        clearQueue: function () {
            var st = state();
            var entry = currentEntry();
            if (!st || !entry) {
                refreshQueue();
                return;
            }
            try {
                if (typeof st.clearNext === "function") st.clearNext(entry);
                else entry.next = null;
            } catch (e) { entry.next = null; }
            refreshQueue();
        },
        setMode: function (next) {
            mode = next || readMode();
            var entry = currentEntry();
            if (!entry) return;
            // 循环多次后 trackTime 已超过动画长度，切换模式时保持当前姿势。
            if (entry.loop && mode !== "loop") entry.trackTime = entry.getAnimationTime();
            if (entry.reverse && mode !== "pingpong") entry.trackTime = entry.animation.duration - entry.getAnimationTime();
            for (var pending = entry; pending; pending = pending.next) pending.loop = mode === "loop";
            if (mode !== "pingpong") {
                if ("reverse" in entry) entry.reverse = false;
                if (entry.timeScale < 0) entry.timeScale = Math.abs(entry.timeScale || 1);
            } else if (entry.trackTime >= entry.animation.duration) {
                // 一次播放已经结束，不会再次收到 complete。
                onComplete(entry);
            }
        },
        setupPose: function () {
            var sk = skeleton();
            var st = state();
            if (!sk) return;
            try { if (st && st.clearTracks) st.clearTracks(); } catch (e) {}
            document.getElementById("extra-tracks-container").replaceChildren();
            window.trackCounter = 1;
            try { sk.setToSetupPose(); } catch (e2) {}
            try { if (sk.setSlotsToSetupPose) sk.setSlotsToSetupPose(); } catch (e3) {}
            updateWorld(sk);
            if (window.animControl) {
                window.animControl.pauseForStep();
                window.animControl.releaseHold();
                window.animControl.updateUI(0, 0);
            }
            refreshTrack(null);
        },
        tick: function (entry) {
            if (state()?.__markedEntry !== entry) refreshTrack(entry);
            pingpongTick(entry);
        },
        refresh: function () {
            fillQueueSelect();
            refreshQueue();
            refreshStage();
            refreshMarks();
        },
        onComplete: onComplete
    };

    window.animDirector = api;

    window.stageCompare = {
        presentation: "side",
        sync: "time",
        opacity: 0.5,
        selected: 0,
        get items() { return extras; },
        visibleExtras() {
            if (this.presentation === "side") return extras;
            if (this.presentation === "overlay" && !this.opacity) return [];
            return extras.length ? [extras[this.selected]] : [];
        },
        clear() {
            ++comparisonGeneration;
            const hadItems = extras.length > 0;
            for (const extra of extras) extra.dispose?.();
            extras = [];
            layout = null;
            this.selected = 0;
            this.presentation = "side";
            this.compositor = null;
            window.compareTools?.release();
            if (hadItems) window.stageCamera?.fit();
            refreshStage();
        },
        relock() {
            layout = null;
            if (this.presentation === "side" && extras.length) window.stageCamera?.fit();
            window.animControl?.invalidate?.();
        },
        fit(view, canvas, home) {
            if (!extras.length || this.presentation !== "side") return home;
            const bounds = ensureLayout().bounds;
            const primary = skeleton();
            const aligned = { ...bounds, x: bounds.x + primary.x, y: bounds.y + primary.y };
            return window.stageMetrics.home(aligned, aligned, view, canvas);
        },
        setPresentation(next) {
            if (next === this.presentation) return;
            const needsFit = this.presentation === "side" || next === "side";
            this.presentation = next;
            if (next === "side") window.compareTools?.release();
            if (needsFit) window.stageCamera?.fit();
            window.animControl?.invalidate?.();
        },
        afterDraw() {
            if (!this.compositor) return;
            const display = this.compositor;
            this.compositor = null;
            display.present(this.presentation, this.opacity);
        },
        addClone: function () {
            var sk = skeleton();
            if (!sk || !sk.data || !window.spine) {
                alert(t("anim.needModel"));
                return;
            }
            var made = makeSkeleton(sk.data);
            made.clone = true;
            made.atlas = window.spineInstance?.atlas;
            pushExtra(made);
        },
        addFromList: async function (index) {
            var groups = window.spineFileGroups || [];
            var group = groups[index];
            if (!group) return;
            if (!skeleton()) {
                if (window.switchSpineFile) window.switchSpineFile(index);
                return;
            }
            if (group.files === window.currentSpineFiles) {
                this.addClone();
                return;
            }
            const generation = comparisonGeneration;
            var asset;
            try {
                asset = await loadExtraAsset(group);
                if (generation !== comparisonGeneration || groups !== window.spineFileGroups) {
                    asset.dispose();
                    return;
                }
                var made = makeSkeleton(asset.data);
                made.dispose = asset.dispose;
                made.atlas = asset.atlas;
                made.label = group.displayName || group.name;
                pushExtra(made);
            } catch (e) {
                asset?.dispose();
                if (e.name === "AbortError") return;
                var msg = e && e.message ? e.message : String(e);
                if (window.log) window.log(t("stage.fail", { msg: msg }), "stage.fail", { msg: msg });
            }
        },
        draw(drawOne, dt, batcher) {
            if (!extras.length || window.viewerConfig.isExporting) return;
            const primary = skeleton();
            const ctrl = window.animControl;
            const side = this.presentation === "side";
            const offsets = side ? ensureLayout().offsets : null;
            if (!side) {
                // flush 必须早于拷贝，否则同一贴图的主、副本会被合进同一批。
                batcher.flush();
                this.compositor = window.compareTools.capture(window.spineInstance.gl);
                if (!this.compositor) return;
            }
            const active = side ? extras : [extras[this.selected]];
            for (let i = 0; i < active.length; i++) {
                const { skeleton: sk, state } = active[i];
                const independent = this.sync === "independent";
                state.update(independent && ctrl.isPlaying && !ctrl.isScrubbing ? dt : 0);
                const track = state.getCurrent(0);
                if (track) {
                    track.loop = independent || loopFor();
                    if (this.sync === "progress") {
                        track.trackTime = ctrl.duration ? ctrl.currentTime / ctrl.duration * track.animation.duration : 0;
                    } else if (!independent) track.trackTime = ctrl.currentTime;
                }
                state.apply(sk);
                sk.y = primary.y;
                sk.x = primary.x + (side ? offsets[i] : 0);
                updateWorld(sk);
                drawOne(sk);
            }
        }
    };
    function bind() {
        var modeEl = document.getElementById("play-mode");
        if (modeEl) modeEl.addEventListener("change", function () { api.setMode(modeEl.value); });
        var queueBtn = document.getElementById("btn-queue");
        if (queueBtn) queueBtn.addEventListener("click", function () { api.enqueue(); });
        var clearBtn = document.getElementById("btn-queue-clear");
        if (clearBtn) clearBtn.addEventListener("click", function () { api.clearQueue(); });
        var setupBtn = document.getElementById("btn-setup-pose");
        if (setupBtn) setupBtn.addEventListener("click", function () { api.setupPose(); });
    }

    // 归位和窗口缩放由统一的 stageCamera.fit 负责。
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
    else bind();
})();
