function bootBoneTree() {
    const byId = (id) => document.getElementById(id);
    const tree = byId("bone-tree");
    const ui = byId("ui");
    const group = byId("bone-group");
    const toggle = byId("bone-group-toggle");
    const maximize = byId("bone-maximize");
    const search = byId("bone-search");
    const foldAll = byId("bone-fold-all");
    const skin = byId("bone-skin-toggle");
    const empty = document.createElement("div");
    empty.className = "bone-tree-empty";

    let skeleton = null;
    let selected = null;
    let maximized = false;
    let panelScroll = 0;
    let beforeSearch = null;
    let beforeMaximize = null;
    const rows = [];

    function syncSelection() {
        const name = window.viewerConfig.highlightBone;
        const next = name ? rows.find((row) => row.name === name) : null;
        if (selected !== next) {
            if (selected) {
                selected.button.classList.remove("active");
                selected.button.setAttribute("aria-pressed", "false");
            }
            selected = next;
            if (selected) {
                selected.button.classList.add("active");
                selected.button.setAttribute("aria-pressed", "true");
            }
        }
        if (name && skeleton && !selected) window.viewerConfig.highlightBone = null;

        const tools = window.debugTools;
        const bar = byId("bone-skin-bar");
        bar.hidden = !selected || !tools;
        if (bar.hidden) return;
        const label = byId("bone-skin-label");
        const note = byId("bone-skin-note");
        const direct = tools.isBoneSkinHidden(name);
        label.textContent = window.t("hier.skinOf", { name });
        label.title = selected.button.title;
        skin.textContent = window.t(direct ? "hier.showSkin" : "hier.hideSkin");
        skin.title = window.t("hier.skinTip");
        skin.setAttribute("aria-pressed", String(direct));
        note.hidden = !tools.ancestorHidesSkin(selected.bone);
        note.textContent = note.title = window.t("hier.skinAncestor");
    }

    function revealSelection() {
        if (!selected || !selected.button.offsetHeight) return;
        const box = tree.getBoundingClientRect();
        const rect = selected.button.getBoundingClientRect();
        if (rect.top < box.top || rect.bottom > box.bottom) {
            tree.scrollTop += rect.top - box.top - (box.height - rect.height) / 2;
        }
    }

    function treePosition() {
        return { top: tree.scrollTop, left: tree.scrollLeft, selected };
    }

    function restorePosition(position) {
        if (!position) return;
        tree.scrollTop = position.top;
        tree.scrollLeft = position.left;
        if (selected !== position.selected) revealSelection();
    }

    function setBranch(row, branch) {
        const marker = document.createElement(branch ? "button" : "span");
        marker.className = branch ? "bone-branch" : "bone-leaf";
        if (row.marker) row.marker.replaceWith(marker);
        else row.line.appendChild(marker);
        row.marker = marker;
        row.arrow = branch ? marker : null;
        row.folded = false;
        if (!branch) {
            row.children?.remove();
            row.children = null;
            return;
        }
        marker.type = "button";
        marker.onclick = () => {
            row.folded = !row.folded;
            filterTree();
        };
        row.children = document.createElement("ul");
        row.li.appendChild(row.children);
    }

    function syncAttachments(row, attached, reveal) {
        if (!attached.length && !row.mounts) return;
        row.mounts?.remove();
        row.count?.remove();
        row.mounts = row.count = null;
        if (!attached.length) {
            if (!row.children.childElementCount) setBranch(row, false);
            return;
        }
        if (!row.children) setBranch(row, true);
        row.count = document.createElement("span");
        row.count.className = "attachment-count";
        row.count.textContent = String(attached.length);
        row.line.appendChild(row.count);
        row.mounts = document.createElement("li");
        row.children.prepend(row.mounts);
        for (const item of attached) row.mounts.appendChild(window.spineAttachments.createRow(item));
        if (reveal) {
            for (let node = row; node; node = node.parent) node.folded = false;
        }
    }

    function buildTree(bones) {
        const list = document.createElement("ul");
        const used = new Set();
        const children = new Map();
        for (const bone of bones) {
            if (!children.has(bone.parent)) children.set(bone.parent, []);
            children.get(bone.parent).push(bone);
        }

        function appendBone(ul, bone, parent) {
            if (used.has(bone)) return;
            used.add(bone);
            const name = bone.data?.name || bone.name || "";
            const li = document.createElement("li");
            const line = document.createElement("div");
            line.className = "bone-tree-row";
            const kids = bone.children?.length ? bone.children : children.get(bone);
            const button = document.createElement("button");
            button.type = "button";
            button.className = "bone-tree-node";
            button.textContent = name || "(unnamed)";
            button.title = parent ? parent.button.title + " / " + name : name;
            button.setAttribute("aria-pressed", "false");
            button.onclick = () => {
                window.stagePicker?.clearPart();
                window.viewerConfig.highlightBone = window.viewerConfig.highlightBone === name ? null : name;
                syncSelection();
            };
            button.ondblclick = () => window.stagePicker?.focusBone(bone);
            li.appendChild(line);
            ul.appendChild(li);
            const row = { bone, name, parent, li, line, button };
            rows.push(row);
            setBranch(row, kids?.length > 0);
            line.appendChild(button);
            kids?.forEach((child) => appendBone(row.children, child, row));
        }

        for (const bone of bones) if (!bone.parent) appendBone(list, bone, null);
        for (const bone of bones) if (!used.has(bone)) appendBone(list, bone, null);
        tree.replaceChildren(list, empty);
    }

    function filterTree() {
        const query = search.value.trim().toLowerCase();
        let count = 0;
        let branches = 0;
        let folded = false;
        // Searching reveals the paths temporarily, without changing the user's folds.
        const visible = new Set();
        for (const row of rows) {
            if (query && !row.name.toLowerCase().includes(query)) continue;
            count++;
            for (let node = row; node && !visible.has(node); node = node.parent) visible.add(node);
        }
        for (const row of rows) {
            row.li.hidden = !visible.has(row);
            if (!row.arrow) continue;
            branches++;
            folded = folded || row.folded;
            row.children.hidden = !query && row.folded;
            row.arrow.disabled = !!query;
            row.arrow.setAttribute("aria-expanded", String(!row.children.hidden));
            const key = row.children.hidden ? "hier.expand" : "hier.collapse";
            row.arrow.setAttribute("aria-label", window.t(key, { name: row.name }));
        }
        empty.hidden = count > 0;
        empty.textContent = window.t(rows.length ? "hier.noResults" : "hier.empty");
        byId("bone-count").textContent = query ? count + " / " + rows.length : String(count);
        foldAll.disabled = !!query || !branches;
        foldAll.textContent = window.t(folded ? "hier.expandAll" : "hier.collapseAll");
    }

    function onSearch() {
        if (search.value.trim()) {
            if (!beforeSearch) beforeSearch = treePosition();
            filterTree();
            tree.scrollTop = tree.scrollLeft = 0;
        } else {
            filterTree();
            restorePosition(beforeSearch);
            beforeSearch = null;
        }
    }

    function syncMode() {
        byId("bone-maximize-label").textContent = window.t(maximized ? "hier.restore" : "hier.maximize");
        maximize.setAttribute("aria-pressed", String(maximized));
        toggle.disabled = maximized;
    }

    function changeMode() {
        if (!maximized) {
            panelScroll = ui.scrollTop;
            beforeMaximize = treePosition();
        }
        maximized = !maximized;
        ui.classList.toggle("bone-maximized", maximized);
        syncMode();
        ui.scrollTop = maximized ? 0 : panelScroll;
        restorePosition(beforeMaximize);
    }

    if (group) {
        toggle.onclick = () => {
            const open = group.classList.toggle("open");
            toggle.setAttribute("aria-expanded", String(open));
            if (open) revealSelection();
        };
        maximize.onclick = changeMode;
        search.addEventListener("input", onSearch);
        foldAll.onclick = () => {
            const fold = !rows.some((row) => row.folded);
            for (const row of rows) if (row.arrow) row.folded = fold;
            filterTree();
            if (!fold) revealSelection();
        };
        document.addEventListener("keydown", (event) => {
            if (event.key !== "Escape" || event.isComposing) return;
            if (group.contains(event.target) && search.value) {
                event.preventDefault();
                search.value = "";
                onSearch();
            } else if (maximized) {
                event.preventDefault();
                changeMode();
            }
        });
    }
    skin.addEventListener("click", () => {
        if (!selected) return;
        const name = selected.name;
        const tools = window.debugTools;
        tools.setBoneSkinHidden(name, !tools.isBoneSkinHidden(name));
    });

    window.selectViewerBone = function (bone) {
        if (!bone) {
            window.viewerConfig.highlightBone = null;
            syncSelection();
            return;
        }
        const row = rows.find(item => item.bone === bone);
        if (!row) return;
        window.viewerConfig.highlightBone = row.name;
        if (search && row.li.hidden) {
            search.value = "";
            beforeSearch = null;
        }
        for (let parent = row.parent; parent; parent = parent.parent) parent.folded = false;
        if (group) {
            group.classList.add("open");
            toggle.setAttribute("aria-expanded", "true");
        }
        filterTree();
        syncSelection();
        revealSelection();
        row.button.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        window.animControl?.invalidate();
    };

    window.refreshBoneTree = function (revealAttachment) {
        if (skeleton !== window.skeleton) {
            if (skeleton) window.viewerConfig.highlightBone = null;
            skeleton = window.skeleton;
            selected = null;
            rows.length = 0;
            if (search) search.value = "";
            beforeSearch = beforeMaximize = null;
            buildTree(skeleton?.bones || []);
            tree.scrollTop = tree.scrollLeft = 0;
        }
        const mounts = window.spineAttachments?.byBone();
        for (const row of rows) {
            if (mounts) syncAttachments(row, mounts.get(row.bone) || [], row.bone === revealAttachment);
            const hidden = window.debugTools.boneHidesSkin(row.bone);
            row.button.classList.toggle("skin-hidden", hidden);
            if (hidden && !row.mark) {
                row.mark = document.createElement("span");
                row.mark.className = "bone-skin-mark";
                row.button.appendChild(row.mark);
            }
            if (row.mark) {
                row.mark.hidden = !hidden;
                row.mark.textContent = window.t("hier.skinMark");
                row.mark.title = window.t("hier.skinMarkTip");
            }
        }
        syncSelection();
        if (group) {
            if (revealAttachment && search.value && !selected?.name.toLowerCase().includes(search.value.trim().toLowerCase())) {
                search.value = "";
                beforeSearch = null;
            }
            filterTree();
            syncMode();
            if (revealAttachment) selected?.mounts?.lastElementChild?.scrollIntoView({ block: "nearest" });
        }
    };
    window.refreshBoneTree();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootBoneTree);
else bootBoneTree();
