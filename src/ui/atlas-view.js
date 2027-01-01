import { stageLayers } from "../viewer/picking.js";
import { pageImage, regionRect, restoreRegion } from "../viewer/picking-geometry.js";

window.registerStrings({
    "atlas.title": "图集查看器", "atlas.resource": "资源", "atlas.page": "图集页",
    "atlas.search": "搜索区域名称", "atlas.none": "没有匹配的区域", "atlas.close": "关闭",
    "atlas.fit": "适应窗口", "atlas.bounds": "显示边界", "atlas.position": "图集坐标",
    "atlas.trim": "裁剪尺寸", "atlas.source": "原图尺寸", "atlas.rotate": "打包旋转",
    "atlas.offset": "偏移（左、下）", "atlas.locate": "在舞台定位", "atlas.export": "导出还原 PNG",
    "atlas.inactive": "当前姿势未显示此区域", "atlas.failed": "图像导出失败",
    "atlas.noPage": "当前文件没有可用图集"
}, {
    "atlas.title": "Atlas inspector", "atlas.resource": "Resource", "atlas.page": "Atlas page",
    "atlas.search": "Search region names", "atlas.none": "No matching regions", "atlas.close": "Close",
    "atlas.fit": "Fit", "atlas.bounds": "Outlines", "atlas.position": "Atlas X / Y",
    "atlas.trim": "Trimmed size", "atlas.source": "Original size", "atlas.rotate": "Packed rotation",
    "atlas.offset": "Left / bottom", "atlas.locate": "Show on stage", "atlas.export": "Export restored PNG",
    "atlas.inactive": "This region is not visible in the current pose.", "atlas.failed": "Failed to export image",
    "atlas.noPage": "No atlas available"
});
const t = key => window.t("atlas." + key);
const modal = document.createElement("dialog");
modal.id = "atlas-dialog";
modal.setAttribute("aria-labelledby", "atlas-title");
modal.innerHTML = `
    <header>
        <h2 id="atlas-title" data-i18n="atlas.title"></h2>
        <select id="atlas-resource" data-i18n-aria="atlas.resource"></select>
        <select id="atlas-page" data-i18n-aria="atlas.page"></select>
        <button id="atlas-close" data-i18n-aria="atlas.close">×</button>
    </header>
    <div class="atlas-body">
        <section class="atlas-browser">
            <div class="atlas-toolbar">
                <output id="atlas-dimensions"></output>
                <label><input id="atlas-outlines" type="checkbox" checked><span data-i18n="atlas.bounds"></span></label>
                <button id="atlas-fit" data-i18n="atlas.fit"></button><button id="atlas-actual">100%</button>
            </div>
            <div id="atlas-scroll"><canvas id="atlas-map" class="atlas-checks"></canvas></div>
        </section>
        <aside>
            <div class="atlas-search"><input id="atlas-search" type="text" data-i18n-placeholder="atlas.search"
                data-i18n-aria="atlas.search" autocomplete="off"><output id="atlas-count"></output></div>
            <div id="atlas-regions"></div>
            <section class="atlas-region">
                <strong id="atlas-name"></strong>
                <div class="atlas-fields">
                    <canvas class="atlas-checks" id="atlas-thumb" width="208" height="208"></canvas>
                    <dl>
                        <dt data-i18n="atlas.position"></dt><dd id="atlas-xy"></dd>
                        <dt data-i18n="atlas.trim"></dt><dd id="atlas-trim"></dd>
                        <dt data-i18n="atlas.source"></dt><dd id="atlas-source"></dd>
                        <dt data-i18n="atlas.rotate"></dt><dd id="atlas-angle"></dd>
                        <dt data-i18n="atlas.offset"></dt><dd id="atlas-offset"></dd>
                    </dl>
                </div>
                <p id="atlas-note" role="status"></p>
                <div class="atlas-actions">
                    <button id="atlas-locate" data-i18n="atlas.locate"></button>
                    <button id="atlas-export" data-i18n="atlas.export"></button>
                </div>
            </section>
        </aside>
    </div>`;
document.body.appendChild(modal);

const el = id => document.getElementById("atlas-" + id);
const resource = el("resource"), page = el("page"), search = el("search");
const map = el("map"), scroll = el("scroll"), list = el("regions");
let sources = [], layer = null, image = null, regions = [], selected = null;
let actualSize = false;

function drawMap() {
    if (!image || !modal.open) return;
    const zoom = actualSize ? 1 : Math.min(scroll.clientWidth / image.width, scroll.clientHeight / image.height);
    const width = Math.max(1, Math.floor(image.width * zoom));
    const height = Math.max(1, Math.floor(image.height * zoom));
    if (map.width !== width) map.width = width;
    if (map.height !== height) map.height = height;
    const ctx = map.getContext("2d");
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    function outline(region) {
        const rect = regionRect(region);
        ctx.strokeRect(rect.x * width / image.width, rect.y * height / image.height,
            rect.width * width / image.width, rect.height * height / image.height);
    }
    if (el("outlines").checked) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = "#1119";
        regions.forEach(outline);
    }
    if (selected) {
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#111";
        outline(selected);
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#00ffda";
        outline(selected);
    }
    el("dimensions").textContent = image.width + " × " + image.height + " · " + Math.round(zoom * 100) + "%";
    el("actual").setAttribute("aria-pressed", String(actualSize));
    el("fit").setAttribute("aria-pressed", String(!actualSize));
}

function centerRegion() {
    if (!selected || !actualSize) return;
    const rect = regionRect(selected);
    scroll.scrollLeft = rect.x + (rect.width - scroll.clientWidth) / 2;
    scroll.scrollTop = rect.y + (rect.height - scroll.clientHeight) / 2;
}

