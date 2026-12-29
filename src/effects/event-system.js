// ==========================================
// 事件系统 (Event System)
// ==========================================
window.eventSystem = {
    lastState: null,
    showToasts: true, // 控制弹幕显示
    currentColor: '#ffcc00', // 默认黄色
    
    setColor: function(color) {
        this.currentColor = color;
        document.getElementById('event-color-picker').value = color;
        
        // 更新标题颜色以示反馈
        const title = document.querySelector('label[style*="⚡"]');
        if(title) title.style.color = color;
    },
    
    detach() {
        this.lastState?.removeListener?.(this.listener);
        this.listener = null;
        this.lastState = null;
        document.getElementById('event-log')?.replaceChildren();
        document.querySelectorAll('.event-toast').forEach(el => el.remove());
    },

    attach(state) {
        if (state === this.lastState) return;
        this.detach();
        const box = document.getElementById('event-log');
        if (box) {
            const empty = document.createElement('div');
            empty.className = 'event-log-empty';
            empty.dataset.i18n = 'event.waiting';
            empty.textContent = window.t('event.waiting');
            box.appendChild(empty);
        }
        this.lastState = state;
        this.listener = {
            event: (_, event) => {
                const data = event.data || event;
                this.log(data.name, event.intValue ?? data.intValue ?? 0,
                    event.floatValue ?? data.floatValue ?? 0, event.stringValue ?? data.stringValue);
            }
        };
        state.addListener(this.listener);
    },

    log(name, i, f, s) {
        const line = document.createElement('div');
        line.style.cssText = 'border-bottom:1px solid #333; padding:4px 0; animation:flash 0.5s';
        // 事件名和参数来自导入的骨架，按原文显示。
        function field(text, color) {
            const span = document.createElement('span');
            span.textContent = text;
            span.style.color = color;
            line.appendChild(span);
            return span;
        }
        field('⚡ ' + name, this.currentColor).style.fontWeight = 'bold';
        if (i) field(' Int:' + i, '#88aaff');
        if (f) field(' Float:' + Number(f).toFixed(2), '#88aaff');
        if (s) field(' Str:"' + s + '"', '#aa88ff');
        document.getElementById('event-log')?.replaceChildren(line);

        if (this.showToasts) this.showToast(name);
        const effects = window.effectSystem;
        const bound = effects?.bindings[name];
        if (!window.skeleton || !bound?.length) return;
        // 同一事件重播时替换上次触发的特效，保留其它事件和预览实例。
        effects.activeEffects = effects.activeEffects.filter(inst => inst.sourceEvent !== name);
        for (const item of typeof bound === 'string' ? [bound] : bound) {
            const { id, zIndex = 1, maxLoop = 1 } = typeof item === 'string' ? { id: item } : item;
            effects.play(id, window.skeleton.x, window.skeleton.y, zIndex, { maxLoop, sourceEvent: name });
        }
    },
    showToast: function(text) {
        const container = document.getElementById('canvas-wrapper');
        const toast = document.createElement('div');
        toast.className = 'event-toast';
        toast.textContent = text;
        toast.style.position = 'absolute';
        
        // === 坐标计算：世界坐标转屏幕坐标 ===
        const stageRect = container.getBoundingClientRect();
        let screenX = stageRect.width / 2;
        let screenY = stageRect.height / 2;
        
        if (window.skeleton) {
            // 获取相机参数 (兼容不同版本的全局变量)
            let cx = 0, cy = 0, zoom = 1.0;
            
            if (window.cam42) { // 4.2 logic
                cx = window.cam42.x;
                cy = window.cam42.y;
                zoom = window.cam42.zoom;
            } else if (typeof window.camX !== 'undefined') { // 3.6 - 3.8 logic
                cx = window.camX;
                cy = window.camY;
                zoom = window.camZoom;
            } else if (window.renderer && window.renderer.camera) { // 4.0 / 4.1，zoom 是视锥倍率
                cx = window.renderer.camera.position.x;
                cy = window.renderer.camera.position.y;
                zoom = window.stageMetrics.overlayZoom(window.renderer.camera.zoom, "ortho");
            }
            
            // 获取骨骼位置 (世界坐标)
            // 默认偏移：假设事件发生在角色头顶 (Spine 原点通常在脚底)
            // 如果有 height 数据则使用，否则默认向上偏移 150 像素
            const skelHeight = (window.skeleton.data && window.skeleton.data.height) ? window.skeleton.data.height : 150;
            const worldX = window.skeleton.x;
            const worldY = window.skeleton.y + skelHeight;

            const glCanvas = document.getElementById("canvas");
            const backingW = glCanvas && glCanvas.width > 0 ? glCanvas.width : (stageRect.width || window.innerWidth);
            const backingH = glCanvas && glCanvas.height > 0 ? glCanvas.height : (stageRect.height || window.innerHeight);
            const p = window.stageMetrics.project(worldX, worldY, cx, cy, zoom, backingW, backingH);
            const sx = stageRect.width > 0 ? stageRect.width / backingW : 1;
            const sy = stageRect.height > 0 ? stageRect.height / backingH : 1;
            screenX = p.x * sx;
            screenY = p.y * sy;
        }
        // =======================================

        toast.style.left = screenX + 'px';
        toast.style.top = screenY + 'px';
        toast.style.transform = 'translate(-50%, -50%)'; // 居中锚点
        
        toast.style.color = this.currentColor;
        toast.style.fontSize = '24px';
        toast.style.fontWeight = 'bold';
        toast.style.textShadow = '0 2px 4px rgba(0,0,0,0.8)';
        toast.style.pointerEvents = 'none';
        toast.style.zIndex = '100';
        toast.style.animation = 'floatUp 1s ease-out forwards';
        
        container.appendChild(toast);
        
        setTimeout(() => {
            if(toast.parentElement) toast.parentElement.removeChild(toast);
        }, 1000);
    }
};
