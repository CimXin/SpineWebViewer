// Spine 4.0 适配器。加载器统一读取文件和检查加载序号，适配器同步创建舞台。
var canvas, gl, renderer, skeleton, animationState;

function startSpine40(canvasElement, context, skeletonData) {
    canvas = canvasElement;
    gl = context;
    renderer = new spine.SceneRenderer(canvas, gl);
    setupSkeleton40(skeletonData);
    return render40;
}

function setupSkeleton40(skeletonData) {
    skeleton = new spine.Skeleton(skeletonData);
    skeleton.setToSetupPose();

    // 显式绑定到全局变量，确保 UI 能控制
    window.skeleton = skeleton;

    var stateData = new spine.AnimationStateData(skeleton.data);
    animationState = new spine.AnimationState(stateData);

    // 显式绑定到全局变量
    window.animationState = animationState;

    // 暴露实例供导出使用
    window.spineInstance = { skeleton: skeleton, state: animationState, gl: gl, renderer: renderer };

    const animSelect = document.getElementById('anim-select');
    animSelect.innerHTML = "";
    skeleton.data.animations.forEach(a => {
        const opt = document.createElement('option');
        opt.value = a.name; opt.text = a.name; animSelect.appendChild(opt);
    });
    if(skeleton.data.animations.length > 0) animationState.setAnimation(0, skeleton.data.animations[0].name, true);
    if (window.animDirector) window.animDirector.attach();

    // === 皮肤混搭逻辑 (全版本通用) ===
    const skinNames = skeleton.data.skins.map(s => s.name);
    // 默认皮肤通常是 "default"，如果没有则选第一个
    const defaultSkin = skeleton.data.defaultSkin ? skeleton.data.defaultSkin.name : (skinNames.length > 0 ? skinNames[0] : "");

    // 调用 index.html 提供的填充列表函数
    if(window.populateSkinList) {
        window.populateSkinList(skinNames, defaultSkin);
    }

    // 定义混搭更新函数 (供 Checkbox 回调)
    window.updateMixSkin = function(activeSkinNames) {
        if (!skeleton) return;

        // 1. 如果没有选中任何皮肤，还原为默认皮肤 (或清空)
        // 关键修复：避免什么都不显示
        if (!activeSkinNames || activeSkinNames.length === 0) {
            // 尝试还原到默认皮肤，如果没有默认皮肤则设为 null
            const def = skeleton.data.defaultSkin;
            if (def) skeleton.setSkin(def);
            else skeleton.setSkin(null);

            skeleton.setSlotsToSetupPose();
            return;
        }

        // 2. 创建一个新的混合皮肤
        const newSkin = new spine.Skin("custom-mix");

        activeSkinNames.forEach(name => {
            const s = skeleton.data.findSkin(name);
            if (s) newSkin.addSkin(s);
        });

        // 3. 应用皮肤
        skeleton.setSkin(newSkin);
        skeleton.setSlotsToSetupPose();
        skeleton.setToSetupPose();
    };

    // 初始调用一次，应用默认皮肤
    if (defaultSkin) window.updateMixSkin([defaultSkin]);

    animSelect.onchange = () => {
        if (window.animDirector) window.animDirector.playPrimary(animSelect.value);
        else animationState.setAnimation(0, animSelect.value, true);
    };

    skeleton.updateWorldTransform();
}

function render40(delta) {
    const isExporting = window.viewerConfig.isExporting;
    let w = canvas.width;
    let h = canvas.height;
    gl.viewport(0, 0, w, h);
    
    if(renderer.camera.viewportWidth !== w || renderer.camera.viewportHeight !== h) {
        renderer.camera.viewportWidth = w;
        renderer.camera.viewportHeight = h;
        renderer.camera.update();
    }
    
    if (isExporting) {
        gl.clearColor(0, 0, 0, 0); // 强制全透明
    } else {
        const bg = window.viewerConfig ? window.viewerConfig.bgColor : [0.2, 0.2, 0.2, 1];
        gl.clearColor(bg[0], bg[1], bg[2], bg[3]);
    }
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (skeleton && animationState) {
        const model = window.animControl.applyFrame(skeleton, animationState, delta);
        if (window.stageCompare && window.stageCompare.beforeDraw) {
            const cam = renderer.camera;
            window.stageCompare.beforeDraw({
                get x() { return cam.position.x; },
                set x(v) { cam.position.x = v; },
                get zoom() { return 1 / cam.zoom; },
                set zoom(v) { cam.zoom = 1 / v; },
                canvasW: w,
                canvasH: h
            });
        }
        const pma = !!(window.viewerConfig && window.viewerConfig.pmaEnabled);
        renderer.begin();
        const drawOne = (sk) => renderer.drawSkeleton(sk, pma);
        window.spineAttachments?.draw("back", drawOne, delta);
        drawOne(model);
        window.spineAttachments?.draw("front", drawOne, delta);
        if (window.stageCompare) window.stageCompare.draw(drawOne, delta);
        renderer.end();

        // === 绘制骨骼调试线 (导出时不绘制) ===
        if(!isExporting && window.debugRenderer) {
            window.debugRenderer.drawBones(
                skeleton,
                renderer.camera.position.x,
                renderer.camera.position.y,
                window.stageMetrics.overlayZoom(renderer.camera.zoom, "ortho"),
                h
            );
        }
        if (window.stageCompare && window.stageCompare.afterDraw) window.stageCompare.afterDraw();
    }
}
