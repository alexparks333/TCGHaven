# Individual games — one case study per game

Every game in TCG Haven gets its own case study here: how the game itself works (its sets, numbering,
rarities and variants), where we get its cards, prices and images, how accurate that is, how our
catalog models it, how it syncs, what tests protect it, and what's still missing. Same headings, same
order, every game — so any two can be compared side by side, and a new game is built by filling in
the same page first.

**Read the game's case study before touching anything about that game.** Change how a game works →
update its case study in the same commit. If a case study and the code disagree, the code wins: fix
the case study.

## The files

| File | What it is |
|---|---|
| [`_TEMPLATE.md`](./_TEMPLATE.md) | The case study template — copy it for a new game |
| [`scorecard.md`](./scorecard.md) | Live numbers for every catalog, **generated** by `npm run game-scorecard -- --write` |
| [`rarity-glossary.md`](./rarity-glossary.md) | Card-collecting words used across games: overnumbered, secret rare, alt art, parallel, reverse holo… |
| [`pokemon.md`](./pokemon.md) | Pokémon — English and Japanese |
| [`lorcana.md`](./lorcana.md) | Disney Lorcana |
| [`riftbound.md`](./riftbound.md) | Riftbound (League of Legends TCG) |
| [`onepiece.md`](./onepiece.md) | One Piece Card Game |
| [`mtg.md`](./mtg.md) | Magic: The Gathering |
| [`yugioh.md`](./yugioh.md) | Yu-Gi-Oh! |
| [`swu.md`](./swu.md) | Star Wars: Unlimited |
| [`gundam.md`](./gundam.md) | Gundam Card Game |
| [`fab.md`](./fab.md) | Flesh and Blood |
| [`digimon.md`](./digimon.md) | Digimon Card Game |
| [`palworld.md`](./palworld.md) | Palworld |
| [`cyberpunk.md`](./cyberpunk.md) | Cyberpunk |
| [`mlp-kayou.md`](./mlp-kayou.md) | Kayou My Little Pony (the TCG + Friendship Eternal) — live since 2026-12-15 |

## Every game at a glance

<!-- OVERVIEW-TABLE: from each case study's "At a glance" (reviewed 2026-12-14) and scorecard.md — keep in step -->
Numbers: `scorecard.md`, measured 2026-12-14. Ratings: the scales under "Ratings" below.

| Game | Type | Cards from | Raw price from | Cards | Priced | PriceCharting graded | Accuracy | Ease | Biggest risk |
|---|---|---|---|---:|---:|---:|---|---|---|
| [Pokémon EN](./pokemon.md) | B | TCGplayer decides; pokemontcg GitHub data checks | TCGplayer per printing; pokemontcg.io / tcgdex / Cardmarket backups | 28,701 | 99.0% | 22,684 | ★★★★☆ | ★★★☆☆ | A matching change that duplicates cards (ids are permanent) |
| [Pokémon JP](./pokemon.md) | TCGplayer only (own module) | TCGplayer | TCGplayer | 30,728 | 89.0% | 16,733 | ★★★☆☆ | ★★★★☆ | 3,392 unpriced cards with no fallback |
| [Lorcana](./lorcana.md) | B | lorcast; TCGplayer adds promos | lorcast (tracks TCGplayer) | 3,679 | 99.3% | 1,214 | ★★★★☆ | ★★★☆☆ | A new rarity lorcast hides from search (rule 4) |
| [Riftbound](./riftbound.md) | B | Riot's gallery; TCGplayer adds Runes, promos | TCGplayer | 1,747 | 96.3% | 452 | ★★★★☆ | ★★★☆☆ | The gallery is a scraped page — a layout change stops the sync |
| [One Piece](./onepiece.md) | B | TCGplayer (one product = one card); apitcg checks | TCGplayer per product | 7,402 | 96.8% | 2,730 | ★★★★☆ | ★★★★☆ | Legacy and newer cards label versions differently |
| [Magic](./mtg.md) | B | Scryfall bulk data | Scryfall's TCGplayer prices | 102,075 | 96.6% | 15,269 | ★★★★☆ | ★★★★★ | Scryfall format change / late GitHub schedule → 102k stale prices |
| [Yu-Gi-Oh!](./yugioh.md) | B | TCGplayer; YGOPRODeck checks | TCGplayer per edition | 44,703 | 98.3% | 29,003 | ★★★★★ | ★★★★☆ | TCGplayer's corrections never reach existing cards |
| [Star Wars: Unlimited](./swu.md) | A | TCGplayer | TCGplayer | 9,788 | 95.4% | 268 | ★★★★☆ | ★★★★★ | No independent check of TCGplayer's listings |
| [Gundam](./gundam.md) | A | TCGplayer | TCGplayer | 2,201 | 99.2% | 454 | ★★★★☆ | ★★★★☆ | Absurd single-sale prices ($9,999 parallels) used as-is |
| [Flesh and Blood](./fab.md) | A | TCGplayer | TCGplayer per edition × finish | 11,051 | 85.3% | 0 (not on PriceCharting) | ★★★☆☆ | ★★★★☆ | Headline price is Unlimited — an Alpha cold foil logged without its printing is undervalued |
| [Digimon](./digimon.md) | A | TCGplayer | TCGplayer | 9,660 | 97.3% | 280 | ★★★★☆ | ★★★★★ | TCGplayer rarity mislabels frozen on first sync |
| [Palworld](./palworld.md) | A | TCGplayer | TCGplayer | 744 | 64% | 0 | ★★☆☆☆ | ★★★★★ | 2nd Edition copies show $0 with no fallback |
| [Cyberpunk](./cyberpunk.md) | A | TCGplayer | TCGplayer | 528 | 94% | 13 | ★★★★☆ | ★★★★★ | Beta and Retail look alike but price differently |
| [Kayou My Little Pony](./mlp-kayou.md) | C | Kayou's US site | PriceCharting ungraded only (own matcher) + staff | 2,905 | 22.6% | 0 | ★★☆☆☆ (thin prices) | ★★★☆☆ | PriceCharting set names drift — a new console needs a line in `PC_CONSOLE_SETS` |
<!-- /OVERVIEW-TABLE -->

