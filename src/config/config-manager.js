// ==========================================
// 自动记忆功能 (Auto Save/Load Config)
// ==========================================
const CONFIG_KEY = "spine_viewer_config_v1";

window.saveConfig = function() {
    // 防止未加载完成时覆盖配置
    if (!window.configLoaded) return; 

    const config = {
        bgColor: document.getElementById('bg-color').value,
        bgType: window.viewerConfig.bgType || 'color', // 记录是纯色还是棋盘格
        showBones: document.getElementById('chk-bones').checked,
        showOrigin: document.getElementById('chk-origin').checked,
        boneColor: document.getElementById('bone-color').value,
        boneScale: document.getElementById('bone-scale').value,
        speed: document.getElementById('speed-select').value,
        fps: document.getElementById('fps-select').value,
        pma: document.getElementById('chk-pma').checked,
        pmaUserSet: !!(window.viewerConfig && window.viewerConfig.pmaUserSet),
        unpack: document.getElementById('chk-unpack').checked,
        // 记录导出设置
        exportParams: {
            prefix: document.getElementById('export-prefix').value,
            digits: document.getElementById('export-digits').value,
            format: document.getElementById('export-format').value,
            scale: document.getElementById('export-scale').value
        },
        // 记录背景图参数
        bgParams: {
            x: document.getElementById('bg-x').value,
            y: document.getElementById('bg-y').value,
            scale: document.getElementById('bg-scale').value,
            opacity: document.getElementById('bg-opacity').value
        }
    };
    window.viewerStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    // console.log("Config saved:", config);
}

window.loadConfig = function() {
    try {
        const raw = window.viewerStorage.getItem(CONFIG_KEY);
        if (!raw) {
            window.configLoaded = true;
            return;
        }
        const config = JSON.parse(raw);
        
        // 恢复背景色
        if (config.bgColor) {
            setBgColor(config.bgColor); // 这里会设置 bgType = 'color'
            document.getElementById('bg-color').value = config.bgColor;
        }
        // 恢复棋盘格状态（如果上次是棋盘格，覆盖上面的设置）
        if (config.bgType === 'checkerboard') {
                setBgCheckerboard();
        }

        // 恢复骨骼设置
        if (config.showBones !== undefined) {
            document.getElementById('chk-bones').checked = config.showBones;
            if(window.viewerConfig) window.viewerConfig.showBones = config.showBones;
        }
        if (config.showOrigin !== undefined) {
            document.getElementById('chk-origin').checked = config.showOrigin;
            if(window.viewerConfig) window.viewerConfig.showOrigin = config.showOrigin;
        }
        if (config.boneColor) {
            document.getElementById('bone-color').value = config.boneColor;
            if(window.viewerConfig) window.viewerConfig.boneColor = config.boneColor;
        }
        if (config.boneScale) {
            document.getElementById('bone-scale').value = config.boneScale;
            if(window.viewerConfig) window.viewerConfig.boneScale = parseFloat(config.boneScale);
        }

        // 旧版或损坏的配置可能含已移除的选项，保留页面默认值。
        function restoreOption(id, value) {
            const select = document.getElementById(id);
            if ([...select.options].some(option => option.value === String(value))) select.value = value;
            return select.value;
        }
        window.viewerConfig.speed = Number(restoreOption('speed-select', config.speed));
        window.viewerConfig.targetFps = Number(restoreOption('fps-select', config.fps));

        // 恢复 PMA 和 Unpack
        if (config.pmaUserSet && config.pma !== undefined) {
            document.getElementById('chk-pma').checked = config.pma;
            if(window.viewerConfig) {
                window.viewerConfig.pmaEnabled = config.pma;
                window.viewerConfig.pmaUserSet = true;
            }
        }
        if (config.unpack !== undefined) {
            document.getElementById('chk-unpack').checked = config.unpack;
            if(window.viewerConfig) window.viewerConfig.unpackEnabled = config.unpack;
        }
        // 兼容旧配置 alphaMode
        if (config.alphaMode) {
            // 如果旧配置是 straight，相当于开启了 Unpack
            if(config.alphaMode === 'straight') {
                document.getElementById('chk-unpack').checked = true;
                if(window.viewerConfig) window.viewerConfig.unpackEnabled = true;
            }
        }
        
        // 恢复导出设置
        if (config.exportParams) {
            if(config.exportParams.prefix) document.getElementById('export-prefix').value = config.exportParams.prefix;
            restoreOption('export-digits', config.exportParams.digits);
            restoreOption('export-format', config.exportParams.format);
            const scale = Number(config.exportParams.scale);
            if (scale >= 0.1 && scale <= 5) document.getElementById('export-scale').value = scale;
        }

        // 恢复背景图参数
        if (config.bgParams) {
            updateBgFromInput('bg-x', config.bgParams.x);
            updateBgFromInput('bg-y', config.bgParams.y);
            updateBgFromInput('bg-scale', config.bgParams.scale);
            updateBgFromInput('bg-opacity', config.bgParams.opacity);
        }
        
        // console.log("Config loaded");
    } catch(e) {
        console.warn("Load config failed:", e);
    } finally {
        window.configLoaded = true; // 标记加载完成，允许保存
    }
}

// 绑定自动保存：页面关闭/刷新时
window.addEventListener('beforeunload', saveConfig);
// 同时也绑定到 visibilitychange，以防移动端不触发 beforeunload
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveConfig();
});

function bootConfig() {
    if (window.debugRenderer) window.debugRenderer.init();
    const pma = document.getElementById('chk-pma');
    if (pma) {
        pma.addEventListener('change', () => {
            if (window.viewerConfig) window.viewerConfig.pmaUserSet = true;
        });
    }
    loadConfig();
}

// 模块执行时 DOM 已解析，先恢复配置再处理启动期间收到的文件。
bootConfig();
