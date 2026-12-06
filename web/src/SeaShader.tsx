import { useEffect, useRef } from "react";

/**
 * 主界面的海：冰层下的北冰洋，整张用代码画（WebGL2 片元着色器），P3R 那种平面色阶的水。
 *
 * 为什么用代码画（用户 2026-11-25："用代码画是不是比较容易控制动画效果"）：
 *   光斑、光柱、水的分层每一帧都是算出来的，可以一直动；鼠标划过去，水面真的被推开、扭一下。
 *
 * 画法（自己写的，思路来自 Inigo Quilez 的 Voronoi 文章 / 常见的 "voronoi caustics" 做法）：
 *   - 底：按深度分成 4 层平涂的蓝，层与层的分界线随时间轻轻起伏
 *   - 顶：冰层下面的光斑 = Voronoi 的 F2-F1（细胞边缘），近水面是一片亮青色的"碎光"，越往下越稀
 *   - 斜光：几道斜着落下去的平面光带，慢慢平移，越深越淡
 *   - 鼠标：每走一步留一圈涟漪（最多 8 圈），涟漪把坐标往外推（真的扭曲光斑），前沿一道白圈
 *   - 颜色在 7 个色阶（PAL）之间平滑插值：用户 2026-11-26 说色带断层"割裂感太强"，不再硬量化
 * 不支持 WebGL2 的时候什么都不画，下面那张静态图（.mm-sea）兜底。
 */
const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec4 uRip[8];
out vec4 o;

const vec3 PAL[7] = vec3[7](
  vec3(0.043, 0.071, 0.329),  // 0 深海 #0b1254
  vec3(0.078, 0.157, 0.784),  // 1 群青 #1428c8
  vec3(0.090, 0.290, 0.902),  // 2 宝蓝 #174ae6
  vec3(0.090, 0.447, 0.965),  // 3 知乎蓝 #1772f6
  vec3(0.247, 0.847, 1.000),  // 4 青 #3fd8ff
  vec3(0.722, 0.953, 1.000),  // 5 浅青 #b8f3ff
  vec3(1.0)                   // 6 白
);

vec2 hash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
float hash1(float n) { return fract(sin(n * 91.345) * 47453.5453); }

// 值噪声 + fbm：做水面光斑那种一块一块的形
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash2(i).x, b = hash2(i + vec2(1.0, 0.0)).x, c = hash2(i + vec2(0.0, 1.0)).x, d = hash2(i + vec2(1.0, 1.0)).x;
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}

