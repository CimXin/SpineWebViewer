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
