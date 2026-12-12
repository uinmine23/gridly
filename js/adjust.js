// Photo edits (non-destructive): light/colour sliders, blur, sharpness,
// grain, vignette and film-look "styles". The original photo is never
// changed; each frame stores an `adjust` object and the picture is
// processed on the GPU (WebGL) whenever it is drawn or exported.
//
// adjust = { exposure, brightness, contrast, highlights, shadows, warmth,
//            tint, vibrance, saturation, sharpness, blur, blurAngle, grain,
//            vignette, style, styleAmount }   (missing = 0 / none)

export const TOOLS = [
  { key: 'exposure', label: 'Exposure', icon: 'exposure', min: -100, max: 100 },
  { key: 'brightness', label: 'Brightness', icon: 'brightness', min: -100, max: 100 },
  { key: 'contrast', label: 'Contrast', icon: 'contrast', min: -100, max: 100 },
  { key: 'highlights', label: 'Highlights', icon: 'highlights', min: -100, max: 100 },
  { key: 'shadows', label: 'Shadows', icon: 'shadows', min: -100, max: 100 },
  { key: 'warmth', label: 'Warmth', icon: 'warmth', min: -100, max: 100 },
  { key: 'tint', label: 'Tint', icon: 'tint', min: -100, max: 100 },
  { key: 'vibrance', label: 'Vibrance', icon: 'vibrance', min: -100, max: 100 },
  { key: 'saturation', label: 'Saturation', icon: 'saturation', min: -100, max: 100 },
  { key: 'sharpness', label: 'Sharpness', icon: 'sharpness', min: 0, max: 100 },
  { key: 'blur', label: 'Blur', icon: 'blur', min: 0, max: 100, extra: { key: 'blurAngle', label: 'Angle', min: 0, max: 180 } },
  { key: 'grain', label: 'Grain', icon: 'grain', min: 0, max: 100 },
  { key: 'vignette', label: 'Vignette', icon: 'vignette', min: 0, max: 100 },
];

// Film looks. Values use the same scale as the sliders (-1..1 here), plus
// fade (lifted blacks), split toning and black & white.
const S = (o) => ({ exp: 0, contrast: 0, high: 0, shadow: 0, warm: 0, tint: 0, sat: 0, fade: 0, shadowTint: [0, 0, 0], highTint: [0, 0, 0], mono: 0, monoTint: [1, 1, 1], grain: 0, vig: 0, ...o });
export const STYLES = [
  { id: 'none', name: 'Original', p: S({}) },
  { id: 'soft', name: 'Soft', p: S({ contrast: -0.18, fade: 0.14, sat: -0.06, warm: 0.05, high: -0.15 }) },
  { id: 'warmfilm', name: 'Warm Film', p: S({ warm: 0.28, contrast: 0.1, fade: 0.1, sat: -0.05, shadowTint: [0.025, 0.005, -0.03], grain: 0.18 }) },
  { id: 'coolfilm', name: 'Cool Film', p: S({ warm: -0.22, tint: -0.05, fade: 0.1, contrast: 0.05, shadowTint: [-0.02, 0.01, 0.04], grain: 0.15 }) },
  { id: 'golden', name: 'Golden', p: S({ warm: 0.4, exp: 0.05, sat: 0.12, highTint: [0.05, 0.03, -0.04], shadow: 0.1 }) },
  { id: 'faded', name: 'Faded', p: S({ fade: 0.35, contrast: -0.22, sat: -0.22 }) },
  { id: 'matte', name: 'Matte', p: S({ fade: 0.25, contrast: 0.12, shadowTint: [0, 0.02, 0.035], sat: -0.08 }) },
  { id: 'vivid', name: 'Vivid', p: S({ contrast: 0.22, sat: 0.32, shadow: 0.08 }) },
  { id: 'tealorange', name: 'Teal & Orange', p: S({ contrast: 0.15, sat: 0.1, shadowTint: [-0.045, 0.02, 0.06], highTint: [0.06, 0.02, -0.045] }) },
  { id: 'moody', name: 'Moody', p: S({ exp: -0.1, contrast: 0.25, sat: -0.28, shadowTint: [0, 0.015, 0.03], vig: 0.45, high: -0.2 }) },
  { id: 'pastel', name: 'Pastel', p: S({ exp: 0.08, contrast: -0.28, fade: 0.2, sat: -0.06, tint: 0.05, highTint: [0.03, 0, 0.03] }) },
  { id: 'retro', name: 'Retro', p: S({ warm: 0.2, tint: 0.08, fade: 0.22, sat: -0.12, grain: 0.32, vig: 0.3, contrast: 0.08 }) },
  { id: 'mono', name: 'Mono', p: S({ mono: 1, contrast: 0.1 }) },
  { id: 'noir', name: 'Noir', p: S({ mono: 1, contrast: 0.45, exp: -0.05, grain: 0.25, vig: 0.35 }) },
  { id: 'sepia', name: 'Sepia', p: S({ mono: 1, monoTint: [1.08, 0.97, 0.8], fade: 0.1, contrast: 0.05 }) },
  { id: 'silver', name: 'Silver', p: S({ mono: 1, monoTint: [0.97, 1, 1.05], fade: 0.2, contrast: -0.1 }) },
];
const styleById = new Map(STYLES.map((s) => [s.id, s]));

