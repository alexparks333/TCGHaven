/**
 * Downloads all card catalogs (name, image, set, number) and syncs them into Firestore —
 * the shared, admin-only-writable catalog every copy of the app reads from (see
 * lib/api/catalog.ts and firestore.rules). Run once: npm run download-cards
 * Re-run whenever new sets release.
 *
 * Requires ADMIN_EMAIL/ADMIN_PASSWORD + the NEXT_PUBLIC_FIREBASE_* vars in .env.local — this
 * script parses that file itself (see loadEnvLocal() below) rather than relying on Node's
 * built-in `--env-file` flag. Signs in as the admin account (same as a real browser session)
 * rather than using a service-account key, so this script satisfies the exact same Firestore
 * security rules as the Admin Catalog page.
 *
 * The actual per-game scraping/sync logic lives in scripts/lib/catalog-sync.mjs, shared with
 * the Admin Catalog "Sync Card Data" Next.js API routes (app/api/sync/[game]/route.ts) — this
 * file is just the CLI entry point.
 *
 * MTG is left out of the default run below: it syncs once a day in its own GitHub Actions job
 * (.github/workflows/sync-mtg.yml, `--only mtg`), because a full run takes ~4.5 minutes. Pass
 * --include-mtg (or --only mtg) to run it here too. See docs/individualgames/mtg.md §8.
 */

import fs from 'node:fs'

// ── .env.local loading ──────────────────────────────────────────────────────────────────────
// Deliberately NOT using Node's `--env-file` flag (as this script used to, via package.json's
// "download-cards" script) — it does not unescape a backslash-escaped `$` the way Next.js's own
// env loader (dotenv-expand) does. ADMIN_PASSWORD contains a `$`, escaped as `\$` in .env.local
// specifically so Next.js's loader (used by every other admin sign-in path — the Admin Catalog
// page, the sync API routes) reads it correctly; `node --env-file` instead left the literal
// backslash IN the value, sending Firebase a wrong (18-char, not 17-char) password and failing
// every sign-in with `auth/invalid-credential`. This was a real, previously-undiscovered bug —
// caught while diagnosing why Riftbound prices looked stale (the CLI fallback for manually
// re-syncing had been silently broken). Parsing the file here and unescaping `\$` ourselves
// matches what Next.js actually does, so this script's sign-in behaves identically to the web
// Admin Catalog page's. If a future secret contains `` ` `` or a bare `#`, the same class of
// mismatch is possible — see CLAUDE.md quirk #23.
function loadEnvLocal() {
  const path = new URL('../.env.local', import.meta.url)
  if (!fs.existsSync(path)) return
  const raw = fs.readFileSync(path, 'utf8')
  for (const line of raw.split('\n')) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
    if (!m) continue
    const [, key, rawValue] = m
    if (process.env[key] !== undefined) continue // real env/shell vars win over the file
    process.env[key] = rawValue.replace(/\\\$/g, '$')
  }
}
loadEnvLocal()

// Imported dynamically, AFTER env vars are loaded above — scripts/lib/catalog-sync.mjs reads
// process.env.NEXT_PUBLIC_FIREBASE_* at module-load time (initializeApp() runs at import time),
// so a static top-level `import` here would run before loadEnvLocal() ever executed.
const { ensureSignedIn, recordCliSyncStatus, downloadPokemon, downloadPokemonJapanese, downloadLorcana, downloadRiftbound, downloadOnePiece, downloadMTG, downloadYugioh,
  downloadSWU, downloadGundam, downloadFaB, downloadDigimon, downloadPalworld, downloadCyberpunk, downloadMlp } =
  await import('./lib/catalog-sync.mjs')

const includeMtg = process.argv.includes('--include-mtg')
// `--only pokemon,pokemon-jp` syncs just those catalogs.
const onlyArg = process.argv.find((a, i) => process.argv[i - 1] === '--only' || a.startsWith('--only='))
const only = onlyArg ? new Set(onlyArg.replace(/^--only=/, '').split(',').map((s) => s.trim())) : null
const JOBS = {
  pokemon: downloadPokemon,
  'pokemon-jp': downloadPokemonJapanese,
  lorcana: downloadLorcana,
  riftbound: downloadRiftbound,
  onepiece: downloadOnePiece,
  mtg: downloadMTG,
  // Yu-Gi-Oh! has its own daily job (.github/workflows/sync-yugioh.yml) — like MTG, only with --only yugioh
  yugioh: downloadYugioh,
  // The TCGplayer-sourced games share one daily job (.github/workflows/sync-tcgplayer-games.yml) —
  // only with --only (e.g. --only swu,gundam,fab,digimon,palworld,cyberpunk)
  swu: downloadSWU,
  gundam: downloadGundam,
  fab: downloadFaB,
  digimon: downloadDigimon,
  palworld: downloadPalworld,
  cyberpunk: downloadCyberpunk,
  // Kayou My Little Pony — from Kayou's site (scripts/lib/kayou-mlp.mjs), in the same daily job
  mlp: downloadMlp,
}
const OWN_JOB = new Set(['yugioh', 'swu', 'gundam', 'fab', 'digimon', 'palworld', 'cyberpunk', 'mlp'])
const selected = Object.keys(JOBS).filter((g) => (only ? only.has(g) : !OWN_JOB.has(g) && (g !== 'mtg' || includeMtg)))

console.log(`📦 Downloading card catalogs: ${selected.join(', ')}`)
if (!only && !includeMtg) console.log('   (skipping MTG — it syncs daily in .github/workflows/sync-mtg.yml; pass --include-mtg to include it)')
await ensureSignedIn()
// Each game's result (or error) is recorded on its sync_status doc; any failure fails the run
const results = await Promise.allSettled(selected.map(async (g) => {
  try {
    const r = await JOBS[g]()
    // The same report the staff portal's Sync button saves (app/api/sync/*/sync.ts), so the Sync
    // panel shows a daily run's new sets, rarities and Needs Review counts too
    const status = {
      ok: true, setCount: typeof r.sets === 'number' ? r.sets : r.setNames.length,
      rarities: [...new Set((r.cards ?? []).map((c) => c.rarity).filter(Boolean))].sort(),
      totalBrokenImages: r.totalBrokenImages, newlyBrokenImages: r.newlyBrokenImages, newlyFixedImages: r.newlyFixedImages,
    }
    if (r.newSetNames) status.newSets = r.newSetNames
    if (r.newPlacements != null) status.newPlacements = r.newPlacements
    if (r.sourceReport) status.sourceReport = r.sourceReport
    await recordCliSyncStatus(g, status)
    return r
  } catch (err) {
    await recordCliSyncStatus(g, { ok: false, error: err.message })
    throw err
  }
}))
const failed = selected.filter((g, i) => results[i].status === 'rejected')
for (const g of failed) console.error(`\n❌ ${g} failed: ${results[selected.indexOf(g)].reason?.message}`)
const done = selected.filter((g, i) => results[i].status === 'fulfilled')
if (done.length) console.log(`\n✅ Done. ${done.map((g) => `${results[selected.indexOf(g)].value.setNames.length} ${g} sets`).join(', ')}.`)
process.exit(failed.length ? 1 : 0)
