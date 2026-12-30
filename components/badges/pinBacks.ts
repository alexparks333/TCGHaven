import * as THREE from 'three'
import { traceOutline, brushedBack, backPlateGeometry } from './pinRelief'

// Pin backs — every Haven pin gets one of a few standard backs, whatever made its front.
//
// A pin model from an image-to-3D tool (Meshy) has a made-up back: it mirrors the front. So
// `assemblePin()` keeps only the front half — the model is cut through its middle and everything
// behind the cut is flattened onto it — then covers that with a brushed-gold back plate cut to the
// pin's own silhouette (with the TCG HAVEN back stamp) and the chosen hardware. The pin comes out
// the same size and orientation as the relief/stand-in pins: x/y fit in a unit square, front +z.

import { pinBackOf, type PinBackId } from '@/lib/badges'
export type { PinBackId } from '@/lib/badges'

const MASK = 512 // silhouette resolution for the back plate
const BODY_DEPTH = 0.07 // metal behind the front (the pin is ~1 wide), about as thick as the front's relief

// Which side is the real front varies per Meshy model (the other side is its mirror image):
// `frontPositiveZ` says so — chosen in the badge editor's "Front of the pin". Unset = the −z side.
// `reliefDepth`: squash the front into a bas-relief at most this tall (the pin is 1 wide) — for
// models where Meshy sculpted a figure fully in the round (e.g. a character "climbing out" of the
// coin). Shallow detail keeps nearly its full depth; tall parts are compressed smoothly toward
// the limit (h → D·tanh(h/D)), like a sculptor making a coin from a 3D model. Unset = as modelled.
export function assemblePin(root: THREE.Object3D, back: PinBackId = 'classic', frontPositiveZ = false, reliefDepth?: number): THREE.Group {
  root.updateMatrixWorld(true)
  const meshes: THREE.Mesh[] = []
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh) })
  // Plain float copies in world space, turned to face +z (shipped models are quantized, which
  // can't be edited freely). Done with raw array loops: three's per-vertex accessors took ~5s on
  // a 1.2M-triangle Meshy model.
  const turn = new THREE.Matrix4().makeRotationY(frontPositiveZ ? 0 : Math.PI)
  const parts = meshes.map((m) => new THREE.Mesh(bakeGeometry(m.geometry, turn.clone().multiply(m.matrixWorld)), m.material))

  // Fit: centred, x/y into a unit square
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const p of parts) {
    const a = p.geometry.attributes.position.array as Float32Array
    for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) { const v = a[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v }
  }
  const s = 1 / Math.max(hi[0] - lo[0], hi[1] - lo[1], 1e-6)
  const cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2, cz = (lo[2] + hi[2]) / 2
  for (const p of parts) {
    const a = p.geometry.attributes.position.array as Float32Array
    for (let i = 0; i < a.length; i += 3) { a[i] = (a[i] - cx) * s; a[i + 1] = (a[i + 1] - cy) * s; a[i + 2] = (a[i + 2] - cz) * s }
  }

  // Keep the front half. The mirrored back half's triangles (behind the middle, facing back) are
  // removed — squashing them flat put them in the same plane as the front's recessed parts, and
  // the two flickered through each other. Whatever's left behind the middle (the rim's side wall,
  // a recess dipping past it) is pulled up to the cut. Then trace the silhouette.
  const cutZ = 0
  const mask = new Float32Array(MASK * MASK)
  for (const p of parts) {
    dropBackHalf(p.geometry, cutZ)
    const a = p.geometry.attributes.position.array as Float32Array
    for (let i = 0; i < a.length; i += 3) {
      if (a[i + 2] < cutZ) a[i + 2] = cutZ
      const col = Math.floor((a[i] + 0.5) * MASK), row = Math.floor((0.5 - a[i + 1]) * MASK)
      if (col >= 0 && row >= 0 && col < MASK && row < MASK) mask[row * MASK + col] = 1
    }
    if (reliefDepth) compressRelief(p.geometry, cutZ, reliefDepth)
    p.geometry.computeBoundingSphere()
  }
  const outline = traceOutline(solidify(mask), MASK)

  const group = new THREE.Group()
  for (const p of parts) group.add(p)
  // A solid gold body behind the front, cut to the pin's outline — real pins are a thick slab of
  // metal, not a skin (the bevel is inset so the body never peeks out past the front's edge)
  const BEVEL = 0.008
  const bodyGeo = new THREE.ExtrudeGeometry(outline, {
    depth: BODY_DEPTH - 2 * BEVEL, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelOffset: -BEVEL, bevelSegments: 4,
  })
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xd2a44a, metalness: 1, roughness: 0.26, clearcoat: 0.2 })
  const body = new THREE.Mesh(bodyGeo, gold)
  // A hair behind the flattened front so the two never share a plane (they'd flicker through)
  const GAP = 0.002
  body.position.z = cutZ - GAP - BODY_DEPTH + BEVEL
  group.add(body)
  // The back stamp on its own plate, inset by the bevel so it sits on the body's flat back face
  const backZ = cutZ - GAP - BODY_DEPTH
  const plate = new THREE.Mesh(backPlateGeometry(outline), new THREE.MeshPhysicalMaterial({ map: brushedBack(), metalness: 1, roughness: 0.42, color: 0xd9b25e }))
  plate.scale.setScalar(1 - 2.2 * BEVEL)
  plate.position.z = backZ - 0.0005
  group.add(plate)
  addBackHardware(group, backZ, back)
  return group
}

