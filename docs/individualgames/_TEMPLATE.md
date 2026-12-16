# {Game name} — case study

<!--
HOW TO USE THIS TEMPLATE (delete this comment in the real file)
- Copy to docs/individualgames/{catalog-key}.md (e.g. pokemon.md, mlp-tcg.md). One file per game;
  a game with two catalogs (Pokémon English + Japanese) keeps both in one file, one column each.
- Keep EVERY heading, in this order, even when the answer is "none" — that's what makes the files
  comparable side by side. Add sub-headings under a section freely; never remove or rename one.
- Write what is true TODAY, in the present tense. History goes in "Decision log" (dated), not inline.
- Numbers come from `npm run game-scorecard` (docs/individualgames/scorecard.md) — quote them with
  the date measured. Never guess a number; write "not measured" instead.
- Point to code by path (and function), so the reader can verify. If this file and the code
  disagree, the code wins — fix this file.
- Ratings use the scales in docs/individualgames/README.md ("Ratings").
-->

**Catalog key(s):** `{key}` · **Status:** Live since {date} | Planned | Research
**Source type:** A — shared TCGplayer engine | B — TCGplayer + a checking source | C — no TCGplayer (see README "Source types")
**Last reviewed:** {YYYY-MM-DD} (scorecard {YYYY-MM-DD})

## 1. At a glance

| | |
|---|---|
| **Card list from** | {source — and the check source, if any} |
| **Raw price from** | {source, field, how often} |
| **Printing prices** | {foil / editions / finishes — how each is priced, or "one price per card"} |
| **Graded prices** | {PriceCharting list name and match method, or "not on PriceCharting"} |
| **Images from** | {host, format, typical size} |
| **Card id** | {the rule — decided once, never changes} |
| **Sync** | {schedule, command, workflow} |
| **Scanner** | {supported? how cards are read} |
| **Live numbers** ({date}) | {cards} cards · {sets} sets · {x}% priced · {y}% with image · {z} graded-priced |
| **Accuracy** | {★ rating} — {one line why} |
| **Ease of data** | {★ rating} — {one line why} |
| **Biggest risk** | {the one thing most likely to break or mislead} |

## 2. The game in brief

{Publisher, what kind of game it is (playable TCG / collectible-only), how big, where it's sold, the
release rhythm (main sets per year, expansions, promos, starter decks), languages/regions and which
ones we cover. Enough for someone who has never played it to follow the rest of this file.}

## 3. How the cards are structured

### Set and card numbering
{How a printed number reads (e.g. `123/198`), what the set code looks like, what "overnumbered" means
here (numbers above the set total), promo numbering, anything that shares a number.}

### Rarity ladder
| Code / name | What it is | How you spot it | Roughly how rare |
|---|---|---|---|
| {e.g. C — Common} | {} | {symbol / foil / number range} | {pull rate if known} |

{Which rarities are the chase cards, which are "secret"/overnumbered, and any rarity names that mean
different things in other games.}

### Variants and printings
{Foil / non-foil, reverse holo, editions (1st / Unlimited), alternate arts, parallels, signatures,
serial numbers, stamps, patterns, languages — and for each: is it a separate card in our catalog, or a
printing (Edition / Finish chip) on the same card? Fill the table from real tcgcsv data, not memory
(docs/adding-a-game.md Phase 6.1):}

| Version | How the source lists it (`subTypeName` row / separate product "(tag)") | Our model (chip / own card / not carried) | Priced? (source) |
|---|---|---|---|
| {Normal / Foil} | {subtypes on one product} | {Finish chip} | {TCGplayer} |
| {Alt art} | {separate product "(Alternate Art)"} | {own card} | {TCGplayer} |

{TCGplayer's distinct `subTypeName` values across every group, with counts; any set where it files the
same thing differently; printings sold but never priced (shown "no price"); what collectors
distinguish that no price source has (languages, stamps) — gaps for §11.}

## 4. How our catalog models it

{The Firestore doc (`catalog/{key}/cards/{id}`): the card id rule and why; the fields this game adds;
how variants map (separate ids vs `variantPrices` / `marketPriceFoil` / `finish` / `edition`); how
sets and the Cardex grouping work (registry vs automatic); where rarity labels and colours live; hand
overrides (rule 43) and anything staff can change.}

## 5. Card data source

{Where cards come from (endpoints, files), how a source card becomes a catalog card (matching keys,
the planner module), what's deliberately left out (sealed, tokens, codes…), what the check source
catches, how complete it is (with numbers), and how a new set arrives.}

## 6. Prices

### Raw (ungraded)
{Source and field, update rhythm, how a printing picks its price, condition discounts (rule 40),
fallbacks (backup APIs, PriceCharting ungraded for stagnant cards, staff prices — rule 42), and what
an unpriced card looks like.}

### Graded (PriceCharting)
{List name, match method (TCGplayer product id / set + name + number / staff), cards matched, quirks.}

### Price history
{What's recorded and anything special for this game.}

## 7. Images

{Host, format (AVIF/WebP/JPG), size, `cardImage()` handling, missing-image rate and why, fallbacks.}

## 8. Sync and operations

{Schedule (cron / workflow), commands (`npm run download-cards …`, staff portal Sync button), how long
it takes, guards against bad runs (minGroups, collapse checks, keepIds), and what to do when it fails.}

## 9. Accuracy and tests

{Tests and reports that protect this game (`npm run test:…`, `…-source-report`, real-scan checks),
what they prove, known mismatches against the source, and the accuracy rating's reasoning.}

## 10. Scanner

{Supported or not; how the scanner reads this game (code pattern, name/number), the picture AI index,
known weak spots.}

## 11. Known gaps and ideas

{What's missing or wrong today, and improvements worth doing — each with why it matters.}

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| {YYYY-MM-DD} | {} | {} |

## 13. Where the code lives

| File | What it does |
|---|---|
| {path} | {} |