## What the study found (2026-12-14) — worth fixing

Found while writing the case studies; details and file paths are in each game's section 11. None is
fixed yet — each is a decision or a small project of its own.

**Across games**
1. ~~**Unpriced cards that have a TCGplayer product never get a fallback price.**~~ **Fixed
   2026-12-14:** `stagnantReason()` now calls them `unsold`, so PriceCharting's ungraded price and staff
   pricing reach them (Pokémon JP 3,392, Flesh and Blood 1,625, Yu-Gi-Oh! 762, Star Wars 449, Palworld
   267, Pokémon EN ~280 …). Takes effect after the next daily PriceCharting job + catalog sync; the
   case studies' numbers are from before it.
2. **Rarity labels and sort order have holes:** Japanese Pokémon rarities, Lorcana's `Super Rare` /
   `Quest`, Flesh and Blood's `None`, Palworld/Cyberpunk codes (no labels; Palworld U sorts after SR),
   and `Iconic` missing from Lorcana's foil-only list — mostly `CARDEX_RARITY_ORDER` / `RARITY_COLORS`
   (`lib/api/catalog.ts`) and `RARITY_LABELS_BY_GAME` (`lib/utils.ts`).
3. **"Existing cards never change" also freezes the source's corrections** (Yu-Gi-Oh!, Digimon
   rarities) — nothing reports when TCGplayer fixes something we keep showing wrong.
4. **Real-scan coverage:** the CI scanner check has Pokémon, Riftbound and Lorcana scans only.

**Per game**
- **Magic:** etched copies of ~330 printings priced as foil; 879 etched-only printings never get graded
  prices (`tcgplayer_etched_id` unread); a day without a Scryfall price writes $0 (no `keepLastPrices`);
  still on a GitHub schedule while the main sync moved to Vercel Cron.
- **Lorcana:** ~~duplicates~~ fixed 2026-12-14 (exact product-id dedup, main-set hold, 43 hidden);
  still no source report or planner test.
