# User data (Firestore) & the Zustand store

## Firestore / User Data

### Collections — the full picture

```
catalog/{game}/cards/{cardId}          — Shared catalog, admin-write-only (docs/catalog.md)
catalog_snapshot/{game}/chunks/{n}     — Pre-sharded catalog snapshot for cheap cold reads (docs/catalog.md)
catalog_meta/{game}                    — { lastBulkSyncAt, brokenImageIds } — resync-vs-admin-edit
                                          bookkeeping + image-health tracking (docs/catalog.md)
registry/main                          — Set registry, admin-write-only (docs/catalog.md)
sync_status/{game|"mtg-new-set-check"} — Last-run status per sync job, admin-write-only (docs/catalog.md)

users/{uid}/
  cards/{cardId}        — Card objects (this user's inventory)
  soldCards/{cardId}     — Sold-card records (see "Sold Cards" below) — same shape as Card plus
                            soldDate/soldPrice/soldAt (+ optional soldVia/soldNote)
  priceHistory/{cardId} — retired per-user price history; no longer read or written (shared history: price_history/{game})
  purchases/{id}        — Legacy pack purchase records from the removed Spending page —
                            no longer read or written
  collections/{id}      — Personal Collections (docs/catalog.md) — { game, name, cards: [...], createdAt }
  value_months/{YYYY-MM} — The collection's value over time: one real snapshot per (local) day,
                            kept a month to a doc (a year of chart = 12 reads):
                            { month, days: { 'DD': { t: [floors], g: { [game]: { [group|'_']:
                            { v, c, e, b: { [floor]: [v, c, e] under it } } } } } } }.
                            Written by components/ValueSnapshotter.tsx while the app is open (today's
                            entry replaced as cards, prices or the floor change); read by
                            components/portfolio/usePortfolioTimeline.ts (Portfolio "Over time" +
                            Analytics) under the pie chart's filters — games, hidden groups, price
                            floor (exact for floors saved that day: $0.10–$100 + the one set then;
                            otherwise the nearest lower). Today always live = the pie's total.
                            Portfolio's "Gains & Losses" chart (2026-12-29) = each day's value − what
                            was paid for the copies held (nothing paid → their since-added price, so
                            they start at $0) + every sale up to that day (sold price − the same).
                            Worked out as v − e − paidShift() of the copies held that day (from their
                            added / sold days — no new snapshot field); lib/valueHistory.ts. Never
                            rebuilt backwards — a card counts from the day it was logged, a sold one
                            stays in the days it was owned. Days in the first layout (2026-11-19/20,
                            game totals only) are skipped. lib/valueHistory.ts
```