function updateDetails() {
    const region = selected;
    modal.querySelector(".atlas-region").hidden = !region;
    if (!region) return;
    el("name").textContent = el("name").title = region.name;
    el("xy").textContent = region.x + ", " + region.y;
    el("trim").textContent = region.width + " × " + region.height;
    el("source").textContent = region.originalWidth + " × " + region.originalHeight;
    el("angle").textContent = regionRect(region).degrees + "°";
    el("offset").textContent = region.offsetX + ", " + region.offsetY;
    const thumb = el("thumb");
    const ctx = thumb.getContext("2d");
    ctx.clearRect(0, 0, thumb.width, thumb.height);
    const zoom = Math.min(thumb.width / region.originalWidth, thumb.height / region.originalHeight);
    ctx.save();
    ctx.translate((thumb.width - region.originalWidth * zoom) / 2, (thumb.height - region.originalHeight * zoom) / 2);
    ctx.scale(zoom, zoom);
    restoreRegion(ctx, region, image);
    ctx.restore();
    const visible = layer.skeleton.drawOrder.some(s =>
        s.bone.active !== false && s.color.a > 0 && s.getAttachment()?.region === region);
    el("note").textContent = visible ? "" : t("inactive");
    el("locate").disabled = !visible;
}

function choose(region, center = true) {
    selected = region;
    const prev = list.querySelector('[aria-pressed="true"]');
    prev?.setAttribute("aria-pressed", "false");
    const target = list.querySelector('[data-region="' + regions.indexOf(region) + '"]');
    target?.setAttribute("aria-pressed", "true");
    target?.scrollIntoView({ block: "nearest" });
    updateDetails();
    drawMap();
    if (center) centerRegion();
}

function filter(preferred) {
    const q = search.value.trim().toLowerCase();
    const rows = document.createDocumentFragment();
    let first, count = 0, hasPreferred = false;
    regions.forEach((region, i) => {
        if (!region.name.toLowerCase().includes(q)) return;
        first ??= region;
        hasPreferred ||= region === preferred;
        count++;
        const row = document.createElement("button");
        row.dataset.region = i;
        row.textContent = row.title = region.name + (region.index >= 0 ? " [" + region.index + "]" : "");
        rows.appendChild(row);
    });
    list.replaceChildren(rows);
    if (!count) list.textContent = t("none");
    el("count").textContent = count + " / " + regions.length;
    choose(hasPreferred ? preferred : first);
}

function showPage(preferred) {
    const current = layer.atlas.pages[page.selectedIndex];
    image = pageImage(current);
    regions = layer.atlas.regions.filter(region => region.page === current);
    search.value = "";
    scroll.scrollTop = scroll.scrollLeft = 0;
    filter(preferred);
}

function showResource(preferred) {
    layer = sources[resource.selectedIndex];
    page.replaceChildren(...layer.atlas.pages.map((p, i) => new Option(p.name, String(i))));
    page.selectedIndex = Math.max(0, layer.atlas.pages.indexOf(preferred?.page));
    showPage(preferred);
}

function open(hit = null) {
    sources = stageLayers().filter(source => source.atlas?.pages.length);
    if (!sources.length) return alert(t("noPage"));
    resource.replaceChildren(...sources.map((source, i) => new Option(source.label, String(i))));
    resource.selectedIndex = Math.max(0, sources.findIndex(s => s.skeleton === (hit?.skeleton || window.skeleton)));
    actualSize = false;
    window.applyI18n(modal);
    modal.showModal();
    showResource(hit?.slot.getAttachment()?.region);
    search.focus();
}

function download() {
    if (!selected) return;
    const region = selected;
    const canvas = document.createElement("canvas");
    canvas.width = region.originalWidth;
    canvas.height = region.originalHeight;
    const ctx = canvas.getContext("2d");
    restoreRegion(ctx, region, image);
    canvas.toBlob(blob => {
        if (!blob) return alert(t("failed"));
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = region.name.replace(/[<>:"/\\|?*]/g, "_") + (region.index >= 0 ? "_" + region.index : "") + ".png";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
}

map.onclick = e => {
    const rect = map.getBoundingClientRect();
    const x = (e.clientX - rect.left) * image.width / rect.width;
    const y = (e.clientY - rect.top) * image.height / rect.height;
    const hit = regions.find(region => {
        const r = regionRect(region);
        return x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;
    });
    if (!hit) return;
    if (search.value) {
        search.value = "";
        filter(hit);
    } else choose(hit, false);
};
list.onclick = e => {
    const i = e.target.closest("[data-region]")?.dataset.region;
    if (i != null) choose(regions[i]);
};
el("locate").onclick = () => {
    if (selected && window.stagePicker.selectRegion(layer, selected)) modal.close();
    else updateDetails();
};
el("export").onclick = download;
el("close").onclick = () => modal.close();
el("fit").onclick = () => { actualSize = false; drawMap(); };
el("actual").onclick = () => { actualSize = true; drawMap(); centerRegion(); };
el("outlines").onchange = drawMap;
search.oninput = () => filter(selected);
resource.onchange = () => showResource();
page.onchange = () => showPage();
modal.onkeydown = event => event.stopPropagation();
modal.onclose = () => {
    if (modal.open) return;
    sources = regions = [];
    selected = layer = image = null;
    list.replaceChildren();
    map.width = map.height = 1;
};
window.addEventListener("viewer-cleared", () => modal.close());
window.addEventListener("resize", drawMap);
window.addEventListener("viewer-language", () => {
    if (modal.open) updateDetails();
});

window.atlasView = { open };
document.getElementById("tool-atlas").onclick = () => open(window.stagePicker.selection);
