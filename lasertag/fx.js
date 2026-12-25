// Игровой фильтр: шейдер перерисовывает картинку с камеры. Распознавание берёт исходное видео, фильтр ему не мешает.
export const FILTERS = { pubg: "PUBG", comic: "Комикс", off: "Без фильтра" };

const VERT = `attribute vec2 a; varying vec2 p; uniform vec2 part;
void main() { p = .5 + vec2(a.x, -a.y) * .5 * part; gl_Position = vec4(a, 0., 1.); }`;
const FRAG = `precision highp float; varying vec2 p; uniform sampler2D tex; uniform vec2 px, part; uniform float comic;
vec3 at(float x, float y) { return texture2D(tex, p + vec2(x, y) * px).rgb; }
float lum(vec3 c) { return dot(c, vec3(.299, .587, .114)); }
// Самый ровный из четырёх соседних квадратов: мелкий шум камеры пропадает, края остаются, картинка похожа на рендер.
void part4(float sx, float sy, inout float best, inout vec3 res) {
  vec3 m = vec3(0.), s = vec3(0.);
  for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) { vec3 c = at(sx * float(i) * 1.3, sy * float(j) * 1.3); m += c; s += c * c; }
  m /= 9.; s = abs(s / 9. - m * m); float v = s.r + s.g + s.b;
  if (v < best) { best = v; res = m; }
}
void main() {
  float best = 1e3; vec3 c = vec3(0.);
  part4(1., 1., best, c); part4(-1., 1., best, c); part4(1., -1., best, c); part4(-1., -1., best, c);
  vec3 wide = (at(7., 0.) + at(-7., 0.) + at(0., 7.) + at(0., -7.)) * .25;
  vec2 q = (p - .5) / part; float edge = dot(q, q);
  if (comic > .5) {
    float gx = lum(at(1.5, 0.)) - lum(at(-1.5, 0.)), gy = lum(at(0., 1.5)) - lum(at(0., -1.5));
    float l = lum(c), k = (floor(l * 5. + .5)) / 5.; k = mix(l, k, .8);
    c = clamp(c * (k + .04) / (l + .04), 0., 1.);
    c = mix(vec3(lum(c)), c, 1.55); c = c * 1.08 + .02;
    c *= 1. - smoothstep(.09, .24, length(vec2(gx, gy))) * .92;
  } else {
    c += (c - wide) * .45;                                            // местный контраст: предметы «отрываются» от фона
    float l = lum(c);
    c = mix(vec3(l), c, .66);                                         // приглушённые краски
    c = mix(c * vec3(.90, 1.0, .93), c * vec3(1.08, 1.02, .82), smoothstep(.12, .75, l));   // тени зеленее, свет желтее
    c = pow(clamp(c * 1.05, 0., 1.), vec3(.84)); c = mix(c, c * c * (3. - 2. * c), .55);
    c = mix(c, vec3(.80, .76, .60), .07);                             // лёгкая пыль в воздухе
  }
  c *= 1. - edge * .75;
  gl_FragColor = vec4(clamp(c, 0., 1.), 1.);
}`;

export class Fx {
  constructor(canvas, video) {
    this.c = canvas; this.v = video; this.mode = "off"; this.gl = null; this.fresh = true; this.at = 0;
    // Камера даёт около 30 кадров в секунду, а экран до 120: одинаковые кадры не перерисовываем.
    const next = () => { this.fresh = true; video.requestVideoFrameCallback(next); }; if (video.requestVideoFrameCallback) next();
    canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); this.gl = null; canvas.hidden = true; });
    canvas.addEventListener("webglcontextrestored", () => this.init());
  }
  init() {
    try {
      const gl = this.c.getContext("webgl", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
      const pr = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s); }
      gl.bindAttribLocation(pr, 0, "a"); gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw 0;
      gl.useProgram(pr); this.u = Object.fromEntries(["part", "px", "comic"].map(k => [k, gl.getUniformLocation(pr, k)]));
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      this.gl = gl;
    } catch { this.gl = null; this.mode = "off"; }
  }
  // Если шейдер недоступен, остаётся обычное видео.
  set(mode) { this.mode = mode; if (mode !== "off" && !this.gl) this.init(); this.c.hidden = true; }
  hide() { this.c.hidden = true; }
  draw(W, H, now, zoom = 1) {
    const { gl, v, c } = this, vw = v.videoWidth, vh = v.videoHeight;
    if (this.mode === "off" || !gl || !vw || v.readyState < 2) return void (c.hidden = true);
    const s = Math.max(W / vw, H / vh), d = Math.min(devicePixelRatio || 1, 1 / s, 2), cw = Math.round(W * d), ch = Math.round(H * d);
    if (c.width === cw && c.height === ch && !c.hidden && !this.fresh && zoom === this.z && now - this.at < 100) return;
    this.fresh = false; this.at = now; this.z = zoom;
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    try {
      gl.viewport(0, 0, cw, ch); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v);
      gl.uniform2f(this.u.part, W / (vw * s * zoom), H / (vh * s * zoom)); gl.uniform2f(this.u.px, 1 / (vw * zoom), 1 / (vh * zoom)); gl.uniform1f(this.u.comic, this.mode === "comic" ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3); c.hidden = false;
    } catch { this.gl = null; c.hidden = true; }
  }
}
