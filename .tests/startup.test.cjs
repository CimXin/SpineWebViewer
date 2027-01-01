const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const read = path => readFileSync(join(__dirname, "..", path), "utf8");
const bootstrap = read("index.html").match(/<script id="file-input-bootstrap">([\s\S]*?)<\/script>/)[1];
const flush = () => new Promise(resolve => setImmediate(resolve));

function createPage() {
    const events = {};
    const status = {};
    const page = vm.createContext({
        document: {
            documentElement: { lang: "zh-CN" },
            getElementById: () => status,
            addEventListener: (type, listener) => { events[type] = listener; },
        },
        console: { error() {} },
    });
    page.window = page;
    vm.runInContext(bootstrap, page);

    function drop(files, items = []) {
        const dataTransfer = { files: files.slice(), items };
        for (const type of ["dragover", "drop"]) {
            let prevented = false;
            events[type]({ dataTransfer, preventDefault() { prevented = true; } });
            assert.ok(prevented, type);
        }
        // 浏览器结束 drop 事件后不再允许读取拖放数据。
        dataTransfer.files.length = 0;
        dataTransfer.items.length = 0;
    }
    return { page, status, events, drop };
}

const files = name => ["json", "atlas", "png"].map(ext => ({ name: name + "." + ext }));

test("启动时接收文件、分批读取目录和选择器输入，失败后继续，重拖不重复加载", async () => {
    const { page, events, drop } = createPage();
    const loads = [], messages = [];
    drop(files("first"));
    drop([], [{ webkitGetAsEntry: () => ({ isFile: true, file: (_, fail) => fail(new Error("unreadable")) }) }]);
    const children = files("second").map(file => ({ isFile: true, file: ok => ok(file) }));
    drop([], [{ webkitGetAsEntry: () => ({
        name: "folder", isDirectory: true,
        createReader: () => ({ readEntries: ok => ok(children.splice(0, 2)) }),
    }) }]);
    const input = { id: "folder-input", files: files("third"), value: "chosen" };
    events.change({ target: input });
    assert.equal(input.value, "");
    input.files.length = 0;

    vm.runInContext(read("src/files/file-handler.js"), page);
    page.readFileAsText = async () => "";
    page.renderSpineFileList = () => {};
    page.t = key => key;
    page.log = (_, key) => messages.push(key);
    await flush();
    assert.equal(page.spineFileGroups, undefined);

    page.loadSpineGroup = group => loads.push(group[0].name);
    page.enableFileImports();
    events.DOMContentLoaded();
    await flush();
    assert.deepEqual(loads, ["first.json", "second.json", "third.json"]);
    assert.equal(page.spineFileGroups[1].identityName, "folder/second");
    assert.ok(messages.includes("file.openFail"));
    drop(files("first"));
    await flush();
    assert.equal(messages.at(-1), "file.dup");
    assert.equal(loads.length, 3);
});

test("启动失败时提示刷新并继续阻止浏览器打开拖入的文件", async () => {
    const { page, events, status, drop } = createPage();
    drop(files("early"));
    events.DOMContentLoaded();
    assert.match(status.textContent, /初始化失败/);
    const loads = [];
    page.handleFiles = batch => loads.push(batch);
    drop(files("late"));
    await flush();
    assert.equal(loads.length, 0);
});

test("大目录在读取前过滤无关文件，子目录共享并发上限并跳过坏文件", async () => {
    const { page } = createPage();
    vm.runInContext(read("src/files/file-handler.js"), page);
    const warnings = [];
    let peak = 0, pending = 0, calls = 0;
    page.t = (key, args) => args?.paths || key;
    page.alert = msg => warnings.push(msg);
    page.renderSpineFileList = page.loadSpineGroup = page.log = () => {};
    page.readFileAsText = async () => "";
    function entry(name) {
        return { name, isFile: true, file(ok, fail) {
            calls++;
            peak = Math.max(peak, ++pending);
            setImmediate(() => {
                pending--;
                if (name === "bad.atlas") fail(new Error("denied"));
                else ok({ name });
            });
        } };
    }
    const folders = Array.from({ length: 12 }, (_, i) => ({
        name: "child" + i, isDirectory: true,
        createReader() {
            const children = files("hero").map(file => entry(file.name));
            return { readEntries: ok => ok(children.splice(0, 2)) };
        },
    }));
    const ignored = Array.from({ length: 1000 }, (_, i) => entry(i + ".txt"));
    const groups = await page.handleFiles([], [...ignored, ...folders, entry("bad.atlas")]);
    assert.equal(calls, 37);
    assert.ok(peak <= 8 && peak > 1);
    assert.equal(groups.length, 12);
    assert.equal(groups[0].displayName, "child0/hero");
    assert.deepEqual(warnings, ["bad.atlas"]);
});
