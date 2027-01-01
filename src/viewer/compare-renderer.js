// 在同一个 WebGL 上下文中比较两次实际渲染。无需逐帧把全屏像素读回 JS。
const vertex = `
attribute vec2 position;
varying vec2 uv;
void main() {
    uv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
}`;

const fragment = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 uv;
uniform sampler2D mainImage;
uniform sampler2D extraImage;
uniform float opacity;
uniform bool difference;
void main() {
    vec4 a = texture2D(mainImage, uv);
    vec4 b = texture2D(extraImage, uv);
    if (!difference) {
        gl_FragColor = mix(a, b, opacity);
        return;
    }
    vec4 gap = abs(a - b);
    float change = max(max(gap.r, gap.g), max(gap.b, gap.a));
    float luma = dot(a.rgb, vec3(0.299, 0.587, 0.114));
    gl_FragColor = change > 0.5 / 255.0
        ? vec4(1.0, 0.13 + 0.64 * change, 0.35, 1.0)
        : vec4(vec3(luma), a.a * 0.55);
}`;

export function createCompositor(gl) {
    const program = gl.createProgram();
    const buffer = gl.createBuffer();
    const textures = [gl.createTexture(), gl.createTexture()];
    const { width, height } = gl.canvas;
    function dispose() {
        gl.deleteProgram(program);
        gl.deleteBuffer(buffer);
        for (const texture of textures) gl.deleteTexture(texture);
    }
    function attach(kind, source) {
        const shader = gl.createShader(kind);
        try {
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
            gl.attachShader(program, shader);
        } finally {
            gl.deleteShader(shader);
        }
    }
    try {
        attach(gl.VERTEX_SHADER, vertex);
        attach(gl.FRAGMENT_SHADER, fragment);
        gl.bindAttribLocation(program, 0, "position");
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        for (const tex of textures) {
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
    } catch (error) {
        dispose();
        throw error;
    }
    const location = name => gl.getUniformLocation(program, name);
    const main = location("mainImage"), extra = location("extraImage");
    const mode = location("difference"), opacity = location("opacity");
    function copy(index) {
        gl.activeTexture(gl.TEXTURE0 + index);
        gl.bindTexture(gl.TEXTURE_2D, textures[index]);
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
    }
    return {
        gl, width, height, dispose,
        capture() {
            copy(0);
            gl.clear(gl.COLOR_BUFFER_BIT);
        },
        present(presentation, ratio) {
            // 两个批次均已结束，画面使用实际 RGBA（含 PMA 和槽混合方式）。
            copy(1);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, textures[0]);
            gl.useProgram(program);
            gl.uniform1i(main, 0);
            gl.uniform1i(extra, 1);
            gl.uniform1i(mode, presentation === "diff" ? 1 : 0);
            gl.uniform1f(opacity, ratio);
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.enableVertexAttribArray(0);
            gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
            gl.disable(gl.BLEND);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            gl.disableVertexAttribArray(0);
            gl.bindBuffer(gl.ARRAY_BUFFER, null);
            gl.useProgram(null);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, null);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, null);
        },
    };
}
