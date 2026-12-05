import type { Metadata } from 'next'
import Link from 'next/link'

// The Terms of Use — public (no sign-in), linked from sign-up, Settings and the App Store listing.
// Shown without the app's sidebar (ClientWrapper), like /privacy. Required by App Store guideline
// 1.2 (apps where people make profiles need terms that rule out objectionable content and abuse).
// Drafted 2026-12-05 — have it reviewed before launch, and update the date when it changes.

export const metadata: Metadata = { title: 'Terms of Use · TCGHaven' }

const CONTACT_EMAIL = 'support@tcghaven.org'
const UPDATED = 'December 5, 2026'

export default function Page() {
  return (
    <div className="h-dvh overflow-y-auto">
      <article className="mx-auto max-w-2xl px-5 py-10 md:py-16 text-[0.9375rem] leading-relaxed text-slate-300">
        <Link href="/" className="text-sm font-semibold text-slate-500 hover:text-ink">← TCGHaven</Link>
        <h1 className="mt-6 text-3xl font-bold text-ink">Terms of Use</h1>
        <p className="mt-1 text-sm text-slate-500">Last updated {UPDATED}</p>

        <Section title="The short version">
          TCGHaven helps you keep track of your trading card collection and share it with friends. Be
          kind: no abuse, harassment, hateful or sexual content, spam or scams — we have zero tolerance
          for it, and we remove it and ban the accounts responsible. Card prices are estimates, not
          financial advice. By creating an account or using TCGHaven, you agree to these terms and to
          our <Link href="/privacy" className="font-semibold text-ink underline">Privacy Policy</Link>.
        </Section>

        <Section title="Your account">
          <ul className="list-disc pl-5 space-y-1.5">
            <li>You must be at least 13 years old to use TCGHaven. If you’re under the age of majority where you live, a parent or guardian must agree to these terms for you.</li>
            <li>Give accurate sign-up details and keep your sign-in safe. You’re responsible for what happens on your account.</li>
            <li>One person per account. Don’t pretend to be someone else, or to be TCGHaven staff.</li>
            <li>You can delete your account and everything in it at any time, from Settings.</li>
          </ul>
        </Section>

        <Section title="Community rules — zero tolerance">
          Your profile (name, @username, photo, bio, Pin Display) and anything else you share can be seen
          by other collectors. You must not post or send anything that is:
          <ul className="list-disc pl-5 mt-2 space-y-1.5">
            <li>harassing, bullying, threatening or abusive toward anyone;</li>
            <li>hateful or discriminatory, or that promotes violence;</li>
            <li>sexually explicit, or that sexualises minors in any way;</li>
            <li>spam, a scam, a fake giveaway, or an attempt to trade or sell under false pretences;</li>
            <li>someone else’s private information, or content you don’t have the right to share;</li>
            <li>illegal, or that encourages illegal activity.</li>
          </ul>
          <p className="mt-2">Don’t try to break, overload, scrape or get around the security of TCGHaven, or use it to collect other people’s information.</p>
        </Section>

        <Section title="Reporting and blocking">
          <ul className="list-disc pl-5 space-y-1.5">
            <li><b className="text-ink">Report:</b> open someone’s profile, tap <b className="text-ink">⋯</b> and choose <b className="text-ink">Report</b>. Reports are private — the person isn’t told who sent it.</li>
            <li><b className="text-ink">Block:</b> from the same menu. Blocking ends any friendship, stops friend requests both ways, and hides their Haven from you.</li>
            <li>Our team reviews every report within 24 hours. We may remove content, take down a profile photo, and suspend or ban accounts that break these rules, with or without warning.</li>
            <li>You can also email <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-ink underline">{CONTACT_EMAIL}</a>.</li>
          </ul>
        </Section>

        <Section title="Your content">
          What you add stays yours. You give TCGHaven permission to store it and show it to the people
          your privacy settings allow, only to run the service. You’re responsible for having the right
          to share any photo or text you upload.
        </Section>

        <Section title="Card information and prices">
          Card names, images, sets and prices come from third-party sources and may be incomplete, late
          or wrong. Prices and portfolio values are estimates for your own tracking — not an appraisal,
          an offer to buy or sell, or financial advice. Check before you buy, sell or insure a card.
        </Section>

        <Section title="Trademarks">
          TCGHaven is an independent app. It isn’t endorsed by, sponsored by or affiliated with the
          publishers of the games it tracks. Card names, images, logos and game names are trademarks and
          copyrights of their respective owners, and are shown only to identify the cards you own.
        </Section>

        <Section title="Haven Premium">
          Haven Premium is an optional subscription. Bought in the iPhone or Android app, it’s billed and
          managed by Apple or Google under their terms (for Apple, including Apple’s standard{' '}
          <a href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/" target="_blank" rel="noreferrer" className="font-semibold text-ink underline">Licensed Application End User License Agreement</a>);
          bought on the website, it’s billed by Stripe. It renews automatically until you cancel, and you
          keep Premium to the end of the period you paid for. Refunds follow the store’s or Stripe’s
          policies. Features may change over time.
        </Section>

        <Section title="Ending things">
          You can stop using TCGHaven and delete your account at any time. We may suspend or close an
          account that breaks these terms, or stop offering TCGHaven, telling you where we reasonably can.
        </Section>

        <Section title="No warranty">
          TCGHaven is provided “as is” and “as available”. We work hard to keep it running and your data
          safe, but we can’t promise it will always be available, error-free or that data won’t be lost —
          keep your own records of anything important. To the extent the law allows, TCGHaven isn’t
          liable for indirect or consequential losses, or for decisions made from prices shown in the app,
          and our total liability is limited to what you paid us in the 12 months before the claim.
          Nothing here limits rights you have by law that can’t be limited.
        </Section>

        <Section title="Changes and contact">
          If these terms change, we’ll update the date above, and tell you in the app for important
          changes. Using TCGHaven after a change means you accept it. Questions:{' '}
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
