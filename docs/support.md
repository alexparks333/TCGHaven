# Support (/support)

Collectors reach us at **support@tcghaven.org** or through the support page.

- **Page:** `/support` (`components/pages/SupportPage.tsx`, public — the App Store support URL). Two
  kinds: **A card is missing** (game, set, card name, number, note) and **Help & bug reports** (topic:
  Account status / Bug report / Billing & Premium / Something else, message). The reply address is
  the account's email, editable. Signed out: sign in, or the email link (reports come from an
  account — staff can answer, spam stays out).
- **Links in:** the sidebar (small "Support" under your profile card), Settings (phones), and
  "Missing a card? Report it" when a Cardex or Add Card search finds nothing — prefilled
  (`?type=missing&game=…&q=…&from=cardex|add-card`; also `?type=help&topic=bug`).
- **Saved to** `support_requests/{id}` (`lib/support.ts`): `{ kind, status: 'open'|'done', uid,
  email, name, message, platform: 'app'|'web', createdAt, game?, setName?, cardName?, number?,
  topic?, page?, photos? }`. `firestore.rules`: a signed-in, not banned account creates its own (shape and
  lengths checked — keep `SUPPORT_LIMITS` in step); only staff read, update, delete.
- **Photos (2026-11-24):** up to 10 a report, either kind. Shrunk to ≤ 2000px JPEG in the browser
  (`uploadSupportPhoto()`), saved to Storage `support/{uid}/…` before the report is sent; `photos` =
  their paths. `storage.rules`: you add your own (image, < 10 MB), only staff / the Owner / the bot
  open them; the inbox shows thumbnails (`supportPhotoUrl()` via the staff portal's sign-in).
- **Staff:** the staff portal's **Support** tab (`/admin/support`, `components/admin/SupportInbox.tsx`)
  — newest first, Open / Done / All, Missing cards / Help; reply by email (the address link), mark
  done. A missing card is added in Admin Catalog as usual.
- **Email for each new report (2026-12-03):** after saving, the page calls `POST /api/support/notify
  { id }` (`app/api/support/notify/route.ts`): the report must be the caller's and < 10 min old; it's
  sent once (`emailedAt` on the report; a failed send clears it and saves `emailError`). It emails
  support@tcghaven.org through **Resend** (`lib/supportMail.ts`, the HTTP API, no package) from
  `noreply@tcghaven.org` (`SUPPORT_MAIL_FROM` to change it) with **Reply-To = the collector's email**,
  so Reply in Outlook answers them. Pictures aren't attached (they're staff-only): the email links
  the Support tab. **Switch:** the Vercel env `RESEND_API_KEY` (in 1Password) — without it nothing is
  sent and reports only show in the Support tab. tcghaven.org must be verified in Resend (its DNS
  records), or Resend refuses the sender.
  The server reads the report as the bot, so `support_requests` rules allow `isBot()` read/update
  (staff-only refused it and nothing was emailed until 2026-12-04).
- **Ticket numbers (2026-12-04):** `ticketNumber(id)` in `lib/support.ts` — `#` + the first 6
  characters of the report's id, upper-cased. Nothing stored; shown on the thank-you screen, in the
  staff Support tab (selectable, and in the Reply subject) and in both emails' subjects.
- **The collector's receipt (2026-12-04):** after the team's email, `sendSupportReceipt()` emails
  the collector "Thank you for your ticket… Best, The TCG Haven Team" with the ticket number and
  their message, from `support@tcghaven.org` (`SUPPORT_RECEIPT_FROM`), Reply-To support@. It goes to
  the **sign-in email in their verified ID token**, never the editable address on the report (that
  would let the form email strangers); if they typed another address it says "We'll reply to …".
  Best effort: a failure saves `receiptError` on the report. Apple "Hide My Email" addresses
  (`@privaterelay.appleid.com`) only receive mail from senders registered in Apple Developer →
  Certificates, IDs & Profiles → Services → Sign in with Apple for Email Communication — register
  `support@tcghaven.org` and `noreply@tcghaven.org` (or the domain) there.
- **Your tickets and replies (2026-12-04):** under the form on /support
  (`components/support/MyTickets.tsx`, `loadMySupportRequests()` — `where uid ==`, sorted in the app, no
  index). A **Pending / Completed** toggle (counts; a dot when a team reply is unread); each ticket opens
  to the whole conversation — their report, then every reply — and a reply box. Status pill: Pending,
  Replied (the team answered last), Completed. "New reply" until opened (localStorage
  `tcghaven.support.seen`, per device). `?ticket=<id>` (the reply email's button) opens that ticket.
- **Replies** live in `support_requests/{id}/messages/{mid}` `{ from: 'team'|'collector', name, body,
  createdAt }`, written **only by the server**: `POST /api/support/reply { id, body, as, close? }`
  (`replyToTicket()` in lib/support.ts) saves it as the bot and updates the ticket's `lastFrom`,
  `lastAt`, `replyCount` and `status`, then emails the other side (best effort):
  - `as: 'team'` — staff only (`adminFetch`, `verifyAdminRequest`), from the staff Support tab's
    conversation box ("Send reply" / "Send & complete", which marks it done). Emails the collector at the
    report's reply address (`sendTeamReplyEmail`, a "View your ticket" button).
  - `as: 'collector'` — the ticket's sender only. Reopens a completed ticket; emails support@
    (`sendCollectorReplyEmail`). The staff tab flags it "They replied".
  Rules: messages are read by staff, the bot and the ticket's sender; created by the bot only. At most
  60 replies a ticket (`SUPPORT_MAX_REPLIES`). **Answer from the Support tab, not Outlook** — an Outlook
  reply reaches their inbox but isn't on their ticket (the emails to support@ say so).

## Reports about other collectors (2026-12-05)

A third kind, `'report'`, comes from the Report dialog on a profile (not the Support page) — see
`docs/community-and-badges.md` "Report & block". Same emails, ticket numbers and conversation; the Support
tab's **Reports** filter lists them with links to the profile and to Accounts. Apple expects action within
24 hours.
