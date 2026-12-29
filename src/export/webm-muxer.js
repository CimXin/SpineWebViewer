/**
 * 内嵌 Mini WebM Muxer (解决内网/离线无法加载插件的问题)
 * 支持 VP9 + AlphaMode = 1 (Unity 透明视频专用)
 */
export class WebMMuxer {
    constructor(options) {
        this.target = options.target || 'buffer';
        this.width = options.video.width;
        this.height = options.video.height;
        this.alpha = options.video.alpha || false;
        this.codec = options.video.codec || 'V_VP9'; // 'V_VP8' or 'V_VP9'
        
        this.chunks = [];
        this.frameDuration = 1000 / (options.video.frameRate || 30);
        this.duration = 0;
    }

    addVideoChunk(chunk, meta) {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        this.chunks.push({
            data: data,
            isKey: chunk.type === 'key',
            timestamp: chunk.timestamp / 1000 // us -> ms
        });
        if (this.chunks.length > 0) {
            this.duration = this.chunks[this.chunks.length - 1].timestamp + this.frameDuration;
        }
    }

    finalize() {
        const EBML = [
            { id: 0x1a45dfa3, data: [ // EBML Header
                { id: 0x4286, data: 1 }, // EBMLVersion
                { id: 0x42f7, data: 1 }, // EBMLReadVersion
                { id: 0x42f2, data: 4 }, // EBMLMaxIDLength
                { id: 0x42f3, data: 8 }, // EBMLMaxSizeLength
                { id: 0x4282, data: "webm" }, // DocType
                { id: 0x4287, data: 4 }, // DocTypeVersion
                { id: 0x4285, data: 2 }  // DocTypeReadVersion
            ]}
        ];

        const Segment = [
            { id: 0x1549a966, data: [ // Info
                { id: 0x2ad7b1, data: 1000000 }, // TimecodeScale (1ms)
                { id: 0x4d80, data: "SpineUniversal" }, // MuxingApp
                { id: 0x5741, data: "SpineUniversal" }, // WritingApp
                { id: 0x4489, data: this.duration } // Duration (float)
            ]},
            { id: 0x1654ae6b, data: [ // Tracks
                { id: 0xae, data: [ // TrackEntry
                    { id: 0xd7, data: 1 }, // TrackNumber
                    { id: 0x73c5, data: 1 }, // TrackUID
                    { id: 0x9c, data: 0 }, // FlagLacing
                    { id: 0x22b59c, data: "eng" }, // Language
                    { id: 0x86, data: this.codec }, // CodecID
                    { id: 0x83, data: 1 }, // TrackType (Video)
                    { id: 0xe0, data: [ // Video
                        { id: 0xb0, data: this.width }, // PixelWidth
                        { id: 0xba, data: this.height }, // PixelHeight
                        this.alpha ? { id: 0x53c0, data: 1 } : null // AlphaMode: 1 (Key for Unity!)
                    ].filter(x=>x)}
                ]}
            ]}
        ];

        const Clusters = [];
        let currentCluster;
        let baseTime;
        for (const chunk of this.chunks) {
            const time = Math.round(chunk.timestamp);
            // SimpleBlock 的相对时间是有符号 16 位整数。
            if (!currentCluster || chunk.isKey || time - baseTime > 32767 || time - baseTime < -32768) {
                baseTime = time;
                currentCluster = { id: 0x1f43b675, data: [{ id: 0xe7, data: baseTime }] };
                Clusters.push(currentCluster);
            }
            const relative = time - baseTime;
            // 帧头和负载是连续字节。数组只用于嵌套 EBML 元素。
            const block = new Uint8Array(4 + chunk.data.byteLength);
            block.set([0x81, relative >> 8, relative, chunk.isKey ? 0x80 : 0]);
            block.set(chunk.data, 4);
            currentCluster.data.push({ id: 0xa3, data: block });
        }

        // 序列化 EBML
        const buffer = this.serialize([ ...EBML, { id: 0x18538067, data: [ ...Segment, ...Clusters ] } ]); // Segment ID
        return new Blob([buffer], { type: 'video/webm' });
    }

    serialize(nodes) {
        const parts = [];
        nodes.forEach(node => {
            if (!node) return;
            
            // ID
            let id = node.id;
            let idBytes = [];
            while (id > 0 || idBytes.length === 0) {
                idBytes.unshift(id & 0xff);
                id = id >>> 8;
            }
            parts.push(new Uint8Array(idBytes));
            
            // Data
            let data = node.data;
            if (Array.isArray(data)) {
                // Recursive
                const childData = this.serialize(data);
                data = childData;
            } else if (typeof data === 'string') {
                data = new TextEncoder().encode(data);
            } else if (typeof data === 'number') {
                // Float (Duration) or Int
                // 这里为了简单，除了 Duration 用 float，其他都当 Int/VINT 处理？
                // EBML 定义比较严格。
                // 这里的 data 我们假设如果是 number 且 id 是 Duration (0x4489)，则是 Float64
                if (node.id === 0x4489) {
                    const view = new DataView(new ArrayBuffer(8));
                    view.setFloat64(0, data); // Big Endian? EBML floats are big endian
                    data = new Uint8Array(view.buffer);
                } else {
                    // Int / Uint
                    let v = Math.floor(data);
                    let vBytes = [];
                    // 最小字节数
                    do {
                        vBytes.unshift(v & 0xff);
                        v = v >>> 8;
                    } while (v > 0);
                    data = new Uint8Array(vBytes);
                }
            }
            
            parts.push(this.encodeVINT(data.byteLength));
            parts.push(data);
        });
        
        // Concat all
        let totalLen = parts.reduce((a, b) => a + b.byteLength, 0);
        let res = new Uint8Array(totalLen);
        let offset = 0;
        parts.forEach(p => {
            res.set(p, offset);
            offset += p.byteLength;
        });
        return res;
    }

    encodeVINT(value) {
        // n 字节有 7n 个有效位。全 1 表示未知长度，不能用作数据长度。
        let length = 1;
        while (value >= 2 ** (length * 7) - 1) length++;
        const bytes = new Uint8Array(length);
        for (let i = length - 1; i >= 0; i--) {
            bytes[i] = value & 0xff;
            value = Math.floor(value / 256);
        }
        bytes[0] |= 0x80 >> (length - 1);
        return bytes;
    }
}
