# Kayou My Little Pony — case study

**Catalog key(s):** `mlp` — one game, two lines (the TCG and Friendship Eternal) as Cardex groups · **Status:** Live on the dev server since 2026-12-14; hidden on the live site (`lib/comingSoon.ts` `mlp`) until Kayou US OKs showing its images
**Source type:** C — no TCGplayer (the first; see README "Source types")
**Last reviewed:** 2026-12-14 (scorecard 2026-12-14)

Research behind it, with every source: `reports/Kayou My Little Pony card data.md` and its notes in
`research_notes/Kayou My Little Pony card data/` (local to the Mac, not committed).

**Built 2026-12-14 (the Owner: "get the My Little Pony cards in here so I can see them working"):**
cards, sets and pictures from Kayou's site — 2,905 cards in 22 sets, daily — and **prices from
PriceCharting only** (the Owner's call, 2026-12-14): 1,636 cards matched, 656 priced (22.6%). **Not yet:**
the scanner (§10). The Owner confirmed 2026-12-14 that the images are OK to use. **Decided:** one game `mlp` rather than two (simpler for collectors — one "My
Little Pony" in the game picker; the TCG and Friendship Eternal are separate Cardex groups; rarity
codes that mean different things in each line show as their codes). **Still open:** who emails Kayou US
for permission to show images, and launching (set `mlp: false`).

## 1. At a glance

| | My Little Pony TCG (`mlptcg`) | Friendship Eternal (`mlpfe`) |
|---|---|---|
| **Card list from** | Kayou's US site, one page per set (kayouofficial.com/en-US) — official records; fan databases only for effect text and promos (with permission) | Kayou's US site, one page per set — no other structured source exists |
| **Raw price from** | PriceCharting ungraded (`loose-price`) only, matched by console + printed number (`matchPriceCharting()`), with the citation link; staff hand prices for the rest | Same; Moon S1–S4 and Rainbow S1 consoles — Star and Fun Moments have none, so no automatic price |
| **Printing prices** | One price per card; ※ Shining versions are separate cards | One price per card; ◇ parallels are separate cards |
| **Graded prices** | PriceCharting has graded columns but no recorded sales yet | Same |
| **Images from** | Kayou's CDN `static-sg.kayouofficial.com`, ~745×1040 WebP/PNG, hotlinked through `cardImage()` | Same; some landscape cards ~1039×744 |
| **Card id** | `mlp-{cleaned printed code}` — `mlp-bp01-rr02`; Shining `-s` (`mlp-bp01-rr02-s`); a code that clashes with another card carries the set it came in (`mlp-sd01e-sd01-er03`) | `mlp-{code}` — `mlp-mlpme04-sr-001l2`; parallel `-p`; another edition's code printed in this set carries the set (`mlp-fme04-mlpme04-sr-001l2`) |
| **Sync** | `downloadMlp()` daily in `sync-tcgplayer-games.yml` (21:45 UTC) and `npm run download-cards -- --only mlp`; ~70 Kayou pages read one at a time (~1 min); new sets picked up from Kayou's IP & Collections page by themselves | Same sync |
| **Scanner** | Not at first. The printed code (`BP01-RR02`) is a strong candidate for the scanner's code reading later | Not at first |
| **Numbers** (scorecard 2026-12-14) | 2,905 cards in 22 sets (both lines together) · 22.6% priced (656, all PriceCharting) · 100% with a picture · 191 cards (all of Discord!!!) nameless on Kayou's site — named from PriceCharting where it lists them, else by code | — |
| **Accuracy** (expected) | ★★★☆☆ — cards complete and official; prices patchy (~55–75% of cards priced per set, many from 1–5 sales) | ★★☆☆☆ — cards complete and official; about 800 cards have no price source at all |
| **Ease of data** (expected) | ★★★☆☆ — one official source to parse (no API, page data), plus PriceCharting matched by hand-kept console map | ★★☆☆☆ — same parsing; messier codes; no price source for two editions |
| **Biggest risk** | Licensing: no written permission to show Hasbro/Kayou images in a paid app | Same, plus collectors seeing lots of "no price yet" |

## 2. The game in brief

Hasbro owns My Little Pony. **Kayou**, China's biggest trading-card company (passed $1B in 2024 sales),
has made licensed MLP cards in China since 2020 and widened the deal in October 2024 to a co-developed
playable game; the licence reportedly runs to 2029. Kayou's US arm launched in the US in late 2025 and
sells mainly through mass retail — Target, Walmart, Best Buy, GameStop, Barnes & Noble, Amazon, TikTok
Shop — plus hobby stores (distributor PHD Games). Over 7 million booster packs sold.

There are **two different products**, and they should be two games in the app:

- **Friendship Eternal** (友谊永恒 / "小马宝莉卡") — **collectible only**, no rules. Blind packs sold in
  "editions" (Moon, Star, Rainbow, Fun Moments), each English series a separate set. China is far ahead
  (Moon waves 12–13), and South-East Asia / Australia get their own English editions with different
  numbering. We cover the North American English sets.
- **The My Little Pony Trading Card Game** — a **playable game**. Launched in China in April 2025
  (友谊启航), in English on 1 May 2026: starter decks (SD01, six of them, one per Mane Six pony, $19.99)
  and booster sets (BP01 onward; 20-pack displays of 5-card packs, $59.80). Organised play is event
  based so far (launch tournaments, NYCC 2026 Pony Day).

| Line | Set | Code | Cards | English release |
|---|---|---|---:|---|
| TCG | Friendships Begin starter decks ×6 | SD01A–F | 21 each | 1 May 2026 |
| TCG | Friendships Begin Bonus Pack | SD01 | 68 | 1 May 2026 (inside starter decks) |
| TCG | Fantasy Wonderland | BP01 | 191 | Mar–Apr 2026 (sources disagree) |
| TCG | Discord!!! | BP02 | 191 | 2026 |
| TCG | Nightmare Night | BP03 | 190 | by Oct 2026 |
| TCG | Hearth's Warming Eve | BP04 | 197 (incl. tokens TK-01–07) | 30 Oct 2026 |
| TCG | The Coronation | likely BP05 | — | 19 Feb 2027 (announced) |
| FE | Moon Edition Series 1–4 | MLPME01–04 | 186 / 189 / 290 / 162 | Sep 2025 – Oct 2026 |
| FE | Star Edition Series 1 | MLPSE01 | 105 | Feb 2026 |
| FE | Rainbow Edition Series 1–2 | RBE01–02 | 146 / 170 | –, Jan 2026 |
| FE | Fun Moments Series 1–4 | FME01… | 127 / 136 / 148 / 287 | S3 Mar 2026 |

## 3. How the cards are structured

### Set and card numbering
- **TCG:** `{set}-{rarity}{NN}` — `BP01-RR02`, `BP03-C48`, starter decks `SD01-ER08`. Some BP01 Emerald
  Rares carry starter-deck numbers. Tokens are `TK-01`…, promos `PR01`…
- **Friendship Eternal:** `{series}-{rarity}-{NNN}L{n}` — `MLPME01-R-008L1`, `MLPME04-◇ZR-001L5`. The
  `L1`–`L5` suffix tracks the rarity level (R = L1, SR = L2, HR = L3 …); no source explains it.
  Prefixes seen: MLPME01–04 (US Moon), MLPSE01 (Star), RBE01–02 (Rainbow), FME01 (Fun Moments),
  INT01/INT03 (South-East Asia).
- **Kayou's own data has typos:** `FME01-N-020L1` next to `FME-01-CR-001L5`; `※RR_※BP03-RR01`.
  Ids must be cleaned and a few fixed by hand (a small table in the sync).
- English and Chinese printings are numbered differently — separate sets, never merged.

### Rarity ladder — the TCG (one gem-named ladder for every booster set)
| Code | Name | How you spot it | Pull rate (Kayou, English boxes) |
|---|---|---|---|
| C | Common | plain | ~40 per box |
| U | Uncommon | | ~20 per box (with SPR) |
| SPR | Sapphire Rare | event and item cards (BP01: 21 events + 7 items) | in the U slot |
| ER | Emerald Rare | scene/location cards, holo | 1 in 1.05 packs |
| SR | **Silver** Rare (not "Super") | silver treatment | 1 in 2.86 |
| GR | Gold Rare | gold treatment | 1 in 10 |
| CR | **Colorful** Rare | rainbow treatment | 1 in 10 |
| RR | Ruby Rare | one per Mane Six pony per set | 1 in 20 |
| ER※ · GR※ | Shining Emerald / Gold | the ※ mark; **same number as the base card**; GR※ lenticular with a printed artist signature | 1 in 20 each |
| SPR※ · CR※ · RR※ | Shining Sapphire / Colorful / Ruby | the ※ mark | 1 in 80 · 1 in 160 · 1 in 640 (one RR※ per 32-box case) |
| TK · PR | Token · Promo | `TK-01`…, `PR01`… | tokens sometimes replace a Common (BP04's Presents); promos outside packs |

Sources: [Collectable Cartel pull-rate guide](https://collectablecartel.com.au/blogs/news/my-little-pony-tcg-rarity-pull-rate-guide), [tier4.club rarity guide](https://tier4.club/kayou/mlp-tcg-rarity-guide/).

### Rarity ladders — Friendship Eternal (one per edition)
Each edition has its own ladder, and the codes collide with the TCG's (SR is *Super* Rare here,
*Silver* Rare in the TCG; CR is a "Snapshot" rare in Fun Moments, *Colorful* in the TCG) — store
rarity **per game and per edition**. Commonest first; counts from one example series each:

- **Moon** (Series 3, 290 cards): R Rare 60 · SR Super Rare 40 · SSR Super Spark Rare 40 · HR Holo
  Rare 60 · LSR Limited Super Rare 32 · UR Ultra Rare 18 · SGR Super Golden Rare 16 · ZR Zenith Rare
  14 · SC Secret Rare 7 · ◇ZR Diamond Zenith Rare 3. Pack: 3 R, 2 SR, 1 SSR, 1 HR + an 8th card (LSR
  in half of packs, else UR/SGR/ZR/SC/◇ZR). SEA rates for the same ladder: ZR 1 in ~100 packs, SC 1 in
  ~223, ◇ZR 1 in ~6,480. Chase: SC / ZR / ◇ZR ($50–300).
- **Fun Moments** (Series 3, 148): N 20 · ◇N 20 · R 35 · SR 15 · SSR 15 · UR 10 · UGR 9 · CR "Winter
  Snapshot" 12 · ◇CR "Stained Glass Snapshot" 12.
- **Rainbow** (Series 2, 170): BASE 18 · R 30 · SR 14 · ST Special Transparent 20 · SSR 15 · FR Fun Rare
  18 · TR Transparent Rare 12 · TGR Transparent Golden Rare 8 · UR 19 · USR Ultra Special Rare 8 · XR
  Extreme Rare 8.
- **Star** (Series 1, 105): SSR → … → ◇AR (8 tiers, 3 cards per pack).

Exact tier lists for every series are on each Kayou set page — the sync reads them rather than
hard-coding. Source: [Cottier TCG value guide](https://cottiertcg.com.au/blog/kayou-my-little-pony-cards-value).

### Variants and printings
- **※ Shining (TCG)** and **◇ parallel (Friendship Eternal)** share the base card's printed number but
  are worth 10–100× more, Kayou lists them as separate records and PriceCharting as separate products
  (with a leading `*`) → **separate catalog cards**, with an id suffix.
- No foil/non-foil duality, no editions, no serial numbers found. Signatures (GR※) are printed.
- Languages: English only (Chinese and SEA printings left out — different numbering, no price source).

See [`rarity-glossary.md`](./rarity-glossary.md) for the shared terms and the code collisions table.

## 4. How our catalog models it

- **One game, `mlp`** ("My Little Pony"), catalog `catalog/mlp/cards/{id}`, set list `catalog_meta/mlp.sets`.
  It's served by the shared catalog engine the TCGplayer-sourced games use (`TCGPLAYER_SOURCED_GAMES`
  in `lib/types.ts` includes it; `TCGPLAYER_GAMES.mlp` in `scripts/lib/tcgplayer-games.mjs` holds only its
  Cardex labels and `source: 'kayou'`, so the TCGplayer sync and report skip it) — search, the Cardex,
  Add Card and the prices route (`/api/prices/mlp`) work with no game-specific code.
- **Card fields:** `id`, `name`, `number` (the printed code without Friendship Eternal's `L1`–`L5`
  suffix: `BP01-RR02`, `MLPME03-R-060`), `set` (set code), `setName`, `rarity` (Kayou's, Shining
  spelled one way: `RR※`), `variant` (`Shining` / `Parallel` — shown as "Fluttershy (Shining)"),
  `imageUrl` (Kayou's CDN), `line` (`tcg` / `fe`), `kayouId` (the raw printed code), `kayouSeries`
  (Kayou's set page id), `needsName` (Kayou left the name blank — shown by code), price fields at 0.
- **Ids** (`cardIdOf()`): from the cleaned printed code, decided once. Kayou's own data reuses codes,
  so (`buildMlpCatalog()`):
  - a **TCG** card listed in two products with the same name is one card, in the set its code names
    (the four starter-deck locations also in the Bonus Pack);
  - the **same code on a different card** gets the set it came in added (the Rainbow Dash deck's
    Cloudominium is printed `SD01-ER03`, Sugarcube Corner's code; Discord!!!'s own Shining Gold Rares
    are listed under Fantasy Wonderland's codes — checked by eye);
  - a **Friendship Eternal** card printed with another edition's code is a different printing (Fun
    Moments S4 reprints Moon cards in a new treatment, same code) and carries its own set.
- **Sets and Cardex groups** (`MLP_SET_TYPE_LABELS`): TCG — Booster Sets (BP01–BP04), TCG — Starter
  Decks (SD01A–F + the Bonus Pack), Friendship Eternal — Moon / Star / Rainbow / Fun Moments. Release
  months come from each set page ("Release Date"); Discord!!! has none, so `RELEASE_FALLBACK` gives an
  approximate month for ordering.
- **An existing card keeps what collectors see** (name, set, number, rarity as first written); only a
  missing picture is filled in, and a `needsName` placeholder gives way to Kayou's real name. A name
  staff set in Admin Catalog is kept.
- **Not offered on the live site** while `lib/comingSoon.ts` has `mlp: true` (`isGameComingSoon()` —
  Inventory's "+" and the Cardex game bubbles); everything works on the dev server.

## 5. Card data source

- **Kayou's US site.** Each English set page (`/en-US/series/{seriesId}`) is a Next.js page whose
  embedded page data holds one record per card: `name`, `rarity`, `idCode`, `image`, `backImage`,
  `imageWidth`/`imageHeight`, `sortOrder` — plus the set's rarity counts, pull rates, model number
  and release month. Every page checked had exactly its stated card count. No API, no robots.txt, no
  visible terms. The sync reads a **hand-kept list of series ids** (one line per set) and parses each.
- **What it lacks:** card effect text (17 of 190 filled on Nightmare Night) and promos. Fan sources
  have both for the TCG — DreamTCG/MLP-DB JSON (999 cards, English text, 39 promos), PonyRec (1,109
  incl. promos, tokens, upcoming), the Miraheze wiki (CC BY-SA 4.0) — joined by `kayouId`, **only
  after asking the maintainers**. Friendship Eternal has no fan JSON.
- **Counts to watch:** fan databases disagree with Kayou (BP01 173 vs 191, BP03 193 vs 190) — Kayou's
  list is the truth.
- **New sets:** appear on Kayou's site after release → add the series id to the list. The Coronation
  (19 Feb 2027) is the first test.

## 6. Prices

### Raw (ungraded)

**PriceCharting only** (the Owner's call, 2026-12-14). No TCGplayer category exists (tcgcsv's 21 and 38
are Enterplay's old game), so every Kayou card is "stagnant" under rule 42 and takes PriceCharting's
ungraded price through the existing flow: `priceSource: 'pricecharting'` + `pcUrl`, always shown with
the citation. Should TCGplayer ever list the game, its price would win (`livePriceFromPriceCharting`).

- **Where:** the daily PriceCharting job (`scripts/pricecharting-sync.mjs`, 10:30 UTC) downloads
  `other-tcg-cards` (the TCG consoles) and, since 2026-12-14, `other-cards` (Friendship Eternal); the
  next catalog sync puts the prices on the cards.
- **Matching** (`matchPriceCharting()` in `kayou-mlp.mjs` — PriceCharting's Kayou rows carry no
  TCGplayer id, so the usual product-id matcher can't pair them):
  - PriceCharting console → our set by the hand-kept `PC_CONSOLE_SETS` (its names drift: "Warm Hearth"
    is Hearth's Warming Eve, "Discord Edition" is Discord!!!). `PC_CONSOLES_NOT_OURS`: its "Token
    Cards" are Gift tokens, not our Present tokens (same TK numbers); "Promo" has no cards of ours.
  - **TCG:** the printed code ("#SD01D-SPR03", leading zeros ignored). Shining = a `*` before the
    number (Hearth's Warming Eve), or "[Shining …]" / "[Full Art]" (Fantasy Wonderland's events) in the
    name. "[Day]"/"[Night]" and "-A"/"-B" versions match our versioned (Shining) cards. A code two of our
    cards share: the one in PriceCharting's own set.
  - **Friendship Eternal:** rarity + number within the set ("#LSR-9" = `MLPME02-LSR-009`), ◇ parallels apart.
  - Ambiguous rows are skipped, never guessed (Nightmare Night's "[Left]" lands; a card two rows claim).
  - Staff links on the Graded links page win over the matcher.
- **Measured 2026-12-14:** 1,796 PriceCharting MLP rows → 1,636 cards matched (46 ambiguous, 114 with
  no card of ours); **656 with a price today** — PriceCharting has no recent sale for the rest.
  Per set priced: Moon S4 139, Hearth's Warming Eve 103, Discord!!! 103, Fantasy Wonderland 90,
  Nightmare Night 77, Moon S1 53, Friendships Begin bonus pack 47, Moon S3 35. None yet: Moon S2,
  Rainbow S1 (consoles but no prices), Star, Fun Moments, Rainbow S2 (no console).
- **Names differ but codes agree** on ~100 matches — PriceCharting uses sellers' English titles
  ("Fluttershy and the Firefly Fright…"), Kayou its official ones; the printed code decides.
- **Nameless cards** (all of Discord!!!) take PriceCharting's name (`mlpNames` on `graded_prices/mlp`,
  read by `downloadMlp()`), until Kayou's own name appears.
- Typical prices: commons $0.01–1 · SR/SSR/HR ~$1–4 · UR/SPR ~$3–30 · Shining CR / parallel RR $40–150 ·
  SC/ZR chase $40–300.

### Graded (PriceCharting)
Graded columns exist; no sales recorded on any card checked. Flows in automatically if they appear.

### Price history
As every game (daily points from the synced price); history for PriceCharting-priced cards follows
the stagnant-card rules today — check `scripts/lib/price-history.mjs` when building.

## 7. Images

Kayou's CDN (`static-sg.kayouofficial.com`), ~745×1040 WebP or PNG, `Access-Control-Allow-Origin: *`.
Hotlink through `cardImage()` (rule 32). Copying into Firebase Storage would protect against URL
changes but is a step further into redistribution — only after Kayou agrees.

## 8. Sync and operations

`downloadMlp()` / `planMlp()` in `scripts/lib/catalog-sync.mjs`: reads Kayou's IP & Collections page,
then every set page in `KNOWN_MLP_SERIES` plus any other listed set (~70 pages, one at a time, 400 ms
apart, `User-Agent: TCGHaven-catalog-sync/1.0`), keeps the pages whose brand is My Little Pony
(`MLP_IP_ID`), builds the catalog and writes it with `syncToFirestore('mlp', …, { checkImages: false })`
plus the set list. Guards: refuses a run with fewer than 2,500 cards (`MLP_MIN_CARDS`); a known set
whose page fails keeps its cards and its set entry. Runs daily with the TCGplayer-sourced games
(`.github/workflows/sync-tcgplayer-games.yml`), by hand with `npm run download-cards -- --only mlp`, or
from the staff portal's Sync page. First run 2026-12-14: 22 sets, 2,905 cards.

## 9. Accuracy and tests

`npm run test:kayou-mlp` (in the CI deploy gate): code cleaning, ids, Shining/parallel, set names and
groups, page parsing, shared and clashing codes, nameless records, existing cards kept. Measured on the
real pages 2026-12-14: 2,909 Kayou records → 2,905 cards (4 shared starter-deck locations), 0 ids
left out, 1 code clash on a named card, 191 nameless (all of Discord!!!). Accuracy today: cards and
pictures official and complete; **no prices** until the PriceCharting matcher exists.

## 10. Scanner

Not at launch. The TCG's printed code (`BP01-RR02`) suits the scanner's code reading; Friendship
Eternal's long codes are printed small. Revisit after launch (docs/adding-a-game.md Phases 7–8).

## 11. Known gaps and ideas

- **Licensing (the main risk).** Hasbro and Kayou publish no fan or image policy; small free trackers
  show Kayou images with "not affiliated" notices and no takedowns seen, but a paid App Store app is a
  more visible target. Plan: keep images and basic tracking **outside Premium**; add a "not affiliated
  with Kayou or Hasbro — My Little Pony is a trademark of Hasbro" notice; email Kayou US
  (services.us@kayouofficial.com) and possibly permissions@hasbro.com before launch; have a lawyer look
  at the image use. Research, not legal advice.
- **Prices:** ~800 Friendship Eternal cards (Star, Fun Moments, Moon S2, Rainbow) start with no price.
- **No effect text or promos** from the official source — fan sources with permission.
- **Chinese and SEA printings** left out; China is far ahead (Moon 12–13) — a later, separate catalog
  if ever.
- Never scrape eBay (its API licence forbids pricing tools without consent) or Chinese marketplaces
  (China's revised Anti-Unfair Competition Law, Article 13).

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-13 | Kayou's line, not Enterplay's old MLP CCG | The Owner's call — Kayou is what collectors buy now; Enterplay has no singles data |
| 2026-12-13 | Deep research done (`reports/Kayou My Little Pony card data.md`) | Before any code |
| 2026-12-14 | Built: one game `mlp`, from Kayou's site, ids from cleaned printed codes | The Owner asked to see the cards working; one game is simpler for collectors |
| 2026-12-14 | Hidden on the live site (`comingSoon` `mlp`) | No written permission yet to show Kayou/Hasbro images in a paid app |
| 2026-12-14 | Nameless records shown by code (`needsName`), not dropped | All 191 Discord!!! cards have blank names on Kayou's site |
| 2026-12-14 | Prices from PriceCharting only, via its own matcher | The Owner's call; PriceCharting rows carry no TCGplayer id |
| 2026-12-14 | Images OK to use (the Owner) | Licensing question settled |

## 13. Where the code lives

| File | What it does |
|---|---|
| `scripts/lib/kayou-mlp.mjs` (+ `.test.mjs`) | Pure planner: page parsing, code cleaning, ids, sets, the catalog |
| `scripts/lib/catalog-sync.mjs` `planMlp()` / `downloadMlp()` | The polite fetch and the write |
| `scripts/lib/tcgplayer-games.mjs` `TCGPLAYER_GAMES.mlp` | Cardex group labels; `source: 'kayou'` keeps the TCGplayer sync off it |
| `lib/types.ts` | `mlp` in `Game`, `ALL_GAMES`, labels, colour, `TCGPLAYER_SOURCED_GAMES` |
| `lib/comingSoon.ts` `isGameComingSoon()` | Hidden on the live site |
| `app/api/prices/mlp`, `app/api/sync/mlp` | Prices route, staff Sync button (`lib/api/tcgplayerGameRoutes.ts` calls `downloadMlp`) |
| `scripts/download-card-catalog.mjs`, `.github/workflows/sync-tcgplayer-games.yml` | CLI and daily job |
| `scripts/pricecharting-sync.mjs` (+ `matchPriceCharting()`) | PriceCharting prices and names for MLP |
| Still to build | Scanner — §10 |