const KEYS = [...TOOLS.map((t) => t.key), 'blurAngle'];

// true when the photo looks exactly like the original
export function isNeutral(a) {
  if (!a) return true;
  if (a.style && a.style !== 'none' && (a.styleAmount ?? 100) > 0) return false;
  return TOOLS.every((t) => !a[t.key]);
}
// a short text that changes whenever the look changes (for caching)
export function adjustKey(a) {
  if (isNeutral(a)) return '';
  const parts = KEYS.filter((k) => a[k]).map((k) => `${k}${Math.round(a[k] * 10) / 10}`);
  if (a.style && a.style !== 'none') parts.push(`s${a.style}${a.styleAmount ?? 100}`);
  return parts.join(',');
}
// keep only the values that do something
export function cleanAdjust(a) {
  if (isNeutral(a)) return null;
  const out = {};
  for (const k of KEYS) if (a[k]) out[k] = a[k];
  if (!a.blur) delete out.blurAngle;
  if (a.style && a.style !== 'none') {
    out.style = a.style;
    out.styleAmount = a.styleAmount ?? 100;
  }
  return out;
}

// ---------- WebGL ----------
const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uSize;     // output size in pixels
uniform float uExp, uBri, uCon, uHigh, uShad, uWarm, uTint, uVib, uSat;
uniform float uSharp, uBlur, uAngle, uGrain, uVig;
uniform float uAmt;     // style strength 0..1
uniform float sExp, sCon, sHigh, sShad, sWarm, sTint, sSat, sFade, sMono, sGrain, sVig;
uniform vec3 sShadowTint, sHighTint, sMonoTint;

float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 tone(vec3 c, float ex, float br, float co, float hi, float sh, float wa, float ti, float vi, float sa) {
  c *= exp2(ex * 1.2);
  c = pow(max(c, 0.0), vec3(exp2(-br * 0.8)));
  float k = co > 0.0 ? 1.0 + co * 0.9 : 1.0 + co * 0.6;
  c = (c - 0.5) * k + 0.5;
  float L = lum(c);
  c += hi * 0.35 * smoothstep(0.45, 1.0, L);
  c += sh * 0.35 * (1.0 - smoothstep(0.0, 0.55, L));
  c.r += wa * 0.10; c.b -= wa * 0.10; c.g += wa * 0.015;
  c.g -= ti * 0.08; c.r += ti * 0.03; c.b += ti * 0.03;
  float g = lum(c);
  float s = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  c = mix(vec3(g), c, 1.0 + vi * (1.0 - clamp(s, 0.0, 1.0)) * 1.2);
  c = mix(vec3(lum(c)), c, 1.0 + sa);
  return c;
}

