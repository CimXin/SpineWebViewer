import * as mounts from "../viewer/spine-attachments.js";

const byId = id => document.getElementById("attachment-" + id);
const dialog = byId("dialog");
const form = byId("form");
const fields = form.elements;
const confirm = byId("confirm");
const status = byId("status");
const t = (key, vars) => window.t("attachment." + key, vars);
let session = null;
let importing = null;
// 只跟随本次导入的文件组，切换时释放所有 GPU 资源，清空列表后草稿可被回收。
const drafts = new WeakMap();

function feedback(text = "", error = false) {
    const message = byId("feedback");
    message.hidden = !text;
    message.textContent = text;
    message.classList.toggle("error", error);
}

function refresh(reveal) {
    byId("save").disabled = !mounts.items.length;
    window.refreshBoneTree(reveal);
}

function choices(select, names, value, empty) {
    select.replaceChildren();
    if (empty) select.add(new Option(empty, ""));
    for (const name of names) select.add(new Option(name, name));
    select.value = value;
}

function resources(preferred) {
    const primary = mounts.primaryGroup();
    const select = fields.resource;
    select.replaceChildren();
    for (const group of window.spineFileGroups) {
        const label = group.displayName + (group === primary ? " · " + t("current") : "");
        select.add(new Option(label, group.displayName));
    }
    const other = window.spineFileGroups.find(group => group !== primary);
    select.value = preferred || (other || primary).displayName;
}

function updatePreview() {
    if (!session?.asset || session.browsing) return;
    const config = { ...mounts.defaults };
    for (const [key, fallback] of Object.entries(config)) {
        const input = fields[key];
        if (!input) continue;
        if (typeof fallback === "number") {
            if (!input.validity.valid) return;
            config[key] = input.valueAsNumber;
        } else {
            config[key] = input.type === "checkbox" ? input.checked : input.value;
        }
    }
    try {
        if (config.origin === "skeleton") config.originOffset = session.originOffset;
        session.draft = mounts.makeItem(session.asset, config, session.draft);
        mounts.preview(session.draft, session.original);
        confirm.disabled = false;
        status.classList.remove("error");
        const missing = session.asset.source.missingRegions;
        status.textContent = missing?.length
            ? window.t("status.missingRegions", { regions: missing.join(", ") })
            : t("preview");
    } catch (error) {
        showError(error);
    }
}

function showError(error) {
    confirm.disabled = true;
    status.classList.add("error");
    status.textContent = error.message || String(error);
}

async function selectResource() {
    const editor = session;
    const request = ++editor.request;
    editor.browsing = false;
    const group = window.spineFileGroups.find(g => g.displayName === fields.resource.value);
    mounts.preview(null);
    if (editor.asset) mounts.release(editor.asset);
    editor.asset = editor.draft = null;
    fields.animation.replaceChildren();
    fields.skin.replaceChildren();
    confirm.disabled = true;
    status.textContent = t("loading");
    status.classList.remove("error");
    try {
        const asset = await mounts.acquire(group);
        if (editor !== session || request !== editor.request) {
            mounts.release(asset);
            return;
        }
        editor.asset = asset;
        const { animations, skins } = asset.source.data;
        const saved = editor.original?.asset.group === group ? editor.original.config : null;
        choices(fields.animation, animations.map(a => a.name), saved?.animation ?? animations[0]?.name ?? "", t("setup"));
        choices(fields.skin, skins.map(s => s.name).filter(n => n !== "default"), saved?.skin || "", t("defaultSkin"));
        updatePreview();
    } catch (error) {
        if (session === editor && request === editor.request && error.name !== "AbortError") showError(error);
    }
}

function edit(original = null) {
    feedback();
    const config = original?.config || { ...mounts.defaults, bone: window.viewerConfig.highlightBone };
    session = { original, request: 0, originOffset: config.originOffset };
    byId("title").textContent = t(original ? "edit" : "add");
    confirm.textContent = t(original ? "apply" : "confirm");
    choices(fields.bone, window.skeleton.bones.map(b => b.data.name), config.bone);
    resources(config.resource);
    for (const input of form.querySelectorAll("input[name]")) {
        if (input.type === "checkbox") input.checked = config[input.name];
        else input.value = config[input.name];
    }
    fields.origin.value = config.origin;
    fields.layer.value = config.layer;
    dialog.showModal();
    selectResource();
}

function closeEditor() {
    if (!session) return;
    mounts.preview(null);
    if (session.asset) mounts.release(session.asset);
    session = null;
    dialog.close();
}

