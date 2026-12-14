# Coming soon — features still in development

Since 2026-12-04 (before showing the app to card shops), **Haven Badges** and **Communities** show a
"Coming soon" panel on the live site and in the apps, and work as normal on a local dev server
(`npm run dev`). One switch: `lib/comingSoon.ts` (`IN_DEVELOPMENT`). **To launch one, set it to `false`
and deploy** — every place below follows it.

`isComingSoon(feature)` is true when the feature is in development and this isn't the dev server
(`NODE_ENV`, fixed at build). The panel is `components/ComingSoon.tsx` (`ComingSoon` page / inline,
and the small `SoonTag`).

| Feature | What collectors see instead |
|---|---|
| badges | `/badges` → the panel (`app/badges/page.tsx`); Sidebar "Badges" gets a Soon tag (phone tab: an amber dot); profile Badges tab → inline panel, no Pin Museum / Full Badges switch (`ProfilePage.tsx`; banner pins are gone everywhere since 2026-12-10); Settings → "Who can see it" drops Badges (`PrivacySettings.tsx`); Premium page and sheet tag the pin perks Soon |
| communities | `/c/{uid}` → the panel (`app/c/[uid]/page.tsx`); no "Community" link in the Sidebar; profiles drop the Communities count and community button; Friends page drops "Your communities", and its Communities search tab shows the panel; Premium lists Communities with a Soon tag |
| premium | Haven Premium for sale — hidden 2026-12-10 until payments are set up, so nobody sees prices they can't pay. No "Buy Premium" link in the Sidebar (staff included); `/premium` → the panel, no prices (`PremiumPage.tsx`); the Premium sheet never opens (`PremiumProvider.tsx`; nothing is locked anyway while the launch switch `premium/launch` is off). Launch: set `premium: false` in `lib/comingSoon.ts` together with turning the launch switch on |
| mlp | Kayou My Little Pony (2026-12-14) — the game is built and synced daily, but not offered: Inventory's "+" doesn't list it (`InventoryPage.tsx`) and the Cardex game bubbles skip it (`CardexPage.tsx`), via `isGameComingSoon()`. Waiting on Kayou US's OK to show its images (docs/individualgames/mlp-kayou.md §11). Launch: set `mlp: false` |

Not gated (no collector reaches them): the Creator Studio (`/creator`, creators only), the staff portal.
Badges are still worked out in the background (`FriendsProvider` → `shared_badges`), so earned badges
are already there on launch day.