`game` throughout is `pokemon` | `lorcana` | `riftbound` | `onepiece` | `mtg`. The `catalog*`,
`registry`, and `sync_status` collections are public read / admin write; everything under
`users/{uid}/**` is readable/writable only by that same uid — see `firestore.rules` for the
actual enforcement. The app-level `isAdmin`/`ADMIN_UID` check is UX only for direct Firestore
writes (client SDK calls are still really gated by `firestore.rules`), but for the several
Next.js API routes that write admin-only data server-side (`set-registry`, `admin/catalog/
invalidate`, `admin/catalog/lookup`, `sync/{game}`), there previously was no real caller check at
all — any request reaching the route succeeded, regardless of who sent it, because the route
signed *itself* in as the admin bot account rather than verifying who was asking. This is now
closed: every one of those routes calls `verifyAdminRequest()` (`lib/firebase/
verifyAdminRequest.ts`), which checks the caller's own Firebase ID token (sent as `Authorization:
Bearer <token>`, attached client-side via `lib/firebase/authFetch.ts`'s `adminFetch()`) against
Firebase's Identity Toolkit REST API and rejects anyone whose uid isn't `ADMIN_UID`. Every
`sync/{game}` route each split their real logic into a sibling `sync.ts` module (`runPokemonSync`
etc.) precisely so the cron route can still call it in-process post-CRON_SECRET-check without a
second, redundant verification — see docs/catalog.md "Cron-Driven Price Sync".

### Card Object (stored in Firestore)

An abridged view — the real type, with every game and field, is `Card` in `lib/types.ts` (`Game`,
`Edition`, `Finish` and `Language` live there too).

```typescript
{
  id: string           // Firestore document ID (generated client-side)
  game: Game           // one of lib/types.ts ALL_GAMES
  name: string         // Card name (Lorcana includes version: "Mickey - Bob Cratchit")
  set: string          // Human-readable set name (e.g. "Shimmering Skies")
  setCode: string      // Short set code (e.g. "5" for Lorcana, "OGN" for Riftbound)
  number: string       // Collector number as string
  condition: Condition // mint | near_mint | lightly_played | moderately_played | heavily_played
  quantity: number
  purchasePrice: number
  purchaseDate: string  // ISO date string
  isFoil: boolean
  imageUrl?: string    // Cached from catalog at add time
  apiId?: string       // Catalog card ID — CRITICAL for variant matching in Cardex
  currentPrice?: number
  priceUpdatedAt?: string
  createdAt?: string
  priceAtEntry?: number   // market price snapshotted when the card was first added (raw, Near Mint) —
                          // the gain basis when nothing was paid (lib/entryBaseline.ts)
  gradingFee?: number     // Sent to Grade (Edit card): grading costs for the whole lot, USD — part of
                          // what's invested; split pro rata when part of the lot sells
  gradedOn?: string       // YYYY-MM-DD it was sent to grade — absent for a card added as a slab
  gradingCompany?: string // e.g. "PSA", "CGC", "BGS", "SGC" — see cardIdentityKey() below; "Graded cards" below
  grade?: string          // e.g. "10", "9.5", "Authentic"
  group?: string          // user-defined group label (e.g. "Alex & Brother's Cards") — drives
                          // Portfolio's hidden-groups filter feature
  priceLocked?: boolean   // retired — the old "Manual 🔒" price; ignored, cleared when the card is edited
  rarity?: string         // from the catalog at add time (a few Pokémon cards have none)
  nexus?: boolean         // Riftbound only — user-flagged Nexus Night promo-foil variant
  edition?: Edition      // a printing for PRINTING_GAMES (Pokémon, Yu-Gi-Oh!, Flesh and Blood)
  finish?: Finish
  language?: 'en' | 'ja'  // Pokémon only — 'ja' = from the Japanese catalog (docs/individualgames/pokemon.md)
}
```

`lib/utils.ts`'s `cardIdentityKey(card)` is what Inventory groups multiple lots of the "same"
card under — it includes `apiId`/`game`/`isFoil` and, critically, `gradingCompany`+`grade`, so a
raw copy and a graded copy of the same print are never merged into one row with a shared cost
basis (they weren't originally — this was a real bug fixed during a later audit pass).

### Merged catalog cards (2026-12-29)

Two catalog cards that are really one (a hand-added card and the TCGplayer card found later, a
duplicate set's copy) are merged by staff — Admin Catalog: tick both, choose the one to keep, Merge
(`lib/cardMerges.ts` `mergeCatalogCard()`). The other is hidden (never deleted), gets `mergedInto`,
and is listed in `catalog_meta/merges` → `{ [catalog]: { [oldId]: keptId } }`. Only a user may
write their own collection, so each person's app moves their copies the next time it opens
(`components/CardMergeMigrator.tsx`, mounted in `ClientWrapper`): `apiId`, name, set, set code,
number, photo and rarity become the kept card's (`copyFieldsFrom()`); condition, grade, quantity,
purchase price, `priceAtEntry` and notes stay, so the portfolio shows the price change. In Admin
Catalog the hidden card's row says **Merged into {kept card}**, a link to it (`mergedCard`, worked
out by the staff routes — `lib/api/mergedCard.ts`). A kept
hand-added Riftbound card takes over the other's TCGplayer product (`tcgProductId`) and its price;
in every other game the synced card has to be the one kept (the merge refuses otherwise).

**Nothing that names a merged card breaks** — every place a card id is kept follows the merge:
- *Staff badges* (`badge_catalog/main` slots): Admin Catalog's Merge swaps the card in every slot
  that asks for it (`remapBadges()`, saved as a change on the latest copy with `saveBadgeCatalog`).
- *Each person's own data* (only they may write it), moved by their app (`CardMergeMigrator`):
  inventory (every sign-in), and — once per new merge (`localStorage` `tcgh-merges-done-{uid}`) —
  sold records (only those of merged cards are read: `soldCardsOf()`), Personalized Collections, and
  the badges of their own Creator Book (`creator_books/{uid}`, in a transaction).
- *Follow on their own*, because they read the inventory: the Cardex, badge progress, the shared
  Cardex friends see (`shared_cardex`), the portfolio and its value history. Earned badges are
  trophies and are never taken back.

### Sold Cards

A card sold out of Inventory moves to `users/{uid}/soldCards/{cardId}` (`SoldPage.tsx`,
`/sold` route) rather than being deleted — `SoldCard` (`lib/types.ts`) is a `Card` plus
`soldDate`/`soldPrice`/`soldAt`, so P&L on a sale is still computable later. `lib/firebase/db.ts`
exports `loadSoldCards`/`saveSoldCard`/`deleteSoldCard`; a sold card can be restored back into
active inventory (calls the same `addCard` path AddCardDialog uses, deliberately *not* treated
as a "new card unlock" — see "Card Unlocked" celebration under [Zustand Store](#zustand-store)).

**Since 2026-12-16** (the Sold page rework): part of a lot can be sold — the sold cards get a new id with
`quantity` = how many, and the rest stay in Inventory under the old id (`InventoryPage.tsx` `handleSold`);
optional `soldVia` (eBay / TCGplayer / Local / Trade / Other) and `soldNote` — no fees field: the sale
price is entered with fees already out (the Owner); a sale can be edited (rewritten whole) or put back after a confirm. The money rules are in
`lib/sold.ts`: profit = soldPrice − purchasePrice × quantity; no price paid means a $0 cost, so
the whole sale is profit (the Owner, 2026-12-17).

**Loaded on first need (2026-11-30), not at sign-in:** `lib/soldCards.ts` `ensureSoldCards` /
`useSoldCards(uid, when)` — the Sold page, Portfolio while "include sold" is on, and the delete-account
summary; the store's `soldLoaded` says whether they're in. A card sold before they've loaded is kept when
the list arrives. The usage summary only counts them (`countSoldCards`, one aggregate read).

### Sign-up is open (2026-12-04)

Anyone can create an account (email and password, Google or Apple). Until 2026-12-04 a shared invite
code gated it (`/api/auth/verify-passcode` against the `SIGNUP_PASSCODE` env var, and Google / Apple
accounts made without it were deleted again); that's all removed. `SIGNUP_PASSCODE` is unused.

### Deleting an account (2026-11-04)

Settings (⚙️ on your profile) → **Delete account** — required by the App Store for any app with
sign-up. **Two factors** (screens in `components/account/DeleteAccount.tsx`): Settings only emails a
confirmation link (`sendDeleteEmail` — Firebase's email-link sign-in, which must stay enabled in the
Firebase console); the link opens `/confirm-delete`, which checks it (`checkDeleteLink`: sent to this
account's inbox, asked for on this device within the hour) and then needs the password / Google
sign-in again. `lib/firebase/deleteAccount.ts` runs it as the user (there's no admin SDK), in this
order: sign in again (`confirmIdentity` — nothing is deleted if that fails), then profile + usernames +
shared copies in one all-or-nothing batch, then friendships, then every `users/{uid}` folder
(`USER_FOLDERS` — **add any new per-user folder there**), then the Auth user, then this device's
uid-keyed localStorage. `firestore.rules` lets an owner delete their own `profiles/{uid}` and
`shared_badges/{uid}` for this. The Owner account (`ADMIN_UID`) can't be deleted from the app.
Old `invite_codes` can't be listed and are left (they point at a uid that's gone). The public
privacy policy is `app/privacy/page.tsx` (no app shell — ClientWrapper); keep it true to the code.

### Key Firestore Rules

- Firestore rejects `undefined` values entirely. `db.ts` has a `clean()` function that
  strips undefined before any write.
- Always use `|| ''` fallbacks for optional string fields (not `?? undefined`).
- ID generation: `newCardRef(userId)` creates a Firestore doc reference client-side using
  `doc(collection(...))` — zero network cost, unique ID guaranteed.

### Optimistic UI Pattern

1. Card is saved to Zustand immediately (instant UI update)
2. `saveCard(userId, cardId, card)` writes to Firestore asynchronously in background
3. On page refresh, `loadCards(userId)` re-fetches from Firestore and re-populates Zustand

---

---

## Graded cards

A copy is graded when `gradingCompany` is set. Its fields: `grade` ("10", "8.5", "Authentic"),
`certNumber` (the slab's cert number — the "Slab ID"; a string, leading zeros kept), `gradeTier`
(which label a 10 carries: BGS `pristine` / `black` = Black Label; CGC, SGC, TAG `pristine`) and
`subgrades` (BGS only: centering / corners / edges / surface). An edit sends a removed grade, cert,
tier or subgrades as cleared (an edit merges into the saved card).

The rules — each grader's grades, the words printed beside them, the 10s' labels, cert formats and
verify links — are `lib/grading.ts` (researched 2026-11-10 from the graders' pages and hobby
references). Facts that drove it: PSA gives half grades only up to 8.5 (no 9.5) and has no premium
labels; BGS 9.5 and 10 are gold, a Black Label is a 10 with four 10 subgrades, the rest silver;
CGC / SGC / TAG have Gem Mint 10 and Pristine 10 (gold label); TAG has no 9.5; SGC's label is black.
Cert lookups: PSA `psacard.com/cert/{n}`, CGC `cgccards.com/certlookup/{n}/`, TAG
`my.taggrading.com/card/{cert}`; BGS and SGC are lookup forms.

`components/SlabCase.tsx` draws every slab (Add Card's card view, the Cardex zoom view and grid
tiles, profile tiles) like the grader's real one — PSA's red-framed white label, Beckett's tier
colours with subgrades, CGC's silver label and black grade box, SGC's black "tuxedo", TAG's text
printed in the clear case with a QR code — with the cert number where each prints it. The scanner
reads company, grade and cert off a slab's label and saves the cert too.

## Zustand Store

`lib/store.ts` — mostly in-memory (cards/priceHistory/purchases/soldCards are never persisted,
always re-loaded from Firestore on login), but wrapped in Zustand's `persist` middleware with a
`localStorage` backing (`createJSONStorage(() => localStorage)`, key `"tcghaven-filters"`) for a
small, deliberately-scoped slice of display/filter preferences via `partialize`:
`calcFloor`, `activeGames`, `trackedGames`, `timeFrame`, `hiddenGroups`, `portfolioSort`,
`includeSold`, `lastPriceRefresh`. None of this is inventory data — it's UI state that's reasonable to survive a
refresh/relaunch without waiting on Firestore.

**Portfolio settings follow the account, live** — website and iPhone app alike, and they only
change when the user changes them. The Filters panel (`calcFloor`, `activeGames`, `hiddenGroups`)
plus Portfolio's own P&L window (`timeFrame`), card sort (`portfolioSort`) and "include sold"
toggle (`includeSold`) are stored on `users/{uid}/settings/preferences` (`filters` field, next to
`trackedGames`). `lib/preferencesSync.ts`'s `startPreferencesSync()` (started by `AuthProvider.tsx`
on sign-in) listens to that doc with `onSnapshot` (tracked games included) and writes local
changes back — clicks at once, the typed floor after a 600 ms pause, any pending save flushed on
`pagehide` / app backgrounded. A pending local change is never overwritten by an older remote
copy. localStorage is only the first-paint copy. An account that has never saved filters (or an
older save missing a field) gets filled in from the first signed-in device.

- **Loading the account's tracked games must use `applyAccountTrackedGames()`**, never
  `setTrackedGames()` — the latter (Inventory's "+") also switches the new game on in the Portfolio
  filter, which at sign-in on a fresh device (localStorage = Riftbound only) switched every
  filtered-out game back on and saved that to the account (fixed 2026-11-04).

### State Shape (abridged — see `lib/store.ts` for the full shape)

```typescript
{
  cards: Card[]              // all user's cards, loaded from Firestore on login
  soldCards: SoldCard[]      // see "Sold Cards" above
  priceHistory: PriceHistory[]
  activeGame: Game           // selected game filter
  lastPriceRefresh: string | null
  cardUnlocks: Array<{ id: string; card: Card }>  // queue for CardUnlockToast, below

  // Actions (non-exhaustive)
  loadUserCards(cards)
  loadUserSoldCards(cards)
  loadUserPriceHistory(history)
  addCard(card)
  updateCard(cardId, updates)
  removeCard(cardId)
  updateCardPrice(cardId, price)
  addPriceHistoryPoint(cardId, price, date)   // dedupes to one point per calendar day
  applyPriceUpdates(updates)                   // batched form of the above two, O(n) not O(n²)
  setLastPriceRefresh(date)
  pushCardUnlock(card) / dismissCardUnlock(id)
  clearUserData()            // called on sign out — clears cards/priceHistory/soldCards
                              // but NOT the persisted filter/display prefs above
}
```

### "Card Unlocked" celebration

`components/CardUnlockToast.tsx`, mounted once globally in `ClientWrapper.tsx`. When
`AddCardDialog` adds a card, `isFirstCopyOfCard()` (`lib/utils.ts`) checks — against the
in-memory inventory snapshot from *before* the add, so no race with the optimistic update —
whether this is the very first copy of that exact print the user has ever owned (same
apiId-then-set+number identity rules the Cardex uses; deliberately checked against inventory
alone, not the catalog, so it fires for a manually-typed card in an unregistered set too). If so,
`pushCardUnlock()` queues a celebration toast; the component renders only the front of that
queue so a burst of adds during a big unboxing session shows one celebration at a time. Restoring
a card from Sold (above) reuses the same `addCard` path but is deliberately not treated as a new
unlock. Clicking the toast deep-links to that card's Cardex set.

### Data Loading on Login

`AuthProvider.tsx` runs a `Promise.all` on sign-in, with all four reads isolated by their own
`.catch`:
```typescript
Promise.all([
  loadCards(firebaseUser.uid).catch((err) => { console.error(...); return [] }),
  loadPriceHistory(firebaseUser.uid).catch((err) => { console.error(...); return [] }),
  loadSoldCards(firebaseUser.uid).catch((err) => { console.error(...); return [] }),
])
```
`dataLoading` is set `false` once this resolves (which it now always does, since none of the four
can reject anymore) or in the outer `.catch` for anything outside those four reads (this used to
leave `dataLoading` `true` forever on failure — fixed earlier). This used to be a plain
`Promise.all` with only `loadSoldCards` individually isolated — if any of the other three
(`loadCards`/`loadPriceHistory`/`loadPurchases`) rejected, **none** of the four store-population
calls ran at all, landing the user on a fully empty Inventory/Portfolio/Spending with only a
`console.error`, indistinguishable from real data loss. Each read failing now independently falls
back to `[]` and logs its own specific error, so one flaky read no longer blanks the other three.

---

## Display currency (2026-11-11)

- **What's stored:** every amount stays in **US dollars**: catalog prices, purchase and sale
  prices, history. Settings → **Prices → Currency** only changes what's *shown*.
- **Where the choice lives:** `users/{uid}/settings/preferences.currency`, followed live by
  `lib/preferencesSync.ts`. It's also kept in the store (persisted) and in localStorage, so the
  first paint is already converted.
- **How it converts:** `formatCurrency()` (`lib/utils.ts`) multiplies by today's rate from
  `/api/fx`. That's the ECB reference rates via Frankfurter, cached 6 h on the server and at the
  edge. `lib/currency.ts` holds the list and the current choice. A currency whose rate isn't
  known yet shows USD, never a guess.
- **Redrawing:** changing the currency remounts the app shell (`ClientWrapper`
  `useCurrencyRedraw`), because `formatCurrency` is a plain function.
- **Typed amounts are in the chosen currency too:** How Much Paid, Sale Price and the Filters
  value floor. They're converted to USD on save with `toUSD()` and shown back with `toDisplay()`
  (`lib/currency.ts`), so a CAD collector never sees or types USD.
- **Staff portal:** always USD. Use `formatUSD()` there, and anywhere that must not convert.

## Google sign-in on our own address (2026-11-20)

Firebase's Google sign-in runs a helper page on the project's auth domain. By default that's
`tcghaven-85a34.firebaseapp.com`, which shows in the pop-up's address bar and on Google's "continue
to …" line and looks like a scam to a new collector. `next.config.js` forwards `/__/auth/*` (and
`/__/firebase/*`) to it, and with **`NEXT_PUBLIC_AUTH_ON_SITE=on`** `lib/firebase/config.ts` uses the
site's own host as `authDomain` on tcghaven.org. Every other host (localhost, previews) keeps the
Firebase address. `/__/auth/*` is exempt from the site-wide `X-Frame-Options: DENY`, because our pages
frame its `iframe`.

Order matters: Google rejects an unknown redirect address. **First** Google Cloud → APIs & Services →
Credentials → the Web client (auto created by Google Service) gets redirect URIs
`https://www.tcghaven.org/__/auth/handler` + `https://tcghaven.org/__/auth/handler` (and both as
JavaScript origins). **Then** set the env var in Vercel (Production) and redeploy. Google's name and
logo on that screen come from Google Auth Platform → Branding (app name "TCGHaven", home page, privacy
page, authorized domain tcghaven.org). The iPhone app uses Google's native sheet and isn't affected.

## Forgot password (2026-12-06)

- **Asking:** the sign-in page's "Forgot password?" (`components/pages/LoginPage.tsx`) posts to
  `/api/auth/reset` (`lib/passwordReset.ts`). The server asks Firebase for a one-time reset code
  (Identity Toolkit `accounts:sendOobCode`, `returnOobLink: true`, signed in as
  `FIREBASE_SERVICE_ACCOUNT`, which needs the **Firebase Authentication Admin** role as well as its
  messaging one) and emails our own link, `https://www.tcghaven.org/auth-action?mode=resetPassword&oobCode=…`,
  through Resend (`sendPasswordResetMail()`, from `TCG Haven <noreply@tcghaven.org>`). Same answer
  whether or not the email has an account; one email per address a minute, 10 per IP an hour.
- **Fallback:** when the server can't (no service account / role, no Resend key, an error), it answers
  `fallback` and the page calls Firebase `sendPasswordResetEmail` — Firebase's "Password reset"
  template, whose link opens Firebase's own plain page. (Setting the template's action URL to
  /auth-action in the console failed with "An error occurred updating action URL", 2026-12-06.)
- **The page:** `/auth-action` (`components/auth/AuthActionPage.tsx`, standalone like /privacy) —
  `verifyPasswordResetCode` → `confirmPasswordReset` in the TCGHaven look; any other `mode` is
  forwarded untouched to Firebase's `/__/auth/action`.
