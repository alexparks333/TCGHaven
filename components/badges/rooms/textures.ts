import * as THREE from 'three'

// Canvas-drawn textures shared by the Pin Museum and its rooms (moved out of PinGallery.tsx 2026-11-30)

export function canvasTex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function radialTexture(stops: Array<[number, string]>) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
  for (const [o, col] of stops) g.addColorStop(o, col)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 256)
  return canvasTex(c)
}

// A seeded random, so every visit draws the same marble and wood
export function rng(seed: number) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
}

// Dark polished walnut planks with grain and seams
export function woodTexture() {
  const S = 1024
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const rand = rng(31)
  const planks = 6
  const pw = S / planks
  for (let p = 0; p < planks; p++) {
    // each plank in two lengths, ends staggered
    const cut = (0.25 + rand() * 0.5) * S
    for (const [y0, y1] of [[0, cut], [cut, S]]) {
      const tone = 34 + rand() * 18
      ctx.fillStyle = `rgb(${tone + 22},${tone + 6},${tone - 8})`
      ctx.fillRect(p * pw, y0, pw, y1 - y0)
      // grain
      for (let i = 0; i < 26; i++) {
        const gx = p * pw + rand() * pw
        ctx.strokeStyle = rand() > 0.5 ? `rgba(20,10,4,${0.12 + rand() * 0.18})` : `rgba(120,80,48,${0.06 + rand() * 0.1})`
        ctx.lineWidth = 0.6 + rand() * 1.6
        ctx.beginPath()
        ctx.moveTo(gx, y0)
        for (let y = y0; y < y1; y += 40) ctx.lineTo(gx + Math.sin(y * 0.01 + i) * 3 + (rand() - 0.5) * 2, y)
        ctx.lineTo(gx, y1)
        ctx.stroke()
      }
      // the seam at the plank's end
      ctx.fillStyle = 'rgba(8,4,2,0.7)'
      ctx.fillRect(p * pw, y0, pw, 2)
    }
    ctx.fillStyle = 'rgba(8,4,2,0.75)'
    ctx.fillRect(p * pw, 0, 2, S)
  }
  return canvasTex(c)
}

// Soft plaster noise (tinted green by the wall's material colour)
export function plasterTexture() {
  const S = 256
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(S, S)
  const rand = rng(3)
  for (let i = 0; i < S * S; i++) {
    const v = 218 + rand() * 37
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v
    img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  ctx.filter = 'blur(1.2px)'
  ctx.drawImage(c, 0, 0)
  return canvasTex(c)
}