// Voronoi：返回 F2 - F1（细胞边缘越近越小）
float vor(vec2 x, float t) {
  vec2 n = floor(x), f = fract(x);
  float f1 = 8.0, f2 = 8.0;
  for (int j = -1; j <= 1; j++)
  for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 h = hash2(n + g);
    vec2 r = g + 0.5 + 0.42 * sin(t + 6.2831 * h) - f;
    float d = dot(r, r);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
  }
  return sqrt(f2) - sqrt(f1);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / uRes;          // 0..1，y 向上
  vec2 p = frag / uRes.y;         // 按高度归一（不变形）
  float t = uTime;

  // ---- 涟漪：把坐标往外推，前沿一道白圈 ----
  vec2 disp = vec2(0.0);
  float ring = 0.0;
  for (int k = 0; k < 8; k++) {
    vec4 r = uRip[k];
    float age = t - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > 2.6) continue;
    vec2 d = p - r.xy;
    float dist = length(d) + 1e-4;
    float front = age * 0.3;
    float s = (dist - front) / 0.04;
    float fade = pow(1.0 - age / 2.6, 2.0);
    float w = exp(-s * s) * fade * r.w;
    disp += d / dist * w * sin(s * 2.2) * 0.03;
    ring = max(ring, fade * r.w * (1.0 - smoothstep(0.0, 0.32, abs(s))));
  }
  vec2 q = p + disp;
  float depth = 1.0 - uv.y - disp.y * 0.6;   // 0 = 冰面，1 = 海底

  // ---- 底：从冰面到海底一整片渐变（用户 2026-11-26：不要明显的色带），分界轻轻起伏 ----
  float wob = sin(q.x * 2.3 + t * 0.35) * 0.022 + sin(q.x * 5.7 - t * 0.5) * 0.01;
  float dd = depth + wob;
  float L = 3.0 * (1.0 - smoothstep(0.08, 0.98, dd));

  // ---- 冰面下的碎光（越靠上越密、越亮）：软边的光斑，不是硬块 ----
  vec2 cq = vec2(q.x * 8.0, q.y * 15.0 + depth * 9.0) + vec2(t * 0.05, -t * 0.025);
  cq += 0.32 * vec2(sin(cq.y * 1.3 + t * 0.9), sin(cq.x * 1.1 - t * 0.7));
  float c = min(vor(cq, t * 0.55), vor(cq * 1.7 + 5.3, t * 0.7) * 1.4);
  float edgeTop = 0.085 + 0.025 * sin(q.x * 6.0 + t * 0.45) + 0.014 * sin(q.x * 15.0 - t * 0.7);
  // 冰层底下那条亮带：和下面的水柔和地接上
  float band = 1.0 - smoothstep(edgeTop - 0.02, edgeTop + 0.05, depth);
  float n1 = fbm(vec2(q.x * 3.2 + t * 0.07, q.y * 7.0 - t * 0.05) + 0.6 * vec2(sin(t * 0.3), cos(t * 0.23)));
  float top = 4.0 + 1.6 * smoothstep(0.46, 0.7, n1) + 0.8 * (1.0 - smoothstep(0.0, 0.05, c));
  L = mix(L, top, band);
  if (depth > edgeTop && depth < 0.5) {
    float k = 1.0 - (depth - edgeTop) / (0.5 - edgeTop);
    k = k * k;
    float n = fbm(vec2(q.x * 4.0 - t * 0.05, q.y * 6.0 + t * 0.04));
    L += 0.9 * k * smoothstep(0.58, 0.74, n);
    L += 0.7 * k * (1.0 - smoothstep(0.0, 0.035, c));
  }

  // ---- 斜光：几道软边的光带往左下落，慢慢平移 ----
  vec2 dir = normalize(vec2(0.42, 1.0));
  float across = dot(q, vec2(dir.y, -dir.x)) * 4.0 + t * 0.03;
  float id = floor(across);
  float fr = fract(across);
  float wid = 0.05 + 0.12 * hash1(id);
  float len = 0.35 + 0.55 * hash1(id + 7.0);
  if (hash1(id + 3.0) > 0.45 && depth > edgeTop) {
    float beam = smoothstep(0.0, 0.02, fr) * (1.0 - smoothstep(wid - 0.02, wid, fr)) * (1.0 - smoothstep(len - 0.2, len, depth));
    L += 0.55 * beam;
  }

  // ---- 涟漪前沿 ----
  L = max(L, mix(L, L + 1.0, smoothstep(0.3, 1.0, ring)));
  L = max(L, mix(L, 6.0, smoothstep(1.0, 1.4, ring)));

  L = clamp(L, 0.0, 6.0);
  int i0 = int(floor(L));
  int i1 = min(i0 + 1, 6);
  o = vec4(mix(PAL[i0], PAL[i1], fract(L)), 1.0);
}`;

const LIFE = 2.6;

export default function SeaShader({
  ignore = "button, a, input, .mm-sub, .mm-plate",
  onSplash,
}: {
  /** 在这些元素上动鼠标不算踩水 */
  ignore?: string;
  onSplash?: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const splashRef = useRef(onSplash);
  splashRef.current = onSplash;

  useEffect(() => {
    const cv = ref.current!;
    const gl = cv.getContext("webgl2", { antialias: false, alpha: false, premultipliedAlpha: false });
    if (!gl) {
      cv.style.display = "none";
      return;
    }
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

    function sh(type: number, src: string) {
      const s = gl!.createShader(type)!;
      gl!.shaderSource(s, src);
      gl!.compileShader(s);
      if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(s) ?? "shader");
      return s;
    }
    let prog: WebGLProgram;
    try {
      prog = gl.createProgram()!;
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link");
    } catch (e) {
      if (location.search.includes("dev=1")) console.error(e);
      cv.style.display = "none";
      return;
    }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const uRes = gl.getUniformLocation(prog, "uRes");
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uRip = gl.getUniformLocation(prog, "uRip");

    const rips = new Float32Array(32);
    let slot = 0;
    const t0 = performance.now();
    const now = () => (performance.now() - t0) / 1000;
    function addRipple(cx: number, cy: number, amp: number, delay = 0) {
      const h = cv.clientHeight || 1;
      const r = cv.getBoundingClientRect();
      rips.set([(cx - r.left) / h, (r.bottom - cy) / h, now() + delay, amp], slot * 4);
      slot = (slot + 1) % 8;
    }

    // 手机 / 平板（触屏）GPU 弱：平面色阶放大也不糊，按 0.6 倍 CSS 像素渲染、最多 30 帧；
    // 再看实际帧耗时，连续慢就再降一档（最低 0.35 倍）。电脑：最多 1.5 倍、跟屏幕刷新走。
    const touch = matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 1;
    let scale = touch ? 0.6 : Math.min(1.5, window.devicePixelRatio || 1);
    let minGap = touch ? 1000 / 30 - 2 : 0;
    // 省电模式（知乎 App 里、弱机、实测掉帧）：再低一档，20 帧
    const goLite = () => {
      scale = Math.min(scale, 0.4);
      minGap = 1000 / 20 - 2;
      if (cv.width) size();
    };
    function size() {
      cv.width = Math.max(1, Math.round(cv.clientWidth * scale));
      cv.height = Math.max(1, Math.round(cv.clientHeight * scale));
      gl!.viewport(0, 0, cv.width, cv.height);
    }
    size();
    if (document.documentElement.classList.contains("lite")) goLite();
    window.addEventListener("ks-lite", goLite);

    let raf = 0;
    let lastDraw = 0;
    let slow = 0;
    let frames = 0;
    function frame(ts?: number) {
      raf = reduce ? 0 : requestAnimationFrame(frame);
      const tnow = ts ?? performance.now();
      if (minGap && tnow - lastDraw < minGap) return;
      const gap = tnow - lastDraw;
      lastDraw = tnow;
      // 前几帧不算（编译、首帧上传）；之后帧间隔超过 45ms 记一次慢，攒 20 次降一档
      if (++frames > 20 && gap > 45 && gap < 500) {
        if (++slow >= 20 && scale > 0.36) {
          scale = Math.max(0.35, scale * 0.75);
          slow = 0;
          size();
        }
      }
      gl!.uniform2f(uRes, cv.width, cv.height);
      gl!.uniform1f(uTime, reduce ? 8 : now());
      gl!.uniform4fv(uRip, rips);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    }
    frame();

    // 滑步：走够一步（或停一下又动）才点一圈；走得越快圈越大
    let last: { x: number; y: number; t: number } | null = null;
    const onWater = (e: PointerEvent) => !(e.target as Element | null)?.closest?.(ignore);
    function onMove(e: PointerEvent) {
      const t = performance.now();
      if (!last) {
        last = { x: e.clientX, y: e.clientY, t };
        return;
      }
      const dist = Math.hypot(e.clientX - last.x, e.clientY - last.y);
      if (dist > 70 || (dist > 10 && t - last.t > 280)) {
        if (onWater(e)) {
          const v = Math.min(1, dist / Math.max(16, t - last.t) / 1.6);
          addRipple(e.clientX, e.clientY, 0.55 + v * 0.45);
        }
        last = { x: e.clientX, y: e.clientY, t };
      }
    }
    function onDown(e: PointerEvent) {
      if (!onWater(e)) return;
      addRipple(e.clientX, e.clientY, 1.4);
      addRipple(e.clientX, e.clientY, 0.9, 0.16);
      splashRef.current?.();
    }
    function vis() {
      cancelAnimationFrame(raf);
      if (!document.hidden && !reduce) raf = requestAnimationFrame(frame);
    }
    const ro = new ResizeObserver(() => {
      size();
      if (reduce) frame();
    });
    ro.observe(cv);
    if (!reduce) {
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerdown", onDown, { passive: true });
    }
    document.addEventListener("visibilitychange", vis);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("ks-lite", goLite);
      // 不要 loseContext：React 开发模式会先卸再挂一次，同一个 canvas 拿回来的会是丢失的上下文
      gl.deleteProgram(prog);
      gl.deleteBuffer(buf);
    };
  }, [ignore]);

  return <canvas ref={ref} className="sea-shader" aria-hidden />;
}

export { LIFE as RIPPLE_LIFE };
