#!/usr/bin/env node
// The test collector "Tess Tester" from the command line — the same account as the Dev panel's
// (app/api/dev/test-friend/route.ts): signed in AS Tess with the client SDK, so every write goes
// through firestore.rules like a real user's. Her password is derived from CRON_SECRET (never stored
// or printed).
//
//   node scripts/test-friend.mjs status              who Tess is, her friendships, her newest card
//   node scripts/test-friend.mjs request <username>  Tess sends <username> a friend request (accept it in the app)
//   node scripts/test-friend.mjs reset [n]           replace ALL of Tess's cards with n (default 12) cheap ones
//                                                     (old list backed up to $BACKUP_DIR or the current folder)
//   node scripts/test-friend.mjs who <uid,uid>       the @username behind uids
//   node scripts/test-friend.mjs add-cards [n]       Tess adds n (default 3) new cheap Pokémon cards today —
//                                                     tags them "New" on her Haven and lights her
//                                                     "new cards" dot in her friends' lists
import fs from 'node:fs'
import { createHmac } from 'node:crypto'

for (const line of fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"|"$/g, '').replace(/\\\$/g, '$')
}
const { initializeApp } = await import('firebase/app')
const { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile } = await import('firebase/auth')
const {
  getFirestore, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, collection, query, where, limit, serverTimestamp,
} = await import('firebase/firestore')

const EMAIL = 'tess.tester@tcghaven.test'
const NAME = 'Tess Tester'
const WANTED_USERNAME = 'tesstester'

function password() {
  const secret = process.env.CRON_SECRET || process.env.ADMIN_PASSWORD || ''
  if (!secret) throw new Error('CRON_SECRET is not set in .env.local')
  return 'T!' + createHmac('sha256', secret).update(EMAIL).digest('base64url').slice(0, 28)
}

const app = initializeApp({
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
}, 'test-friend')
const auth = getAuth(app)
const db = getFirestore(app)

async function signIn() {
  try {
    return (await signInWithEmailAndPassword(auth, EMAIL, password())).user.uid
  } catch (e) {
    if (!/user-not-found|invalid-credential|invalid-login/.test(e.code ?? '')) throw e
    const cred = await createUserWithEmailAndPassword(auth, EMAIL, password())
    await updateProfile(cred.user, { displayName: NAME })
    console.log('Created the Tess Tester account.')
    return cred.user.uid
  }
}

async function ensureProfile(uid) {
  const ref = doc(db, 'profiles', uid)
  const snap = await getDoc(ref)
  if (snap.exists()) return snap.data()
  for (const username of [WANTED_USERNAME, `${WANTED_USERNAME}${Math.floor(Math.random() * 1000)}`]) {
    if ((await getDoc(doc(db, 'usernames', username))).exists()) continue
    const batch = writeBatch(db)
    batch.set(doc(db, 'usernames', username), { uid })
    const data = {
      uid, username, displayName: NAME, displayNameLower: NAME.toLowerCase(), photoURL: '',
      bio: 'Test collector for trying out Friends. Chasing every Origins alt art. 🃏',
      privacy: { cardex: true, badges: true }, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }
    batch.set(ref, data)
    await batch.commit()
    return data
  }
  throw new Error('No free username for the test account')
}

async function readCards(uid) {
  const snap = await getDoc(doc(db, 'shared_cardex', uid))
  return snap.exists() ? JSON.parse(String(snap.data().cards ?? '[]')) : []
}

const pairId = (a, b) => [a, b].sort().join('_')

/** Saves Tess's shared list most valuable first — the order a real app stores it in (FriendsProvider),
 *  so her Haven doesn't jump when today's prices arrive and the tiles re-rank (2026-12-13). */
async function saveCards(uid, cards) {
  const prices = new Map()
  for (const game of new Set(cards.map((c) => c.game))) {
    const ids = cards.filter((c) => c.game === game && c.apiId).map((c) => c.apiId)
    for (let i = 0; i < ids.length; i += 30) {
      const snap = await getDocs(query(collection(db, 'catalog', game, 'cards'), where('__name__', 'in', ids.slice(i, i + 30))))
      for (const d of snap.docs) prices.set(d.id, Math.max(d.data().marketPrice ?? 0, d.data().marketPriceFoil ?? 0))
    }
  }
  const sorted = [...cards].sort((a, b) => (prices.get(b.apiId) ?? 0) - (prices.get(a.apiId) ?? 0))
  await setDoc(doc(db, 'shared_cardex', uid), { cards: JSON.stringify(sorted), updatedAt: serverTimestamp() })
}
// Cheap everyday cards ($0.25–$5), so a test collection doesn't look like a vault
const cheap = (c) => { const p = Math.max(c.marketPrice ?? 0, c.marketPriceFoil ?? 0); return p >= 0.25 && p <= 5 }

/** Replaces Tess's whole shared Cardex with n cheap Pokémon cards, none of them "New" (no added
 *  date). The old list is saved to a backup file first. Tess's test data only. */
async function reset(uid, n, backupDir) {
  const old = await readCards(uid)
  const file = `${backupDir}/tess-cardex-backup-${Date.now()}.json`
  fs.writeFileSync(file, JSON.stringify(old))
  const snap = await getDocs(query(collection(db, 'catalog', 'pokemon', 'cards'), limit(600)))
  const pool = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((c) => !c.hidden && c.imageUrl && cheap(c))
  const cards = []
  for (let i = 0; i < n && pool.length; i++) {
    const c = pool.splice(Math.floor(Math.random() * pool.length), 1)[0]
    cards.push({
      id: `tess-${i}`, game: 'pokemon', name: c.name, set: c.setName ?? '', setCode: c.setCode ?? c.set ?? '',
      number: String(c.number ?? ''), quantity: 1, isFoil: !(c.marketPrice ?? 0) && (c.marketPriceFoil ?? 0) > 0,
      apiId: c.id, imageUrl: c.imageUrl, ...(c.rarity && { rarity: c.rarity }),
    })
  }
  await saveCards(uid, cards)
  console.log(`Tess's Cardex reset: ${old.length} cards → ${cards.length} cheap ones. Old list saved to ${file}`)
}

