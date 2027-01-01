// 每个舞台只有一个待绘帧。暂停与拖动时间轴时按交互唤醒，导出仍逐帧采样。
let renderFrame = null;
let resizeObserver = null;

window.stageFrames = {
    start(draw) {
        window.stageCamera.bind();
        const config = window.viewerConfig;
        renderFrame = function render(now) {
            if (renderFrame !== render) return;
            config.animRequestId = 0;
            const ctrl = window.animControl;
            if (config.isExporting || (ctrl.isPlaying && !ctrl.isScrubbing)) {
                window.stageFrames.invalidate();
            }
            const dt = ctrl.nextDelta(now);
            if (dt === null) return;
            if (!config.isExporting) window.syncStageCanvas(window.spineInstance.gl.canvas);
            if (window.spineAnalysis?.pending && !config.isExporting) window.spineAnalysis.capture(draw, dt);
            else draw(dt);
        };
        this.invalidate();
    },

    invalidate() {
        const config = window.viewerConfig;
        if (renderFrame && !config.animRequestId) config.animRequestId = requestAnimationFrame(renderFrame);
    },

    stop() {
        const config = window.viewerConfig;
        if (config.animRequestId) cancelAnimationFrame(config.animRequestId);
        config.animRequestId = 0;
        renderFrame = null;
        resizeObserver?.disconnect();
        resizeObserver = null;
    }
};

