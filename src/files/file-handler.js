window.fileListGeneration = 0;

window.readFileAsText = async function(file) {
    if(file.url) return await (await fetch(file.url)).text();
    return new Promise((r,j) => { const fr=new FileReader(); fr.onload=()=>r(fr.result); fr.onerror=j; fr.readAsText(file); });
};
window.readFileAsArrayBuffer = async function(file) {
    if(file.url) return await (await fetch(file.url)).arrayBuffer();
    return new Promise((r,j) => { const fr=new FileReader(); fr.onload=()=>r(fr.result); fr.onerror=j; fr.readAsArrayBuffer(file); });
};

const isNative = window.chrome && window.chrome.webview;
if (isNative) {
    document.getElementById('web-input').style.display = 'none';
    document.getElementById('native-input').style.display = 'block';
    log(window.t("file.engine"), "file.engine");
}

window.openNativeFolder = async function() {
    try {
        const jsonStr = await window.chrome.webview.hostObjects.native.SelectFolder();
        const data = JSON.parse(jsonStr);
        if(data.files && data.files.length > 0) {
            handleFiles(data.files);
        }
    } catch(e) {
        alert(window.t("file.openFail", { msg: e }));
    }
};

window.forceSwitchVersion = function(ver) {
    if (!window.currentSpineFiles) return;
    log(window.t("file.switchVer", { v: ver }), "file.switchVer", { v: ver });
    loadSpineGroup(window.currentSpineFiles, ver);
};

function classifySpineFile(name) {
    const n = name.toLowerCase();
    if (n.endsWith('.attachments.json')) return null;
    if (n.endsWith('.atlas') || n.endsWith('.atlas.txt')) return 'atlas';
    if (n.endsWith('.png') || n.endsWith('.jpg') || n.endsWith('.jpeg') || n.endsWith('.webp')) return 'image';
    if (n.endsWith('.skel') || n.endsWith('.json') || n.endsWith('.skel.bytes') || n.endsWith('.json.txt')) return 'data';
    return null;
}

function spineBaseName(name) {
    const lower = name.toLowerCase();
    if (lower.endsWith('.atlas.txt')) return name.slice(0, lower.indexOf('.atlas.txt'));
    if (lower.endsWith('.json.txt')) return name.slice(0, lower.indexOf('.json.txt'));
    if (lower.endsWith('.skel.bytes')) return name.slice(0, lower.indexOf('.skel.bytes'));
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(0, dot) : name;
}

function folderOf(file) {
    const path = file.webkitRelativePath || '';
    const slash = path.lastIndexOf('/');
    return slash === -1 ? '' : path.slice(0, slash);
}

function nameScore(dataBase, assetBase) {
    const a = dataBase.toLowerCase();
    const b = assetBase.toLowerCase();
    if (a === b) return 100;
    if (a.startsWith(b) || b.startsWith(a)) return 80 - Math.abs(a.length - b.length);
    return 0;
}

function pickBest(dataBase, files) {
    let best = null;
    let bestScore = 0;
    for (const file of files) {
        const score = nameScore(dataBase, spineBaseName(file.name));
        if (score > bestScore) {
            best = file;
            bestScore = score;
        }
    }
    return best;
}