/** The hardware on a pin's back, at `backZ` (the back's surface), sticking out toward −z. The pin
 *  is ~1 wide, so 0.1 here is ~10% of it — sized as on a real 25–40 mm pin. Every part is a real
 *  shape (lathed or a sheet with thickness), lit by the scene like the pin. */
export function addBackHardware(group: THREE.Group, backZ: number, back: PinBackId | string = 'classic', color?: THREE.ColorRepresentation) {
  const kind = pinBackOf(back)
  const base = new THREE.Color(color ?? 0xcfd2d6)
  const nickel = new THREE.MeshPhysicalMaterial({ color: base, metalness: 1, roughness: 0.22, clearcoat: 0.3, side: THREE.DoubleSide })
  const brushed = new THREE.MeshPhysicalMaterial({ color: base.clone().offsetHSL(0, 0, -0.03), metalness: 1, roughness: 0.38, side: THREE.DoubleSide })
  // (the metal parts take the back's colour — pinRelief recolours them: tintHardware)
  nickel.userData.tint = 0; brushed.userData.tint = -0.03
  // a lathed part: profile points [radius, distance out from the back], turned round the out axis
  const lathe = (pts: [number, number][], mat: THREE.Material, x = 0, y = 0, out = 0, segs = 64) => {
    const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), segs)
    g.rotateX(-Math.PI / 2) // the lathe's up (y) → out from the back (−z)
    const m = new THREE.Mesh(g, mat)
    m.position.set(x, y, backZ - out)
    group.add(m)
    return m
  }
  if (kind === 'magnet') magnetBack(group, backZ, lathe, nickel, brushed)
  else if (kind === 'safety') safetyBack(group, backZ, lathe, nickel, brushed)
  else clutchBack(group, backZ, lathe, nickel, brushed)
}

type Lathe = (pts: [number, number][], mat: THREE.Material, x?: number, y?: number, out?: number, segs?: number) => THREE.Mesh


// An arc of profile points: centre (cr, cz), radius rad, from angle a0 to a1 (radians)
const arc = (cr: number, cz: number, rad: number, a0: number, a1: number, n = 8): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cr + rad * Math.cos(a), cz + rad * Math.sin(a)] as [number, number] })

/** A sheet of metal with thickness: f(u, v) gives [x, y, out] on its outer face (u across, v along,
 *  both 0…1); the inner face is `thick` behind it, and its four edges are closed. */
