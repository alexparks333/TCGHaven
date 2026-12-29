# Card search, prices & the Cardex

## Card Search Flow

When a collector types a name in the AddCardDialog search box:

```
User types query
  → AddCardDialog debounces 300ms
  → fetch("/api/cards/search?game=lorcana&q=mickey")
  → app/api/cards/search/route.ts (server-side)
  → searchCards(game, query) in lib/api/search.ts — caps the final result list at 40
    (searchCardsUncapped() does the real per-game work; each per-game search*Cards()
    already returns matches best-first, so slicing after is a safe cut, not a re-ranking)
  → calls the game's search (searchPokemonCards / searchLorcanaCards / searchRiftboundCards /
    searchOnePieceCards / searchMtgCards / searchYugiohCards / searchTcgplayerGameCards)
  → loadVisibleCatalog(game) in lib/api/catalog.ts — Firestore-backed, in-memory cached
    per server process (docs/catalog.md, the Deep Dive). Pokémon's searchPokemonCards() only falls
    back to a live api.pokemontcg.io call if the catalog is completely empty (before any sync).
  → rankCards() (lib/api/cardSearch.ts) ranks every card, eBay-style — see below
  → returns up to 40 results as JSON
  → AddCardDialog renders dropdown with name, image, set, price
```

Search never calls an external card API from the browser (rule 3): it reads the catalog on the
server.

**The ranking engine — `lib/api/cardSearch.ts` (2026-10-26, modeled on eBay's keyword
search).** One engine for every game, Add Card, Personal Collections and the Admin
whole-catalog search. Collectors kept failing to find cards ("sabrinas" found nothing because
the old `scoreMatch()` split "Sabrina's" at the apostrophe; "Charizard 9" hard-filtered to cards
numbered 9, hiding the rest), so the old scorer was replaced, not patched:

- **Normalization:** case, accents and punctuation never matter. Apostrophes are *removed*
  ("Sabrina's" → "sabrinas"), every other symbol becomes a space; ★/δ/◇/♀/♂/&/Æ are spelled out
  (star/delta/prism/female/male/and/ae). A word may also span tokens ("hooh" = "Ho-Oh",
  "mrmime" = "Mr. Mime", "pokeball" = "Poké Ball").