async function status(uid, profile) {
  const cards = await readCards(uid)
  console.log(`Tess Tester — @${profile.username}  (${cards.length} cards shared)`)
  const newest = profile.newestCard ? new Date(profile.newestCard).toLocaleString() : 'none recorded'
  console.log(`Newest card: ${newest}`)
  const recent = cards.filter((c) => c.createdAt && Date.now() - Date.parse(c.createdAt) < 10 * 86_400_000)
  if (recent.length) console.log(`New (last 10 days): ${recent.map((c) => c.name).join(', ')}`)
  const lists = await Promise.all(['requester', 'addressee'].map((f) => getDocs(query(collection(db, 'friendships'), where(f, '==', uid)))))
  const all = lists.flatMap((s) => s.docs.map((d) => d.data()))
  if (!all.length) console.log('Friendships: none')
  for (const f of all) {
    const other = f.requester === uid ? f.addressee : f.requester
    const p = (await getDoc(doc(db, 'profiles', other))).data()
    console.log(`Friendship: @${p?.username ?? other} — ${f.status}${f.status === 'pending' ? (f.requester === uid ? ' (Tess asked; accept it in the app)' : ' (waiting on Tess)') : ''}`)
  }
}

async function request(uid, raw) {
  const username = String(raw ?? '').trim().replace(/^@/, '').toLowerCase()
  if (!username) throw new Error('Usage: request <username>')
  const u = await getDoc(doc(db, 'usernames', username))
  if (!u.exists()) throw new Error(`No one has the username @${username}`)
  const other = u.data().uid
  const ref = doc(db, 'friendships', pairId(uid, other))
  const cur = await getDoc(ref).catch(() => null)
  if (cur?.exists()) {
    const f = cur.data()
    if (f.status === 'accepted') return console.log(`Tess and @${username} are already friends.`)
    if (f.requester === other) {
      await updateDoc(ref, { status: 'accepted', respondedAt: serverTimestamp() })
      return console.log(`@${username} had already asked — Tess accepted. You're friends.`)
    }
    return console.log(`Tess already asked @${username} — accept it in the app (Friends → Requests).`)
  }
  await setDoc(ref, { users: [uid, other].sort(), requester: uid, addressee: other, status: 'pending', createdAt: serverTimestamp() })
  console.log(`Tess sent @${username} a friend request — accept it in the app (Friends → Requests).`)
}

async function addCards(uid, n) {
  const cards = await readCards(uid)
  const have = new Set(cards.map((c) => c.apiId))
  const snap = await getDocs(query(collection(db, 'catalog', 'pokemon', 'cards'), limit(600)))
  const pool = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((c) => !c.hidden && c.imageUrl && !have.has(c.id) && cheap(c))
  if (!pool.length) throw new Error('No catalog cards to add')
  const now = new Date()
  const added = []
  for (let i = 0; i < n && pool.length; i++) {
    const c = pool.splice(Math.floor(Math.random() * pool.length), 1)[0]
    added.push({
      id: `tess-new-${now.getTime()}-${i}`,
      game: 'pokemon',
      name: c.name,
      set: c.setName ?? '',
      setCode: c.setCode ?? c.set ?? '',
      number: String(c.number ?? ''),
      quantity: 1,
      isFoil: !(c.marketPrice ?? 0) && (c.marketPriceFoil ?? 0) > 0,
      apiId: c.id,
      imageUrl: c.imageUrl,
      ...(c.rarity && { rarity: c.rarity }),
      createdAt: now.toISOString().slice(0, 10),   // a shared copy carries the day only (toSharedCards)
    })
  }
  await saveCards(uid, [...added, ...cards])
  await updateDoc(doc(db, 'profiles', uid), { newestCard: now.getTime(), updatedAt: serverTimestamp() })
  console.log(`Tess added ${added.length} new card${added.length === 1 ? '' : 's'}: ${added.map((c) => `${c.name} (${c.set})`).join(', ')}`)
}

const [cmd = 'status', arg] = process.argv.slice(2)
try {
  const uid = await signIn()
  const profile = await ensureProfile(uid)
  if (cmd === 'status') await status(uid, profile)
  else if (cmd === 'request') await request(uid, arg)
  else if (cmd === 'resort') { await saveCards(uid, await readCards(uid)); console.log("Tess's cards re-saved most valuable first.") }
  else if (cmd === 'who') for (const u of arg.split(',')) { const p = (await getDoc(doc(db, 'profiles', u))).data(); console.log(u.slice(0, 5) + '…', p ? `@${p.username} (${p.displayName})` : 'no profile') }
  else if (cmd === 'reset') await reset(uid, Math.max(1, Math.min(60, Number(arg) || 12)), process.env.BACKUP_DIR || '.')
  else if (cmd === 'add-cards') await addCards(uid, Math.max(1, Math.min(20, Number(arg) || 3)))
  else throw new Error(`Unknown command "${cmd}" — status | request <username> | add-cards [n]`)
  process.exit(0)
} catch (e) {
  console.error('test-friend:', e.message ?? e)
  process.exit(1)
}
