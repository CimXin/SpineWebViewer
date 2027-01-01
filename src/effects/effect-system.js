// 精灵图只保留一份解码后的图片。预览、缩略图与舞台都直接读取源矩形。
function drawEffectFrame(ctx, effect, index, thumbnail = false) {
    const image = effect.sheet || effect.frames[index];
    const w = effect.width ?? image.width;
    const h = effect.height ?? image.height;
    const sx = effect.sheet ? index % effect.cols * w : 0;
    const sy = effect.sheet ? Math.floor(index / effect.cols) * h : 0;
    if (thumbnail) {
        const { width, height } = ctx.canvas;
        const scale = Math.min(width / w, height / h);
        const dw = w * scale, dh = h * scale;
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(image, sx, sy, w, h, (width - dw) / 2, (height - dh) / 2, dw, dh);
    } else {
        ctx.drawImage(image, sx, sy, w, h, -w / 2, -h + 20, w, h);
    }
}

// 每个动画只收集一次事件，切换文件后允许动画数据自动回收。
const eventFrames = new WeakMap();
function animationEvents(animation) {
    if (!eventFrames.has(animation)) {
        const events = [];
        for (const timeline of animation.timelines) {
            if (timeline.events) events.push(...timeline.events);
        }
        eventFrames.set(animation, events);
    }
    return eventFrames.get(animation);
}