- **Every word must match somewhere** — the name (word starts only, no mid-word matches; "cr"
  still won't match "incredible"), Riftbound champion `tags`, or the card's "item specifics":
  set name, set code, rarity, plus per-game extras from `lib/api/searchTerms.ts` (rarity display
  labels — "secret rare" finds One Piece `SEC`, "signature" finds Riftbound `Star` — Riftbound
  `cardType`, and "parallel" for One Piece `_pN` ids). A name hit always outweighs the same word
  hitting a set/rarity.
- **Collector numbers are soft:** any word containing a digit ("9", "009", "#9", "4/102", "TG05",
  "OGN-007a", "OP01-024") boosts cards whose number matches (`numberKey()`: digit runs lose
  leading zeros, anything after "/" is ignored) to the top but never hides the others. It also
  counts if it's part of a set name or card name ("charizard 151", "porygon2"). A number-only
  query is a lookup: it lists only the number matches.
- **Expansion:** plurals ("charizards"); typos, but only for a word that matches nothing as
  typed, and only the closest corrections (1 edit, 2 for 9+ letters — "charzard" → Charizard,
  not Charmander).
- **Best Match order:** exact full name > name prefix > fewer extra name words ("Gengar" before
  "Gengar & Mimikyu-GX") > set/rarity hits; ties go to the more valuable card.
- **Fallback:** if nothing matches every word, cards matching at least half the words are shown
  (eBay's "results matching fewer words"). The Admin search turns this off.
- **Operators:** `-word` excludes, `"quoted phrase"` must appear in the name. Finish words (holo,
  foil, reverse, nonfoil) aren't matched; `searchCards()` uses them to put the foil (or regular)
  row of each card first.
- **Performance:** each card's search index is built once and cached in a `WeakMap` keyed on the
  catalog card object, so it lives exactly as long as the catalog cache's copy of that card. That
  costs ~19MB and ~1.2s on the first MTG search per server process (~3MB / 0.3s for Pokémon); after
  that a search takes ~25ms for Pokémon and ~90ms for MTG. Every caller searching a game must pass
  that game's `searchOptionsFor(game)`, since the index (extra terms included) is cached on first
  use.
- **Tests:** `npm run test:search` (`lib/api/cardSearch.test.mts`, offline, real card names).

---

---

## Price Data

### A raw copy's condition (2026-11-18)

TCGplayer's market price (what tcgcsv gives us) is the **Near Mint** price, and tcgcsv has no
per-condition prices (TCGplayer's own API has them per SKU, but new API keys aren't issued). So a
raw copy is valued at the Near Mint price × its condition's discount — `CONDITION_MULTIPLIER` in
`lib/types.ts`: Mint / Near Mint 1.0, Lightly Played 0.9, Moderately Played 0.65, Heavily Played
0.45. Applied inside `copyPrice()` (its `copy` argument must state `condition` and `grading`), so every copy's price agrees — a card that is not anyone's copy uses `nearMintPrice()`:

- the price routes (copies send `condition` — `PriceAutoUpdater` `priceBody`), and so Inventory,
  Portfolio, Analytics, profiles, the Cardex zoom's "Raw · LP" bubble and Add Card's Market Price;
- price history (`rawPriceOf` discounts each day), so 24h–1y changes match the copy's price;
- `priceAtEntry` is saved as the Near Mint price and discounted when compared (`conditionPrice()`),
  so a later condition edit moves both together.

**The UI never shows the math** (no "90% of Near Mint", no Near Mint price beside a played copy — 2026-11-19, the owner's call): a copy shows its price; the Cardex zoom says only its condition ("Raw · LP", "Lightly Played").

Not discounted: slabs (the grade is the condition — PriceCharting or the Near Mint "Raw est."),
and the **Cardex grid hover** (a card, not a copy: Near Mint). Copies below Near Mint get their
own Inventory / Portfolio row and profile tile (`cardIdentityKey` adds the condition). A friend's
copies carry their condition once their app re-shares their Cardex (`SHARED_FIELDS`).

### How money is counted — the one rule (2026-12-29)

`lib/entryBaseline.ts` — every gain on every screen (Since Entry P&L, Top Performers, the card page,
Inventory, the Gains & Losses chart, Analytics, the Sold page) uses it:

- **Invested** (money actually spent, the Total Invested tile) = what was paid × quantity + grading fees.
  A pull, gift or trade with nothing paid is $0.
- **Gain basis** = what was paid — or, with nothing paid, the price the day it was added
  (`entryBaseline()`), so it starts at $0 — plus grading fees. **Gain** = worth now − gain basis.
- **Sent to Grade** (Edit card): asks what grading cost; the fee is added to `gradingFee`, a raw card
  gets `gradedOn` and its graded price. Its basis keeps its RAW price the day added (so the grading jump
  is a gain): bought $60, raw $90, graded for $25 into a $150 PSA 10 → invested $85, gain $65. One copy
  of several splits off as its own card. **Edit Grade** fixes the grade (no money); taking the grade
  off undoes a send (fee and `gradedOn` cleared).
- A sale's profit = sold for − the lot's invested (Sold page) / − its gain basis (Gains & Losses).
- Daily snapshots store the basis as `k` (since 2026-12-29); older days are worked out from each
  copy's added / graded / sold days (`lib/valueHistory.ts` `basisEvents`).

### Where prices come from

Every price is laid over from the shared catalog (rule 19; `copyPrice()` in `lib/pricing.ts` is the
one pricing rule). Nothing in the app calls tcgcsv, lorcast, Scryfall or pokemontcg.io on a
collector's click: the price routes (`app/api/prices/{game}`) and search read the in-memory
catalog, which the scheduled syncs refresh (docs/catalog.md "Cron-Driven Price Sync": twice a day
for Pokémon, Lorcana, Riftbound and One Piece; daily jobs for Japanese Pokémon, Magic, Yu-Gi-Oh! and
the TCGplayer-engine games). `lowPriceNM` / `lowPriceNMFoil` are TCGplayer's lowest listing in any
condition and are never used for pricing.

**Reading a TCGplayer row (2026-12-29)** — `scripts/lib/tcgplayer-price.mjs` `tcgRowPrice()`, used by
the Pokémon (English and Japanese), Lorcana and One Piece syncs and Pokémon's backup layer: the market
price; with none (nothing sold), the middle of the listings only when it's within 3× (or $5) of the
lowest listing; otherwise the printing is unpriced ("no price" in Add Card — `unpricedPrintings` — and
a card with nothing priced is stagnant, so PriceCharting's ungraded price or staff price it). One
troll listing used to make the middle absurd: a Japanese Cosmog promo showed $34,755.34 (listings $90
and $69,420.67), a League Buddy-Buddy Poffin $85,007.35. A card whose only price was such a middle
doesn't keep it as "last price" either (`keepLastPrices`, `DISTRUSTED_PRICE`). 22 English and 91
Japanese prices on 2026-12-29. A market price far *below* the cheapest listing is left alone: on old
cards the one listing is usually an overpriced lone seller and the sales are the better number.

**English Pokémon early prints** — a 1st Edition or Shadowless price under 75% of the same card's
Unlimited price (and $5 or more below it) is an old, thin sale and is left unpriced
(`entryVariantPrices`, `earlyPrintsWorthMore`): Base Set 1st Edition Charizard showed $500 against
Unlimited $1,047.87 (its cheapest listing: $100,000). Not Japanese — there the later prints can be
the rarer ones.

**Per game** — the source, which field holds which printing, fallbacks and unpriced cards are in
each case study's §6 "Prices":
[Pokémon](./individualgames/pokemon.md#6-prices) ·
[Lorcana](./individualgames/lorcana.md#6-prices) ·
[Riftbound](./individualgames/riftbound.md#6-prices) ·
[One Piece](./individualgames/onepiece.md#6-prices) ·
[Magic](./individualgames/mtg.md#6-prices) ·
[Yu-Gi-Oh!](./individualgames/yugioh.md#6-prices) ·
[Star Wars: Unlimited](./individualgames/swu.md#6-prices) ·
[Gundam](./individualgames/gundam.md#6-prices) ·
[Flesh and Blood](./individualgames/fab.md#6-prices) ·
[Digimon](./individualgames/digimon.md#6-prices) ·
[Palworld](./individualgames/palworld.md#6-prices) ·
[Cyberpunk](./individualgames/cyberpunk.md#6-prices).

---

## Cardex Feature — How Sets Register

The Cardex (`/cardex`) shows a Pokédex-style grid for any set. Cards are greyed out if
not in inventory, full color if owned, with quantity badges. It also hosts the unrelated,
per-user "Personalized Collections" tab — see docs/catalog.md "Personal Collections"
for why that's a fundamentally different feature sharing a page, not another set source.

### Architecture

1. The collector picks a set in `components/pages/CardexPage.tsx`
2. The component calls `GET /api/cardex?game=lorcana&set=Shimmering+Skies`
3. `app/api/cardex/route.ts` reads the Firestore-backed catalog via `loadVisibleCatalog()`
   (`lib/api/catalog.ts`), filters
   by `setName`, sorts by number then rarity, and returns a simplified card array
4. The component overlays owned status by matching against Zustand `cards`

### The Two Matching Strategies

**Primary (apiId):** If `card.apiId` exists, it must exactly equal `catalogCard.id`.
This is the only reliable match for Riftbound Alt Art/Overnumbered/Signature cards that
share collector numbers with their base card.

**Fallback (set + number):** used when `card.apiId` is absent (a hand-typed card), in
`getOwnedInfo()` (`components/pages/CardexPage.tsx`):
- Riftbound: `card.setCode === catalogCard.setCode && card.number === catalogCard.number`.
- Lorcana, Pokémon, One Piece, Magic: `card.set === catalogCard.setName && card.number === catalogCard.number`.
- Yu-Gi-Oh! and the TCGplayer-engine games: the same plus `card.name === catalogCard.name`, because
  their rarity versions share a printed number.

**Warning:** the number fallback can land on the wrong card wherever variants share a number:
Riftbound's Alt Art / Overnumbered / Signature, a One Piece base card and its Parallels
(docs/individualgames/onepiece.md §4), and Pokémon's `tcg-` variants (Poké Ball patterns, error
copies) that share their card's number. A hand-typed copy can then show as owned on more than one
slot. The fix is to add cards from the search dropdown, so `apiId` is set.

### Set Registration

**Lorcana/Riftbound:** To appear in the Cardex set picker, a set must have a `cardexGroup` value
in its **registry** entry (Firestore `registry/main`, docs/catalog.md "Automated Sync")
matching one of that game's `groupOrder` labels. `CardexPage.tsx` fetches `GET /api/set-registry`
once on mount and derives the equivalent of the old hardcoded `LORCANA_GROUPS`/`RIFTBOUND_GROUPS`
client-side via `buildGroupsByGame()`. The `setName` field must exactly match the `setName` field
on the catalog's Firestore card docs — this is also exactly what Admin Catalog's "New Set" form
registers (docs/catalog.md "Admin Catalog Page").

**Pokemon:** No registry entry or `cardexGroup` needed — every set `GET /api/sets?game=pokemon`
returns is automatically groupable, since `CardexPage.tsx`'s `buildPokemonGroups()` derives groups
from each set's `series` (docs/individualgames/pokemon.md §4). A custom/manual Pokemon set (Admin Catalog "New Set") still shows up too — it just lands
in its own trailing "Custom Sets" group rather than a real era, since it has no upstream `series`.
See quirk #9 for the full reasoning. Japanese Pokémon is its own Cardex tab, grouped by era the
same way.

**One Piece, Magic, Yu-Gi-Oh! and the TCGplayer-engine games:** also no `cardexGroup`, for the same
"too many sets to hand-curate" reason (rule 9). `buildOnePieceGroups()` makes two groups from the
registry's bracket-only set `code` — Main Sets (`OP##`) and Special Sets (everything else); Magic
groups by Scryfall's `set_type` (`buildMtgGroups()`); Yu-Gi-Oh! and the engine games group by the
`setType` the sync reads from each set's name (`META_SET_GAMES`). Each case study's §4 has the
detail.

A set is automatically "known" (excluded from the "Special" catch-all below) simply by being
present in the registry with a non-null `cardexGroup` — there's no separate known-sets list to
keep in sync anymore (this replaced the old `LORCANA_KNOWN`/`RIFTBOUND_KNOWN` constants).

### The "Special / Metal" Inventory Bucket

Sets with `fromInventory: true` in the group config skip the API call entirely. Instead,
the component shows inventory cards (`game === activeGame`) whose `card.set` does NOT match
any registered set name for that game. These cards are grouped by their `card.set` value.

This is the catch-all for: D23 cards, Disney Cruise cards, Metal Riftbound cards, McDonald's/One
Piece tournament promos, or any card a collector adds by hand with a custom set name. No catalog is
needed — anything in inventory with an unrecognized set name appears here automatically.

### Per-Game Rarity Toggle Filter

Inside a set, `CardexPage.tsx` renders a row of rarity pills (e.g. "Common", "Illustration Rare",
"Overnumbered Signature") that hide/show cards of that rarity — **wired up for every game**
(`RARITY_TOGGLE_GAMES`). Adding each game was also a live-data check of its rarity list, which found
real gaps (Lorcana's `Iconic`, One Piece's `TR`, Magic's missing sort weights) — always read the
rarities from live data, never from memory.

- **The list is always computed from what's actually in the active set, never hardcoded.** An
  earlier Riftbound-only version used a fixed array of the "real" rarities — which meant any
  value outside it (Rune cards' TCGPlayer-sourced `Showcase`/`Promo` labels, unrelated to the
  champion-card rarities of the same name) was permanently un-hideable no matter what was
  toggled, since no button existed for it. `rarityFilters` (a `useMemo` over `enriched`) fixes
  this generically: every distinct `rarity` string present in the set gets a toggle, full stop —
  a genuinely new/unexpected value (a brand-new Pokémon set's brand-new tier, say) shows up as a
  toggle automatically instead of silently bypassing the filter.
- **Sort order** comes from `CARDEX_RARITY_ORDER` (`lib/api/catalog.ts`, shared with Inventory's
  own rarity filter and `sortCatalogCards()`) — known values sort by their assigned priority
  number, anything not in that map sorts after, alphabetically.
- **Display labels** come from `RARITY_LABELS_BY_GAME` (`lib/utils.ts`) — a genuinely per-game
  map, not one flat shared one, because the same raw string can mean different things in two
  games' catalogs (Riftbound's Rune "Promo" vs. Pokémon's real "Promo" tier). Most rarity strings
  are already human-readable as stored and need no entry here; only oddities get one (Riftbound's
  `Star`/`Showcase`/`Promo`, Pokémon's SCREAMING_SNAKE_CASE `MEGA_ATTACK_RARE`).
- **Colors** come from `RARITY_COLORS` (local to `CardexPage.tsx`). Pokémon's 44 values are
  bucketed into 4 tiers (blue/purple/orange/pink, roughly low-to-high value) rather than 44
  bespoke hex codes — see that constant's own comment for exactly which values land in which tier.
- **To add another game:** add it to `RARITY_TOGGLE_GAMES`, then fill in `RARITY_COLORS` entries
  for its rarity strings (falls back to gray if missing — functional, just visually flat) and a
  `RARITY_LABELS_BY_GAME` entry only if any of its raw strings need friendlier text. No changes
  needed to the filtering logic itself — it's already fully generic.
- `hiddenRarities` (component state, a `Set<string>`) is shared across whichever game is active
  and persists across set switches on purpose — toggling off "Overnumbered" on one Riftbound set
  keeps it off when switching to another. It's irrelevant for a game not in `RARITY_TOGGLE_GAMES`
  (never rendered, never populated for that game).

---
