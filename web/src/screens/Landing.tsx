import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { Icon } from '../components/Icon'

// The login page's graphic: a sphere of points (many respondents, one dataset) that ripples where a voice
// comes in, with the languages people answer in riding on its surface. Loaded lazily by Login.tsx, so
// three.js and motion stay out of the login bundle; the form works before this arrives.

const COUNT = 2600
// Where the voice enters, in world space: front, a little left and up. Ripples spread from here.
const MIC = new THREE.Vector3(-0.42, 0.28, 0.86).normalize()

// Words that ride on the sphere: greetings and real answers from the demo interviews.
const WORDS = [
  { t: 'नमस्ते', lang: 'hi', lat: 38, lon: 20 },
  { t: 'வணக்கம்', lang: 'ta', lat: -12, lon: 70 },
  { t: 'Pink card hai ji', lang: 'hi-Latn', lat: 8, lon: 150 },
  { t: 'নমস্কার', lang: 'bn', lat: -40, lon: 205 },
  { t: 'పాంచ్ మంది', lang: 'te', lat: 52, lon: 250 },
  { t: 'aath-das hazaar', lang: 'hi-Latn', lat: -28, lon: 300 },
  { t: 'ನಮಸ್ಕಾರ', lang: 'kn', lat: 20, lon: 340 },
  { t: 'हाँ, सही है', lang: 'hi', lat: -55, lon: 110 },
]

// Each value on the form keeps the words it came from and its clip (the product's core promise).
const EVIDENCE = [
  { label: 'Card type', value: 'Priority (PHH)', quote: 'Pink card hai ji.', clip: '0:03' },
  { label: 'Monthly income', value: '₹9,000', quote: '…aath-das hazaar aa jaate hain.', clip: '0:07' },
  { label: 'People in household', value: '5', quote: 'Ghar mein paanch log hain.', clip: '0:02' },
]

const vertex = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform vec3 uMic;
  attribute float aSeed;
  varying float vFront;
  varying float vWave;
  void main() {
    vec3 n = normalize(mat3(modelMatrix) * position);
    float d = distance(n, uMic);
    float wave = sin(d * 10.0 - uTime * 2.6) * exp(-d * 1.6);
    vec3 p = position * (1.0 + wave * 0.045 + 0.01 * sin(uTime * 1.1 + aSeed * 6.2831));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * (0.8 + max(wave, 0.0) * 0.9) / -mv.z;
    vFront = n.z;
    vWave = max(wave, 0.0);
  }
`
const fragment = /* glsl */ `
  uniform vec3 uColor;
  varying float vFront;
  varying float vWave;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    if (dot(c, c) > 0.25) discard;
    float a = mix(0.10, 0.92, smoothstep(-0.9, 0.9, vFront)) + vWave * 0.25;
    gl_FragColor = vec4(uColor, min(a, 1.0));
  }
