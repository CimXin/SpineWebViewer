// Spine 4.2 适配器。主资源解析完毕后才创建渲染器和绑定输入。
window.startSpine42 = function(canvas, gl, skelData) {
    const cam = { x: 0, y: 0, zoom: 1 };
    window.cam42 = cam;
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
    return loop;

    function resetPhysics() {
        if(skeleton && spine.Physics) {
            skeleton.updateWorldTransform(spine.Physics.reset);
            window.log(null, "status.physicsReset");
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
    function loop(dt) {
        const isExporting = window.viewerConfig.isExporting;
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

            // 由 4.2 的批处理器按插槽设置独立的 RGB 和 Alpha 混合系数。
            renderer.premultipliedAlpha = !!window.viewerConfig.pmaEnabled;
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