vec3 styleLook(vec3 c) {
  c = tone(c, sExp, 0.0, sCon, sHigh, sShad, sWarm, sTint, 0.0, sSat);
  c = mix(vec3(sFade * 0.16), vec3(1.0 - sFade * 0.05), clamp(c, 0.0, 1.0));
  float L = lum(c);
  c += sShadowTint * (1.0 - smoothstep(0.0, 0.6, L)) + sHighTint * smoothstep(0.4, 1.0, L);
  c = mix(c, vec3(lum(c)) * sMonoTint, sMono);
  return c;
}

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 px = 1.0 / uSize;
  vec3 c;
  if (uBlur > 0.0) {
    // directional blur along uAngle; length is a share of the image width
    vec2 dir = vec2(cos(uAngle), sin(uAngle)) * uBlur * 0.045 * uSize.x * px;
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 25; i++) {
      float t = float(i) / 24.0 - 0.5;
      acc += texture2D(uTex, vUv + dir * t).rgb;
    }
    c = acc / 25.0;
  } else {
    c = texture2D(uTex, vUv).rgb;
  }
  if (uSharp > 0.0) {
    float r = max(1.0, uSize.x / 1400.0);
    vec3 n = texture2D(uTex, vUv + vec2(px.x * r, 0.0)).rgb + texture2D(uTex, vUv - vec2(px.x * r, 0.0)).rgb
           + texture2D(uTex, vUv + vec2(0.0, px.y * r)).rgb + texture2D(uTex, vUv - vec2(0.0, px.y * r)).rgb;
    c += (c - n * 0.25) * uSharp * 1.6;
  }
  c = tone(c, uExp, uBri, uCon, uHigh, uShad, uWarm, uTint, uVib, uSat);
  if (uAmt > 0.0) c = mix(c, styleLook(c), uAmt);
  float vig = uVig + sVig * uAmt;
  if (vig > 0.0) {
    vec2 d = (vUv - 0.5) * vec2(1.0, uSize.y / uSize.x);
    float m = smoothstep(0.25, 0.85, length(d) * 1.35);
    c *= 1.0 - vig * m * 0.85;
  }
  float gr = uGrain + sGrain * uAmt;
  if (gr > 0.0) {
    float cell = max(1.0, uSize.x / 1100.0);
    float n = hash(floor(vUv * uSize / cell)) - 0.5;
    c += n * gr * 0.16;
  }
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

let gl = null, glCanvas = null, prog = null, loc = null, maxTex = 4096;
const texCache = new WeakMap(); // source image/canvas -> texture

function setup() {
  if (gl) return true;
  glCanvas = document.createElement('canvas');
  gl = glCanvas.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false, antialias: false });
  if (!gl) return false;
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  loc = {};
  const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const u = gl.getActiveUniform(prog, i);
    loc[u.name] = gl.getUniformLocation(prog, u.name);
  }
  maxTex = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 8192);
  glCanvas.addEventListener('webglcontextlost', () => { gl = null; });
  return true;
}

// Images are first drawn onto a canvas (so phone-photo rotation is applied
// exactly like everywhere else); one too big for the GPU is scaled down.
const fitted = new WeakMap();
function fitSource(source, w, h) {
  const lim = Math.min(maxTex, 6144);
  const isCanvas = typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement;
  if (isCanvas && w <= lim && h <= lim) return source;
  if (fitted.has(source)) return fitted.get(source);
  const s = Math.min(1, lim / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s);
  c.height = Math.round(h * s);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, c.width, c.height);
  fitted.set(source, c);
  return c;
}