- **Riftbound:** no source report; the gallery scrape has no saved-page test; 65 rarity overrides
  hint at a sync pattern to fix. (New sets now sort by the registry's release date — 2026-12-14.)
- **Gundam:** 7 cards over $2,000 from single sales — consider a sanity cap or median.
- **Flesh and Blood:** the headline price is Unlimited; price history keeps only Rainbow for 119 cards.
- **Palworld:** the 162 BP01 2nd Edition cards are all unpriced.
- **One Piece:** "(Parallel N)" search labels are wrong for reprints and Manga cards. (Fixed 2026-12-15: OP-05 / OP-15 missing from Main Sets, and the wall of tiny promo sets — see onepiece.md §4.)
- **Code comments that still say "five" games, the Foil checkbox, or old ids** — listed in each study.

## Source types


How a game's cards and prices reach us decides most of how it's built. Every case study names one.
In code, the type A games are `TCGPLAYER_SOURCED_GAMES` / `isTcgplayerSourced()` (`lib/types.ts`):
they share `lib/api/tcgplayerGames.ts` (sets, search, display name), `lib/api/tcgplayerGameRoutes.ts`
(the price and sync handlers behind `app/api/prices/{game}` and `app/api/sync/{game}`) and the
Cardex's `META_SET_GAMES` grouping (with Yu-Gi-Oh!), and call foil "Foil" rather than "Holo" (eBay terms). Flesh and
Blood's extra finishes `rainbow` / `cold` are labelled "Rainbow Foil" / "Cold Foil" by
`components/PrintingTags.tsx`.

| Type | Cards from | Prices from | Games | Building one |
|---|---|---|---|---|
| **A — shared TCGplayer engine** | TCGplayer's category via tcgcsv | TCGplayer via tcgcsv | Star Wars: Unlimited, Gundam, Flesh and Blood, Digimon, Palworld, Cyberpunk | A settings block in `scripts/lib/tcgplayer-games.mjs` `TCGPLAYER_GAMES` (rule 37) — the quickest kind |
| **B — TCGplayer + a checking source** | TCGplayer and/or a game-specific source (pokemontcg GitHub data, lorcast, Scryfall, apitcg, YGOPRODeck, Riot's gallery), matched to each other | TCGplayer via tcgcsv (Magic: Scryfall carries TCGplayer prices; Lorcana: lorcast's prices track TCGplayer) | Pokémon EN, Lorcana, Riftbound, One Piece, Magic, Yu-Gi-Oh! (Japanese Pokémon is TCGplayer-only but built by its own module, `pokemon-jp.mjs`) | Its own planner module + tests + a source report — see the game's case study |
| **C — no TCGplayer** | The publisher's own card list (or a fan database) | PriceCharting ungraded + staff hand prices | Kayou My Little Pony (planned — the first) | Needs an owner decision on the raw-price rule (CLAUDE.md rules 39/42 make TCGplayer the truth) — see `mlp-kayou.md` |

## Ratings

Every "At a glance" table rates the game on two scales, so games can be compared honestly.

**Accuracy** — can a collector trust what they see (the right cards, the right printings, the right price)?

| | Means |
|---|---|
| ★★★★★ | Every printing is its own priced entry from the market of record; tests and a source report check it every sync |
| ★★★★☆ | Right for nearly all cards; a known, documented corner (a few hundred cards, one variant type) is approximate |
| ★★★☆☆ | Right for the main sets; promos, variants or a whole printing type are approximate or missing |
| ★★☆☆☆ | Cards are right but prices are thin (many unpriced, or prices from few sales) |
| ★☆☆☆☆ | Mostly hand-entered or estimated |

**Ease of data** — how much work and risk it is to keep the game current.

| | Means |
|---|---|
| ★★★★★ | One feed, no matching; a new set appears by itself |
| ★★★★☆ | One feed plus light matching or a check source; new sets need no code |
| ★★★☆☆ | Two sources that must be matched card by card; new sets sometimes need a fix |
| ★★☆☆☆ | Fragile matching or a source without a stable id; regular hand fixes |
| ★☆☆☆☆ | Scraping or hand entry |

## Adding a game

1. Research and write the case study first: copy `_TEMPLATE.md` to `{key}.md` and fill sections 1–6
   from research (status **Research**), the way `mlp-kayou.md` was written. Decide the source type.
2. Get the owner's decisions written into it (docs/adding-a-game.md Phase 0.3).
3. Build it following docs/adding-a-game.md — the phases for its source type.
4. Add its catalog key to `scripts/game-scorecard.mjs` `CATALOGS`, run `npm run game-scorecard -- --write`,
   and finish the case study with real numbers (status **Live**). Add it to the tables above.

## Keeping this current

- Re-run `npm run game-scorecard -- --write` whenever you want fresh numbers (it only reads; cheap).
- When a sync, source or price rule changes, update that game's sections and add a Decision log row.
- The case studies are the current truth for each game (`docs/games.md` was retired 2026-12-13 and its
  remaining detail moved into them). The gotchas' full stories stay in `docs/quirks.md`.
