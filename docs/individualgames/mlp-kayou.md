# Kayou My Little Pony — case study (design study, not built)

**Catalog key(s):** proposed `mlptcg` (the My Little Pony TCG) and `mlpfe` (Friendship Eternal collectible cards) — two games · **Status:** Research
**Source type:** C — no TCGplayer (the first; see README "Source types")
**Last reviewed:** 2026-12-14 (no catalog yet — numbers below are from research, 2026-12-13)

Full research, with every source: `reports/Kayou My Little Pony card data.md` and its notes in
`research_notes/Kayou My Little Pony card data/` (not committed — local to the Mac). This page is the
build plan in the case-study shape; when it's built, rewrite it in the present tense with real numbers.

**Owner decisions still open** (docs/adding-a-game.md Phase 0.3):
1. Both lines, or one? (Recommended: both — two catalogs.)
2. PriceCharting's ungraded price as the main raw price for these games? (Recommended: yes, through a per-game raw-price setting — §6.)
3. Who emails Kayou US for permission to show names and images, and is launch gated on the answer? (§11.)

## 1. At a glance

| | My Little Pony TCG (`mlptcg`) | Friendship Eternal (`mlpfe`) |
|---|---|---|
| **Card list from** | Kayou's US site, one page per set (kayouofficial.com/en-US) — official records; fan databases only for effect text and promos (with permission) | Kayou's US site, one page per set — no other structured source exists |
| **Raw price from** | PriceCharting ungraded (`loose-price`), matched by console + number, with the citation link; staff hand prices for the rest | Same, but Star Edition and Fun Moments have no PriceCharting page at all → hand prices or "no price yet" |
| **Printing prices** | One price per card; ※ Shining versions are separate cards | One price per card; ◇ parallels are separate cards |
| **Graded prices** | PriceCharting has graded columns but no recorded sales yet | Same |
| **Images from** | Kayou's CDN `static-sg.kayouofficial.com`, ~745×1040 WebP/PNG, hotlinked through `cardImage()` | Same; some landscape cards ~1039×744 |
| **Card id** | Proposed: `{set}-{cleaned idCode}` (e.g. `BP01-RR02`, Shining → `BP01-RR02-S`) — decided once | Proposed: `{region}-{cleaned idCode}` (e.g. `na-MLPME01-R-008L1`, parallel ◇ → `-P`) |
| **Sync** | A new Kayou sync from a hand-kept list of Kayou series ids; weekly is enough (sets change rarely) | Same sync |
| **Scanner** | Not at first. The printed code (`BP01-RR02`) is a strong candidate for the scanner's code reading later | Not at first |
| **Numbers** (research, 2026-12-13) | 963 English cards in 11 card sets (6 starter decks + Bonus Pack + BP01–BP04) | 1,946 English cards in 11 card sets (Moon 1–4, Star 1, Rainbow 1–2, Fun Moments 1–4) |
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

Proposed:
- Two catalogs, `catalog/mlptcg/cards/{id}` and `catalog/mlpfe/cards/{id}`, two `Game` values — every
  `GAMES` array and per-game branch updated by grep (rule 20, docs/adding-a-game.md Phase 5).
- Fields as every game (name, set, setName, number, rarity, imageUrl, `updatedAt`), plus
  `kayouId` (the cleaned printed code), `kayouSeries` (Kayou's series page id), `variant: 'shining' |
  'parallel'` where it applies, and `pcProductId` once PriceCharting matches.
- **Ids from the cleaned printed code**, not Kayou's internal `merch-…` ids (not known to be stable).
- Sets from Kayou's set pages; Cardex groups: TCG by "Starter decks / Boosters / Promos", Friendship
  Eternal by edition (Moon / Star / Rainbow / Fun Moments).
- Rarity labels and colours per game in `RARITY_LABELS_BY_GAME` — two entries, never shared.
- Hand overrides (rule 43) work as for every game.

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
- **No TCGplayer category** (tcgcsv's 95 categories; 21 and 38 are Enterplay's old 2013–2017 game). A
  cheap weekly watch on the tcgcsv category list should alert if one appears — then TCGplayer wins.
- **PriceCharting** carries 7 TCG consoles (under "Other TCG Cards") and 5 Friendship Eternal consoles
  (under "Other Cards"); each card its own product with an ungraded price from US eBay sales of English
  cards. Measured coverage (first 150 rows per console, 2026-12-13): Moon S4 140/150, Warm Hearth
  (BP04) 113/150, Discord (BP02) 104/148, Fantasy Wonderland 90/141, Moon 2025 90/150, Nightmare Night
  81/150, Friendships Begin 47/64, Moon S3 36/150, Promo 6/15, **Moon S2 and Rainbow 0**. No console for
  Star Edition or Fun Moments.
- **The rule change.** Rules 39/42 make TCGplayer the raw-price truth, with PriceCharting's ungraded
  price only for stagnant cards. Two ways in:
  1. *Minimal:* every Kayou card is "stagnant", so the existing flow already applies — `priceSource:
     'pricecharting'` + `pcUrl` + citation; staff prices fill the rest.
  2. *Recommended:* a **per-game raw-price setting** — "PriceCharting first, staff second, TCGplayer
     would win if it ever lists the game" — so the rule stays readable and Kayou isn't a permanent
     exception.
- **Matching.** Kayou cards on PriceCharting have **no TCGplayer id** → match by console + card number
  (close to the existing set + name + number `backupMatch()`), with a **hand-kept console → set map**
  (PriceCharting names drift: "Warm Hearth" = Hearth's Warming Eve, `*` prefixes on parallels, `#SC-3`
  short numbers). The PriceCharting job must also download `other-cards` (it reads `other-tcg-cards`
  today).
- **"No price yet"** must be an honest state in the app — hand-pricing ~800+ cards isn't realistic.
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

Planned: `scripts/lib/kayou-mlp.mjs` (a pure, tested planner: page records → catalog cards, id
cleaning, the typo table) + a download step in `scripts/lib/catalog-sync.mjs`; weekly cron (prices come
from the daily PriceCharting job). Guards: refuse a run if a set returns fewer records than last time
(the collapse check other games use); never change an existing card's id (rule 34's spirit).

## 9. Accuracy and tests

Planned: `npm run test:kayou-mlp` (planner on saved page fixtures, id cleaning, Shining/parallel
handling); a source report comparing Kayou counts per set and rarity with the sync's output; the
PriceCharting console map checked against every console's rows.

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

## 13. Where the code lives

Nothing built yet. Planned:

| File | What it will do |
|---|---|
| `scripts/lib/kayou-mlp.mjs` (+ `.test.mjs`) | Kayou page records → catalog cards; id cleaning; typo table |
| `scripts/lib/catalog-sync.mjs` | The download + `syncToFirestore` step for `mlptcg` / `mlpfe` |
| `scripts/pricecharting-sync.mjs`, `scripts/lib/pricecharting.mjs` | Add `other-cards`; console → set map; match by console + number |
| `lib/types.ts`, `lib/utils.ts` and every `GAMES` list | The two new games (rule 20) |
| `scripts/game-scorecard.mjs` | Add `mlptcg`, `mlpfe` to `CATALOGS` |