function sheet(f: (u: number, v: number) => [number, number, number], nu: number, nv: number, thick: number, backZ: number): THREE.BufferGeometry {
  const P = (u: number, v: number) => { const [x, y, o] = f(u, v); return new THREE.Vector3(x, y, backZ - o) }
  const outer: THREE.Vector3[] = [], inner: THREE.Vector3[] = []
  const e = 1e-3
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv, p = P(u, v)
    const du = P(Math.min(1, u + e), v).sub(P(Math.max(0, u - e), v)), dv = P(u, Math.min(1, v + e)).sub(P(u, Math.max(0, v - e)))
    const n = du.cross(dv).normalize()
    outer.push(p); inner.push(p.clone().addScaledVector(n, -thick))
  }
  const pos: number[] = [], idx: number[] = []
  const add = (pts: THREE.Vector3[]) => { const b = pos.length / 3; for (const p of pts) pos.push(p.x, p.y, p.z); return b }
  const grid = (pts: THREE.Vector3[], flip: boolean) => {
    const b = add(pts), W = nu + 1
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = b + j * W + i, c = a + W
      if (flip) idx.push(a, a + 1, c, a + 1, c + 1, c); else idx.push(a, c, a + 1, a + 1, c, c + 1)
    }
  }
  grid(outer, false); grid(inner, true)
  // the edges: a strip between outer and inner along each side of the (u, v) square
  const side = (ring: number[]) => {
    const pts: THREE.Vector3[] = []
    for (const k of ring) pts.push(outer[k], inner[k])
    const b = add(pts)
    for (let q = 0; q < ring.length - 1; q++) { const a = b + q * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
  }
  const W = nu + 1
  side(Array.from({ length: W }, (_, i) => i))
  side(Array.from({ length: W }, (_, i) => nv * W + i))
  side(Array.from({ length: nv + 1 }, (_, j) => j * W))
  side(Array.from({ length: nv + 1 }, (_, j) => j * W + nu))
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** A wire along a path (a tube), optionally sharpened to a point at its end */
function wire(pts: THREE.Vector3[], r: number, mat: THREE.Material, group: THREE.Group, point = false) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal')
  group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(24, pts.length * 6), r, 14, false), mat))
  const end = pts[pts.length - 1], dir = curve.getTangent(1)
  const cap = point ? new THREE.ConeGeometry(r, r * 6, 14) : new THREE.SphereGeometry(r, 14, 10)
  const m = new THREE.Mesh(cap, mat)
  m.position.copy(end)
  if (point) { m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); m.position.addScaledVector(dir, r * 3) }
  group.add(m)
  const start = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat)
  start.position.copy(pts[0])
  group.add(start)
}

/** Post & butterfly clutch (as real ones are made): a pointed post soldered to the back; on it, a
 *  fabric's width out, the clutch — a shallow cup with a rolled lip, and from its floor two wings of
 *  sheet metal leaning in to meet at the top (the tent: wide at the foot, narrow at the peak, the
 *  post gripped between their lips), with a small curled tongue inside the cup either side. */
function clutchBack(group: THREE.Group, backZ: number, lathe: Lathe, nickel: THREE.Material, brushed: THREE.Material) {
  // the post, with its solder fillet at the back and a sharpened tip
  lathe([[0, 0], [0.03, 0], [0.028, 0.002], [0.019, 0.005], [0.013, 0.011], [0.0105, 0.02], [0.0105, 0.13], [0.0085, 0.142], [0.004, 0.153], [0, 0.156]], nickel, 0, 0, 0, 40)
  const GAP = 0.03, R = 0.1, FLOOR = 0.005
  // the cup: a floor, a rounded wall and a rolled lip, all one sheet
  lathe([[0.012, 0], [R - 0.012, 0], ...arc(R - 0.012, 0.012, 0.012, -Math.PI / 2, 0, 6), [R, 0.024], ...arc(R - 0.0042, 0.024, 0.0042, 0, Math.PI, 8),
    [R - 0.0084, 0.014], ...arc(R - 0.0164, 0.014, 0.008, 0, -Math.PI / 2, 5).slice(1), [0.012, FLOOR], [0.012, 0]], brushed, 0, 0, GAP, 96)
  // the tent's two wings: from a wide foot on the floor, leaning in to stand upright at the top,
  // their lips a post's width apart
  const X0 = 0.052, X1 = 0.0115, H = 0.088
  for (const sgn of [1, -1]) {
    group.add(new THREE.Mesh(sheet((u, v) => {
      const hw = (0.05 - 0.032 * v) * Math.sqrt(Math.max(0, 1 - v ** 10)) + 0.004 // round-shouldered at the top
      const w = (u * 2 - 1) * hw
      const x = X1 + (X0 - X1) * (1 - v) ** 1.5 - 3 * w * w * (1 - v) // rounded across, like the photo's tent
      return [sgn * x, w, GAP + FLOOR + H * v]
    }, 20, 36, 0.004, backZ), nickel))
  }
  // the tongues: a small tab either side, up off the floor and curled in over it
  for (const sgn of [1, -1]) {
    group.add(new THREE.Mesh(sheet((u, v) => {
      const a = v * 0.8 * Math.PI, hw = 0.017 * Math.sqrt(Math.max(0, 1 - v ** 6)) + 0.003
      return [(u * 2 - 1) * hw, sgn * (0.052 + 0.02 * Math.cos(a)), GAP + FLOOR + 0.02 * Math.sin(a)]
    }, 10, 20, 0.0035, backZ), nickel))
  }
}