byId("add").onclick = () => edit();
byId("cancel").onclick = byId("close").onclick = closeEditor;
dialog.oncancel = event => { event.preventDefault(); closeEditor(); };
dialog.onkeydown = event => event.stopPropagation();
form.oninput = event => {
    if (event.target === fields.origin || event.target === fields.bone) {
        session.originOffset = fields.origin.value === "skeleton"
            ? mounts.originOffsetFor(fields.bone.value) : undefined;
    }
    if (event.target === fields.resource) selectResource();
    else if (event.target.name) updatePreview();
};
form.onsubmit = event => {
    event.preventDefault();
    if (confirm.disabled || !session?.draft) return;
    const { original, draft } = session;
    draft.config.visible = original?.config.visible ?? true;
    mounts.replace(original, draft);
    session.asset = null; // The committed item now owns this reference.
    closeEditor();
    window.viewerConfig.highlightBone = draft.config.bone;
    refresh(draft.bone);
};

byId("browse").onclick = () => byId("files").click();
byId("files").onchange = async event => {
    const editor = session;
    const files = Array.from(event.target.files);
    event.target.value = "";
    if (!files.length || !editor) return;
    const request = ++editor.request;
    editor.browsing = true;
    confirm.disabled = true;
    status.textContent = t("loading");
    try {
        const added = await window.handleFiles(files, [], { keepCurrent: true });
        if (editor !== session || request !== editor.request) return;
        resources(added?.[0].displayName || fields.resource.value);
        selectResource();
    } catch (error) {
        if (editor === session && request === editor.request) {
            editor.browsing = false;
            showError(error);
        }
    }
};

function createRow(item) {
    const { config } = item;
    const line = document.createElement("div");
    line.className = "attachment-row";
    const action = (key, label, callback) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "attachment-" + key;
        button.title = t(key) + " · " + config.resource;
        button.setAttribute("aria-label", button.title);
        button.textContent = label;
        button.onclick = callback;
        line.appendChild(button);
        return button;
    };
    const label = config.resource + " · " + (config.animation || t("setup"));
    const editButton = action("edit", label, () => edit(item));
    editButton.title = t("edit") + " · " + label;
    const visibility = action("hide", "", () => {
        config.visible = !config.visible;
        syncVisibility();
    });
    function syncVisibility() {
        line.classList.toggle("is-hidden", !config.visible);
        visibility.textContent = t(config.visible ? "hide" : "show");
        visibility.title = visibility.textContent + " · " + config.resource;
        visibility.setAttribute("aria-label", visibility.title);
    }
    syncVisibility();
    action("remove", "×", () => {
        mounts.replace(item, null);
        if (!mounts.items.length) drafts.delete(mounts.primaryGroup());
        feedback();
        refresh();
    });
    return line;
}

byId("save").onclick = () => {
    const setup = mounts.saveSetup();
    const blob = new Blob([JSON.stringify(setup, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = mounts.primaryGroup().name + ".attachments.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

byId("load").onclick = () => byId("file").click();
byId("file").onchange = event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file || importing) return;
    if (mounts.items.length && !window.confirm(t("replace"))) return;
    return restoreAttachments(async () => JSON.parse(await file.text()));
};

async function restoreAttachments(readSetup) {
    const request = {};
    importing = request;
    const group = document.getElementById("bone-group");
    group.inert = true;
    feedback(t("loading"));
    try {
        const setup = await readSetup();
        if (importing !== request || !mounts.primaryGroup()) return;
        await mounts.restoreSetup(setup);
        if (importing !== request) return;
        // 加载失败或被切换打断时保留旧草稿，成功后由下一次卸载重新保存。
        drafts.delete(mounts.primaryGroup());
        refresh();
        feedback(t("loaded", { n: mounts.items.length }));
    } catch (error) {
        if (error.name !== "AbortError" && importing === request) {
            feedback(error instanceof SyntaxError ? t("invalid") : error.message, true);
        }
    } finally {
        if (importing === request) {
            importing = null;
            group.inert = false;
        }
    }
}

window.spineAttachments = {
    remember() {
        const group = mounts.primaryGroup();
        if (!group || !window.skeleton) return;
        if (mounts.items.length) drafts.set(group, mounts.saveSetup());
    },
    resume() {
        const setup = drafts.get(mounts.primaryGroup());
        if (setup) return restoreAttachments(() => setup);
    },
    draw: mounts.draw,
    createRow,
    hasItems: () => !!(mounts.items.length || session),
    byBone() {
        const map = new Map();
        for (const item of mounts.items) {
            if (!map.has(item.bone)) map.set(item.bone, []);
            map.get(item.bone).push(item);
        }
        return map;
    },
    clear() {
        importing = null;
        document.getElementById("bone-group").inert = false;
        closeEditor();
        mounts.clear();
        feedback();
        refresh();
    }
};
