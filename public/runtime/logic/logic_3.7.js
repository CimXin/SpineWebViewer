// Spine 3.7 适配器。加载器统一读取文件和检查加载序号，适配器同步创建舞台。
var canvas, gl, shader, batcher, mvp, skeletonRenderer;
var skeleton, animationState, camX, camY, camZoom;

function startSpine37(canvasElement, context, skeletonData) {
    canvas = canvasElement;
    gl = context;
    camX = camY = 0;
    camZoom = 1;
    shader = spine.webgl.Shader.newTwoColoredTextured(gl);
    batcher = new spine.webgl.PolygonBatcher(gl);
    mvp = new spine.webgl.Matrix4();
    skeletonRenderer = new spine.webgl.SkeletonRenderer(gl);
    skeletonRenderer.premultipliedAlpha = !!window.viewerConfig.pmaEnabled;
    setupSkeleton37(skeletonData);
    return render37;
}

function setupSkeleton37(skeletonData) {
    skeleton = new spine.Skeleton(skeletonData);
    skeleton.setToSetupPose();
    skeleton.updateWorldTransform();
    skeleton.x = 0; skeleton.y = 0;

    window.skeleton = skeleton;

    var stateData = new spine.AnimationStateData(skeleton.data);
    animationState = new spine.AnimationState(stateData);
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

    // === 3.7 皮肤混搭逻辑 ===
    // Similar to 3.8
    const skinNames = skeleton.data.skins.map(s => s.name);
    const defaultSkinName = skeleton.data.defaultSkin ? skeleton.data.defaultSkin.name : (skinNames.length > 0 ? skinNames[0] : null);

    if(window.populateSkinList) {
        window.populateSkinList(skinNames, defaultSkinName);
    }

    window.updateMixSkin = function(activeSkinNames) {
        if (!skeleton) return;

        if (!activeSkinNames || activeSkinNames.length === 0) {
            skeleton.setSkin(null);
        } else if (activeSkinNames.length === 1) {
            skeleton.setSkinByName(activeSkinNames[0]);
        } else {
            // Spine 3.7 Skin API might differ slightly, but let's try the 3.8 approach
            // In 3.7, Skin constructor might just take name.
            const newMixSkin = new spine.Skin("mixed-skin");
            activeSkinNames.forEach(skinName => {
                const originalSkin = skeleton.data.findSkin(skinName);
                if (originalSkin) {
                    for (let i = 0; i < originalSkin.attachments.length; i++) {
                        const slotAttachments = originalSkin.attachments[i];
                        if (slotAttachments) {
                            for (let attachmentName in slotAttachments) {
                                const attachment = slotAttachments[attachmentName];
                                if (attachment) {
                                    newMixSkin.addAttachment(i, attachmentName, attachment);
                                }
                            }
                        }
                    }
                }
            });
            skeleton.setSkin(newMixSkin);
        }

        skeleton.setSlotsToSetupPose();
        skeleton.setToSetupPose();

        if(animationState) animationState.apply(skeleton);
        if (window.debugTools) window.debugTools.afterApply(skeleton);
        skeleton.updateWorldTransform();
    };

    if (defaultSkinName && window.updateMixSkin) {
        window.updateMixSkin([defaultSkinName]);
    }

    animSelect.onchange = () => {
        if (window.animDirector) window.animDirector.playPrimary(animSelect.value);
        else animationState.setAnimation(0, animSelect.value, true);
    };

    bindControls37();
    updateControls37();
}

function render37(now) {
    window.viewerConfig.animRequestId = requestAnimationFrame(render37);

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
        gl.clearColor(0, 0, 0, 0);
    } else {
        const bg = window.viewerConfig ? window.viewerConfig.bgColor : [0.2, 0.2, 0.2, 1];
        gl.clearColor(bg[0], bg[1], bg[2], bg[3]);
    }
    gl.clear(gl.COLOR_BUFFER_BIT);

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

        if(!isExporting) {
            if(window.debugRenderer) {
                window.debugRenderer.drawBones(skeleton, camX, camY, camZoom, h);
            }
        }
        if (window.stageCompare && window.stageCompare.afterDraw) window.stageCompare.afterDraw();
    }
}

function updateControls37() {
    document.getElementById('posX').value = skeleton.x;
    document.getElementById('posY').value = skeleton.y;
}

function bindControls37() {
    const inputX = document.getElementById('posX');
    const inputY = document.getElementById('posY');
    inputX.oninput = () => { if(skeleton) skeleton.x = parseFloat(inputX.value); };
    inputY.oninput = () => { if(skeleton) skeleton.y = parseFloat(inputY.value); };
    
    window.resetView = function() {
        skeleton.x = 0; skeleton.y = 0;
        camX=0; camY=0; camZoom=1.0;
        updateControls37();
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
