// Spine 3.8 适配器。加载器统一读取文件和检查加载序号，适配器同步创建舞台。
var canvas, gl, shader, batcher, mvp, skeletonRenderer;
var skeleton, animationState, camX, camY, camZoom;

function startSpine38(canvasElement, context, skeletonData) {
    canvas = canvasElement;
    gl = context;
    camX = camY = 0;
    camZoom = 1;
    shader = spine.webgl.Shader.newTwoColoredTextured(gl);
    batcher = new spine.webgl.PolygonBatcher(gl);
    mvp = new spine.webgl.Matrix4();
    skeletonRenderer = new spine.webgl.SkeletonRenderer(gl);
    skeletonRenderer.premultipliedAlpha = !!window.viewerConfig.pmaEnabled;
    setupSkeleton38(skeletonData);
    return render38;
}

function setupSkeleton38(skeletonData) {
    skeleton = new spine.Skeleton(skeletonData);
    skeleton.setToSetupPose();
    skeleton.updateWorldTransform();
    skeleton.x = 0; skeleton.y = 0;

    // 显式绑定到全局变量
    window.skeleton = skeleton;

    var stateData = new spine.AnimationStateData(skeleton.data);
    animationState = new spine.AnimationState(stateData);

    // 显式绑定到全局变量
    window.animationState = animationState;
    window.spineInstance = { skeleton, state: animationState, gl };

    const animSelect = document.getElementById('anim-select');
    animSelect.innerHTML = "";
    skeleton.data.animations.forEach(a => {
        const opt = document.createElement('option');
        opt.value = a.name; opt.text = a.name; animSelect.appendChild(opt);
    });
    if(skeleton.data.animations.length > 0) animationState.setAnimation(0, skeleton.data.animations[0].name, true);
    if (window.animDirector) window.animDirector.attach();

    // === 3.8 皮肤混搭逻辑 ===
    const skinNames = skeleton.data.skins.map(s => s.name);
    const defaultSkinName = skeleton.data.defaultSkin ? skeleton.data.defaultSkin.name : (skinNames.length > 0 ? skinNames[0] : null);

    // 调用 index.html 中的 populateSkinList (渲染 Checkbox List)
    if(window.populateSkinList) {
        window.populateSkinList(skinNames, defaultSkinName);
    }

    // 实现混搭接口
    window.updateMixSkin = function(activeSkinNames) {
        if (!skeleton) return;

        // 如果没有选中任何皮肤，清空皮肤
        if (!activeSkinNames || activeSkinNames.length === 0) {
            skeleton.setSkin(null);
        } else if (activeSkinNames.length === 1) {
            // 如果只选了一个，直接使用该皮肤
            skeleton.setSkinByName(activeSkinNames[0]);
        } else {
            const newMixSkin = new spine.Skin("mixed-skin");
            for (const name of activeSkinNames) {
                const skin = skeleton.data.findSkin(name);
                if (skin) newMixSkin.addSkin(skin);
            }
            skeleton.setSkin(newMixSkin);
        }

        skeleton.setSlotsToSetupPose();
        skeleton.setToSetupPose();

        // 关键：重新应用动画，防止重置后角色不动
        if(animationState) animationState.apply(skeleton);
        if (window.debugTools) window.debugTools.afterApply(skeleton);
        skeleton.updateWorldTransform();
    };

    // 初始化：如果有默认皮肤，应用一次
    if (defaultSkinName && window.updateMixSkin) {
        window.updateMixSkin([defaultSkinName]);
    }

    animSelect.onchange = () => {
        if (window.animDirector) window.animDirector.playPrimary(animSelect.value);
        else animationState.setAnimation(0, animSelect.value, true);
    };
    // skinSelect.onchange 已废弃，由 updateMixSkin 接管

    bindControls38();
    updateControls38();
}