/** Safety-pin bar: a rounded bar soldered across the back (above the middle, so the pin hangs
 *  upright), a coil spring at one end, a long wire pin from it with a sharpened point, and at the
 *  other end a barrel catch with its lever that locks the point in. */
function safetyBack(group: THREE.Group, backZ: number, lathe: Lathe, nickel: THREE.Material, brushed: THREE.Material) {
  const Y = 0.12, HALF = 0.28, BW = 0.028
  // the bar: a stadium of flat strip, edges eased
  const shape = new THREE.Shape()
  shape.absarc(-HALF + BW, 0, BW, Math.PI / 2, Math.PI * 1.5, false)
  shape.absarc(HALF - BW, 0, BW, -Math.PI / 2, Math.PI / 2, false)
  const bar = new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0015, bevelOffset: -0.0015, bevelSegments: 3, curveSegments: 24 })
  bar.translate(0, Y, -0.0075) // spans 0…0.009 out from the back
  const barMesh = new THREE.Mesh(bar, brushed)
  barMesh.position.z = backZ
  group.add(barMesh)
  const OUT0 = 0.009, WR = 0.0042 // the bar's top, the wire's radius
  const v = (x: number, y: number, out: number) => new THREE.Vector3(x, y, backZ - out)
  // the spring: a riveted pad, a 2½-turn coil on it, the pin wire leaving its top along the bar
  const cx = -HALF + 0.035, cy = Y + 0.004, cr = 0.017
  lathe([[0, 0], [0.024, 0], ...arc(0.021, 0.003, 0.003, -Math.PI / 2, Math.PI / 2, 4), [0, 0.006]], brushed, cx, cy, OUT0, 40)
  lathe([[0, 0], [0.006, 0], [0.006, 0.034], ...arc(0.003, 0.034, 0.003, 0, Math.PI / 2, 4), [0, 0.037]], nickel, cx, cy, OUT0 + 0.004, 24)
  const TURNS = 2.5, z0 = OUT0 + 0.01, z1 = OUT0 + 0.03
  const path: THREE.Vector3[] = []
  for (let i = 0; i <= 50; i++) {
    const t = i / 50, a = Math.PI / 2 + t * TURNS * Math.PI * 2
    path.push(v(cx + cr * Math.cos(a), cy + cr * Math.sin(a), z0 + (z1 - z0) * t))
  }
  // (the coil ends at its bottom side, y = cy − cr: the wire runs on from there, gently out a little)
  const wy = cy - cr, tipX = HALF - 0.03
  for (let i = 1; i <= 8; i++) { const t = i / 8; path.push(v(cx + 0.02 + (tipX - cx - 0.02) * t, wy, z1 + 0.006 * Math.sin(t * Math.PI))) }
  wire(path, WR, nickel, group, true)
  // the catch: a saddle on the bar holding a barrel (an open tube along the bar, its slot to the
  // side the point drops in by) and the lever that turns it shut
  const kx = HALF - 0.035
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.022), brushed)
  saddle.position.copy(v(kx, wy, OUT0 + 0.011))
  group.add(saddle)
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.04, 32, 1, false, 0.6, Math.PI * 2 - 1.2), nickel)
  barrel.rotation.z = Math.PI / 2
  barrel.position.copy(v(kx, wy, z1))
  group.add(barrel)
  for (const dx of [-0.02, 0.02]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0022, 8, 32), nickel)
    ring.rotation.y = Math.PI / 2
    ring.position.copy(v(kx + dx, wy, z1))
    group.add(ring)
  }
  const lever = new THREE.Mesh(new THREE.CapsuleGeometry(0.004, 0.018, 4, 10), nickel)
  lever.position.copy(v(kx + 0.008, wy + 0.016, z1 + 0.008))
  lever.rotation.x = 0.6
  group.add(lever)
}

