import * as THREE from 'three'
import { DEFAULT_LOOK, ROW_DEPTH, SPACING_X, STEP_H, tieredSpots, type RoomMaker } from './types'
import { canvasTex, radialTexture, rng } from './textures'

// The Overgrown Conservatory (the first scene to collect, 2026-11-30): an old glasshouse at dusk. A wall
// of arched iron windows with the sunset behind, vines hanging from the roof and swaying in a slow
// breeze, fireflies drifting and blinking between the pins, soft shafts of evening light through the
// glass, and a worn stone floor with moss in the joints. Built in code (rooms/types.ts) — the vines sway
// on the GPU (one draw for every stem, one for every leaf), so it costs next to nothing to animate.

const BG = 0x0c1712

export const conservatoryRoom: RoomMaker = {
  build({ scene, aniso, track, count, cols, rows, coarse, reduced }) {
    const spots = tieredSpots(count, cols, rows)
    const backZ = -(rows - 1) * ROW_DEPTH
    const wallZ = backZ - 1.35
    const span = Math.max(cols, 2.2) * SPACING_X
    const roomW = span + 8
    const rand = rng(11)

    // ── Light: the dusk sky through the glass behind, cool above and warm low down ────────────────
    scene.add(new THREE.HemisphereLight(0x6f8fa0, 0x1a140c, 0.28))
    const sunset = new THREE.DirectionalLight(0xffa86a, 1.5)
    sunset.position.set(-2.5, 1.6, -6)
    const sky = new THREE.DirectionalLight(0x8fb4ff, 0.9)
    sky.position.set(3, 5, -5)
    scene.add(sunset, sky)

    // ── The glass wall: arched iron windows, the sunset behind ────────────────────────────────────
    const glassTex = track(glassWallTexture())
    glassTex.wrapS = glassTex.wrapT = THREE.RepeatWrapping
    glassTex.repeat.set((roomW + 10) / 3.4, 2)
    glassTex.anisotropy = aniso
    const wall = new THREE.Mesh(track(new THREE.PlaneGeometry(roomW + 10, 13)),
      track(new THREE.MeshBasicMaterial({ map: glassTex, color: 0x8a8a8a, fog: false })))
    wall.position.set(0, 6.5 - 0.2, wallZ)
    scene.add(wall)

    // ── The floor and steps: worn stone tiles, moss in the joints ────────────────────────────────
    const tileTex = track(stoneTileTexture())
    tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping
    tileTex.repeat.set(roomW / 2.4, 30 / 2.4)
    tileTex.anisotropy = aniso
    const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(roomW + 10, 30)),
      track(new THREE.MeshStandardMaterial({ map: tileTex, color: 0x9c9a8c, roughness: 0.78, envMapIntensity: 0.3 })))
    floor.rotation.x = -Math.PI / 2
    floor.position.set(0, 0, wallZ + 15)
    scene.add(floor)
    const stoneMat = track(new THREE.MeshStandardMaterial({ map: tileTex, color: 0x7d7b70, roughness: 0.85 }))
    const stepW = cols * SPACING_X + 1.4
    for (let d = 1; d < rows; d++) {
      const front = -d * ROW_DEPTH + ROW_DEPTH / 2
      const depthLen = front - wallZ
      const h = d * STEP_H
      const step = new THREE.Mesh(track(new THREE.BoxGeometry(stepW, h, depthLen)), stoneMat)
      step.position.set(0, h / 2, (front + wallZ) / 2)
      scene.add(step)
    }

    // Weathered pale stone plinths with aged bronze — not the gallery's black marble
    const plinthTex = track(weatheredStoneTexture())
    plinthTex.anisotropy = aniso
    const plinthMaterials = {
      body: track(new THREE.MeshStandardMaterial({ map: plinthTex, color: 0xcfc6b4, roughness: 0.82, envMapIntensity: 0.35 })),
      trim: track(new THREE.MeshStandardMaterial({ color: 0x7a6a3e, metalness: 1, roughness: 0.48 })),
    }

    // ── Shafts of evening light through the glass ────────────────────────────────────────────────
    const shaftTex = track(shaftTexture())
    const shafts: THREE.MeshBasicMaterial[] = []
    for (let i = 0; i < 3; i++) {
      const mat = track(new THREE.MeshBasicMaterial({ map: shaftTex, color: 0xffc89a, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }))
      const m = new THREE.Mesh(track(new THREE.PlaneGeometry(1.6, 9)), mat)
      m.position.set((i - 1) * span * 0.42 - 0.6, 4.2, wallZ + 2.2)
      m.rotation.set(-0.55, 0, 0.32)
      scene.add(m)
      shafts.push(mat)
    }

    // ── Vines hanging from the roof: along the glass, and a few framing the edges ────────────────
    const time = { value: 0 }
    const vines: Array<{ x: number; z: number; top: number; len: number }> = []
    const along = Math.round((roomW + 4) / (coarse ? 0.7 : 0.45))
    for (let i = 0; i < along; i++) {
      vines.push({ x: -(roomW + 4) / 2 + (i + rand()) * ((roomW + 4) / along), z: wallZ + 0.15 + rand() * 0.5, top: 7.5, len: 2.6 + rand() * 3.4 })
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        vines.push({ x: side * (span / 2 + 0.75 + rand() * 0.9), z: 0.6 - rand() * (rows * ROW_DEPTH), top: 7.5, len: 3.2 + rand() * 3.2 })
      }
    }
    const { stems, leaves } = vineGeometry(vines, rand, track)
    const leafTex = track(leafTexture())
    const stemMat = track(swaying(new THREE.MeshStandardMaterial({ color: 0x3a3320, roughness: 0.9 }), time))
    const leafMat = track(swaying(new THREE.MeshStandardMaterial({ map: leafTex, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.62, envMapIntensity: 0.4 }), time))
    scene.add(new THREE.Mesh(stems, stemMat), new THREE.Mesh(leaves, leafMat))

    // ── Fireflies, drifting and blinking between the pins ─────────────────────────────────────────
    const FLIES = coarse ? 36 : 70
    const flyPos = new Float32Array(FLIES * 3), flyCol = new Float32Array(FLIES * 3)
    const flies = Array.from({ length: FLIES }, () => ({
      c: new THREE.Vector3((rand() - 0.5) * (span + 1.5), 0.6 + rand() * (rows * STEP_H + 2.4), wallZ + 0.6 + rand() * (rows * ROW_DEPTH + 1.2)),
      r: 0.18 + rand() * 0.45, s: 0.12 + rand() * 0.25, p: rand() * 100, b: 0.6 + rand() * 1.4,
    }))
    const flyGeo = track(new THREE.BufferGeometry())
    flyGeo.setAttribute('position', new THREE.BufferAttribute(flyPos, 3))
    flyGeo.setAttribute('color', new THREE.BufferAttribute(flyCol, 3))
    const glowTex = track(radialTexture([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]))
    scene.add(new THREE.Points(flyGeo, track(new THREE.PointsMaterial({
      map: glowTex, size: 0.13, sizeAttenuation: true, vertexColors: true, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }))))
    const fly = (t: number) => {
      for (let i = 0; i < FLIES; i++) {
        const f = flies[i], a = t * f.s + f.p
        flyPos[i * 3] = f.c.x + Math.sin(a) * f.r
        flyPos[i * 3 + 1] = f.c.y + Math.sin(a * 1.3 + f.p) * f.r * 0.6
        flyPos[i * 3 + 2] = f.c.z + Math.cos(a * 0.7) * f.r
        const blink = reduced ? 0.6 : 0.15 + 0.85 * Math.pow(Math.max(0, Math.sin(t * f.b + f.p)), 4)
        flyCol[i * 3] = 1.3 * blink; flyCol[i * 3 + 1] = 1.5 * blink; flyCol[i * 3 + 2] = 0.55 * blink
      }
      flyGeo.attributes.position.needsUpdate = true
      flyGeo.attributes.color.needsUpdate = true
    }
    fly(0)

    return {
      look: {
        ...DEFAULT_LOOK,
        background: BG, exposure: 1.0, env: 0.2, bloom: [0.18, 0.55, 0.95], vignette: 0.55,
        spotColor: 0xffd9a8, spotPower: 13,
      },
      spots,
      plinths: true,
      plinthMaterials,
      animated: !reduced,
      update(t) {
        if (reduced) return
        time.value = t
        fly(t)
        shafts.forEach((m, i) => { m.opacity = 0.045 + Math.sin(t * 0.25 + i * 2.1) * 0.02 })
      },
    }
  },
}