function render38(now) {
    window.viewerConfig.animRequestId = requestAnimationFrame(render38);

    // 检查 canvas 是否还存在于 DOM 中 (防止僵尸循环)
    if(!canvas.parentElement) {
        cancelAnimationFrame(window.viewerConfig.animRequestId);
        return;
    }

    const delta = window.animControl.nextDelta(now);
    if (delta === null) return;
    const isExporting = window.viewerConfig.isExporting;
    
    if (!isExporting) window.syncStageCanvas(canvas);
    
    let w = canvas.width;
    let h = canvas.height;
    gl.viewport(0, 0, w, h);
    
    if (isExporting) {
        gl.clearColor(0, 0, 0, 0); // 强制全透明
    } else {
        const bg = window.viewerConfig ? window.viewerConfig.bgColor : [0.2, 0.2, 0.2, 1];
        gl.clearColor(bg[0], bg[1], bg[2], bg[3]);
    }
    gl.clear(gl.COLOR_BUFFER_BIT);

    // === 关键修复：同步 PMA 设置 ===
    // 确保每一帧都从全局配置读取 PMA 状态，并应用到 skeletonRenderer
    if (window.viewerConfig) {
        skeletonRenderer.premultipliedAlpha = window.viewerConfig.pmaEnabled;
    }

    if (skeleton && animationState) {
        const model = window.animControl.applyFrame(skeleton, animationState, delta);
        
        shader.bind();
        if (window.stageCompare && window.stageCompare.beforeDraw) {
            window.stageCompare.beforeDraw({
                get x() { return camX; },
                set x(v) { camX = v; },
                get zoom() { return camZoom; },
                set zoom(v) { camZoom = v; },
                canvasW: w,
                canvasH: h
            });
        }
        mvp.ortho2d(camX - w/2/camZoom, camY - h/2/camZoom, w/camZoom, h/camZoom);
        shader.setUniform4x4f(spine.webgl.Shader.MVP_MATRIX, mvp.values);
        shader.setUniformi(spine.webgl.Shader.SAMPLER, 0);
        
        // 关键修复：不要手动调用 gl.blendFunc，因为 skeletonRenderer.draw 会根据 Slot 模式自己设置
        // 我们只需要确保 skeletonRenderer.premultipliedAlpha 是对的
        if (window.viewerConfig) {
             skeletonRenderer.premultipliedAlpha = window.viewerConfig.pmaEnabled;
        }

        batcher.begin(shader);
        const drawOne = (sk) => skeletonRenderer.draw(batcher, sk);
        window.spineAttachments?.draw("back", drawOne, delta);
        drawOne(model);
        window.spineAttachments?.draw("front", drawOne, delta);
        if (window.stageCompare) window.stageCompare.draw(drawOne, delta);
        batcher.end();
        shader.unbind();

        // === 绘制骨骼调试线 (导出时不绘制) ===
        if(!isExporting && window.debugRenderer) {
            window.debugRenderer.drawBones(skeleton, camX, camY, camZoom, h);
        }
        if (window.stageCompare && window.stageCompare.afterDraw) window.stageCompare.afterDraw();
    }
}

function updateControls38() {
    document.getElementById('posX').value = skeleton.x;
    document.getElementById('posY').value = skeleton.y;
}

function bindControls38() {
    const inputX = document.getElementById('posX');
    const inputY = document.getElementById('posY');
    inputX.oninput = () => { if(skeleton) skeleton.x = parseFloat(inputX.value); };
    inputY.oninput = () => { if(skeleton) skeleton.y = parseFloat(inputY.value); };
    
    window.resetView = function() {
        skeleton.x = 0; skeleton.y = 0;
        camX=0; camY=0; camZoom=1.0;
        updateControls38();
    };

    let isDragging=false, startX, startY, isRightDrag=false;
    canvas.oncontextmenu = e => e.preventDefault();
    canvas.onmousedown = e => { 
        if(e.button === 2) isRightDrag = true; else isDragging = true; 
        startX = e.clientX; startY = e.clientY; 
    };
    window.onmouseup = () => { isDragging=false; isRightDrag=false; };
    window.onmousemove = e => {
        if(isDragging) {
            const d = window.stageDragDelta(canvas, e, startX, startY);
            camX -= d.x / camZoom;
            camY += d.y / camZoom;
            startX = e.clientX; startY = e.clientY;
        } else if(isRightDrag) {
            const d = window.stageDragDelta(canvas, e, startX, startY);
            let newZoom = camZoom * (1 + d.y * 0.01);
            if(newZoom > 0.1 && newZoom < 10) camZoom = newZoom;
            startY = e.clientY;
        }
    };
    canvas.onwheel = e => {
        let newZoom = camZoom * (e.deltaY > 0 ? 0.9 : 1.1);
        if(newZoom > 0.1 && newZoom < 10) camZoom = newZoom;
    };
}
