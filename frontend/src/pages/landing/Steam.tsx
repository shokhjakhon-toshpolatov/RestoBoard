import { useEffect, useRef } from 'react'

/**
 * Soft kitchen steam: milky wisps rising slowly over the hero's sky, drawn with one fragment shader
 * (domain-warped noise drifting upwards). Rendered at half resolution (steam is soft anyway), ~30 fps,
 * paused off screen and in hidden tabs, a single still frame for reduced motion. No WebGL -> draws nothing
 * and the CSS gradient behind it carries the look.
 */

const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`

const FRAG = `
precision mediump float;
uniform vec2 r;
uniform float t;
uniform float amount;   // overall density
uniform float rise;     // 0 = steam spread over the whole area, 1 = rising from the bottom

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
void main() {
  vec2 uv = gl_FragCoord.xy / r;               // 0..1, y up
  float aspect = r.x / r.y;
  // stretched vertically: steam forms tall wisps, not round clouds
  vec2 p = vec2(uv.x * aspect * 2.4, uv.y * 1.1);
  p.y -= t * 0.05;                             // the whole field drifts upwards
  vec2 q = vec2(fbm(p + vec2(0.0, t * 0.03)), fbm(p + vec2(5.2, 1.3) - vec2(t * 0.02, 0.0)));
  float n = fbm(p + 2.6 * q + vec2(0.0, -t * 0.04));
  float wisps = smoothstep(0.36, 0.7, n);
  wisps = pow(wisps, 1.4) * 1.25;              // crisper edges, brighter cores
  // thicker low down, thinning as it rises; strongest at the sides so the headline stays clear
  float base = mix(1.0, smoothstep(1.1, 0.0, uv.y), rise);
  float sides = 0.28 + 0.72 * smoothstep(0.1, 0.46, abs(uv.x - 0.5));
  float a = clamp(wisps * base * sides * amount, 0.0, 0.92);
  // warm blush on the left, peach on the right, white in the middle
  vec3 tint = mix(vec3(0.99, 0.84, 0.90), vec3(1.0, 0.90, 0.83), uv.x);
  vec3 col = mix(vec3(1.0), tint, 0.45 * smoothstep(0.2, 0.5, abs(uv.x - 0.5)) + 0.25 * smoothstep(0.45, 0.0, uv.y));
  gl_FragColor = vec4(col * a, a);              // premultiplied
}`

export default function Steam({ amount = 0.7, rise = 1, className = '' }: { amount?: number; rise?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current; if (!canvas) return
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false, alpha: true })
    if (!gl) return
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s }
    const prog = gl.createProgram()!
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return
    gl.useProgram(prog)
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    const uR = gl.getUniformLocation(prog, 'r'), uT = gl.getUniformLocation(prog, 't')
    gl.uniform1f(gl.getUniformLocation(prog, 'amount'), amount); gl.uniform1f(gl.getUniformLocation(prog, 'rise'), rise)

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const SCALE = 0.5
    const size = () => {
      const w = Math.max(1, Math.round(canvas.clientWidth * SCALE)), h = Math.max(1, Math.round(canvas.clientHeight * SCALE))
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); gl.uniform2f(uR, w, h) }
    }
    const t0 = performance.now() - 20000   // start mid-flow so the first frame already has wisps
    let raf = 0, last = 0, visible = true
    const draw = (now: number) => {
      size(); gl.uniform1f(uT, (now - t0) / 1000)
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 6)
    }
    const loop = (now: number) => {
      raf = 0
      if (!visible || document.hidden) return
      if (now - last > 32) { last = now; draw(now) }
      raf = requestAnimationFrame(loop)
    }
    const start = () => { if (!raf && !still) raf = requestAnimationFrame(loop) }
    draw(performance.now())
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start() })
    io.observe(canvas)
    const ro = new ResizeObserver(() => { if (still) draw(performance.now()) })
    ro.observe(canvas)
    const vis = () => { if (!document.hidden) start() }
    document.addEventListener('visibilitychange', vis)
    start()
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', vis) }
  }, [amount, rise])
  return <canvas ref={ref} className={`steam ${className}`} aria-hidden="true" />
}
