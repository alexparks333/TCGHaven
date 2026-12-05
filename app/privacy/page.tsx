import type { Metadata } from 'next'
import Link from 'next/link'

// The privacy policy — public (no sign-in), linked from the App Store listing and the app. Shown
// without the app's sidebar (ClientWrapper). Keep it true to what the code does: update it when
// what's collected, who can see it, or who processes it changes.

export const metadata: Metadata = { title: 'Privacy Policy · TCGHaven' }

const CONTACT_EMAIL = 'support@tcghaven.org'
const UPDATED = 'December 5, 2026'

export default function Page() {
  return (
    <div className="h-dvh overflow-y-auto">
      <article className="mx-auto max-w-2xl px-5 py-10 md:py-16 text-[0.9375rem] leading-relaxed text-slate-300">
        <Link href="/" className="text-sm font-semibold text-slate-500 hover:text-ink">← TCGHaven</Link>
        <h1 className="mt-6 text-3xl font-bold text-ink">Privacy Policy</h1>
        <p className="mt-1 text-sm text-slate-500">Last updated {UPDATED}</p>

        <Section title="The short version">
          TCGHaven keeps track of your trading card collection. We only keep what the app needs to do
          that, we don’t sell your data, we don’t show ads, and we don’t track you around the web. You
          can delete your account and everything in it from the app at any time.
        </Section>

        <Section title="What we keep">
          <ul className="list-disc pl-5 space-y-1.5">
            <li><b className="text-ink">Your account:</b> your email address and name, and your profile photo if you sign in with Google. If you sign in with Apple and choose <i>Hide My Email</i>, we only ever see Apple’s private relay address.</li>
            <li><b className="text-ink">Your collection:</b> the cards you add, with the details you enter (condition, quantity, purchase price and date, grade, groups), cards you’ve sold, and your personal collections.</li>
            <li><b className="text-ink">Your profile:</b> your @username, bio, privacy choices, the badges you’ve earned and your Pin Display.</li>
            <li><b className="text-ink">Your friends:</b> the friend requests you send and receive.</li>
            <li><b className="text-ink">Your settings:</b> such as filters, so they match on every device.</li>
            <li><b className="text-ink">Notifications:</b> if you allow them, a code for each of your phones so we can tell you about friend requests. Signing out removes that phone’s code.</li>
            <li><b className="text-ink">Haven Premium:</b> if you subscribe, whether your subscription is active, its plan and renewal date. We never see your card or bank details — see “Payments” below.</li>
            <li><b className="text-ink">Creator content:</b> if you’re a TCGHaven creator, the pictures, books and pins you publish are public, like a website.</li>
            <li><b className="text-ink">Support messages:</b> when you send us a report from the Support page — a missing card or a request for help — what you wrote, the email address to reply to, your name, whether it came from the app or the website, and any pictures you attach. Only TCGHaven staff can read them, to answer you and fix the problem.</li>
            <li><b className="text-ink">Reports and blocks:</b> if you report a collector, the reason, any details you add and who it’s about, read only by TCGHaven staff — the person isn’t told who reported them. If you block someone, who you’ve blocked, visible only to you.</li>
          </ul>
        </Section>

        <Section title="Who can see it">
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Your purchase prices, what you paid, your portfolio value and your sold cards are <b className="text-ink">only ever visible to you</b>.</li>
            <li>Other signed-in collectors can see your profile: your name, @username, photo, bio, Pin Display and — unless you turn them off in your profile’s privacy settings — your badges and which cards you own (without any prices). Your email address is never shown to anyone.</li>
            <li>Friend requests are visible only to the two people involved.</li>
          </ul>
        </Section>

        <Section title="Who processes it">
          Your data is stored with Google Firebase (sign-in, database, file storage and notifications)
          and the app is hosted by Vercel. They process it only to run TCGHaven. Payments are handled
          as described below. Card details and prices come from
          public card databases; those requests are made by our server and carry nothing about you.
          Links to stores such as eBay open their own sites, under their own privacy policies.
        </Section>

        <Section title="The card scanner">
          The camera picture never leaves your phone. Your phone reads the card’s text (and a slab’s
          barcode) and works out a string of numbers describing the picture; only those are sent to our
          server to look the card up, then thrown away. We count how many scans you do each month
          (free accounts get a monthly number of scans). Only the cards you choose to add are saved,
          like adding them by hand.
        </Section>

        <Section title="Payments">
          Haven Premium is paid through Apple (in the iPhone app), Google Play (in the Android app) or
          Stripe (on the website), each under its own privacy policy. RevenueCat keeps track of who
          has an active subscription across all three, using an anonymous account number — not your
          name or email. Payment details go straight to Apple, Google or Stripe; TCGHaven never sees
          or stores them. Manage or cancel your subscription in your Apple or Google account, or on the
          website under Haven Premium.
        </Section>

        <Section title="Usage statistics">
          To understand how TCGHaven is used and make it better, the app records a little about how
          it’s used — never what’s in your collection:
          <ul className="list-disc pl-5 space-y-1.5 mt-2">
            <li><b className="text-ink">Activity:</b> for each day you use TCGHaven, how long it was open and in use, how many times you opened it, which parts you used (such as Portfolio or Cardex), and whether it was the iPhone app or the website. Kept for 90 days, then deleted.</li>
            <li><b className="text-ink">Account summary:</b> counts worked out on your device — how many cards you have per game, how many are graded (and by which company), Japanese or foil, how many you’ve sold, your number of friends and badges, and the first and last day you used the app. No card names, prices or what you paid.</li>
          </ul>
          <p className="mt-2">
            These are only ever combined into totals across everyone (for example “12,000 Pokémon cards
            were added this week”). Our team sees those totals — not your activity or your summary on
            their own. This isn’t used for advertising, isn’t sold, and isn’t shared with anyone else.
            Deleting your account deletes it.
          </p>
        </Section>

        <Section title="On your device">
          The app keeps a copy of your collection and some settings in your browser or the app’s
          storage, so it opens quickly. This is cleared when you sign out or delete your account.
          We don’t use advertising or third-party analytics cookies.
        </Section>

        <Section title="Deleting your account">
          Open your profile, tap the ⚙️ Settings, then <b className="text-ink">Delete account</b>. This
          permanently deletes your collection, sold cards, collections, profile, username, badges,
          friends, usage statistics, notification codes and sign-in, and if you signed in with Apple, it
          also tells Apple to disconnect TCGHaven from your Apple ID. It can’t be undone. A Haven
          Premium subscription bought through Apple or Google must be cancelled there — deleting your
          account doesn’t stop the store from renewing it. You can also email us to delete your account.
        </Section>

        <Section title="Children">
          TCGHaven isn’t directed at children under 13, and we don’t knowingly collect their data.
        </Section>

        <Section title="Changes and contact">
          If this policy changes, we’ll update the date above. Questions or requests:{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-ink underline">{CONTACT_EMAIL}</a>.
        </Section>
      </article>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-bold text-ink mb-2">{title}</h2>
      <div>{children}</div>
    </section>
  )
}
