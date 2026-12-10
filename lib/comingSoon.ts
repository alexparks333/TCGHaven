// Features still in development (2026-12-04, before showing the app to card shops): on the live site and
// in the apps they show a "Coming soon" panel instead; on a local dev server (`npm run dev`, localhost)
// they work as normal, so we can keep building them. To launch one, set it to false here and deploy.
// Where each is gated: docs/coming-soon.md.

export type DevFeature = 'badges' | 'communities' | 'premium'

const IN_DEVELOPMENT: Record<DevFeature, boolean> = {
  badges: true,       // Haven Badges: the Badges page, a profile's Badges tab, Premium's pin perks
  communities: true,  // Communities: /c/… pages, the Friends page's communities, a profile's community counts
  premium: true,      // Haven Premium for sale (2026-12-10, until payments are set up): no "Buy Premium" link, no
                      // prices — /premium shows the panel and the Premium sheet never opens
}

/** The dev server shows everything (NODE_ENV is fixed when the site is built) */
export const DEV_PREVIEW = process.env.NODE_ENV === 'development'

/** Show the "Coming soon" panel in place of this feature? */
export function isComingSoon(feature: DevFeature): boolean {
  return IN_DEVELOPMENT[feature] && !DEV_PREVIEW
}

/** In development, but showing here because this is the dev server — for a small "Dev only" tag */
export function isDevOnly(feature: DevFeature): boolean {
  return IN_DEVELOPMENT[feature] && DEV_PREVIEW
}