function textureFor(source) {
  let t = texCache.get(source);
  if (t) return t;
  t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  texCache.set(source, t);
  return t;
}
// free the GPU copy of a big image once it is no longer needed (export)
export function releaseSource(source) {
  for (const s of [fitted.get(source), source]) {
    if (!s) continue;
    const t = gl && texCache.get(s);
    if (t) gl.deleteTexture(t);
    texCache.delete(s);
  }
  const f = fitted.get(source);
  if (f) f.width = f.height = 0;
  fitted.delete(source);
}

// Run the edits on `source` (image or canvas, natural size w × h). Returns
// the shared WebGL canvas: draw it or copy it before the next call. When
// WebGL is not available the original is returned unchanged.
export function processShared(source, w, h, a, outW, outH) {
  try {
    if (!setup()) return null;
  } catch (e) {
    console.warn('photo edits unavailable', e);
    gl = null;
    return null;
  }
  const src = fitSource(source, w, h);
  const ow = Math.max(1, Math.min(maxTex, Math.round(outW || src.width || w)));
  const oh = Math.max(1, Math.min(maxTex, Math.round(outH || src.height || h)));
  if (glCanvas.width !== ow || glCanvas.height !== oh) {
    glCanvas.width = ow;
    glCanvas.height = oh;
  }
  gl.viewport(0, 0, ow, oh);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, textureFor(src));
  gl.uniform1i(loc.uTex, 0);
  gl.uniform2f(loc.uSize, ow, oh);
  const v = (k) => (a && a[k] ? a[k] / 100 : 0);
  gl.uniform1f(loc.uExp, v('exposure'));
  gl.uniform1f(loc.uBri, v('brightness'));
  gl.uniform1f(loc.uCon, v('contrast'));
  gl.uniform1f(loc.uHigh, v('highlights'));
  gl.uniform1f(loc.uShad, v('shadows'));
  gl.uniform1f(loc.uWarm, v('warmth'));
  gl.uniform1f(loc.uTint, v('tint'));
  gl.uniform1f(loc.uVib, v('vibrance'));
  gl.uniform1f(loc.uSat, v('saturation'));
  gl.uniform1f(loc.uSharp, v('sharpness'));
  gl.uniform1f(loc.uBlur, v('blur'));
  gl.uniform1f(loc.uAngle, ((a && a.blurAngle) || 0) * Math.PI / 180);
  gl.uniform1f(loc.uGrain, v('grain'));
  gl.uniform1f(loc.uVig, v('vignette'));
  const st = a && a.style ? styleById.get(a.style) : null;
  const sp = (st || STYLES[0]).p;
  gl.uniform1f(loc.uAmt, st && st.id !== 'none' ? (a.styleAmount ?? 100) / 100 : 0);
  gl.uniform1f(loc.sExp, sp.exp);
  gl.uniform1f(loc.sCon, sp.contrast);
  gl.uniform1f(loc.sHigh, sp.high);
  gl.uniform1f(loc.sShad, sp.shadow);
  gl.uniform1f(loc.sWarm, sp.warm);
  gl.uniform1f(loc.sTint, sp.tint);
  gl.uniform1f(loc.sSat, sp.sat);
  gl.uniform1f(loc.sFade, sp.fade);
  gl.uniform1f(loc.sMono, sp.mono);
  gl.uniform1f(loc.sGrain, sp.grain);
  gl.uniform1f(loc.sVig, sp.vig);
  gl.uniform3fv(loc.sShadowTint, sp.shadowTint);
  gl.uniform3fv(loc.sHighTint, sp.highTint);
  gl.uniform3fv(loc.sMonoTint, sp.monoTint);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return glCanvas;
}

// Same, but returns a canvas of its own (safe to keep).
export function processImage(source, w, h, a, outW, outH) {
  const shared = processShared(source, w, h, a, outW, outH);
  if (!shared) return null;
  const c = document.createElement('canvas');
  c.width = shared.width;
  c.height = shared.height;
  c.getContext('2d').drawImage(shared, 0, 0);
  return c;
}
