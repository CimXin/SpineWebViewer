// 按 gif.js 0.2.0 自带 worker 的消息格式逐帧编码。编码完直接写目录的临时流，
// 最多一张待编码位图，完成或取消都不保留整段动画的 RGBA 或 GIF 数据。
const bayer = [
    [ 0, 48, 12, 60,  3, 51, 15, 63 ],
    [32, 16, 44, 28, 35, 19, 47, 31 ],
    [ 8, 56,  4, 52, 11, 59,  7, 55 ],
    [40, 24, 36, 20, 43, 27, 39, 23 ],
    [ 2, 50, 14, 62,  1, 49, 13, 61 ],
    [34, 18, 46, 30, 33, 17, 45, 29 ],
    [10, 58,  6, 54,  9, 57,  5, 53 ],
    [42, 26, 38, 22, 41, 25, 37, 21 ],
];

function encode(worker, task, signal) {
    return new Promise((resolve, reject) => {
        const cancel = () => reject(signal.reason);
        signal?.addEventListener("abort", cancel, { once: true });
        worker.onmessage = ({ data }) => {
            signal?.removeEventListener("abort", cancel);
            const last = data.data.length - 1;
            data.data[last] = data.data[last].subarray(0, data.cursor);
            resolve(new Blob(data.data, { type: "image/gif" }));
        };
        worker.onerror = worker.onmessageerror = () => {
            signal?.removeEventListener("abort", cancel);
            reject(new Error(window.t("export.encodeFailed")));
        };
        worker.postMessage(task, [task.data.buffer]);
    });
}

export async function streamGif(writable, plan, read, render, checkActive, signal) {
    const { width, height, count, fps } = plan;
    let worker;
    try {
        for (let index = 0; index < count; index++) {
            await render(index);
            checkActive();
            const data = read();
            // GIF 只支持单色透明，采用有序抖动近似半透明边缘。
            for (let y = 0, p = 0; y < height; y++) {
                for (let x = 0; x < width; x++, p += 4) {
                    if (data[p + 3] < (bayer[y % 8][x % 8] + 0.5) * 4) {
                        data[p] = data[p + 2] = 255;
                        data[p + 1] = 0;
                    }
                    data[p + 3] = 255;
                }
            }
            // 延时以 10 ms 为单位，按累计时长取整避免长动画逐帧积累误差。
            const ticks = Math.round((index + 1) * 100 / fps) - Math.round(index * 100 / fps);
            // 创建后立即注册回调，避免等待首帧期间遗漏 worker 脚本加载失败事件。
            worker ??= new Worker((window.__ASSET_BASE__ || "/") + "vendor/gif/gif.worker.js");
            const chunk = await encode(worker, {
                index, last: index === count - 1, delay: ticks * 10, width, height,
                transparent: 0xff00ff, quality: 10, dither: false, globalPalette: false,
                repeat: 0, canTransfer: true, data,
            }, signal);
            checkActive();
            await writable.write(chunk);
        }
    } finally {
        worker?.terminate();
    }
}
