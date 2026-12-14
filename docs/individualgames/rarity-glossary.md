# Rarity and variant glossary — the words collectors use, across games

A primer for anyone (or any Claude session) new to trading cards. Each game's case study has the
exact ladder for that game in section 3; this page explains the shared vocabulary, and where the same
word means different things in different games.

## Numbers and sets

| Term | Meaning |
|---|---|
| **Set** / expansion | A release of cards sold together (booster packs, a box). Has a name and usually a short code (Pokémon `sv8`, One Piece `OP-09`, Riftbound `OGN`). |
| **Collector number** | The card's printed number, usually `number/set total` (`45/198`). Our catalog stores the number; the total varies by game. |
| **Overnumbered** / **secret rare** | A card numbered **above** the printed set total (`210/198`) — extra, rarer cards hidden in the set. Pokémon calls them secret rares; Riftbound calls its versions "Overnumbered" (rule 18). |
| **Promo** | A card given out or sold outside booster packs (events, boxes, preorders, magazines). Usually its own set or a promo numbering (`SWSH123`, `P-001`). |
| **Starter deck** / **structure deck** | A pre-built playable deck; its cards may be numbered in their own set (One Piece `ST-01`, Kayou MLP `SD01`). |
| **Reprint** | The same card printed again in a later set. Usually a different catalog card (different set + number), sometimes a different price. |

## Rarity

| Term | Meaning |
|---|---|
| **Rarity ladder** | The game's list of rarities from most common to rarest. Every game has its own — never assume one game's codes mean the same in another. |
| **Common / Uncommon / Rare** | The base of almost every ladder. Usually shown by a symbol (●, ◆, ★) on the card. |
| **Chase card** | The rare, valuable cards people open packs hoping for. |
| **Pull rate** | How often a rarity appears ("1 in 36 packs"). Publishers rarely publish it; collectors estimate it. |
| **Short print** | A card printed in smaller numbers than others of its rarity. |

### The same letters, different meanings

| Code | Pokémon / others | Elsewhere |
|---|---|---|
| **SR** | One Piece: Super Rare | Kayou MLP TCG: Silver Rare; Kayou Friendship Eternal: Super Rare |
| **CR** | — | Kayou MLP TCG: Colorful Rare; Kayou Fun Moments: a Snapshot-style rare |
| **SEC** | One Piece: Secret Rare | Yu-Gi-Oh!: Secret Rare (a foil treatment, not a number above the total) |
| **Alt Art** | Riftbound: a rarity of its own (rule 18) | Pokémon / Lorcana: a different picture, often a separate card with its own number |

Store rarity per game (`RARITY_LABELS_BY_GAME` in `lib/utils.ts`), never as one shared list.

## Variants — same card, different printing

Whether a variant is a **separate catalog card** or **a price on the same card** is decided per game
(each case study's section 4). The general patterns:

| Term | Meaning | How we usually store it |
|---|---|---|
| **Foil** / holo / holofoil | A shiny printing. In some games every card exists in foil and non-foil (Lorcana, Magic, Flesh and Blood); in others foil *is* the rarity (Pokémon holo rares). | `marketPriceFoil` on the same card, or the printing's own price |
| **Reverse holo** | Pokémon: the card's frame/background is shiny, the art isn't. Exists for most commons–rares. | Pokémon `finish: 'reverse'`, priced from `variantPrices` |
| **Edition** | Pokémon: 1st Edition / Shadowless / Unlimited (early sets). Yu-Gi-Oh!: 1st Edition / Limited / Unlimited. Flesh and Blood: Alpha / 1st / Unlimited (TCGplayer lists Alpha as 1st Edition, so we store it as `1st`). | `edition` on the copy; `variantPrices` on the catalog card |
| **Alternate art** (alt art) | The same card with a different illustration. | Usually a separate catalog card with its own number or id |
| **Parallel** | One Piece / Kayou: the same card number in a special treatment (different art or foil pattern), told apart by a mark (One Piece's parallel star, Kayou's ◇). Shares a number with the base card. | A separate catalog card (separate TCGplayer product) |
| **Shining** (※) | Kayou MLP TCG: a premium version sharing the base card's number, marked ※. | Planned: a separate card (see `mlp-kayou.md`) |
| **Signature** | A card printed with the artist's or a character's signature (Riftbound Signature, One Piece, Kayou GR※). Printed, not hand-signed, unless it says otherwise. | Separate card |
| **Serial numbered** | A card stamped `/99`, `001/250` — a fixed print run. | Separate card when the game has them |
| **Stamped / prerelease** | A normal card with a stamp (set logo, event, "Prerelease"). | Usually a separate promo card |
| **Language** | The same set printed in another language — often different set lists, numbers and prices. | Japanese Pokémon is its own catalog (`pokemon-jp`); other languages aren't covered |
| **Nexus Night** | Riftbound: a promo foil version given at Nexus Night events. | `nexus` flag on the copy |

## Condition and grading

| Term | Meaning |
|---|---|
| **Raw** | An ungraded card. Priced at Near Mint, then discounted by condition (rule 40, `CONDITION_MULTIPLIER`). |
| **Near Mint (NM) → Heavily Played** | The usual condition scale. Market prices are quoted for NM. |
| **Graded** / **slab** | A card sealed in a plastic case by a grading company with a grade (PSA 10, BGS 9.5, CGC 10). |
| **PSA, BGS, CGC, SGC, TAG** | The grading companies. BGS has subgrades and Black Label; CGC/SGC/TAG have Pristine 10s (`lib/grading.ts`). |
| **Pop / population** | How many copies of a card a grader has graded at each grade. |

Graded prices come only from PriceCharting (rule 39) and are shown with its citation link.