`

const ink = () => getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#111111'

export default function Sphere() {
  const host = useRef<HTMLDivElement>(null)
  const labels = useRef<(HTMLSpanElement | null)[]>([])
  const mic = useRef<HTMLDivElement>(null)
  const still = useReducedMotion()

  useEffect(() => {
    const el = host.current
    if (!el) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    el.prepend(renderer.domElement)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20)
    camera.position.z = 4.1

    // Points spread evenly over the sphere (Fibonacci lattice).
    const pos = new Float32Array(COUNT * 3)
    const seed = new Float32Array(COUNT)
    for (let i = 0; i < COUNT; i++) {
      const y = 1 - (i / (COUNT - 1)) * 2
      const r = Math.sqrt(1 - y * y)
      const t = i * 2.399963
      pos.set([Math.cos(t) * r, y, Math.sin(t) * r], i * 3)
      seed[i] = Math.random()
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1))
    const uniforms = {
      uTime: { value: 0 },
      uSize: { value: 0 },
      uMic: { value: MIC },
      uColor: { value: new THREE.Color(ink()) },
    }
    const mat = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms, transparent: true, depthWrite: false })
    const globe = new THREE.Group()
    globe.add(new THREE.Points(geo, mat))
    globe.rotation.x = 0.18
    scene.add(globe)

    // Anchors for the floating words, on the sphere's surface.
    const anchors = WORDS.map(({ lat, lon }) => {
      const a = THREE.MathUtils.degToRad(lat)
      const b = THREE.MathUtils.degToRad(lon)
      return new THREE.Vector3(Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)).multiplyScalar(1.06)
    })

    let w = 0
    let h = 0
    const resize = () => {
      w = el.clientWidth
      h = el.clientHeight
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      uniforms.uSize.value = Math.min(w, h) * 0.024 * renderer.getPixelRatio()
      // The "listening" pill sits where the ripples start; the mic point is fixed in world space.
      const m = MIC.clone().multiplyScalar(1.02).project(camera)
      if (mic.current) mic.current.style.transform = `translate(${((m.x + 1) / 2) * w}px, ${((1 - m.y) / 2) * h}px) translate(-50%, -50%)`
    }
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    resize()

    // The theme can change while the page is open (Theme switch, system setting).
    const recolor = () => uniforms.uColor.value.set(ink())
    const mo = new MutationObserver(recolor)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const mq = matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', recolor)

    // Pointer tilt, eased.
    const tilt = { x: 0, y: 0, tx: 0, ty: 0 }
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      tilt.ty = ((e.clientX - r.left) / r.width - 0.5) * 0.6
      tilt.tx = ((e.clientY - r.top) / r.height - 0.5) * 0.4
    }
    const onLeave = () => ((tilt.tx = 0), (tilt.ty = 0))
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)

    const v = new THREE.Vector3()
    const frame = (t: number) => {
      if (!still) {
        uniforms.uTime.value = t / 1000
        globe.rotation.y = t / 9000 + tilt.y
        tilt.x += (tilt.tx - tilt.x) * 0.06
        tilt.y += (tilt.ty - tilt.y) * 0.06
        globe.rotation.x = 0.18 + tilt.x
      }
      renderer.render(scene, camera)
      globe.updateMatrixWorld()
      anchors.forEach((a, i) => {
        const s = labels.current[i]
        if (!s) return
        v.copy(a).applyMatrix4(globe.matrixWorld)
        const front = v.z // -1 back … 1 front
        v.project(camera)
        s.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -50%) scale(${0.86 + front * 0.14})`
        s.style.opacity = String(Math.max(0, Math.min(1, (front - 0.15) * 3)))
      })
    }

    let raf = 0
    let visible = true
    const loop = (t: number) => {
      frame(t)
      raf = visible && !still ? requestAnimationFrame(loop) : 0
    }
    // Only animate while on screen and the tab is visible.
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting && !document.hidden
      if (visible && !raf) raf = requestAnimationFrame(loop)
    })
    io.observe(el)
    const onVis = () => {
      visible = !document.hidden
      if (visible && !raf) raf = requestAnimationFrame(loop)
    }
    document.addEventListener('visibilitychange', onVis)
    raf = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      mo.disconnect()
      io.disconnect()
      mq.removeEventListener('change', recolor)
      document.removeEventListener('visibilitychange', onVis)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
      geo.dispose()
      mat.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [still])

  return (
    <div className="lp-sphere" ref={host} aria-hidden="true">
      {WORDS.map((wd, i) => (
        <span key={wd.t} lang={wd.lang} className="lp-word" ref={(n) => void (labels.current[i] = n)}>
          {wd.t}
        </span>
      ))}
      <div className="lp-mic" ref={mic}>
        <span className="lp-mic-dot" />
        Listening
      </div>
      <Evidence still={!!still} />
    </div>
  )
}

// A filled field, as the app shows it: the value, the respondent's words, the clip.
function Evidence({ still }: { still: boolean }) {
  const [i, setI] = useState(0)
  useEffect(() => {
    if (still) return
    const id = setInterval(() => setI((n) => (n + 1) % EVIDENCE.length), 3600)
    return () => clearInterval(id)
  }, [still])
  const e = EVIDENCE[i]
  return (
    <div className="lp-evidence">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={e.label}
          initial={{ opacity: 0, y: 8, filter: 'blur(4px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -6, filter: 'blur(4px)' }}
          transition={{ duration: 0.38, ease: [0.23, 1, 0.32, 1] }}
        >
          <div className="lp-ev-head">
            <span>{e.label}</span>
            <span className="lp-ev-ok">
              <Icon name="check" size={14} /> From their words
            </span>
          </div>
          <div className="lp-ev-value">{e.value}</div>
          <div className="lp-ev-quote">
            <span className="lp-ev-play">
              <Icon name="play" size={12} /> {e.clip}
            </span>
            “{e.quote}”
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
