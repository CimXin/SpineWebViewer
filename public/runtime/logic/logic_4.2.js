// Spine 4.2 适配器。主资源解析完毕后才创建渲染器和绑定输入。
window.startSpine42 = function(canvas, gl, skelData) {
    const myLoadId = window.viewerConfig.currentLoadId;
    const cam = { x: 0, y: 0, zoom: 1 };
    window.cam42 = cam;
    const ui = {
        log: (msg, key, vars) => {
            if (key === "err") key = undefined;
            if (window.log) window.log(msg, key, vars);
            else {
                const box = document.getElementById('log');
                if (box) box.innerText = msg;
            }
        },
        updateSliders: () => {
            const sx = document.getElementById('posX');
            const sy = document.getElementById('posY');
            if(sx) sx.value = cam.x;
            if(sy) sy.value = cam.y;
        }
    };

    const Mat4 = {
        create: () => new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]),
        ortho: (out, l, r, b, t, n, f) => {
            const lr = 1/(l-r), bt = 1/(b-t), nf = 1/(n-f);
            out[0]=-2*lr; out[5]=-2*bt; out[10]=2*nf; out[12]=(l+r)*lr; out[13]=(t+b)*bt; out[14]=(f+n)*nf; out[15]=1;
        }
    };

    const mvp = Mat4.create();
    const shader = spine.Shader.newTwoColoredTextured(gl);
    const batcher = new spine.PolygonBatcher(gl, true);
    const renderer = new spine.SkeletonRenderer(gl);
    renderer.twoColor = true;
    renderer.premultipliedAlpha = !!window.viewerConfig.pmaEnabled;

    const skeleton = new spine.Skeleton(skelData);
    const state = new spine.AnimationState(new spine.AnimationStateData(skelData));
    window.skeleton = skeleton;
    window.animationState = state;
    window.spineInstance = { skeleton, state, gl, renderer };

    skeleton.setToSetupPose();
    skeleton.updateWorldTransform(spine.Physics.reset);
    setupUI(skelData);
    bindInput();

    const btn = document.createElement('button');
    btn.id = 'btn-reset-phy';
    btn.innerText = window.t("physics.reset");
    btn.setAttribute("data-i18n", "physics.reset");
    btn.className = 'btn-export';
    btn.style.marginTop = '15px';
    btn.style.background = '#880000';
    btn.onclick = resetPhysics;
    document.getElementById('ui').appendChild(btn);

    // 预热后按舞台实际像素对焦。
    for (let i = 0; i < 2; i++) {
        state.update(0);
        state.apply(skeleton);
        if (window.debugTools) window.debugTools.afterApply(skeleton);
        skeleton.updateWorldTransform(spine.Physics.update);
    }
    const offset = new spine.Vector2(), size = new spine.Vector2();
    skeleton.getBounds(offset, size, []);
    if (size.x > 0 && size.y > 0) {
        cam.x = offset.x + size.x / 2;
        cam.y = offset.y + size.y / 2;
        cam.zoom = Math.min(canvas.width / size.x, canvas.height / size.y) * 0.8;
    } else {
        cam.y = -200;
    }
    ui.updateSliders();
    return loop;

    function bindInput() {
        // 鼠标/滚轮控制
        canvas.onwheel = e => { 
            cam.zoom *= (e.deltaY>0 ? 0.9 : 1.1); 
            if(cam.zoom < 0.1) cam.zoom = 0.1;
            if(cam.zoom > 10) cam.zoom = 10;
        };
        
        let drag=false, lx, ly, isRight=false;
        
        canvas.oncontextmenu = e => e.preventDefault();
        canvas.onmousedown = e => { 
            drag=true; 
            isRight = (e.button === 2);
            lx=e.clientX; ly=e.clientY; 
        };
        window.onmouseup = () => drag=false;
        
        window.onmousemove = e => {
            if(drag) {
                const d = window.stageDragDelta(canvas, e, lx, ly);
                let dx = d.x;
                let dy = d.y;
                
                if(isRight) {
                    let newZoom = cam.zoom * (1 + dy * 0.005);
                     if(newZoom > 0.1 && newZoom < 10) cam.zoom = newZoom;
                } else {
                    cam.x -= dx / cam.zoom;
                    cam.y += dy / cam.zoom;
                    
                    // 物理惯性
                    if (skeleton) {
                        skeleton.x += dx / cam.zoom;
                        skeleton.y -= dy / cam.zoom;
                    }
                    ui.updateSliders();
                }
                lx = e.clientX; ly = e.clientY;
            }
        };
        
        const sx = document.getElementById('posX');
        const sy = document.getElementById('posY');
        if(sx) sx.oninput = () => cam.x = parseFloat(sx.value);
        if(sy) sy.oninput = () => cam.y = parseFloat(sy.value);

        // 绑定全局归位函数
        window.resetView = function() {
            if(skeleton) {
                // 4.2 需要同时重置摄像机和骨骼位置(如果有物理惯性)
                skeleton.x = 0;
                skeleton.y = 0;
                cam.x = 0;
                cam.y = -200; // 4.2 默认稍微向下偏移一点
                cam.zoom = 1.0;
                
                // 重置滑块
                if(sx) sx.value = 0;
                if(sy) sy.value = -200;
                
                ui.log(window.t("status.viewReset"), "status.viewReset");
            }
        };
    }

    function resetPhysics() {
        if(skeleton && spine.Physics) {
            skeleton.updateWorldTransform(spine.Physics.reset);
            ui.log(window.t("status.physicsReset"), "status.physicsReset");
        }
    }

    function setupUI(data) {
        const animSelect = document.getElementById('anim-select');
        // 4.2 适配：不再使用 skinSelect，改为 populateSkinList
        // const skinSelect = document.getElementById('skin-select');
        if(!animSelect) return;

        animSelect.innerHTML = "";
        // skinSelect.innerHTML = "";

        data.animations.forEach(a => {
            const opt = document.createElement('option');
            opt.value = a.name; opt.text = a.name; animSelect.appendChild(opt);
        });

        if(data.animations.length > 0) {
            state.setAnimation(0, data.animations[0].name, true);
        }

        if (window.animDirector) window.animDirector.attach();

        // === 皮肤混搭逻辑 (全版本通用) ===
        const skinNames = data.skins.map(s => s.name);
        const defaultSkin = data.defaultSkin ? data.defaultSkin.name : (skinNames.length > 0 ? skinNames[0] : "");

        if(window.populateSkinList) {
            window.populateSkinList(skinNames, defaultSkin);
        }

        // 定义混搭更新函数
        window.updateMixSkin = function(activeSkinNames) {
            if (!skeleton) return;

            // 1. 关键修复：空皮肤还原
            if (!activeSkinNames || activeSkinNames.length === 0) {
                const def = skeleton.data.defaultSkin;
                if (def) skeleton.setSkin(def);
                else skeleton.setSkin(null);

                skeleton.setSlotsToSetupPose();
                if(spine.Physics) skeleton.updateWorldTransform(spine.Physics.reset);
                return;
            }

            // 2. 创建新混合皮肤
            const newSkin = new spine.Skin("custom-mix");
            activeSkinNames.forEach(name => {
                const s = skeleton.data.findSkin(name);
                if (s) newSkin.addSkin(s);
            });

            // 3. 应用
            skeleton.setSkin(newSkin);
            skeleton.setSlotsToSetupPose();
            skeleton.setToSetupPose();
            if(spine.Physics) skeleton.updateWorldTransform(spine.Physics.reset);
        };

        // 初始应用
        if (defaultSkin) window.updateMixSkin([defaultSkin]);

        animSelect.onchange = () => {
            if (window.animDirector) window.animDirector.playPrimary(animSelect.value);
            else state.setAnimation(0, animSelect.value, true);
        };
    }

    // =============================================================
    // 渲染循环
    // =============================================================
    function loop(now) {
        window.viewerConfig.animRequestId = requestAnimationFrame(loop);
        
        // 防止僵尸循环：如果 LoadId 变了，说明有新加载任务，本循环自杀
        if (window.viewerConfig.currentLoadId !== myLoadId) {
            cancelAnimationFrame(window.viewerConfig.animRequestId);
            return;
        }
        
        const dt = window.animControl.nextDelta(now);
        if (dt === null) return;
        const isExporting = window.viewerConfig.isExporting;

        if (!isExporting) window.syncStageCanvas(canvas);
        
        gl.viewport(0, 0, canvas.width, canvas.height);
        
        if (isExporting) {
            gl.clearColor(0, 0, 0, 0); // 强制全透明
        } else {
            const bg = window.viewerConfig ? window.viewerConfig.bgColor : [0.2, 0.2, 0.2, 1];
            gl.clearColor(bg[0], bg[1], bg[2], bg[3]);
        }
        gl.clear(gl.COLOR_BUFFER_BIT);

        if(!skeleton || !state) return;

        try {
            const model = window.animControl.applyFrame(skeleton, state, dt);

            if(!Number.isFinite(cam.zoom)) cam.zoom=0.1;
            const w = canvas.width, h = canvas.height;
            if (window.stageCompare && window.stageCompare.beforeDraw) {
                window.stageCompare.beforeDraw({
                    get x() { return cam.x; },
                    set x(v) { cam.x = v; },
                    get zoom() { return cam.zoom; },
                    set zoom(v) { cam.zoom = v; },
                    canvasW: w,
                    canvasH: h
                });
            }
            Mat4.ortho(mvp, cam.x - w/cam.zoom/2, cam.x + w/cam.zoom/2, cam.y - h/cam.zoom/2, cam.y + h/cam.zoom/2, -2000, 2000);
            
            shader.bind();
            shader.setUniform4x4f(spine.Shader.MVP_MATRIX, mvp);
            shader.setUniformi(spine.Shader.SAMPLER, 0);

            // 从全局配置读取 PMA
            const pma = !!(window.viewerConfig && window.viewerConfig.pmaEnabled);
            renderer.premultipliedAlpha = pma;
            
            gl.enable(gl.BLEND);
            gl.blendFunc(pma ? gl.ONE : gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

            batcher.begin(shader);
            const drawOne = (sk) => renderer.draw(batcher, sk);
            window.spineAttachments?.draw("back", drawOne, dt);
            drawOne(model);
            window.spineAttachments?.draw("front", drawOne, dt);
            if (window.stageCompare) window.stageCompare.draw(drawOne, dt);
            batcher.end();
            shader.unbind();

            // === 绘制骨骼调试线 (导出时不绘制) ===
            if(!isExporting && window.debugRenderer) {
                window.debugRenderer.drawBones(skeleton, cam.x, cam.y, cam.zoom, h);
            }

        } catch(e) { }
        if (window.stageCompare && window.stageCompare.afterDraw) window.stageCompare.afterDraw();
    }
};