function groupSpineFiles(fileList, atlasTexts) {
    const byFolder = new Map();
    const imagePaths = new Map();
    for (const file of fileList) {
        if (!file || !file.name || file.name.startsWith('.')) continue;
        const kind = classifySpineFile(file.name);
        if (!kind) continue;
        const folder = folderOf(file);
        if (!byFolder.has(folder)) byFolder.set(folder, { data: [], atlas: [], image: [] });
        byFolder.get(folder)[kind].push(file);
        if (kind === 'image' && window.atlasImagePath) {
            imagePaths.set(window.atlasImagePath(folder, file.name), file);
        }
    }

    const groups = [];
    for (const [folder, { data: dataFiles, atlas: atlases, image: images }] of byFolder) {
        if (!dataFiles.length || !atlases.length) continue;
        const exactAtlases = new Map(atlases.map(f => [spineBaseName(f.name).toLowerCase(), f]));
        const allowLoose = dataFiles.length === 1;
        for (const data of dataFiles) {
            const base = spineBaseName(data.name);
            let atlas = exactAtlases.get(base.toLowerCase()) || pickBest(base, atlases);
            if (!atlas && allowLoose && atlases.length === 1) atlas = atlases[0];
            if (!atlas) continue;
            const text = atlasTexts?.get(atlas);
            const pages = text && window.atlasPageNames ? window.atlasPageNames(text) : [];
            const matched = new Set();
            for (const page of pages) {
                const path = page.split('?')[0];
                const image = imagePaths.get(window.atlasImagePath(folder, path))
                    || imagePaths.get(window.atlasImagePath(folder, window.fileLeaf(path)));
                if (image) matched.add(image);
            }
            // 无法从图集得到文件时才按名称回退，避免每个骨架都遍历整目录的图片。
            let related = matched.size ? [...matched] : images.filter(img => nameScore(base, spineBaseName(img.name)) > 0);
            if (!related.length && allowLoose) related = images;
            if (!related.length) continue;
            const primary = pickBest(base, related) || related[0];
            const extras = related.filter(f => f !== primary);
            const identityName = folder ? `${folder}/${base}` : base;
            groups.push({
                name: base,
                folder,
                identityName,
                displayName: identityName,
                files: [data, atlas, ...extras, primary]
            });
        }
    }
    return groups;
}

window.groupSpineFiles = groupSpineFiles;

function groupFingerprint(group) {
    // 单独更新图集或贴图也应能重新导入，文件选择顺序不影响去重。
    return JSON.stringify(group.files.map(f =>
        [(f.webkitRelativePath || f.name).toLowerCase(), f.size, f.lastModified || 0]
    ).sort());
}

function renderSpineFileList(activeIndex) {
    const groups = window.spineFileGroups || [];
    const listContainer = document.getElementById('custom-file-list');
    // 文件只会追加或整表清空。已有行和缩略图在追加时继续复用。
    if (!groups.length) {
        window.__thumbObserver?.disconnect();
        listContainer.querySelectorAll('img.file-thumb').forEach(img => {
            if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
        });
        listContainer.replaceChildren();
    }
    const favList = window.readFavorites();
    const fallbackThumb = (window.__ASSET_BASE__ || '/') + 'vendor/icon.png';

    const rows = document.createDocumentFragment();
    for (let index = listContainer.children.length; index < groups.length; index++) {
        const g = groups[index];
        const item = document.createElement('div');
        item.className = 'file-item';
        item.dataset.index = index;
        item.dataset.searchKey = g.displayName.toLowerCase();
        item.onclick = (e) => {
            if (e.target.closest && e.target.closest('.star-btn, .file-compare')) return;
            switchSpineFile(index);
        };

        const star = document.createElement('span');
        star.className = 'star-btn';
        star.innerHTML = '★';
        star.title = window.t("file.favToggle");
        star.setAttribute("data-i18n-title", "file.favToggle");
        const isFav = favList.has(g.displayName);
        if (isFav) {
            star.classList.add('active');
            item.dataset.fav = 'true';
        } else {
            item.dataset.fav = 'false';
        }
        star.onclick = (e) => {
            e.stopPropagation();
            toggleFav(g.displayName, star, item);
        };

        let thumbFile = g.files.find(f => f.name.toLowerCase() === 'preview.png');
        if (!thumbFile) thumbFile = g.files.find(f => classifySpineFile(f.name) === 'image');

        const img = document.createElement('img');
        img.className = 'file-thumb';
        img.src = fallbackThumb;
        img.alt = '';
        if (thumbFile) img._thumbFile = thumbFile;

        const info = document.createElement('div');
        info.className = 'file-info';
        const name = document.createElement('div');
        name.className = 'file-name';
        const suffix = g.identityName && g.displayName.startsWith(g.identityName)
            ? g.displayName.slice(g.identityName.length)
            : '';
        name.innerText = g.name + suffix;
        const path = document.createElement('div');
        path.className = 'file-path';
        path.innerText = g.folder || '/';
        info.appendChild(name);
        info.appendChild(path);

        const compare = document.createElement('button');
        compare.type = 'button';
        compare.className = 'file-compare';
        compare.setAttribute('data-i18n', 'stage.compare');
        compare.textContent = window.t ? window.t('stage.compare') : '并排';
        compare.onclick = (e) => {
            e.stopPropagation();
            if (window.stageCompare) window.stageCompare.addFromList(index);
        };

        item.appendChild(star);
        item.appendChild(img);
        item.appendChild(info);
        item.appendChild(compare);
        rows.appendChild(item);
    }
    listContainer.appendChild(rows);
    listContainer.querySelector('.file-item.active')?.classList.remove('active');
    listContainer.children[activeIndex]?.classList.add('active');

    window.spineActiveIndex = activeIndex;
    document.getElementById('file-list-container').style.display = groups.length ? 'block' : 'none';
    const search = document.getElementById('spine-file-search');
    if (search && window.filterSpineFiles) filterSpineFiles(search.value);
    if (groups.length && listContainer.classList.contains('view-grid')) scheduleSpineThumbs();
}