/** Magnet: a pad soldered to the back, on it a nickel cup — rolled, polished rim — holding a dark
 *  magnet disc a hair below the rim, its face turned with fine rings. */
function magnetBack(group: THREE.Group, backZ: number, lathe: Lathe, nickel: THREE.Material, brushed: THREE.Material) {
  lathe([[0, 0], [0.104, 0], ...arc(0.102, 0.002, 0.002, -Math.PI / 2, Math.PI / 2, 4), [0, 0.004]], brushed, 0, 0, 0)
  const H = 0.038, R = 0.13
  lathe([[0, 0.004], [R - 0.012, 0.004], ...arc(R - 0.012, 0.016, 0.012, -Math.PI / 2, 0, 6), [R, H - 0.008], ...arc(R - 0.008, H - 0.008, 0.008, 0, Math.PI, 10),
    [R - 0.018, H - 0.012], [R - 0.022, H - 0.006], [0, H - 0.006]], nickel, 0, 0, 0, 96)
  const magnet = new THREE.MeshPhysicalMaterial({ color: 0x2b2d31, metalness: 0.6, roughness: 0.42, side: THREE.DoubleSide })
  lathe([[0, H - 0.006], [R - 0.022, H - 0.006], [R - 0.022, H - 0.004], [R - 0.025, H - 0.003], [0, H - 0.003]], magnet, 0, 0, 0, 96)
  for (const rr of [0.032, 0.058, 0.084]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.0009, 6, 96), new THREE.MeshPhysicalMaterial({ color: 0x45484e, metalness: 0.7, roughness: 0.3 }))
    ring.position.z = backZ - (H - 0.003)
    group.add(ring)
  }
}

// Bas-relief: height h above the cut → D·tanh(h/D). Normals follow the same mapping exactly
// (inverse-transpose of its Jacobian: n → (nx·f′, ny·f′, nz) with f′ = sech²(h/D)), so lighting
// and the normal map stay right without recomputing normals across UV seams.
function compressRelief(g: THREE.BufferGeometry, cutZ: number, D: number) {
  const p = g.attributes.position.array as Float32Array
  const n = g.attributes.normal?.array as Float32Array | undefined
  for (let i = 0; i < p.length; i += 3) {
    const h = p[i + 2] - cutZ
    const t = Math.tanh(h / D)
    p[i + 2] = cutZ + D * t
    if (n) {
      const f = 1 - t * t // sech²
      const nx = n[i] * f, ny = n[i + 1] * f, nz = n[i + 2]
      const l = Math.hypot(nx, ny, nz) || 1
      n[i] = nx / l; n[i + 1] = ny / l; n[i + 2] = nz / l
    }
  }
}

// Remove triangles that sit behind the cut and face backward (the made-up back of the model)
function dropBackHalf(g: THREE.BufferGeometry, cutZ: number) {
  const p = g.attributes.position.array as Float32Array
  const src = g.index!.array as Uint32Array
  const keep = new Uint32Array(src.length)
  let n = 0
  for (let t = 0; t < src.length; t += 3) {
    const a = src[t] * 3, b = src[t + 1] * 3, c = src[t + 2] * 3
    const behind = p[a + 2] + p[b + 2] + p[c + 2] < 3 * cutZ
    // z of the face normal: (b − a) × (c − a)
    const nz = (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a])
    if (behind && nz < 0) continue
    keep[n++] = src[t]; keep[n++] = src[t + 1]; keep[n++] = src[t + 2]
  }
  g.setIndex(new THREE.BufferAttribute(keep.slice(0, n), 1))
}

type AnyAttr = THREE.BufferAttribute | THREE.InterleavedBufferAttribute