window.effectSystem = {
    effects: Object.create(null), // { 'boom': { frames: [], fps: 30 } }
    bindings: Object.create(null), // { 'footstep': 'boom' }
    activeEffects: [],
    currentEvents: [], // 当前骨架的所有事件名
    
    switchTab: function(tab) {
        document.getElementById('page-eff-res').style.display = tab === 'res' ? 'flex' : 'none';
        document.getElementById('page-eff-bind').style.display = tab === 'bind' ? 'flex' : 'none';
        
        document.getElementById('tab-eff-res').style.background = tab === 'res' ? '#f6f6f4' : '#e6e6e2';
        document.getElementById('tab-eff-res').style.color = tab === 'res' ? '#111' : '#6b6b6b';

        document.getElementById('tab-eff-bind').style.background = tab === 'bind' ? '#f6f6f4' : '#e6e6e2';
        document.getElementById('tab-eff-bind').style.color = tab === 'bind' ? '#111' : '#6b6b6b';
        
        if(tab === 'bind') this.refreshBindList();
    },

    registerEffect(name, source) {
        let id = name;
        for (let n = 1; this.effects[id]; n++) id = name + "_" + n;
        this.effects[id] = {
            name: id, fps: 30, scaleX: 1, scaleY: 1, rotation: 0, offsetX: 0, offsetY: 0,
            ...source
        };
    },

    async loadEffectFromFiles(files) {
        if (!files?.length) return;
        const groups = new Map();
        for (const file of files) {
            if (!/\.(png|jpe?g|webp)$/i.test(file.name)) continue;
            const path = file.webkitRelativePath || file.name;
            const folder = path.substring(0, path.lastIndexOf('/'));
            if (!groups.has(folder)) groups.set(folder, []);
            groups.get(folder).push(file);
        }
        if (!groups.size) return alert(window.t("fx.noneFound"));

        const loading = document.createElement('div');
        loading.style.cssText = "position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:#111;color:#f6f6f4;padding:16px 18px;z-index:999;";
        loading.textContent = window.t("fx.loadingN", { n: groups.size });
        document.body.appendChild(loading);
        try {
            const compare = new Intl.Collator(undefined, { numeric: true });
            const results = await Promise.all([...groups].map(async ([folder, files]) => {
                files.sort((a, b) => compare.compare(a.name, b.name));
                const frames = [];
                for (const file of files) frames.push(await window.loadImageElement(file));
                return { name: folder.split('/').pop() || "Imported_Effect", frames };
            }));
            for (const { name, frames } of results) this.registerEffect(name, { frames, frameCount: frames.length });
            this.updateResList();
            alert(window.t("fx.importedN", { n: results.length }));
        } catch (error) {
            alert(window.t("fx.loadFail", { msg: error.message }));
        } finally {
            loading.remove();
        }
    },

    pendingSheet: null,

    async openSheetConfig(file) {
        if (!file) return;
        document.getElementById('sprite-sheet-upload').value = "";
        try {
            const sheet = await window.loadImageElement(file);
            const name = file.name.replace(/\.[^.]+$/, "");
            this.pendingSheet = { name, sheet };
            const ctx = document.getElementById('sheet-preview').getContext('2d');
            drawEffectFrame(ctx, { frames: [sheet] }, 0, true);
            document.getElementById('sheet-rows').value = 1;
            document.getElementById('sheet-cols').value = 1;
            document.getElementById('sheet-total').value = "";
            document.getElementById('sheet-modal').style.display = 'flex';
        } catch (error) {
            alert(window.t("fx.loadFail", { msg: error.message }));
        }
    },

    closeSheet() {
        this.pendingSheet = null;
        document.getElementById('sheet-modal').style.display = 'none';
    },

    confirmSlice() {
        if (!this.pendingSheet) return;
        const { sheet, name } = this.pendingSheet;
        const rows = Number(document.getElementById('sheet-rows').value);
        const cols = Number(document.getElementById('sheet-cols').value);
        const total = document.getElementById('sheet-total').value.trim();
        const frameCount = total ? Number(total) : rows * cols;
        if (![rows, cols, frameCount].every(n => Number.isInteger(n) && n > 0)
            || rows > sheet.height || cols > sheet.width || frameCount > rows * cols) {
            return alert(window.t("sheet.invalid"));
        }
        this.registerEffect(name, {
            sheet, cols, frameCount,
            width: Math.floor(sheet.width / cols),
            height: Math.floor(sheet.height / rows)
        });
        this.updateResList();
        this.closeSheet();
    },
    updateResList: function() {
        const list = document.getElementById('effect-res-list');
        list.innerHTML = "";
        const names = Object.keys(this.effects);
        
        if(names.length === 0) {
            list.innerHTML = '<div data-i18n="fx.empty" style="padding:20px; text-align:center; color:#555;">' + window.t("fx.empty") + '</div>';
            return;
        }
        
        names.forEach(name => {
            const eff = this.effects[name];
            
            // 主容器
            const container = document.createElement('div');
            container.style.cssText = "border-bottom:1px solid #111; margin-bottom:0; background:#fff; border-radius:0; overflow:hidden;";
            
            // 1. 顶部行 (缩略图 + 名字 + 按钮)
            const row = document.createElement('div');
            row.style.cssText = "padding:8px; display:flex; align-items:center; justify-content:space-between; cursor:pointer;";
            row.onmouseover = () => row.style.background = "#ABBABA";
            row.onmouseout = () => row.style.background = "transparent";
            
            // 缩略图
            const thumb = document.createElement('canvas');
            thumb.width = thumb.height = 32;
            drawEffectFrame(thumb.getContext('2d'), eff, 0, true);
            thumb.style.cssText = "width:32px; height:32px; object-fit:contain; background:#f6f6f4; margin-right:10px; border-radius:0; border:1px solid #111;";
            
            const info = document.createElement('span');
            info.innerText = window.t("fx.frames", { name: name, n: eff.frameCount });
            info.style.cssText = "color:#111; font-size:13px; flex:1;";
            
            // 按钮组
            const right = document.createElement('div');
            right.style.display = 'flex';
            right.style.gap = '5px';
            
            const btnSettings = document.createElement('button');
            btnSettings.innerText = "⚙️";
            btnSettings.title = window.t("fx.settings");
            btnSettings.setAttribute("data-i18n-title", "fx.settings");
            btnSettings.style.cssText = "font-size:12px; padding:4px 6px; background:#fff; color:#111; border:1px solid #111; border-radius:0; cursor:pointer;";
            
            const btnPlay = document.createElement('button');
            
            // 检查是否正在预览
            const isPreviewing = eff.previewInstanceId;
            
            btnPlay.innerText = isPreviewing ? "⏹" : "▶";
            btnPlay.title = window.t(isPreviewing ? "fx.stop" : "fx.preview");
            btnPlay.setAttribute("data-i18n-title", isPreviewing ? "fx.stop" : "fx.preview");
            const bg = isPreviewing ? "#111" : "#fff";
            const fg = isPreviewing ? "#fff" : "#111";
            btnPlay.style.cssText = `font-size:12px; padding:4px 8px; background:${bg}; color:${fg}; border:1px solid #111; border-radius:0; cursor:pointer; min-width:25px;`;
            
                btnPlay.onclick = (e) => { 
                    e.stopPropagation(); 
                    if(eff.previewInstanceId) {
                        this.stop(eff.previewInstanceId);
                        eff.previewInstanceId = null;
                        btnPlay.innerText = "▶";
                        btnPlay.title = window.t("fx.preview");
                        btnPlay.setAttribute("data-i18n-title", "fx.preview");
                        btnPlay.style.background = "#fff";
                        btnPlay.style.color = "#111";
                    } else {
                        // Start Loop Preview (maxLoop: -1 for infinite)
                        eff.previewInstanceId = this.play(name, 0, 0, 1, { maxLoop: -1, isPreview: true });
                        btnPlay.innerText = "⏹";
                        btnPlay.title = window.t("fx.stop");
                        btnPlay.setAttribute("data-i18n-title", "fx.stop");
                        btnPlay.style.background = "#111";
                        btnPlay.style.color = "#fff";
                    }
                };

            const btnDel = document.createElement('button');
            btnDel.innerText = "🗑";
            btnDel.title = window.t("fx.delete");
            btnDel.setAttribute("data-i18n-title", "fx.delete");
            btnDel.style.cssText = "font-size:12px; padding:4px 6px; background:#fff; color:#111; border:1px solid #111; border-radius:0; cursor:pointer;";
            btnDel.onclick = (e) => {
                e.stopPropagation();
                if(confirm(window.t("fx.confirmDelete", { name: name }))) {
                    delete this.effects[name];
                    this.updateResList();
                    this.refreshBindList();
                }
            };
            
            right.appendChild(btnSettings);
            right.appendChild(btnPlay);
            right.appendChild(btnDel);
            
            const left = document.createElement('div');
            left.style.display = 'flex';
            left.style.alignItems = 'center';
            left.appendChild(thumb);
            left.appendChild(info);
            
            row.appendChild(left);
            row.appendChild(right);
            
            // 2. 设置面板 (折叠)
            const settingsPanel = document.createElement('div');
            settingsPanel.style.cssText = "display:none; padding:10px; background:#f6f6f4; border-top:1px solid #111; font-size:12px; color:#111;";
            
            // Helper for inputs with slider
            const createInputRow = (label, key, type='number', step=1, min=null, max=null) => {
                const r = document.createElement('div');
                r.style.cssText = "display:flex; flex-direction:column; margin-bottom:8px;";
                
                const top = document.createElement('div');
                top.style.cssText = "display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;";
                
                const l = document.createElement('label');
                l.innerText = label;
                l.style.color = "#6b6b6b";
                l.style.fontSize = "12px";
                
                // 改为 text 类型以移除默认上下箭头
                const inp = document.createElement('input');
                inp.type = "text"; 
                const initVal = eff[key] !== undefined ? eff[key] : (key.startsWith('scale')?1:0);
                inp.value = initVal;
                // 移除 step/min/max 属性在 text 类型上无用，逻辑由 JS 控制
                // 输入框样式
                inp.style.cssText = "width:50px; background:#fff; border:1px solid #111; color:#111; padding:2px; border-radius:0; text-align:right; font-size:12px;";
                
                // 滑块
                const slider = document.createElement('input');
                slider.type = 'range';
                slider.style.cssText = "width:100%; height:4px; margin-top:4px; accent-color:#00e5ff;";
                slider.min = (min !== null) ? min : (key.startsWith('scale')?-5.0:-360);
                slider.max = (max !== null) ? max : (key.startsWith('scale')?5.0:360);
                slider.step = step || 1;
                slider.value = initVal;

                // 联动逻辑
                
                // 1. 输入框变更 (支持手动输入)
                inp.onchange = () => {
                    let val = parseFloat(inp.value);
                    if(isNaN(val)) val = initVal;
                    
                    // 简单范围限制 (可选)
                    if(min !== null && val < min) val = min;
                    if(max !== null && val > max) val = max;
                    
                    inp.value = val; // 格式化回填
                    eff[key] = val;
                    slider.value = val;
                    window.animControl?.invalidate?.();
                };
                
                // 防止点击输入框触发折叠等冒泡
                inp.onclick = (e) => e.stopPropagation(); 
                
                // 2. 滑块变更
                slider.oninput = () => {
                    const val = parseFloat(slider.value);
                    eff[key] = val;
                    inp.value = val;
                    window.animControl?.invalidate?.();
                };
                // 防止点击滑块触发折叠
                slider.onclick = (e) => e.stopPropagation();
                
                top.appendChild(l);
                top.appendChild(inp);
                
                r.appendChild(top);
                r.appendChild(slider);
                return r;
            };

            settingsPanel.appendChild(createInputRow(window.t("fx.scaleX"), "scaleX", "number", 0.1, -5.0, 5.0));
            settingsPanel.appendChild(createInputRow(window.t("fx.scaleY"), "scaleY", "number", 0.1, -5.0, 5.0));
            settingsPanel.appendChild(createInputRow(window.t("fx.rotation"), "rotation", "number", 1, -360, 360));
            settingsPanel.appendChild(createInputRow(window.t("fx.offX"), "offsetX", "number", 1, -500, 500));
            settingsPanel.appendChild(createInputRow(window.t("fx.offY"), "offsetY", "number", 1, -500, 500));
            settingsPanel.appendChild(createInputRow(window.t("fx.fps"), "fps", "number", 1, 1, 60));

            // Toggle logic
            let isOpen = false;
            btnSettings.onclick = (e) => {
                e.stopPropagation();
                isOpen = !isOpen;
                settingsPanel.style.display = isOpen ? 'block' : 'none';
                btnSettings.style.background = isOpen ? '#666' : '#444';
            };

            container.appendChild(row);
            container.appendChild(settingsPanel);
            list.appendChild(container);
        });
    },
    
    // 3. 扫描骨架事件 (增强版)
    scanEvents: function() {
        this.currentEvents = [];
        if(!window.skeleton || !window.skeleton.data) {
            console.log("No skeleton data found.");
            this.refreshBindList();
            return;
        }
        
        const eventSet = new Set();

        // 策略 A: 从 data.events 定义中读取 (标准方式)
        if(window.skeleton.data.events && Array.isArray(window.skeleton.data.events)) {
            window.skeleton.data.events.forEach(e => {
                if(e && e.name) eventSet.add(e.name);
            });
        }

        // 策略 B: 遍历所有动画的 Timeline (深度扫描，防漏)
        if(window.skeleton.data.animations && Array.isArray(window.skeleton.data.animations)) {
            window.skeleton.data.animations.forEach(anim => {
                if(anim.timelines) {
                    anim.timelines.forEach(timeline => {
                        // 检查 EventTimeline
                        if(timeline.events) { // 3.8+ / 4.x
                            timeline.events.forEach(e => {
                                if(e.data && e.data.name) eventSet.add(e.data.name);
                            });
                        } 
                        // 兼容旧版可能的结构 (如果 timeline 直接包含 event info)
                    });
                }
            });
        }

        this.currentEvents = Array.from(eventSet).sort();
        console.log("Scanned events:", this.currentEvents);
        this.refreshBindList();
    },
    
    // 4. 刷新绑定列表 UI (多重绑定版)
    refreshBindList: function() {
        window.animControl?.invalidate?.();
        const list = document.getElementById('effect-bind-list');
        list.innerHTML = "";

        // 添加刷新按钮行
        const headerRow = document.createElement('div');
        headerRow.style.cssText = "padding:10px; text-align:center; border-bottom:1px solid #111; margin-bottom:5px;";
        const btnRefresh = document.createElement('button');
        
        // 动态设置文本
        const hasEvents = this.currentEvents.length > 0;
        const scanKey = hasEvents ? "fx.rescan" : "fx.scan";
        btnRefresh.innerText = window.t(scanKey);
        btnRefresh.setAttribute("data-i18n", scanKey);
        
        btnRefresh.style.cssText = "font-size:13px; padding:8px 20px; background:#111; color:#f6f6f4; border:1px solid #111; cursor:pointer; border-radius:0; font-weight:600;";
        btnRefresh.onmouseover = () => btnRefresh.style.background = "#000";
        btnRefresh.onmouseout = () => btnRefresh.style.background = "#111";
        
        btnRefresh.onclick = () => {
            this.scanEvents();
            // 扫描后不弹窗，体验更好，或者仅在无事件时提示
            if(this.currentEvents.length === 0) {
                alert(window.t("fx.noEventsAlert"));
            }
        };
        headerRow.appendChild(btnRefresh);
        list.appendChild(headerRow);
        
        if(this.currentEvents.length === 0) {
            const emptyMsg = document.createElement('div');
            emptyMsg.innerHTML = '<div data-i18n-html="fx.noEventsDetail" style="padding:20px; text-align:center; color:#555;">' + window.t("fx.noEventsDetail") + '</div>';
            list.appendChild(emptyMsg);
            return;
        }
        
        const effectNames = Object.keys(this.effects);
        
        this.currentEvents.forEach(evtName => {
            const row = document.createElement('div');
            row.style.cssText = "padding:10px; border-bottom:1px solid #333; display:flex; align-items:flex-start; justify-content:space-between; flex-wrap:nowrap; gap:10px;";
            
            // 左侧：事件名
            const lbl = document.createElement('div');
            lbl.textContent = '⚡ ' + evtName;
            lbl.style.cssText = "color:#eee; font-size:14px; font-weight:bold; min-width:80px; margin-top:5px;";
            
            // 中间：层级堆栈容器 (垂直布局)
            const stackContainer = document.createElement('div');
            stackContainer.style.cssText = "flex:1; display:flex; flex-direction:column; gap:5px; align-items:stretch;";

            // 获取数据
            let boundEffects = this.bindings[evtName];
            if (typeof boundEffects === 'string') boundEffects = [{id: boundEffects, zIndex: 1}];
            if (!Array.isArray(boundEffects)) boundEffects = [];
            // 数据清洗
            boundEffects = boundEffects.map(b => {
                if (typeof b === 'string') return {id: b, zIndex: 1, maxLoop: 1};
                // 确保是对象且不修改原对象引用
                let newItem = { ...b };
                if (newItem.zIndex === undefined) newItem.zIndex = 1;
                
                // 确保 maxLoop 是数字
                if (newItem.maxLoop === undefined) newItem.maxLoop = 1; 
                else newItem.maxLoop = parseInt(newItem.maxLoop);
                
                return newItem;
            });
            
            // 立即同步清洗后的数据回 bindings，确保播放逻辑读取到正确数据
            this.bindings[evtName] = boundEffects;

            // 分离 Front 和 Back，并排序
            // Front: zIndex >= 0 (实际上通常 > 0)，按数值从大到小排序 (5, 4, 3...) -> 视觉上在上面
            // Back: zIndex < 0，按数值从大到小排序 (-1, -2, -3...) -> 视觉上在 Body 下面
            let frontEffs = boundEffects.filter(e => e.zIndex >= 0).sort((a,b) => b.zIndex - a.zIndex);
            let backEffs = boundEffects.filter(e => e.zIndex < 0).sort((a,b) => b.zIndex - a.zIndex);

            // 渲染函数：生成单个特效行
            const renderEffectItem = (effObj, realIndex) => {
                const item = document.createElement('div');
                const isBack = effObj.zIndex < 0;
                const bgColor = isBack ? '#4466aa' : '#448844'; 
                item.style.cssText = `background:${bgColor}; color:#fff; padding:5px 8px; border-radius:4px; font-size:13px; display:flex; align-items:center; border:1px solid rgba(255,255,255,0.2); gap:8px; justify-content:space-between; box-shadow: 0 2px 4px rgba(0,0,0,0.3);`;

                // 左侧：Z-Index 控制器
                const zControl = document.createElement('div');
                zControl.style.cssText = "display:flex; align-items:center; background:rgba(0,0,0,0.3); border-radius:3px; overflow:hidden;";
                zControl.title = window.t("fx.zTitle");
                zControl.setAttribute("data-i18n-title", "fx.zTitle");
                
                // 标签 Z
                const zLabel = document.createElement('div');
                zLabel.innerText = window.t("fx.layer");
                zLabel.setAttribute("data-i18n", "fx.layer");
                zLabel.style.cssText = "padding:0 4px; font-size:10px; color:#aaa; border-right:1px solid #444; background:rgba(0,0,0,0.2); height:24px; line-height:24px;";
                zControl.appendChild(zLabel);

                const btnMinus = document.createElement('div');
                btnMinus.innerText = "-";
                btnMinus.style.cssText = "width:24px; height:24px; display:flex; align-items:center; justify-content:center; cursor:pointer; background:rgba(0,0,0,0.2); font-weight:bold; font-size:14px; user-select:none;";
                btnMinus.onmouseover = () => btnMinus.style.background = "rgba(0,0,0,0.5)";
                btnMinus.onmouseout = () => btnMinus.style.background = "rgba(0,0,0,0.2)";
                btnMinus.onclick = (e) => {
                    e.stopPropagation();
                    // 修改原始数组中的数据
                    boundEffects[realIndex].zIndex -= 1;
                    this.bindings[evtName] = boundEffects;
                    this.refreshBindList(); // 必须重刷以更新排序
                };

                const zValDisplay = document.createElement('div');
                zValDisplay.innerText = effObj.zIndex;
                zValDisplay.style.cssText = "width:30px; height:24px; display:flex; align-items:center; justify-content:center; font-family:monospace; font-size:13px; font-weight:bold;";

                const btnPlus = document.createElement('div');
                btnPlus.innerText = "+";
                btnPlus.style.cssText = "width:24px; height:24px; display:flex; align-items:center; justify-content:center; cursor:pointer; background:rgba(0,0,0,0.2); font-weight:bold; font-size:14px; user-select:none;";
                btnPlus.onmouseover = () => btnPlus.style.background = "rgba(0,0,0,0.5)";
                btnPlus.onmouseout = () => btnPlus.style.background = "rgba(0,0,0,0.2)";
                btnPlus.onclick = (e) => {
                    e.stopPropagation();
                    boundEffects[realIndex].zIndex += 1;
                    this.bindings[evtName] = boundEffects;
                    this.refreshBindList();
                };

                zControl.appendChild(btnMinus);
                zControl.appendChild(zValDisplay);
                zControl.appendChild(btnPlus);
                
                // ===============================================
                // 新增：播放设置 (次数输入框 + 循环按钮)
                // ===============================================
                const playSettings = document.createElement('div');
                playSettings.style.cssText = "display:flex; align-items:center; gap:2px; margin-right:5px;";
                
                // 次数控制器容器 (仿照 zControl)
                const pControl = document.createElement('div');
                pControl.style.cssText = "display:flex; align-items:center; background:rgba(0,0,0,0.3); border-radius:3px; overflow:hidden;";
                pControl.title = window.t("fx.playCount");
                pControl.setAttribute("data-i18n-title", "fx.playCount");

                // 标签 次
                const pLabel = document.createElement('div');
                pLabel.innerText = window.t("fx.times");
                pLabel.setAttribute("data-i18n", "fx.times");
                pLabel.style.cssText = "padding:0 4px; font-size:10px; color:#aaa; border-right:1px solid #444; background:rgba(0,0,0,0.2); height:24px; line-height:24px; display:flex; align-items:center;";
                pControl.appendChild(pLabel);

                // 1. 减号按钮
                const pBtnMinus = document.createElement('div');
                pBtnMinus.innerText = "-";
                pBtnMinus.style.cssText = "width:20px; height:20px; display:flex; align-items:center; justify-content:center; cursor:pointer; background:rgba(0,0,0,0.2); font-weight:bold; font-size:12px; user-select:none; color:#aaa;";
                pBtnMinus.onmouseover = () => pBtnMinus.style.background = "rgba(0,0,0,0.5)";
                pBtnMinus.onmouseout = () => pBtnMinus.style.background = "rgba(0,0,0,0.2)";
                
                // 2. 次数显示/输入框 (添加 title 区分)
                const pValInput = document.createElement('input');
                pValInput.type = "text"; 
                pValInput.value = effObj.maxLoop === -1 ? 1 : effObj.maxLoop;
                pValInput.title = window.t("fx.playCount");
                pValInput.setAttribute("data-i18n-title", "fx.playCount"); 
                pValInput.style.cssText = "width:30px; height:20px; background:#fff; border:1px solid #111; color:#111; font-family:monospace; font-size:12px; font-weight:bold; text-align:center; padding:0; outline:none;";
                
                if(effObj.maxLoop === -1) pValInput.style.opacity = "0.5";

                // 3. 加号按钮
                const pBtnPlus = document.createElement('div');
                pBtnPlus.innerText = "+";
                pBtnPlus.style.cssText = "width:20px; height:20px; display:flex; align-items:center; justify-content:center; cursor:pointer; background:rgba(0,0,0,0.2); font-weight:bold; font-size:12px; user-select:none; color:#aaa;";
                pBtnPlus.onmouseover = () => pBtnPlus.style.background = "rgba(0,0,0,0.5)";
                pBtnPlus.onmouseout = () => pBtnPlus.style.background = "rgba(0,0,0,0.2)";

                // 4. 循环开关按钮 (在容器外)
                const btnLoop = document.createElement('button');
                btnLoop.innerText = "∞";
                btnLoop.title = window.t("fx.loop");
                btnLoop.setAttribute("data-i18n-title", "fx.loop");
                const isLoop = effObj.maxLoop === -1;
                btnLoop.style.cssText = `width:20px; height:20px; border:none; border-radius:3px; font-size:14px; line-height:1; cursor:pointer; padding:0; background:${isLoop ? '#00e5ff' : '#333'}; color:${isLoop ? '#000' : '#777'}; transition:all 0.2s; margin-left:2px;`;
                
                // --- 逻辑函数 ---
                const updateVal = (newVal) => {
                        // 退出无限模式
                    if(effObj.maxLoop === -1) {
                            btnLoop.style.background = "#333";
                            btnLoop.style.color = "#777";
                            pValInput.style.opacity = "1.0";
                    }
                    
                    boundEffects[realIndex].maxLoop = newVal;
                    effObj.maxLoop = newVal;
                    pValInput.value = newVal;
                    
                    this.bindings[evtName] = boundEffects;
                    
                    // 清理残留
                    window.animControl?.invalidate?.();
                };

                pBtnMinus.onclick = (e) => {
                    e.stopPropagation();
                    let v = parseInt(pValInput.value) || 1;
                    if(v > 1) updateVal(v - 1);
                    else updateVal(1); // 保持至少为1
                };

                pBtnPlus.onclick = (e) => {
                    e.stopPropagation();
                    let v = parseInt(pValInput.value) || 1;
                    updateVal(v + 1);
                };

                // 手动输入逻辑
                pValInput.onclick = (e) => e.stopPropagation();
                pValInput.onchange = (e) => {
                    let v = parseInt(pValInput.value) || 1;
                    if(v < 1) v = 1;
                    updateVal(v);
                };
                
                // 循环切换逻辑
                btnLoop.onclick = (e) => {
                    e.stopPropagation();
                    const currentLoop = parseInt(effObj.maxLoop);
                    
                    if(currentLoop === -1) {
                        // 关：恢复当前输入框的值
                        let v = parseInt(pValInput.value) || 1;
                        updateVal(v);
                    } else {
                        // 开：设为 -1
                        boundEffects[realIndex].maxLoop = -1;
                        effObj.maxLoop = -1;
                        
                        btnLoop.style.background = "#00e5ff";
                        btnLoop.style.color = "#000";
                        pValInput.style.opacity = "0.5";
                        
                        this.bindings[evtName] = boundEffects;
                        
                        // 清理
                        window.animControl?.invalidate?.();
                    }
                };

                pControl.appendChild(pBtnMinus);
                pControl.appendChild(pValInput);
                pControl.appendChild(pBtnPlus);
                
                playSettings.appendChild(pControl);
                playSettings.appendChild(btnLoop);
                // ===============================================

                // 中间：特效名称
                const nameSpan = document.createElement('span');
                nameSpan.innerText = effObj.id;
                nameSpan.style.cssText = "font-weight:bold; flex:1; margin-left:8px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;";

                // 右侧：移除按钮
                const closeBtn = document.createElement('div');
                closeBtn.innerText = "×";
                closeBtn.style.cssText = "width:20px; height:20px; display:flex; align-items:center; justify-content:center; color:#ffdddd; font-weight:bold; cursor:pointer; font-size:16px; border-radius:50%; background:rgba(0,0,0,0.2);";
                closeBtn.onmouseover = () => closeBtn.style.background = "rgba(255,0,0,0.4)";
                closeBtn.onmouseout = () => closeBtn.style.background = "rgba(0,0,0,0.2)";
                closeBtn.onclick = (e) => {
                    e.stopPropagation();
                    // 直接使用 realIndex 更新
                    boundEffects.splice(realIndex, 1);
                    this.bindings[evtName] = boundEffects;
                    this.refreshBindList();
                };

                item.appendChild(zControl);
                item.appendChild(playSettings); // Insert Settings
                item.appendChild(nameSpan);
                item.appendChild(closeBtn);
                return item;
            };

            // 1. 渲染前景层 (从上到下)
            frontEffs.forEach(eff => {
                // 需要找到它在原始数组中的真实索引，以便修改
                const realIdx = boundEffects.indexOf(eff);
                stackContainer.appendChild(renderEffectItem(eff, realIdx));
            });

            // 2. 渲染中间“本体”层
            const bodyLayer = document.createElement('div');
            bodyLayer.textContent = window.t("fx.body");
            bodyLayer.setAttribute("data-i18n", "fx.body");
            bodyLayer.style.cssText = "background:#333; color:#777; padding:5px 8px; border-radius:4px; font-size:12px; text-align:center; border:1px dashed #555; margin: 2px 0; user-select:none;";
            stackContainer.appendChild(bodyLayer);

            // 3. 渲染背景层 (从上到下)
            backEffs.forEach(eff => {
                const realIdx = boundEffects.indexOf(eff);
                stackContainer.appendChild(renderEffectItem(eff, realIdx));
            });

            // 右侧：添加按钮
            const addSelect = document.createElement('select');
            addSelect.style.cssText = "width:36px; height:36px; background:#222; border:1px solid #555; color:#eee; padding:0 5px; font-size:18px; cursor:pointer; border-radius:4px; text-align:center; margin-top:5px;";
            addSelect.title = window.t("fx.addBind");
            addSelect.setAttribute("data-i18n-title", "fx.addBind");
            
            const optDef = document.createElement('option');
            optDef.text = "+";
            optDef.value = "";
            addSelect.appendChild(optDef);
            
            effectNames.forEach(eff => {
                const opt = document.createElement('option');
                opt.value = eff;
                opt.text = eff;
                addSelect.appendChild(opt);
            });

            addSelect.onchange = () => {
                const newEffId = addSelect.value;
                if(newEffId) {
                    boundEffects.push({id: newEffId, zIndex: 1}); // 默认加到最前面
                    this.bindings[evtName] = boundEffects;
                    this.refreshBindList();
                }
                addSelect.value = ""; 
            };
            
            row.appendChild(lbl);
            row.appendChild(stackContainer);
            row.appendChild(addSelect);
            list.appendChild(row);
        });
    },

    // 主动作和叠加轨分别取最近一次同名事件，不依赖浏览器是否逐帧播放到该位置。
    // 已播完的特效在回拖时可以重新出现；切换动作后旧轨道也不会留下残影。
    sampleBindings(skeleton, state, time) {
        const ages = new Map();
        for (const track of state.tracks) {
            if (!track?.animation || track.delay > 0) continue;
            const duration = track.animation.duration;
            const position = track.trackIndex === 0 ? time
                : track.reverse ? duration - track.getAnimationTime() : track.getAnimationTime();
            for (const event of animationEvents(track.animation)) {
                const name = event.data.name;
                if (!this.bindings[name]?.length) continue;
                let age = position - event.time;
                // 循环时末尾的特效可延续到下一轮，但首次定位到事件之前不能提前播放。
                if (age < -1e-6 && track.loop && track.trackTime >= duration) age += duration;
                if (age >= -1e-6 && age < (ages.get(name) ?? Infinity)) ages.set(name, Math.max(0, age));
            }
        }
        const instances = [];
        for (const [name, age] of ages) {
            const bound = this.bindings[name];
            for (const item of typeof bound === 'string' ? [bound] : bound) {
                const { id, zIndex = 1, maxLoop = 1 } = typeof item === 'string' ? { id: item } : item;
                const effect = this.effects[id];
                if (!effect) continue;
                const frame = Math.floor(age * effect.fps + 1e-5);
                const currentLoop = Math.floor(frame / effect.frameCount);
                if (maxLoop !== -1 && currentLoop >= maxLoop) continue;
                instances.push({
                    sourceEvent: name, effectId: id, zIndex, maxLoop, currentLoop,
                    frameIndex: frame % effect.frameCount, x: skeleton.x, y: skeleton.y,
                });
            }
        }
        return instances.sort((a, b) => a.zIndex - b.zIndex);
    },

    syncFrame(skeleton) {
        if (!this.currentEvents.length && !this.activeEffects.length) return;
        const bound = this.sampleBindings(skeleton, window.animationState, window.animControl.currentTime);
        if (!bound.length && !this.activeEffects.length) return;
        const previews = this.activeEffects.filter(item => !item.sourceEvent);
        this.activeEffects = previews.concat(bound);
        // 手动预览有自己的绘制循环。仅有绑定特效时跟随主舞台，暂停后不再提交帧。
        if (!this.frameId) this.draw();
    },

    play(effectId, worldX, worldY, zIndex = 1, options = {}) {
        if (!this.effects[effectId]) return null;
        const id = options.instanceId || Math.random().toString(36).slice(2, 11);
        this.activeEffects.push({
            id, effectId, x: worldX, y: worldY, zIndex,
            isPreview: !!options.isPreview, maxLoop: options.maxLoop ?? 1,
            frameIndex: 0, currentLoop: 0, startedAt: performance.now(),
        });
        if (!this.frameId) this.frameId = requestAnimationFrame(() => this.loop());
        return id;
    },

    stop(instanceId) {
        this.activeEffects = this.activeEffects.filter(e => e.id !== instanceId);
    },

    stopAll() {
        const dirty = this.frameId || this.activeEffects.length;
        if (this.frameId) cancelAnimationFrame(this.frameId);
        this.frameId = null;
        this.activeEffects = [];
        if (dirty) this.draw();
        const previews = Object.values(this.effects).filter(effect => effect.previewInstanceId);
        for (const effect of previews) effect.previewInstanceId = null;
        if (previews.length) this.updateResList();
        this.currentEvents = [];
        this.refreshBindList();
    },

    // 只有资源库的手动预览使用独立时钟。
    loop() {
        this.frameId = null;
        const now = performance.now();
        let previewCenter;
        this.activeEffects = this.activeEffects.filter(instance => {
            const eff = this.effects[instance.effectId];
            if (!eff) return false;
            if (instance.sourceEvent) return true;
            if (instance.isPreview && window.skeleton) {
                if (!previewCenter) {
                    const offset = new window.spine.Vector2();
                    const size = new window.spine.Vector2();
                    window.skeleton.getBounds(offset, size, this.previewVertices ??= []);
                    previewCenter = size.x > 0 && size.y > 0
                        ? { x: offset.x + size.x / 2, y: offset.y + size.y / 2 }
                        : { x: window.skeleton.x, y: window.skeleton.y };
                }
                instance.x = previewCenter.x;
                instance.y = previewCenter.y;
            }
            const frame = Math.floor((now - instance.startedAt) * eff.fps / 1000);
            instance.currentLoop = Math.floor(frame / eff.frameCount);
            instance.frameIndex = frame % eff.frameCount;
            return instance.maxLoop === -1 || instance.currentLoop < instance.maxLoop;
        });
        this.draw();
        if (this.activeEffects.some(item => !item.sourceEvent)) {
            this.frameId = requestAnimationFrame(() => this.loop());
        }
    },

    drawInstance(ctx, instance) {
        const eff = this.effects[instance.effectId];
        if (!eff) return;
        ctx.save();
        ctx.translate(instance.x + eff.offsetX, instance.y + eff.offsetY);
        if (eff.rotation) ctx.rotate(eff.rotation * Math.PI / 180);
        ctx.scale(eff.scaleX, -eff.scaleY);
        drawEffectFrame(ctx, eff, instance.frameIndex);
        ctx.restore();
    },

    draw() {
        const front = document.getElementById('effect-canvas');
        const back = document.getElementById('effect-canvas-bg');
        if (!front || !back) return;
        if (!window.viewerConfig.isExporting && this.activeEffects.length) {
            window.syncStageCanvas(front);
            window.syncStageCanvas(back);
        }
        const ctxF = front.getContext('2d'), ctxB = back.getContext('2d');
        ctxF.clearRect(0, 0, front.width, front.height);
        ctxB.clearRect(0, 0, back.width, back.height);
        if (!this.activeEffects.length) return;
        let x = 0, y = 0, zoom = 1;
        if (typeof window.camX !== 'undefined') {
            x = window.camX;
            y = window.camY;
            zoom = window.camZoom;
        } else if (window.cam42) {
            ({ x, y, zoom } = window.cam42);
        } else if (window.renderer?.camera) {
            ({ x, y } = window.renderer.camera.position);
            zoom = window.stageMetrics.overlayZoom(window.renderer.camera.zoom, "ortho");
        }
        this.activeEffects.sort((a, b) => a.zIndex - b.zIndex);
        for (const ctx of [ctxB, ctxF]) {
            ctx.save();
            ctx.translate(front.width / 2, front.height / 2);
            ctx.scale(zoom, -zoom);
            ctx.translate(-x, -y);
            for (const instance of this.activeEffects) {
                if ((instance.zIndex < 0) === (ctx === ctxB)) this.drawInstance(ctx, instance);
            }
            ctx.restore();
        }
    }
};