function attachThumb(img) {
    if (!img || !img._thumbFile || img.dataset.thumbLoaded) return;
    img.dataset.thumbLoaded = '1';
    img.src = URL.createObjectURL(img._thumbFile);
}

window.loadVisibleThumbs = function() {
    const list = document.getElementById('custom-file-list');
    if (!list || !list.classList.contains('view-grid')) return;
    if (!window.__thumbObserver) {
        window.__thumbObserver = new IntersectionObserver((entries) => {
            const current = document.getElementById('custom-file-list');
            if (!current || !current.classList.contains('view-grid')) return;
            entries.forEach(entry => {
                if (!entry.isIntersecting || !entry.target.isConnected) return;
                attachThumb(entry.target);
                window.__thumbObserver.unobserve(entry.target);
            });
        }, { root: list, rootMargin: '120px' });
    }
    list.querySelectorAll('img.file-thumb').forEach(img => {
        if (img._thumbFile && !img.dataset.thumbLoaded) window.__thumbObserver.observe(img);
    });
};

function scheduleSpineThumbs() {
    const run = () => window.loadVisibleThumbs();
    if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 1500 });
    else setTimeout(run, 700);
}

window.clearSpineList = function() {
    ++window.fileListGeneration;
    window.unloadSpine?.();
    window.spineFileGroups = [];
    const search = document.getElementById('spine-file-search');
    if (search) search.value = '';
    window.switchFileTab?.('all');
    renderSpineFileList(-1);
    window.__dropZoneToken = (window.__dropZoneToken || 0) + 1;
    const panel = document.getElementById('file-panel');
    if (panel) panel.style.display = 'none';
    const drop = document.getElementById('drop-zone');
    if (drop) {
        drop.style.display = 'flex';
        drop.style.opacity = '1';
    }
    log(window.t("file.cleared"), "file.cleared");
};

function readAllEntries(reader, generation) {
    return new Promise((resolve, reject) => {
        const all = [];
        const read = () => {
            reader.readEntries(batch => {
                if (generation !== window.fileListGeneration) resolve([]);
                else if (!batch.length) resolve(all);
                else {
                    all.push(...batch);
                    read();
                }
            }, reject);
        };
        read();
    });
}