// An attribute's values as plain floats (de-interleaved, de-quantized)
function readFloats(attr: AnyAttr): Float32Array {
  const n = attr.itemSize, count = attr.count, out = new Float32Array(count * n)
  const inter = (attr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute
  const arr = (inter ? (attr as THREE.InterleavedBufferAttribute).data.array : attr.array) as ArrayLike<number>
  const stride = inter ? (attr as THREE.InterleavedBufferAttribute).data.stride : n
  const off = inter ? (attr as THREE.InterleavedBufferAttribute).offset : 0
  const k = !attr.normalized ? 1
    : arr instanceof Int8Array ? 1 / 127 : arr instanceof Uint8Array ? 1 / 255
    : arr instanceof Int16Array ? 1 / 32767 : arr instanceof Uint16Array ? 1 / 65535 : 1
  const signed = attr.normalized && (arr instanceof Int8Array || arr instanceof Int16Array)
  for (let i = 0, j = off; i < count; i++, j += stride) {
    for (let c = 0; c < n; c++) {
      const v = arr[j + c] * k
      out[i * n + c] = signed && v < -1 ? -1 : v
    }
  }
  return out
}

// A float copy of a geometry with `m` baked in (positions moved, normals turned), always indexed
function bakeGeometry(src: THREE.BufferGeometry, m: THREE.Matrix4): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  const e = m.elements
  const pos = readFloats(src.getAttribute('position'))
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2]
    pos[i] = e[0] * x + e[4] * y + e[8] * z + e[12]
    pos[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]
    pos[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const srcNormal = src.getAttribute('normal')
  if (srcNormal) {
    const nrm = readFloats(srcNormal)
    const q = new THREE.Matrix3().getNormalMatrix(m).elements
    for (let i = 0; i < nrm.length; i += 3) {
      const x = nrm[i], y = nrm[i + 1], z = nrm[i + 2]
      const nx = q[0] * x + q[3] * y + q[6] * z, ny = q[1] * x + q[4] * y + q[7] * z, nz = q[2] * x + q[5] * y + q[8] * z
      const l = Math.hypot(nx, ny, nz) || 1
      nrm[i] = nx / l; nrm[i + 1] = ny / l; nrm[i + 2] = nz / l
    }
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  }
  const srcUv = src.getAttribute('uv')
  if (srcUv) g.setAttribute('uv', new THREE.BufferAttribute(readFloats(srcUv), 2))
  const count = pos.length / 3
  const index = src.index ? new Uint32Array(src.index.array as ArrayLike<number>) : Uint32Array.from({ length: count }, (_, i) => i)
  g.setIndex(new THREE.BufferAttribute(index, 1))
  return g
}

// Vertex splats → a solid silhouette: close small gaps between vertices, then fill every hole
// (openings in filigree get a back too, like a real pin).
function solidify(mask: Float32Array): Float32Array {
  // Square max (dilate) / min (erode) filter, separable; outside the grid counts as empty
  const grow = (m: Float32Array, r: number, dilate: boolean) => {
    const pass = (src: Float32Array, horizontal: boolean) => {
      const out = new Float32Array(src.length)
      for (let a = 0; a < MASK; a++) for (let b = 0; b < MASK; b++) {
        let v = dilate ? 0 : 1
        for (let d = -r; d <= r; d++) {
          const bb = b + d
          const x = horizontal ? bb : a, y = horizontal ? a : bb
          const sv = bb >= 0 && bb < MASK ? src[y * MASK + x] : 0
          v = dilate ? Math.max(v, sv) : Math.min(v, sv)
        }
        out[horizontal ? a * MASK + b : b * MASK + a] = v
      }
      return out
    }
    return pass(pass(m, true), false)
  }
  const closed = grow(grow(mask, 3, true), 3, false)
  // Fill holes: anything not reachable from the border is inside
  const outside = new Uint8Array(MASK * MASK)
  const stack: number[] = []
  for (let i = 0; i < MASK; i++) stack.push(i, (MASK - 1) * MASK + i, i * MASK, i * MASK + MASK - 1)
  while (stack.length) {
    const p = stack.pop()!
    if (outside[p] || closed[p] > 0) continue
    outside[p] = 1
    const x = p % MASK, y = (p / MASK) | 0
    if (x > 0) stack.push(p - 1)
    if (x < MASK - 1) stack.push(p + 1)
    if (y > 0) stack.push(p - MASK)
    if (y < MASK - 1) stack.push(p + MASK)
  }
  const solid = new Float32Array(MASK * MASK)
  for (let i = 0; i < solid.length; i++) solid[i] = outside[i] ? 0 : 1
  return solid
}
