import * as THREE from 'three'
import { DEFAULT_LOOK, ROW_DEPTH, SPACING_X, STEP_H, PLINTH_H, tieredSpots, type RoomMaker } from './types'
import { plasterTexture, radialTexture, rng, woodTexture } from './textures'

// The Haven Gallery (the first room, 2026-11-30): a dark green plaster wall falling away into the dark,
// a polished walnut floor, the back rows on tall steps with brass noses, a warm halo on the wall behind
// each back-row pin, and dust drifting slowly through the light.

const WALL_COLOR = 0x16271f

export const havenRoom: RoomMaker = {
  build({ scene, aniso, track, count, cols, rows, locked, coarse, reduced }) {
    const spots = tieredSpots(count, cols, rows)
    const backZ = -(rows - 1) * ROW_DEPTH
    const wallZ = backZ - 1.35
    const roomW = Math.max(cols, 2.2) * SPACING_X + 8

    // a cool rim behind for edge glints, and a warm one from the back left
    scene.add(new THREE.HemisphereLight(0x8fa39a, 0x0b0806, 0.1))
    const rim = new THREE.DirectionalLight(0x9fbfff, 1.1)
    rim.position.set(3.5, 4, -6)
    const rim2 = new THREE.DirectionalLight(0xffc98a, 0.9)
    rim2.position.set(-4, 2.5, -5)
    scene.add(rim, rim2)

    const floorTex = track(woodTexture())
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping
    floorTex.repeat.set(roomW / 3.2, 30 / 3.2)
    floorTex.anisotropy = aniso
    const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(roomW + 10, 30)),
      track(new THREE.MeshStandardMaterial({ map: floorTex, color: 0x9a8a7a, roughness: 0.4, envMapIntensity: 0.25 })))
    floor.rotation.x = -Math.PI / 2
    floor.position.set(0, 0, wallZ + 15)
    scene.add(floor)

    // Wall: deep green plaster, falling away into the dark above (vertex colours over the plaster)
    const wallTex = track(plasterTexture())
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping
    wallTex.repeat.set((roomW + 10) / 4, 3)
    const wallGeo = track(new THREE.PlaneGeometry(roomW + 10, 12, 1, 24))
    const wc = new Float32Array(wallGeo.attributes.position.count * 3)
    for (let i = 0; i < wallGeo.attributes.position.count; i++) {
      const h = wallGeo.attributes.position.getY(i) + 6 // height above the floor
      const v = Math.max(0.08, 1 - Math.pow(Math.max(0, h - 0.4) / 6.5, 0.8))
      wc[i * 3] = wc[i * 3 + 1] = wc[i * 3 + 2] = v
    }
    wallGeo.setAttribute('color', new THREE.BufferAttribute(wc, 3))
    const wall = new THREE.Mesh(wallGeo, track(new THREE.MeshStandardMaterial({ color: WALL_COLOR, map: wallTex, vertexColors: true, roughness: 0.92 })))
    wall.position.set(0, 6, wallZ)
    scene.add(wall)

    const brass = track(new THREE.MeshStandardMaterial({ color: 0xc59a45, metalness: 1, roughness: 0.26 }))
    const riser = track(new THREE.MeshStandardMaterial({ color: 0x120c08, roughness: 0.55 }))
    const stepTop = track(new THREE.MeshStandardMaterial({ map: floorTex, color: 0x8a7a6a, roughness: 0.42, envMapIntensity: 0.25 }))
    const stepW = cols * SPACING_X + 1.4
    for (let d = 1; d < rows; d++) {
      const front = -d * ROW_DEPTH + ROW_DEPTH / 2
      const depthLen = front - wallZ
      const h = d * STEP_H
      const step = new THREE.Mesh(track(new THREE.BoxGeometry(stepW, h, depthLen)), [riser, riser, stepTop, riser, riser, riser])
      step.position.set(0, h / 2, (front + wallZ) / 2)
      const nose = new THREE.Mesh(track(new THREE.BoxGeometry(stepW + 0.02, 0.03, 0.035)), brass)
      nose.position.set(0, h - 0.015, front + 0.005)
      scene.add(step, nose)
    }

    // a halo of light on the wall behind each back-row pin — the pins stand out against it
    const glowTex = track(radialTexture([[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.4)'], [1, 'rgba(255,255,255,0)']]))
    const quad = track(new THREE.PlaneGeometry(1, 1))
    const halos = spots.map((p, i) => {
      if (p.z !== backZ || locked[i]) return null
      const mat = track(new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffcf96, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
      const halo = new THREE.Mesh(quad, mat)
      halo.scale.set(2.3, 2.6, 1)
      halo.position.set(p.x, p.y + PLINTH_H + 0.9, wallZ + 0.005)
      scene.add(halo)
      return mat
    })

    // Dust in the air, drifting slowly through the light
    const DUST = coarse ? 160 : 420
    const dustPos = new Float32Array(DUST * 3)
    const rand = rng(5)
    const spanX = Math.max(cols, 2) * SPACING_X + 1, spanY = rows * STEP_H + 3.2, spanZ = rows * ROW_DEPTH + 1.5
    for (let i = 0; i < DUST; i++) {
      dustPos[i * 3] = (rand() - 0.5) * spanX
      dustPos[i * 3 + 1] = rand() * spanY
      dustPos[i * 3 + 2] = wallZ + 0.3 + rand() * spanZ
    }
    const dustGeo = track(new THREE.BufferGeometry())
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
    scene.add(new THREE.Points(dustGeo, track(new THREE.PointsMaterial({
      map: glowTex, color: 0xffe2b8, size: 0.028, sizeAttenuation: true, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }))))

    return {
      look: DEFAULT_LOOK,
      spots,
      plinths: true,
      halos,
      animated: !reduced,
      update(t, dt) {
        if (reduced) return
        // the dust drifts up and sideways, wrapping round
        for (let i = 0; i < DUST; i++) {
          dustPos[i * 3 + 1] += dt * (0.025 + (i % 7) * 0.004)
          dustPos[i * 3] += Math.sin(t * 0.3 + i) * dt * 0.012
          if (dustPos[i * 3 + 1] > spanY) dustPos[i * 3 + 1] = 0
        }
        dustGeo.attributes.position.needsUpdate = true
      },
    }
  },
}