// 所有子目录共享一个并发上限。保留原始顺序，避免同名资源因读盘速度不同而错配。
async function readDroppedFiles(entries, generation, failures) {
    const queue = [];
    function add(items, prefix) {
        for (const entry of items) {
            if (entry.name?.startsWith('.')) continue;
            if (entry.isFile && entry.name && !classifySpineFile(entry.name)) continue;
            queue.push({ entry, prefix });
        }
    }
    add(entries, '');
    const files = [];
    for (let i = 0; i < queue.length;) {
        if (generation !== window.fileListGeneration) return [];
        const batch = queue.slice(i, i + 8);
        const results = await Promise.all(batch.map(async ({ entry, prefix }) => {
            try {
                if (entry.isDirectory) return await readAllEntries(entry.createReader(), generation);
                if (entry.isFile) return await new Promise((ok, fail) => entry.file(ok, fail));
            } catch (error) {
                failures.push(prefix + (entry.name || error.message));
            }
        }));
        results.forEach((value, index) => {
            if (!value) return;
            const { entry, prefix } = batch[index];
            if (entry.isDirectory) add(value, prefix + entry.name + '/');
            else {
                if (!value.webkitRelativePath && prefix) {
                    Object.defineProperty(value, 'webkitRelativePath', { value: prefix + value.name });
                }
                files.push(value);
            }
        });
        i += batch.length;
    }
    return files;
}

window.handleFiles = async function(files, entries = [], { keepCurrent = false } = {}) {
    const generation = window.fileListGeneration;
    const failures = [];
    const list = entries.length ? await readDroppedFiles(entries, generation, failures) : Array.from(files || []);
    if (generation !== window.fileListGeneration) return;
    if (!list.length && failures.length) throw new Error(failures.join(', '));
    if (!list.length && !entries.length) return;

    const atlasTexts = new Map();
    const atlases = list.filter(file => file?.name && !file.name.startsWith(".") && classifySpineFile(file.name) === "atlas");
    // 限制并行读取数，大目录也不会同时启动数千个 FileReader。
    for (let i = 0; i < atlases.length; i += 8) {
        await Promise.all(atlases.slice(i, i + 8).map(async file => {
            try {
                atlasTexts.set(file, await window.readFileAsText(file));
            } catch { failures.push(file.webkitRelativePath || file.name); }
        }));
        if (generation !== window.fileListGeneration) return;
    }

    const readable = failures.length
        ? list.filter(f => f?.name && (classifySpineFile(f.name) !== 'atlas' || atlasTexts.has(f)))
        : list;
    const found = groupSpineFiles(readable, atlasTexts);
    if (failures.length) {
        const message = window.t("file.unreadable", { n: failures.length, paths: failures.slice(0, 8).join('\n') });
        alert(found.length ? message : message + '\n' + window.t("file.incomplete"));
        if (!found.length) return;
    }
    if (!found.length) {
        alert(window.t("file.incomplete"));
        return;
    }

    if (!window.spineFileGroups) window.spineFileGroups = [];
    const known = new Set(window.spineFileGroups.map(groupFingerprint));
    const names = new Set(window.spineFileGroups.map(g => g.displayName));
    const added = [];
    let skipped = 0;
    found.sort((a, b) => a.displayName.localeCompare(b.displayName));
    for (const group of found) {
        const id = groupFingerprint(group);
        if (known.has(id)) {
            skipped++;
            continue;
        }
        known.add(id);
        let displayName = group.displayName;
        let n = 2;
        while (names.has(displayName)) {
            displayName = `${group.displayName} (${n++})`;
        }
        group.displayName = displayName;
        names.add(displayName);
        window.spineFileGroups.push(group);
        added.push(group);
    }

    if (!added.length) {
        log(
            skipped ? window.t("file.dup", { n: skipped }) : window.t("file.noNew"),
            skipped ? "file.dup" : "file.noNew",
            skipped ? { n: skipped } : undefined
        );
        return;
    }

    const summaryKey = skipped ? "file.addedSkip" : "file.added";
    const summaryVars = skipped ? { a: added.length, s: skipped } : { n: added.length };
    log(window.t(summaryKey, summaryVars), summaryKey, summaryVars);
    const groups = window.spineFileGroups;
    const current = groups.findIndex(group => group.files === window.currentSpineFiles);
    if (current >= 0 && (keepCurrent || window.spineAttachments?.hasItems())) {
        renderSpineFileList(current);
    } else {
        loadSpineGroup(added[0].files);
        renderSpineFileList(groups.length - added.length);
    }
    return added;
};