// 用统一的世界坐标与放大倍率读写三种相机。4.0/4.1 的原生 zoom 为视锥倍率。
let homeBounds = null;
let fitBounds = null;
let autoFit = false;
function poseBounds(sk) {
    const offset = new window.spine.Vector2(), size = new window.spine.Vector2();
    sk.getBounds(offset, size, []);
    return { x: offset.x, y: offset.y, width: size.x, height: size.y };
}
window.stageCamera = {
    read() {
        const cam = window.renderer?.camera;
        if (cam) return { x: cam.position.x, y: cam.position.y, zoom: 1 / cam.zoom };
        if (window.cam42) return { ...window.cam42 };
        return { x: window.camX ?? 0, y: window.camY ?? 0, zoom: window.camZoom ?? 1 };
    },

    write(values) {
        if (!window.skeleton || window.viewerConfig.isExporting) return;
        const { x, y, zoom } = { ...this.read(), ...values };
        if (![x, y, zoom].every(Number.isFinite) || zoom <= 0) return;
        autoFit = false;
        const camera = window.renderer?.camera;
        if (camera) {
            camera.position.x = x;
            camera.position.y = y;
            camera.zoom = 1 / zoom;
            camera.update();
        } else if (window.cam42) {
            Object.assign(window.cam42, { x, y, zoom });
            document.getElementById("posX").value = x;
            document.getElementById("posY").value = y;
        } else {
            window.camX = x;
            window.camY = y;
            window.camZoom = zoom;
        }
        window.updateCameraZoom?.();
        window.stageFrames.invalidate();
    },

    worldAt(clientX, clientY) {
        const canvas = window.spineInstance.gl.canvas;
        const rect = canvas.getBoundingClientRect();
        const scale = window.stageMetrics.pointerScale(canvas.width, canvas.height, rect.width, rect.height);
        const cam = this.read();
        return {
            x: cam.x + ((clientX - rect.left) * scale.x - canvas.width / 2) / cam.zoom,
            y: cam.y - ((clientY - rect.top) * scale.y - canvas.height / 2) / cam.zoom
        };
    },

    // 只使用两侧面板之间、底部控制栏上方的区域，统一换算到画布像素。
    viewport() {
        const canvas = window.spineInstance.gl.canvas;
        const rect = canvas.getBoundingClientRect?.() || { left: 0, top: 0 };
        const scale = window.stageMetrics.pointerScale(canvas.width, canvas.height, rect.width, rect.height);
        const box = id => document.getElementById(id)?.getBoundingClientRect?.();
        const files = box("file-panel");
        const inspector = box("ui");
        const controls = box("controls");
        const tools = box("stage-tools");
        let left = files?.width ? Math.max(0, (files.right - rect.left) * scale.x) : 0;
        let right = inspector?.width ? Math.min(canvas.width, (inspector.left - rect.left) * scale.x) : canvas.width;
        if (right - left < 80) {
            left = 0;
            right = canvas.width;
        }
        const bottom = controls?.height ? (controls.top - rect.top) * scale.y : canvas.height;
        const top = tools?.height ? Math.max(0, (tools.bottom + 8 - rect.top) * scale.y) : 0;
        const height = (bottom > top + 80 ? Math.min(bottom, canvas.height) : canvas.height) - top;
        return { left, top, width: right - left, height, centerX: (left + right) / 2, centerY: top + height / 2 };
    },

    fit(currentPose = false) {
        if (!window.skeleton || window.viewerConfig.isExporting) return;
        if (currentPose) fitBounds = poseBounds(window.skeleton);
        const canvas = window.spineInstance.gl.canvas;
        window.syncStageCanvas(canvas);
        const view = this.viewport();
        let home = window.stageMetrics.home(fitBounds, window.skeleton.data, view, canvas);
        home = window.stageCompare?.fit?.(view, canvas, home) || home;
        this.write(home);
        autoFit = true;
    },

    resize() {
        if (!window.skeleton || window.viewerConfig.isExporting) return;
        if (autoFit) this.fit();
        window.stagePicker?.layout();
        window.stageFrames.invalidate();
    },

    bind() {
        const sk = window.skeleton;
        const canvas = window.spineInstance.gl.canvas;
        // 固定首次姿势，避免粒子或动作范围变化带来镜头抖动。
        homeBounds = poseBounds(sk);
        const inputX = document.getElementById("posX");
        const inputY = document.getElementById("posY");
        const adjust = (axis, value) => {
            if (window.cam42) this.write({ [axis]: value });
            else {
                sk[axis] = value;
                autoFit = false;
                window.stageFrames.invalidate();
            }
        };
        inputX.oninput = () => adjust("x", Number(inputX.value));
        inputY.oninput = () => adjust("y", Number(inputY.value));
        window.resetView = () => {
            sk.x = sk.y = 0;
            inputX.value = inputY.value = 0;
            fitBounds = homeBounds;
            this.fit();
        };
        window.resetView();

        let drag = null;
        canvas.oncontextmenu = e => e.preventDefault();
        canvas.onmousedown = e => {
            if (e.defaultPrevented) return;
            drag = { x: e.clientX, y: e.clientY, right: e.button === 2 };
        };
        window.onmouseup = () => { drag = null; };
        window.onmousemove = e => {
            if (!drag) return;
            const d = window.stageDragDelta(canvas, e, drag.x, drag.y);
            const cam = this.read();
            if (drag.right) {
                this.zoomBy(1 + d.y * (window.cam42 ? 0.005 : 0.01));
            } else {
                const dx = d.x / cam.zoom, dy = d.y / cam.zoom;
                this.write({ x: cam.x - dx, y: cam.y + dy });
                // 4.2 保留随拖动驱动物理惯性的原点位移。
                if (window.cam42) {
                    sk.x += dx;
                    sk.y -= dy;
                }
            }
            drag.x = e.clientX;
            drag.y = e.clientY;
        };
        canvas.onwheel = e => this.zoomBy(e.deltaY > 0 ? 0.9 : 1.1);
        if (window.ResizeObserver) {
            resizeObserver = new ResizeObserver(() => this.resize());
            for (const id of ["canvas-wrapper", "ui", "file-panel", "controls", "stage-tools"]) {
                resizeObserver.observe(document.getElementById(id));
            }
        }
    },

    zoomBy(factor) {
        const { zoom } = this.read();
        this.write({ zoom: Math.min(10, Math.max(Math.min(zoom, 0.1), zoom * factor)) });
    }
};