// ── The vines' sway: in the vertex shader, more the further down the vine (its top stays put) ─────
// aSway = (phase, the vine's top, its length)
function swaying<T extends THREE.Material>(mat: T, time: { value: number }): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute vec3 aSway;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float k = clamp((aSway.y - position.y) / aSway.z, 0.0, 1.0);
        float w = k * k;
        transformed.x += (sin(uTime * 0.62 + aSway.x + position.y * 0.8) * 0.16 + sin(uTime * 1.7 + aSway.x * 2.0) * 0.025) * w;
        transformed.z += cos(uTime * 0.48 + aSway.x * 1.3) * 0.07 * w;`)
  }
  mat.customProgramCacheKey = () => 'swaying'
  return mat
}

function vineGeometry(vines: Array<{ x: number; z: number; top: number; len: number }>, rand: () => number,
  track: <T extends { dispose: () => void }>(x: T) => T) {
  const sp: number[] = [], sn: number[] = [], ss: number[] = [], si: number[] = []
  const lp: number[] = [], ln: number[] = [], lu: number[] = [], lc: number[] = [], ls: number[] = [], li: number[] = []
  const RAD = 0.012, SIDES = 5
  for (const v of vines) {
    const phase = rand() * 20
    const curve = new THREE.CatmullRomCurve3(Array.from({ length: 6 }, (_, i) => {
      const s = (i / 5) * v.len
      return new THREE.Vector3(v.x + Math.sin(i * 1.3 + phase) * 0.12, v.top - s, v.z + Math.cos(i * 0.9 + phase) * 0.08)
    }))
    // the stem: a thin tube
    const segs = Math.max(8, Math.round(v.len * 6))
    const frames = curve.computeFrenetFrames(segs, false)
    const base = sp.length / 3
    for (let j = 0; j <= segs; j++) {
      const p = curve.getPointAt(j / segs)
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2
        const n = frames.normals[j].clone().multiplyScalar(Math.cos(a)).add(frames.binormals[j].clone().multiplyScalar(Math.sin(a)))
        sp.push(p.x + n.x * RAD, p.y + n.y * RAD, p.z + n.z * RAD)
        sn.push(n.x, n.y, n.z)
        ss.push(phase, v.top, v.len)
      }
    }
    for (let j = 0; j < segs; j++) {
      for (let k = 0; k < SIDES; k++) {
        const a = base + j * SIDES + k, b = base + j * SIDES + (k + 1) % SIDES, c = a + SIDES, d = b + SIDES
        si.push(a, c, b, b, c, d)
      }
    }
    // the leaves: pairs along the stem, angled out and down, smaller toward the tip
    const nodes = Math.round(v.len / 0.06)
    for (let j = 1; j < nodes; j++) {
      const t = j / nodes
      const p = curve.getPointAt(t)
      // fuller toward the top, thinning out to the tip
      const pairs = t < 0.55 ? 3 : 2
      for (let e = 0; e < pairs; e++) {
        const th = rand() * Math.PI * 2
        const out = new THREE.Vector3(Math.cos(th), -0.35 - rand() * 0.4, Math.sin(th) * 0.7 + 0.25).normalize()
        const side = new THREE.Vector3().crossVectors(out, new THREE.Vector3(0, 1, 0))
        if (side.lengthSq() < 1e-4) side.set(1, 0, 0)
        side.normalize()
        const size = (0.13 + rand() * 0.11) * (1 - t * 0.5)
        const w = size * 0.62
        const nrm = new THREE.Vector3().crossVectors(side, out).normalize()
        if (nrm.z < 0) nrm.negate()
        const lb = lp.length / 3
        for (const [a, b] of [[-0.5, 0], [0.5, 0], [-0.5, 1], [0.5, 1]]) {
          lp.push(p.x + side.x * a * w + out.x * b * size, p.y + side.y * a * w + out.y * b * size, p.z + side.z * a * w + out.z * b * size)
          ln.push(nrm.x, nrm.y, nrm.z)
          lu.push(a + 0.5, b)
          ls.push(phase, v.top, v.len)
        }
        const g = 0.75 + rand() * 0.5, yel = rand() < 0.12 ? 0.18 : 0
        for (let q = 0; q < 4; q++) lc.push((0.2 + yel) * g, (0.36 + yel * 0.5) * g, 0.14 * g)
        li.push(lb, lb + 1, lb + 2, lb + 1, lb + 3, lb + 2)
      }
    }
  }
  const stems = track(new THREE.BufferGeometry())
  stems.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3))
  stems.setAttribute('normal', new THREE.Float32BufferAttribute(sn, 3))
  stems.setAttribute('aSway', new THREE.Float32BufferAttribute(ss, 3))
  stems.setIndex(si)
  const leaves = track(new THREE.BufferGeometry())
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3))
  leaves.setAttribute('normal', new THREE.Float32BufferAttribute(ln, 3))
  leaves.setAttribute('uv', new THREE.Float32BufferAttribute(lu, 2))
  leaves.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3))
  leaves.setAttribute('aSway', new THREE.Float32BufferAttribute(ls, 3))
  leaves.setIndex(li)
  // the sway moves them past their resting bounds: never cull them
  stems.boundingSphere = leaves.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4)
  return { stems, leaves }
}

// ── Textures ────────────────────────────────────────────────────────────────────────────────────────

// One bay of the glass wall: an arched window in dark iron, the dusk sky behind, ivy creeping over it
function glassWallTexture() {
  const W = 512, H = 1024
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  const rand = rng(23)
  ctx.fillStyle = '#0b100d'
  ctx.fillRect(0, 0, W, H)
  const x0 = W * 0.09, x1 = W * 0.91, top = H * 0.06, r = (x1 - x0) / 2
  const pane = new Path2D()
  pane.moveTo(x0, H)
  pane.lineTo(x0, top + r)
  pane.arc(W / 2, top + r, r, Math.PI, 0)
  pane.lineTo(x1, H)
  pane.closePath()
  // the sky: deep blue high up, violet, then the sunset low down
  const sky = ctx.createLinearGradient(0, top, 0, H)
  sky.addColorStop(0, '#1b2646')
  sky.addColorStop(0.38, '#4a4d76')
  sky.addColorStop(0.62, '#b57a78')
  sky.addColorStop(0.78, '#f1a66b')
  sky.addColorStop(0.9, '#f6c98c')
  sky.addColorStop(1, '#6c5a3a')
  ctx.save()
  ctx.clip(pane)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, W, H)
  // far trees, a soft dark line at the horizon
  ctx.fillStyle = 'rgba(20,30,24,0.85)'
  ctx.beginPath()
  ctx.moveTo(0, H)
  for (let x = 0; x <= W; x += 8) ctx.lineTo(x, H * 0.9 - Math.abs(Math.sin(x * 0.05) * 18) - rand() * 14)
  ctx.lineTo(W, H)
  ctx.fill()
  ctx.restore()
  // the iron: mullions, glazing bars, the arch's tracery
  ctx.strokeStyle = '#0f1512'
  ctx.lineCap = 'round'
  ctx.lineWidth = 9
  ctx.stroke(pane)
  ctx.lineWidth = 6
  for (const fx of [0.36, 0.64]) { ctx.beginPath(); ctx.moveTo(W * fx, top + r * 0.35); ctx.lineTo(W * fx, H); ctx.stroke() }
  ctx.lineWidth = 4
  for (let y = top + r * 1.25; y < H; y += H * 0.13) { ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke() }
  ctx.beginPath(); ctx.arc(W / 2, top + r, r * 0.55, Math.PI, 0); ctx.stroke()
  ctx.beginPath(); ctx.arc(W / 2, top + r * 0.62, r * 0.2, 0, Math.PI * 2); ctx.stroke()
  // ivy over the frame
  for (let i = 0; i < 160; i++) {
    const nearEdge = rand() < 0.5
    const x = nearEdge ? (rand() < 0.5 ? x0 : x1) + (rand() - 0.5) * 50 : rand() * W
    const y = nearEdge ? top + rand() * H * 0.7 : top + rand() * r * 0.9
    ctx.fillStyle = `rgba(${18 + rand() * 20},${34 + rand() * 30},${16 + rand() * 12},${0.75 + rand() * 0.25})`
    ctx.beginPath()
    ctx.ellipse(x, y, 5 + rand() * 9, 3 + rand() * 5, rand() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }
  // darker toward the roof
  const shade = ctx.createLinearGradient(0, 0, 0, H * 0.45)
  shade.addColorStop(0, 'rgba(5,8,6,0.55)')
  shade.addColorStop(1, 'rgba(5,8,6,0)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, W, H)
  return canvasTex(c)
}

// Worn stone tiles, moss in the joints
function stoneTileTexture() {
  const S = 512, N = 4, T = S / N
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const rand = rng(41)
  ctx.fillStyle = '#26301f'
  ctx.fillRect(0, 0, S, S)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const tone = 108 + rand() * 40
      ctx.fillStyle = `rgb(${tone},${tone - 4},${tone - 14})`
      ctx.fillRect(x * T + 3, y * T + 3, T - 6, T - 6)
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = rand() > 0.5 ? `rgba(0,0,0,${rand() * 0.12})` : `rgba(255,255,240,${rand() * 0.07})`
        ctx.beginPath()
        ctx.arc(x * T + rand() * T, y * T + rand() * T, 2 + rand() * 14, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  // moss spilling out of the joints
  for (let i = 0; i < 260; i++) {
    const onX = rand() < 0.5
    const line = Math.round(rand() * N) * T
    const along = rand() * S
    ctx.fillStyle = `rgba(${50 + rand() * 30},${80 + rand() * 40},${30 + rand() * 20},${0.35 + rand() * 0.4})`
    ctx.beginPath()
    ctx.arc(onX ? along : line, onX ? line : along, 1.5 + rand() * 5, 0, Math.PI * 2)
    ctx.fill()
  }
  return canvasTex(c)
}

// Pale weathered stone, faintly stained
function weatheredStoneTexture() {
  const S = 256
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const rand = rng(53)
  ctx.fillStyle = '#c9c1b0'
  ctx.fillRect(0, 0, S, S)
  for (let i = 0; i < 300; i++) {
    ctx.fillStyle = rand() > 0.6 ? `rgba(70,80,50,${rand() * 0.08})` : `rgba(0,0,0,${rand() * 0.06})`
    ctx.beginPath()
    ctx.arc(rand() * S, rand() * S, 1 + rand() * 10, 0, Math.PI * 2)
    ctx.fill()
  }
  // streaks, as if rain had run down it
  for (let i = 0; i < 18; i++) {
    const x = rand() * S
    const g = ctx.createLinearGradient(0, 0, 0, S)
    g.addColorStop(0, 'rgba(40,40,30,0.12)')
    g.addColorStop(1, 'rgba(40,40,30,0)')
    ctx.fillStyle = g
    ctx.fillRect(x, 0, 1 + rand() * 3, S * (0.3 + rand() * 0.7))
  }
  return canvasTex(c)
}

// A leaf: a pointed oval with a midrib, white on transparent (tinted by the vertex colour)
function leafTexture() {
  const S = 64
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.moveTo(S / 2, S * 0.02)
  ctx.bezierCurveTo(S * 0.98, S * 0.3, S * 0.86, S * 0.86, S / 2, S * 0.98)
  ctx.bezierCurveTo(S * 0.14, S * 0.86, S * 0.02, S * 0.3, S / 2, S * 0.02)
  ctx.fill()
  ctx.strokeStyle = 'rgba(150,170,120,1)'
  ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(S / 2, S * 0.05); ctx.lineTo(S / 2, S * 0.95); ctx.stroke()
  const t = canvasTex(c)
  t.flipY = false // the leaf's stem end (v = 0) at the vine
  return t
}

// A soft shaft of light: bright down its middle, fading to the sides and the ends
function shaftTexture() {
  const W = 64, H = 256
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  const across = ctx.createLinearGradient(0, 0, W, 0)
  across.addColorStop(0, 'rgba(255,255,255,0)')
  across.addColorStop(0.5, 'rgba(255,255,255,1)')
  across.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = across
  ctx.fillRect(0, 0, W, H)
  ctx.globalCompositeOperation = 'destination-in'
  const along = ctx.createLinearGradient(0, 0, 0, H)
  along.addColorStop(0, 'rgba(0,0,0,0)')
  along.addColorStop(0.25, 'rgba(0,0,0,1)')
  along.addColorStop(0.7, 'rgba(0,0,0,0.6)')
  along.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = along
  ctx.fillRect(0, 0, W, H)
  return canvasTex(c)
}
