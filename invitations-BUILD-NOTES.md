# LORA Invitations and RSVP: build notes (fifth pass, the redesign)

Branch `feature/invite-redesign` on top of `origin/main` (e7f7f5a). Patch: `invite-redesign.patch` (one commit, `git am`). SQL: `invitations-redesign.sql` (only the new statements; `invitations.sql` carries them as Part 5 and seeds the new wording on fresh databases).

The owner rejected the fourth-pass design. His requirement, in substance: the invitation is sent as text and image; the text has a link; the link opens the design first, with the guest's name and every event detail written on it and the Attending / Not attending buttons under it, in English or Arabic; a tap shows up on the admin page; the admin page needs one general message body that adds each name automatically when sending from the list, and a visible place to connect WhatsApp. "Exactly what was built for Hamza and Shouq." This pass follows the Hamza and Shouq dashboard flow (reference repository `zsfaouri/hamza-and-shouq`: `Dashboard.tsx`, `rsvp/[token]/route.ts`).

## What is new

### 1. Card renderer v2 (`src/lib/invite-card.ts`, `invite-card-text.ts`, `invite-card-config.ts`)
- New background: a photo of a Jabal Al-Luweibdeh street (`public/invitations/luweibdeh-street.jpg`, 893 x 1190, 302 KB, JPEG q85, the 2 px white frame cropped off). The LORA seal (`public/lora/brand/lora-logo.png`) is drawn on it.
- Full layout, per guest language (Arabic right to left, English left to right), 1080 px wide, height from the photo's ratio (1439):
  - top band over the sky: a light dark veil, the logo on a soft dark pill, the event title large (`titleAr` or `title`, Noto Kufi Arabic Bold / Noto Sans Bold, wraps to two lines, shrinks when a single word is too wide), a thin rule;
  - middle: "دعوة خاصة إلى" / "A personal invitation for" small, then the guest name large (same shrink and two-line rules as before, Kufi Bold for Arabic names, Sans Bold for Latin names) on a soft band so it reads over the trees;
  - bottom 45 %: a gradient from transparent to rgba(0,0,0,0.62) over the road, then rows with small vector icons (calendar, clock, pin, info): the date in full ("Saturday, 14 March 2026" / "السبت، 14 آذار 2026"), the time in Amman, 12 hour ("6:00 pm" / "6:00 م"), the location (two lines at most), and the optional details line (new event fields `details` / `detailsAr`: dress code, contact number). Body text is Noto Naskh Arabic Regular / Noto Sans Regular (added from the same npm package as the other fonts, `@expo-google-fonts/noto-sans`, SIL OFL). A footer line "جمعية سكان جبل اللويبدة القدامى" / "Luweibdeh Old Residents Association" over a thin rule.
  - In Arabic rows a phone number written with spaces ("079 123 4567") is wrapped in a left-to-right isolate so its groups stay in the typed order.
  - Margins 6 % of the width, white text with a soft shadow, JPEG q85 for WhatsApp (about 350 KB), PNG for download.
- Backgrounds and layouts, stored values: `''` or `builtin:street` is the street card with the full layout; `builtin:imshi` is the Imshi ta nimshi poster with its previous name-only layout (prefix and name positioned by the old CardConfig fields, unchanged); any https URL or Google Drive file id gets the full layout. The old stored value `/invitations/imshi-ta-nimshi.jpg` still means the poster. Pure helpers: `builtinCardImage`, `cardLayoutFor`, `resolveCardImage`.
- Per-event choice: `InviteEvent.cardImage` (`''` = follow the template) overrides the template's `cardImageUrl`. `CardConfig` gained `showLogo` and `showDetails` (both default on). Everything else in the config is kept for the poster layout.
- Every guest now has a card. `cardSourceFor` never returns null: with no card-enabled template it uses the street card with the default options. The public card route (`/api/invite-card/<token>`) and the guest page therefore always have an image; sending attaches the card when the template has it on, and also when a guest has no template at all (built-in wording). A template with the card off and a static image still sends that image; with the card off and no image it sends text only, as before.
- Admin card controls are simplified (`card-editor.tsx`): background (street, poster, URL), two switches (logo, details block), a sample name and a live preview rendered by the server with the real event wording (`card-preview` accepts `eventId`, `showLogo`, `showDetails`, `eventImage`). The old sliders are gone from the UI; their stored values still apply to the poster layout.

### 2. Guest page (`/rsvp/<token>`)
- Dark page (`#0b0f14`). The card is the whole first screen: full width, object-fit contain, at most 82 % of the viewport height on phones; directly under it two large buttons across the width, "سأحضر" / "Attending" (LORA green `#01963c`) and "أعتذر عن الحضور" / "Not attending" (white outline). Nothing else above the fold. Below: "Save invitation" and one line of selectable text with the date, time and location (so it can be copied). Desktop: centred, 520 px wide.
- One tap records the answer (same immediate POST, same auto-record for `?response=YES|NO`, same server rules: the page only reads, the respond route has no GET). The confirmation replaces the buttons: a green check with the recorded answer and time, the guest count (attending only), the note, Save, "Change my answer".
- If the card image ever fails to load, the same wording (title, name, date, time, location, details) is shown as text in its place.

### 3. Admin event page (`/admin/invitations/<id>`), top to bottom
- Header: title, status pill, a prominent "WhatsApp: Connected as +962..." / "WhatsApp: Not connected" pill (checked on load), "Connect WhatsApp" (or "WhatsApp settings" when connected) linking to the settings page, Edit event. The Edit event form gained the details line (EN / AR) and the card background for this event.
- Counters and the Responses lists are unchanged (still refreshed every 10 s).
- Message panel (`message-panel.tsx`): English / Arabic tabs, one big "General message body" textarea per language that edits the active template of that language in place (created as the default template and made active when missing), placeholder chips `{{name}} {{event}} {{date}} {{time}} {{location}} {{link}} {{attending_link}} {{not_attending_link}}`, "Card design" (the simplified controls above), and beside it a live preview for a chosen guest with the name and links filled in plus the card that will be sent. One line explains: "Each guest gets this text with their own name and their own link, plus their personalised card."
- Guests panel: import / paste / add kept, checkboxes, Select all visible, Select not sent, filters (RSVP, language, sent / ready / sent / failed), status chips (ATTENDING / NOT ATTENDING / PENDING; NOT SENT / READY / SENT / FAILED). Row actions: Preview (a drawer with the guest's card and the final text, copy, download, open WhatsApp, open the invitation page), Open WhatsApp (manual), Copy link, Download card, Edit, Delete.
- Send bar, sticky at the bottom of the guests panel: "Send to N selected via WhatsApp". With Meta, Personal or OpenWA it (i) prepares the messages of the selection from the active template, (ii) asks for the typed `SEND SELECTED`, (iii) sends with each guest's card as the image and the text as the caption, with a progress bar; the Message column shows READY / SENT / FAILED per row; Retry failed. With the manual provider it opens a step-by-step queue instead, one guest at a time: Download card, Open WhatsApp with the text, "Mark as sent and next" (or Skip).
- The full template list (several templates per language, make active, delete, static image upload) is kept under "Advanced: all message templates" at the bottom.

### 4. Connect WhatsApp page (`/admin/invitations/settings`)
- A status card at the top: provider, connected number, last check, "Check now", the QR code when the bridge offers one.
- Three clear cards (plus Manual): "Official Meta WhatsApp Business API (recommended)" with its fields and a numbered how-to; "Personal WhatsApp by QR code" with the QR shown when the bridge is reachable and an honest note that it needs the bridge service running (`bridge/README.md`) and that bulk sending from a personal number risks a ban; "OpenWA". Encryption and write-only secrets are unchanged.
- "Test: send me a message": sends the active template (sample name, sample event or a real event's wording, a sample card attached) to a number the admin types through the saved provider. New route `POST /api/admin/invitations/test-send` (admin only, 5 per minute, audited as `TEST_MESSAGE`, nothing stored: no guest, no message row). With the manual provider it opens wa.me with the text instead.

### 5. Message rendering and defaults
- New placeholders `{{time}}` (12 hour, Amman, in the guest's language) and `{{link}}` (alias of `{{rsvp_link}}`). `{{date}}` is now the date only (weekday, day, month, year); the time moved to `{{time}}`. If you edited a template yourself and it only uses `{{date}}`, add `{{time}}` to it.
- The two defaults (`tpl_default_en`, `tpl_default_ar`), the built-in fallbacks and the seed now read: greeting, "You are invited to {{event}}.", Date, Time, Location, "Open your invitation:" {{link}}, "Attending: {{attending_link}}", "Not attending: {{not_attending_link}}", sign-off; Arabic equivalent, short and polite.
- `invitations-redesign.sql` (= Part 5 of `invitations.sql`): adds `details`, `detailsAr`, `cardImage` (TEXT NOT NULL DEFAULT '') to `InviteEvent`, and rewrites each default only while its body is byte for byte the Part 4 wording. An edited template is never touched; running the file twice changes nothing the second time.

## Files
- Renderer: `src/lib/invite-card.ts` (rewritten), `src/lib/invite-card-text.ts` (new, pure), `src/lib/invite-card-config.ts`, `src/lib/invite-card-data.ts`, `src/lib/invite-card-fonts/NotoSans-Regular.ttf` (new), `public/invitations/luweibdeh-street.jpg` (new), `next.config.ts` (logo traced into the card routes, test-send route added).
- Data: `prisma/schema.prisma` (three event columns), `src/lib/invite-events.ts`, `src/lib/invite-templates.ts`, `src/lib/invite-template.ts` ({{time}}, {{link}}, `PART4_TEMPLATES`), `src/lib/invite-send.ts` (event override, default card when no template), `invitations.sql`, `invitations-redesign.sql`.
- Routes: `src/app/api/invite-card/[token]/route.ts`, `src/app/api/admin/invitations/card-preview/route.ts`, `events/[id]/invitees/[inviteeId]/card/route.ts` (`?format=jpg`, `?inline=1`), `test-send/route.ts` (new).
- Guest page: `src/app/rsvp/[token]/page.tsx`, `rsvp-form.tsx` (rewritten).
- Admin: `[id]/page.tsx`, `_components/message-panel.tsx` (new), `card-editor.tsx` (simplified), `event-header.tsx`, `invitee-table.tsx` (rewritten), `send-panel.tsx` (rewritten as the send bar), `provider-pill.tsx` (`WhatsAppPill`), `shared.tsx`, `template-panel.tsx`, `settings/page.tsx` (redesigned).
- Tests: `invite-card-text.test.ts` (new), `rsvp-page.test.tsx` (new, server-rendered order), `invite-card.test.ts`, `invite-template.test.ts`, `invitations-sql.test.ts`, `invite-admin-routes.test.ts` (extended); `vitest.config.ts` (tsx tests, automatic JSX runtime).

## Verification (sandbox)
- `tsc --noEmit`: 0 errors. ESLint on all 32 changed TypeScript files: 0 errors, 0 warnings. No em dash in any changed file or SQL.
- Vitest: 21 files, 326 tests passing (25 new). New coverage: date and time formatting EN/AR in Amman time, greedy wrapping with the line cap and ellipsis, number isolation in Arabic rows, built-in image resolution (old poster path included), layout per source, event override over the template, defaults with no template, event picker validation; `{{time}}` and `{{link}}` rendering and the order of the default wording; the public card route renders the street card with no card-enabled template; the send path passes the event and the override and renders the default card for a guest without a template; Meta end to end now uploads one card per guest; the renderer smoke tests for both layouts (poster unchanged at the old name size, street card 1080 wide, under 700 KB as JPEG, changes with language and the switches); Part 5 against PGlite: columns added with `''` defaults, a Part 4 default rewritten, an edited default and a custom template untouched, second run changes nothing, and the full file upgrades a first-pass database through Part 4 and Part 5; the guest page server-rendered in both languages: card image, then the two buttons, then the save link and the facts, with no heading or paragraph above the buttons; the answered, auto-record and closed states; all admin routes including test-send give 401 without a session.
- `next build` with `NODE_OPTIONS=--max-old-space-size=4096`: succeeds, `/rsvp/[token]` is 3.8 kB. The route traces of the public card route, send, test-send and card-preview include all five fonts, both backgrounds and the logo.
- Guest page CSS sanity: all 59 Tailwind classes used by the page exist in the production stylesheet; the page markup was rendered with the production CSS at 375 px and 1100 px (`rsvp-ar-375.html`, `rsvp-en-answered-375.html`, `rsvp-en-desktop.html` in the session outputs) but could not be screenshotted here (no browser in the sandbox).
- Sample cards rendered and inspected: `invite-card/v2-street-ar.png`, `v2-street-en.png`, `v2-imshi-ar.png`, `v2-long.png` (long Arabic location wrapping to two lines).

## Not verified
- A live database, a real send, a real tap on a phone (the sandbox has no Prisma engine, no browser and no WhatsApp). The flow was tested at the unit, route and server-rendering levels.
- The look of the admin pages and of the guest page in a browser. The new Arabic guest-facing strings ("تم تسجيل حضوركم. شكراً لكم، بانتظاركم."، "حفظ الدعوة"، "افتحوا دعوتكم") and the card wording should get a native proofread.
- Meta first-contact rule unchanged: free-form messages (text and image) reach only people who wrote to the number in the last 24 hours; a first contact needs an approved message template, which this version still does not send.

## Deploy
1. Run `invitations-redesign.sql` in the Supabase SQL editor (production, safe to re-run) BEFORE deploying the code. It adds three empty columns to `InviteEvent` and rewrites the two default messages only if they are still exactly the previous wording.
2. In your clone: `git fetch && git checkout -b feature/invite-redesign origin/main && git am invite-redesign.patch`.
3. `pnpm install` (no new runtime dependency; the font file is in the repository), `pnpm prisma generate`, `pnpm test`, `pnpm build`.
4. Push and open the Vercel preview. Open the event: the header shows the WhatsApp pill; click Connect WhatsApp, pick the Meta card, follow the numbered steps, save, Test connection, then "Test: send me a message" to your own number. You should receive the card with the text as its caption.
5. Back on the event: edit the Message (both tabs), check the preview for one guest, open Card design if you want the poster instead of the street photo. Edit event to add the details line (dress code, contact) and, if needed, a different background for this event.
6. Tick guests, press "Send to N selected via WhatsApp", type SEND SELECTED. Open the link from the message on a phone: the card fills the screen, the two buttons sit under it; tap one and the name moves to the Attending or Not attending list within 10 seconds.
7. Merge to main.

---

# Fourth pass (one-tap answers and attending lists), earlier notes

Branch `feature/rsvp-lists` on top of `origin/main` (0b2fff9). Patch: `rsvp-lists-feature.patch` (one commit, `git am`). SQL: `invitations-rsvp-lists.sql` (one guarded UPDATE; `invitations.sql` also carries it as Part 4 and seeds the new wording on fresh databases).

Owner's requirement: "on that invitation we must have attending and not attending, when they click on any of the options it must reflect and appear on the attending or not attending list".

## What is new
Guest side (`/rsvp/<token>`):
- The two answers, "Attending" / "Not attending" ("سأحضر" / "أعتذر عن الحضور"), sit directly under the personalised card, full width, two columns, 56 px tall. Greeting, title, date, location and description come after. The card is capped at 55 % of the screen height (object-fit contain) so card plus buttons fit a phone's first screen.
- One tap records the answer. Tapping a button POSTs at once (1 guest by default) and the same spot turns into the confirmation ("Thank you, we have recorded your attendance." / "شكراً لكم، تم تسجيل حضوركم." or the apology wording) with the recorded time in Amman local time. Under it, as a follow-up: "How many guests, including you" (1 to 10, attending only), the optional note, one Save button, and "Change my answer". There is no Confirm step before the answer is recorded.
- The WhatsApp links `{{attending_link}}` (`?response=YES`) and `{{not_attending_link}}` (`?response=NO`) record the answer automatically when the page loads in a real browser (client-side POST), then show the confirmation with a small "Tapped by mistake? Change my answer" line. The decision is a pure helper, `shouldAutoRecord` in `src/lib/rsvp-auto.ts`: only when a response is in the link, the event is not CLOSED, and the answer is new or different from the one on file. Opening the same link again records nothing.
- Server-side rule kept: the page is read-only and `/api/rsvp/respond` has no GET handler (405). WhatsApp, Telegram and iMessage preview fetchers do not run JavaScript, so a preview can never answer for the guest. Rate limits, CLOSED lock (403), generic 404s, RTL and `lang` handling, the card and the `noindex` headers are unchanged. The respond route now echoes `respondedAt` so the page can show the time without a reload.

Message templates:
- The two seeded defaults (`tpl_default_en`, `tpl_default_ar`) and the built-in fallbacks now read: greeting, event, date, location, "To reply, tap one link:" / "للرد اضغط على أحد الرابطين:", "Attending: {{attending_link}}" / "سأحضر: {{attending_link}}", "Not attending: {{not_attending_link}}" / "أعتذر عن الحضور: {{not_attending_link}}", sign-off. All placeholders still exist; `{{rsvp_link}}` still opens the page with both buttons and records nothing by itself.
- Template editor: the two answer links are the first placeholder chips and the helper text explains the one-tap behaviour.
- `invitations-rsvp-lists.sql` rewrites the body of the two defaults only while the body still contains `{{rsvp_link}}` and does not contain `{{attending_link}}`. An owner-edited or already migrated template is left byte for byte as it is; running the file twice changes nothing the second time. No schema change.

Admin event page (`/admin/invitations/<id>`):
- The Attending, Not attending, Pending and Guests attending stat cards are buttons: a click sets the guest table's RSVP filter, opens the matching list and scrolls to it.
- New "Responses" section under the stats with three tabs: "Attending (n), guests total g", "Not attending (n)", "No answer yet (n)". Each is a plain numbered list: name (and email), phone, guests (attending only), note, answered at in Amman time (for the no-answer list: when the invitation was sent). Answered lists show the latest answer first. Per list: "Export CSV" (the existing export route with `?rsvp=YES|NO|PENDING`, already supported) and "Print list" (`window.print()` with a print stylesheet in `globals.css` that hides the sidebar, top bar and every other panel and prints only the open list with the event title, list name, count and print time).
- The lists are fed by the same 10 second live refresh as the stats and the table, so a tap on a guest's phone appears within seconds without reloading.
- The guest table has a new "Responded" column (Amman time) next to the RSVP chip and Guests.

## Files
- `src/app/rsvp/[token]/rsvp-form.tsx` (rewritten layout and flow), `src/app/rsvp/[token]/page.tsx`, `src/app/api/rsvp/respond/route.ts`, `src/lib/rsvp-auto.ts` (new), `src/lib/invite-template.ts` (fallback wording, comments).
- `src/app/admin/invitations/[id]/page.tsx`, `_components/responses-panel.tsx` (new), `_components/invitee-table.tsx` (controlled RSVP filter, Responded column), `_components/template-panel.tsx` (chip order, helper text), `src/lib/invite-responses.ts` (new, pure list helpers), `src/app/globals.css` (print rules).
- `invitations.sql` (seed wording, Part 4), `invitations-rsvp-lists.sql` (new), `package.json` / `pnpm-lock.yaml` (`@electric-sql/pglite` as a devDependency, used only by the SQL test).
- Tests: `rsvp-auto.test.ts`, `invite-responses.test.ts`, `invitations-sql.test.ts` (new), `rsvp-respond.test.ts`, `invite-template.test.ts`, `invite-templates-routes.test.ts` (extended).

## Verification (sandbox)
- `tsc --noEmit`: 0 errors. ESLint on all changed files: 0 errors, 0 warnings.
- Vitest: 19 files, 301 tests passing (19 new). New coverage: respond route exports POST only (no GET or HEAD), refuses `text/plain` and form bodies with 415 without touching the database, echoes `respondedAt` equal to the stored value; `parseResponseParam` and `shouldAutoRecord` (first answer, different answer, same link again, no parameter, CLOSED event); built-in templates contain both links in order and render both URLs in English and Arabic with no leftover placeholders and no em dash; export route filters by YES, NO, PENDING, ALL with the matching file names; list splitting, ordering and guest totals; SQL: `invitations-rsvp-lists.sql` run twice against PGlite with an untouched English default, an owner-edited Arabic default that already has both links, and a custom template that still uses `{{rsvp_link}}`: only the untouched default changed (body equals the fallback, `updatedAt` moved), the other two kept body and `updatedAt`, the second run changed nothing; an untouched Arabic default is rewritten to the new wording; the full `invitations.sql` runs twice on an empty database and seeds both links; Part 4 upgrades a database seeded with the old single-link wording.
- `next build` with `NODE_OPTIONS=--max-old-space-size=4096`: succeeds, `/rsvp/[token]` is 3.9 kB.
- Standalone server without a database: `/rsvp/x` 404 with `X-Robots-Tag: noindex` and `no-store`; a well-formed token with `?response=YES` also 404 (no database, nothing written); `GET /api/rsvp/respond` 405; `POST` without a database 503; `POST` with `text/plain` 415; every admin invitations API checked returns 401 (`events`, `events/<id>`, `invitees`, `export?rsvp=YES`, `templates`, `settings`); `/admin/invitations/<id>` redirects to the login page.
- The RSVP page was server-rendered with the production CSS for three states (pending English, answered Arabic, link auto-record English) and the element order checked: card, answer buttons or confirmation, save-card link, then greeting and details.

## Not verified
- A live database, a real tap on a phone and a real WhatsApp preview (the sandbox cannot download Prisma's engine). The one-tap flow was tested at the unit level (helper and route) and by SSR; the browser `useEffect` auto-record and the `window.print()` stylesheet were not exercised in a browser here.
- The look in a browser: the two buttons, the confirmation block and the print layout. The guest-facing Arabic strings added in this pass ("شكراً لكم، تم تسجيل حضوركم.", "تم التسجيل ...", "عدد الضيوف بمن فيهم أنتم", "ضغطتم بالخطأ؟", "حفظ", "جارٍ تسجيل إجابتكم...", "للرد اضغط على أحد الرابطين:") should get a native proofread.
- Messenger behaviour: WhatsApp's preview fetcher does not run JavaScript, so it cannot record; this is by design and by the server rule, but was not observed live.

## Deploy
1. Run `invitations-rsvp-lists.sql` in the Supabase SQL editor (production, safe to re-run). It changes only the body of the two default templates and only if they still carry the old single link. If you edited a default template yourself, it is left alone: add the two links by hand in the template editor (the chips are the first two).
2. In your clone: `git fetch && git checkout -b feature/rsvp-lists origin/main && git am rsvp-lists-feature.patch`.
3. `pnpm install` (adds the PGlite dev dependency for the SQL test), `pnpm prisma generate`, `pnpm test`, `pnpm build`.
4. Push and open the Vercel preview. Admin, Invitations, event: the Responses section is under the stat cards. Click Prepare messages so already prepared messages pick up the new template wording (prepared bodies are snapshots).
5. Send yourself a test message. Tap the "Attending" link in WhatsApp: the page should show the confirmation at once and your name should appear in the Attending list within 10 seconds. Tap "Change my answer", choose "Not attending": you move to the other list.
6. Merge to main.

---

# Third pass (personalised invitation cards), earlier notes

Branch `feature/invite-card` on top of `origin/main` (97f337f). Patch: `invite-card-feature.patch` (one commit, `git am`). SQL: `invitations-card.sql` (only the new statements; `invitations.sql` also carries them as Part 3).

## What is new
Each guest gets the LORA "Imshi ta nimshi" poster with their own name drawn on it, automatically, with no manual design work per person:
- The poster PDF (page 1, 150 dpi, cropped to the photo by scanning for the non-white box) is shipped as `public/invitations/imshi-ta-nimshi.jpg` (1004 x 1323, 546 KB, JPEG quality 88).
- A server-side renderer (`src/lib/invite-card.ts`, `@napi-rs/canvas` = Skia) draws an optional prefix line ("دعوة خاصة إلى" for Arabic guests, "A personal invitation for" for English guests) and the guest name on the poster. Right-aligned at the poster's own text column (x 80 %), in the empty band between the subtitle and the schedule (y 28 % centre), white, bold Noto Kufi Arabic with a soft dark shadow like the poster text. Everything is configurable per template.
- Long names shrink until they fit 70 % of the width; very long multi-word names wrap onto two balanced lines instead of becoming tiny. Names are cleaned (control characters removed, 80 characters max).
- Fonts (SIL OFL, licence file alongside): `src/lib/invite-card-fonts/` NotoKufiArabic-Bold, NotoNaskhArabic-Bold and Regular, NotoSans-Bold. Each family falls back to the other so a Latin name in the Arabic font (and the reverse) still renders.

## Renderer and Arabic shaping (verified)
`@napi-rs/canvas` 1.2.1 shapes Arabic correctly by itself (Skia paragraph with HarfBuzz): letters join, the order is right-to-left, the shadda in "أحمد حدّاد" sits on the dal, digits inside an RTL run stay in place. This was verified by rendering "أحمد حدّاد", "سارة خوري", a long compound name and English names and inspecting the PNGs; no reshaping library or fontconfig fallback was needed. Sample output: `invite-card/sample-ar.png`, `sample-en.png`, `sample-long.png`, plus `shape-test.png` (the raw shaping check). The prebuilt `linux-x64-gnu` binary installed with the package and renders here; Vercel's Node runtime uses the same binary. Output formats: JPEG (quality 90, about 400 KB) for the public card and WhatsApp sends, PNG for the admin download.

## Routes
- `GET /api/invite-card/[token]` (public, nodejs runtime): the guest's card as `image/jpeg`. Same security model as `/rsvp/[token]`: the unguessable token is the credential, malformed, unknown and draft-event tokens all give the same 404, per-IP limit 30 per 10 min plus per-token 20 per 10 min (applied only to real tokens). Headers: `Cache-Control: private, max-age=3600`, `X-Robots-Tag: noindex, nofollow, noarchive`, nosniff, `default-src 'none'`. Also in `robots.ts` disallow. 404 when no template has the card on; 503 when the renderer or image is unavailable.
- `GET /api/admin/invitations/card-preview?templateId&name&language&x&y&align&nameSize&prefixSize&prefixAr&prefixEn&color&shadow&font&imageUrl` (withAdmin, 120 per minute per admin): renders the live preview for the editor; query values override the stored ones so unsaved changes are previewed; nothing is stored.
- `GET /api/admin/invitations/events/[id]/invitees/[inviteeId]/card` (withAdmin): PNG attachment named after the guest (`Content-Disposition` with an ASCII fallback and a UTF-8 `filename*`). Scoped by event and guest id.
- `GET /api/admin/invitations/render-message` now also returns `cardUrl` and `hasCard`, and appends the card link line to the manual click-to-chat text only when the new setting `includeCardLinkInText` is on.

## Data model (SQL Part 3, Prisma)
- `InviteTemplate.cardEnabled BOOLEAN NOT NULL DEFAULT false`, `cardImageUrl TEXT NOT NULL DEFAULT ''` ('' = built-in poster, else an https image URL or a Google Drive file id), `cardConfig TEXT NOT NULL DEFAULT ''` (JSON, validated and clamped server side: x, y 0..100; nameSize 1.5..15; prefixSize 0.8..10; align right|center|left; font kufi|naskh|sans; colour #rrggbb; shadow; prefix texts up to 80 characters; unknown keys dropped).
- `UPDATE ... SET cardEnabled = true WHERE id IN ('tpl_default_en','tpl_default_ar') AND cardEnabled = false`: the two seeded defaults use the built-in poster card.
- `InviteSettings.includeCardLinkInText BOOLEAN NOT NULL DEFAULT false`.

## Admin UI
- Template editor: "Personalised card" section with the switch, image source (built-in poster or URL / Drive id), sliders for x, y, name size and prefix size, alignment, font, colour, prefix text per language, shadow, and a live preview rendered by `card-preview` (debounced) with a sample name field (default "أحمد حداد", "Try a long name" button, Arabic/English sample switch). Card values are saved with the template (create and update). The static-image block is hidden while the card is on, since the card replaces it.
- Guest table: "Download card" (PNG) and "Copy card link" per row, shown when any template has the card on.
- Send panel: explains that with the Manual provider the card must be attached by hand (download, then attach in WhatsApp) and that Meta, Personal and OpenWA send it automatically as the image with the message as caption.
- Provider settings: "Add the guest's card link as a line in the manual click-to-chat message" (off by default; the RSVP page already shows the card).

## Guest RSVP page
The personalised card appears at the top of the card, full width, rounded, with a "Save my invitation" (حفظ بطاقة الدعوة) download link under it. If the image fails to load the page hides it and works as before; if the card lookup fails the page still renders.

## Sending
When the message's template has `cardEnabled`, `sendMessages` renders that guest's card (JPEG) and passes it as the media: Meta uploads the bytes and sends `image` with the message as caption (the existing long-caption split still applies), the personal bridge receives `mediaData`, OpenWA `sendImage`. The template's static image is not loaded for card templates. A render failure fails only that message (status FAILED, error "The personalised card could not be rendered: ...") so Retry failed can pick it up. Templates without the card keep the static-image behaviour unchanged. `send` and `retry-failed` are listed in `outputFileTracingIncludes` so their functions carry the fonts and the poster.

## Verification (sandbox)
- `tsc --noEmit`: 0 errors (Prisma client generated with `--no-engine`). ESLint on all changed files: 0 errors, 0 warnings.
- Vitest: 16 files, 282 tests passing (21 new): config clamping and validation (limits, enums, colour, prefix cleaning, unknown keys dropped, template picker stores clamped JSON and rejects bad types, http and private URLs), long-name shrink and two-line wrap, card template choice, public route 404s (malformed without a DB call, unknown, draft event, no card template) with noindex header, admin card routes 401 without a session (also added to the every-route 401 test), send path renders the card for card templates and keeps the static image otherwise, render failure fails only that message, and a rendering smoke test that produces a real PNG with an Arabic name (skips with a warning only if the native binary is missing; it ran here).
- `next build` with `--max-old-space-size=4096`: succeeds. Trace check: `route.js.nft.json` of `/api/invite-card/[token]`, `card-preview`, the per-guest `card` route, `send` and `retry-failed` each list the four TTFs, `public/invitations/imshi-ta-nimshi.jpg` and `skia.linux-x64-gnu.node` (musl too). The standalone output contains the fonts and the poster, and a render from inside `.next/standalone` works.
- Standalone server smoke: `/api/invite-card/<token>` gives 503 with noindex and no-store when no database is configured, 404 for a malformed token, `card-preview` 401 without a session, robots.txt disallows `/api/invite-card/`, the poster is served at `/invitations/imshi-ta-nimshi.jpg`.
- SQL: the full `invitations.sql` ran twice on a fresh PostgreSQL (PGlite 17) and `invitations-card.sql` four times on top, and separately `invitations-card.sql` twice on a database that only had Parts 1 and 2 (production-like, with one default template inactive): no errors, columns and defaults present, both default templates `cardEnabled = true`, `isActive` untouched.
- Sample cards rendered and inspected: Arabic name, English name, very long Arabic name (`invite-card/sample-*.png`).

## Not verified
- A live database and a real deployment (Prisma's engine cannot be downloaded in the sandbox). The nodejs runtime on Vercel: `@napi-rs/canvas` ships a prebuilt `linux-x64-gnu` binary that works with glibc Lambda images; if a preview deploy logs "The card renderer is not available", check the function logs for the native module error; the binary package `@napi-rs/canvas-linux-x64-gnu` is a plain optional dependency pulled in by `pnpm install`.
- A real WhatsApp send with a per-guest image through Meta, the bridge or OpenWA (the media path itself is the one that already existed for static images).
- The look of the editor, the preview and the RSVP page in a browser. Admin UI copy is English, guest-facing Arabic strings ("دعوة خاصة إلى", "بطاقة دعوتكم الشخصية", "حفظ بطاقة الدعوة", "بطاقة دعوتك الشخصية") should get a native proofread.
- Function size: each card route carries about 20 MB of Skia binaries plus 1.2 MB of fonts, well under Vercel's limit, but not measured on Vercel.

## Deploy
1. Run `invitations-card.sql` in the Supabase SQL editor first (production, safe to re-run). It only adds columns with defaults and flips `cardEnabled` on the two default templates.
2. In your clone: `git fetch && git checkout -b feature/invite-card origin/main && git am invite-card-feature.patch`.
3. `pnpm install` (adds `@napi-rs/canvas`), `pnpm prisma generate`, `pnpm test`, `pnpm build`.
4. Push and open the Vercel preview. Admin, Invitations, event, Templates: edit "Default (Arabic)", the Personalised card section shows the live preview. Move the sliders if you want a different spot, save.
5. Open a guest's RSVP link: the card with the name is at the top. Download card on a guest row gives the PNG for manual WhatsApp sending.
6. Merge to main.

---

# Second pass (WhatsApp parity), earlier notes

Branch `feature/invitations-rsvp`: two commits on top of `origin/main` 778254c.
1. `c8c17b8` first version (events, guests, import, templates, click-to-chat, public RSVP).
2. `dad6de8` this pass: automated sending, provider settings, inbound replies, sheet tabs, template images, message status, backup, health.

`invitations-PARITY.md` lists every function of the reference system (hamza-and-shouq) and how LORA covers it. Every row is DONE or REPLACED BY.

## What the admin can now do
- Connect a WhatsApp provider on `/admin/invitations/settings`: Meta Cloud API (recommended), a personal number through the optional bridge, OpenWA, or stay on manual click-to-chat. Status pill, test connection, QR code, sender phone, write-only secret fields with a "Configured" indicator, health panel.
- Keep several templates per language, with one active template per language, an optional image (uploaded to Google Drive or a pasted link), and the placeholders `{{name}} {{event}} {{date}} {{location}} {{rsvp_link}} {{attending_link}} {{not_attending_link}} {{phone}}`. Live preview.
- Import from a Google Sheet: Detect tabs, see each real tab with row and contact counts and a preview, tick the tabs (none ticked by default), import the ticked ones. Arabic and English headers, column guessing when the header is not recognised.
- Prepare messages (READY per guest), tick guests, Send selected (type `SEND SELECTED`), watch the progress bar, see READY / SENT / FAILED chips with the error as a tooltip, Retry failed.
- Guests click the RSVP link (or the attending / not attending link, which preselects the answer) or reply YES / NO / نعم / لا on WhatsApp.
- Live counters refresh every 10 seconds. Export CSV (all, attending, not attending, no response) and a one click JSON backup of an event.

## Routes

Admin (all through `inviteAdmin` which wraps `withAdmin`, plus the middleware cookie check):

| Method | Path | Purpose |
|---|---|---|
| GET, POST | `/api/admin/invitations/events` | list with stats, create |
| GET, PUT, DELETE | `/api/admin/invitations/events/[id]` | read, update, delete (cascades guests and messages) |
| GET, POST | `/api/admin/invitations/events/[id]/invitees` | list (now with message status), create |
| PUT, DELETE | `/api/admin/invitations/events/[id]/invitees/[inviteeId]` | update, delete |
| POST | `/api/admin/invitations/events/[id]/import` | `{csv}`, `{sheetUrl}` or `{sheetUrl, tabs:[names]}`, `{commit, defaultLanguage}`. `tabs` must not be empty |
| GET | `/api/admin/invitations/events/[id]/export?rsvp=YES\|NO\|PENDING` | CSV |
| GET | `/api/admin/invitations/events/[id]/backup` | JSON backup (event, guests, messages, templates used) |
| POST | `/api/admin/invitations/sheets/detect` | `{sheetUrl}` returns tabs with counts and preview |
| GET, POST | `/api/admin/invitations/templates` | list, create |
| PUT, DELETE | `/api/admin/invitations/templates/[id]` | update (including `isActive`, `mediaUrl`), delete |
| GET, POST, DELETE | `/api/admin/invitations/templates/[id]/media` | preview, upload (multipart `file`) to Drive, remove |
| GET | `/api/admin/invitations/render-message?inviteeId&templateId` | filled message, links, wa.me URL |
| POST | `/api/admin/invitations/mark-sent` | manual path, `{inviteeIds, via, confirm}` |
| GET, PUT | `/api/admin/invitations/settings` | provider settings. GET returns booleans and masked hints only. PUT secrets are write-only and encrypted |
| GET, POST | `/api/admin/invitations/status` | live provider check. POST `{action:"start"}` starts the bridge QR session |
| POST | `/api/admin/invitations/prepare` | `{eventId, inviteeIds?, templateId?}` create or refresh READY messages |
| POST | `/api/admin/invitations/send` | `{eventId, messageIds \| inviteeIds, confirm:"SEND SELECTED"}`, `maxDuration = 300` |
| POST | `/api/admin/invitations/retry-failed` | `{eventId, confirm}`, `maxDuration = 300` |
| GET | `/api/admin/invitations/health` | health panel data |

Public:

| Method | Path | Notes |
|---|---|---|
| GET | `/rsvp/[token]` | `?response=YES\|NO` only preselects, never records |
| POST | `/api/rsvp/respond` | unchanged, per IP and per token rate limits |
| GET | `/api/whatsapp/webhook` | Meta verification handshake, constant-time token compare, fails closed |
| POST | `/api/whatsapp/webhook` | Meta incoming messages, X-Hub-Signature-256 checked when an app secret exists |
| POST | `/api/whatsapp/inbound` | bridge and OpenWA replies, shared secret required, refuses everything if none is set |

## Data model
`invitations.sql` (full and idempotent, matches `prisma/schema.prisma`):
- `InviteTemplate` gained `isActive`, `mediaUrl`, `mediaDriveId`, `mediaName`, `mediaMimeType`. Images are never stored in the database. Partial unique index: one active template per language.
- `InviteMessage` (one current message per guest): id, eventId, inviteeId (unique), templateId, body, status READY|SENT|FAILED, provider, providerMessageId, error, sentAt, attempts, createdAt, plus updatedAt and the recipient snapshot (recipientName, recipientPhone, recipientSnapshotAt).
- `InviteSettings` (single row, id = `main`, check constraint): provider, graphVersion, phoneNumberId, senderPhone, bridgeUrl, openwaApiUrl and the encrypted columns accessTokenEnc, bridgeTokenEnc, openwaApiKeyEnc, verifyTokenEnc, appSecretEnc, inboundSecretEnc. The verify token, app secret and inbound secret are encrypted as well (more than the brief asked), because they are secrets too.
- `InviteEvent.sendLockedUntil` (serialises sends per event), `Invitee.sourceTab`.
- Row level security is enabled on every invitation table.
- Encryption: AES-256-GCM, random 96-bit IV per value, key derived with HKDF-SHA256 from `INVITE_ENC_KEY` (preferred) or `ADMIN_SECRET`, the column name is bound as authenticated data. There is no default key: without a key (16 characters or more) secrets cannot be saved and stored ones cannot be read. If you change the key later, enter the tokens again (the settings page shows "Cannot be decrypted").

## Environment variables
Existing: `DATABASE_URL`, `ADMIN_SECRET`, `NEXT_PUBLIC_SITE_URL`, `GOOGLE_DRIVE_CLIENT_EMAIL`, `GOOGLE_DRIVE_PRIVATE_KEY`, `GOOGLE_API_KEY` (optional).

New, all optional except the key:
| Variable | Needed for | Meaning |
|---|---|---|
| `INVITE_ENC_KEY` | saving any token or secret | 16+ random characters. If empty `ADMIN_SECRET` is used |
| `INVITE_SEND_BUDGET_SECONDS` | sending | seconds one request may send (default 270, clamp 20 to 290). Use about 50 if your plan limits functions to 60 s. It also sets the batch size |
| `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_ACCESS_TOKEN`, `META_PHONE_NUMBER_ID`, `META_GRAPH_VERSION`, `INVITE_INBOUND_SECRET`, `PERSONAL_WHATSAPP_API_URL`, `PERSONAL_WHATSAPP_TOKEN`, `OPENWA_API_URL`, `OPENWA_API_KEY`, `WHATSAPP_SENDER_PHONE` | alternative to the settings screen | used only when the database value is empty. The provider choice itself is always set in the settings screen |
| `INVITE_DRIVE_FOLDER_ID` | image upload | Drive folder for template images (default: the existing events folder) |

What each provider needs:
- Meta: phone number ID, access token, verify token, app secret (strongly recommended), webhook URL entered in Meta. Public site URL must be correct.
- Personal bridge: the `bridge/` server running somewhere always on, its URL, `BRIDGE_TOKEN` (same value as "Bridge token"), `INBOUND_SECRET` on the bridge equal to the "Inbound secret" in settings.
- OpenWA: its URL, optional API key, "Inbound secret" if you want replies (webhook sends `X-Webhook-Secret`).
- Sheet tab detection: either the service account (share the sheet with its email) or `GOOGLE_API_KEY` for a sheet shared as "anyone with the link", and the Google Sheets API enabled in the same Google Cloud project. Without credentials only the tab named by the gid in the link can be read.
- Template image upload: the existing Drive service account (it has write scope). Otherwise paste an image link.

## Connect the Meta WhatsApp Cloud API, step by step
1. Go to developers.facebook.com, My Apps, Create App, type Business. Add the WhatsApp product. Link or create a Meta Business account.
2. WhatsApp, API Setup: pick the sender number (the free test number works for tests, only for numbers you add as recipients; for real use add and verify your own number). Copy the **Phone number ID**.
3. Create a permanent token: Business Settings, Users, System users, add a system user (Admin), Add assets (the app, full control), Generate token with `whatsapp_business_messaging` and `whatsapp_business_management`, never expires. Copy it.
4. App Settings, Basic: copy the **App secret**.
5. In LORA: Admin, Invitations, WhatsApp settings. Provider Meta. Paste Phone number ID, access token and app secret. In "Webhook verify token" click Generate and copy the value. Save. Click Test connection: it should say `ready` with your number.
6. Back in Meta: WhatsApp, Configuration, Webhook. Callback URL `https://<your site>/api/whatsapp/webhook` (shown on the settings page), Verify token = the value you generated. Verify and save. Then subscribe to the **messages** field.
7. Send yourself a test: make an event with only your own number, set it to Open, Prepare messages, tick yourself, Send selected, type `SEND SELECTED`.
8. Reply YES or نعم from that phone and watch the RSVP change within 10 seconds.

Important Meta limit: Meta delivers free-form text and image messages only to people who wrote to your number in the previous 24 hours. A first contact needs an approved message template. This build sends free-form messages (exactly like the reference), so a first contact fails with Meta error 131047 and shows as FAILED with that text. Sending approved templates is not built yet and is the next step if Meta is the main channel.

## How to use
1. Settings: connect a provider (or stay on Manual).
2. Event: create it, add date and place, keep it Draft while preparing.
3. Guests: Import (Paste CSV, or Google Sheet then Detect tabs, tick the tabs, Preview, Confirm) or Add person.
4. Templates: edit the wording, add an image, press Make active on the one you want. Use the Preview.
5. Set the event to **Open** (sending is refused for Draft and Closed events, and guest links return 404 while Draft).
6. Prepare messages (all guests, or the ticked ones). Tick guests, Send selected, type `SEND SELECTED`. Keep the page open until the bar completes. Failed ones: Retry failed.
7. Watch the counters. Export CSV or the JSON backup from the guest table header.
Manual path is unchanged: Open WhatsApp, press Send, Mark as sent.

## Limits and behaviour to know
- Throttle: one message every 3 s for personal and OpenWA, 200 ms for Meta. Batch per request: Meta up to 158, others 60 (with the default 270 s budget). The client loops, so any number of guests works, but the admin page must stay open.
- One automated send per event at a time (a second click returns "A send is already running").
- Messages already SENT are never sent again. A crash between the provider accepting a message and the database update (very unlikely) could leave a READY message that was in fact sent: check `attempts` and the phone before retrying.
- The rate limiter is the existing in-memory one, so limits are per serverless instance.
- Inbound replies: "1" and "2" also count as YES and NO. A number invited to two OPEN events at the same time is ambiguous, nothing is changed and the event is written to the audit log (action `WHATSAPP_RSVP_AMBIGUOUS`, without the number). Only OPEN events change. Nothing is ever sent back to a guest.
- Without an app secret the Meta webhook accepts unsigned calls (still only exact phone matches of open events). Set the app secret.
- Personal bridge and OpenWA: bulk sending from a personal number can get the number banned. The official Meta API is the recommended provider.
- Images: JPEG or PNG, up to 3 MB. Uploaded files are made readable by link in Drive (the existing upload helper does this). Removing an image from a template does not delete the Drive file.
- Sheet import re-reads the sheet on the confirm step, so it imports what the sheet contains at that moment (the preview shows the same rules).
- If the deploy platform rejects `maxDuration = 300` for your plan, change it in `send/route.ts` and `retry-failed/route.ts` (for example to 60) and set `INVITE_SEND_BUDGET_SECONDS=50`.

## Optional bridge
`bridge/` (Dockerfile, `src/server.ts`, README). Not part of the Next build: excluded from the root `tsconfig.json` and ESLint. Hardened compared with the reference: it refuses to start without a 24+ character `BRIDGE_TOKEN`, every endpoint except `/healthz` needs the bearer token (constant-time compare), no CORS, never fetches URLs for callers, never logs tokens, numbers or message text, ignores group chats, runs as an unprivileged user, does not download a third-party WhatsApp Web version cache. Read `bridge/README.md` for the ban warning and setup.

## Verification (sandbox)
- `tsc --noEmit`: 0 errors (Prisma client generated with `--no-engine`, so types are real). A fresh clone of `origin/main` plus `git am` of the patch also gives 0 errors and the same test result.
- ESLint on every changed file: 0 errors, 0 warnings. `prisma validate`: valid.
- Vitest: 15 files, 261 tests, all passing. New coverage: encryption round trip, tamper detection, column binding, wrong key, no key; settings GET never returns a secret or ciphertext, PUT stores ciphertext only; webhook verify handshake (right, wrong, missing, no token configured, non-numeric challenge); signature validation (valid, wrong secret, tampered body, missing header); YES/NO parsing in English and Arabic (diacritics, hamza forms, Arabic-Indic digits, "not attending" is NO); button replies; ambiguous and unknown phones; inbound secret required; send route requires the exact confirm text, skips SENT, refuses manual, locks per event, writes snapshot before sending, honours time budget; throttle per provider; batch sizes; sheet tab detection with mocked Sheets API and mocked CSV export, none selected, cross-tab duplicates, column guessing; image sniffing, SSRF checks, Drive upload (mocked); provider error redaction (tokens never reach errors, messages or responses); every admin invitations route returns 401 without a session.
- `next build` with `NODE_OPTIONS=--max-old-space-size=4096`: succeeds, all new routes listed. Production server smoke test: all admin routes 401 without a session, `/admin/invitations/settings` redirects to login, webhook and inbound return 503 when no database is configured (fail closed), unknown RSVP tokens return the same 404 with `X-Robots-Tag` and no-store.
- `invitations.sql` run on real PostgreSQL: fresh install twice, upgrade from the first version SQL and three repeats, and re-run after deleting a default template. Verified: only one active template per language, single settings row, provider check, one message per guest, orphan messages blocked, template delete nulls the reference, event delete cascades, RLS on all five tables, clean rollback when the `Locale` enum is missing.

## Security review (re-run)
- Auth: all 19 admin invitation handlers go through `inviteAdmin`/`withAdmin` and the middleware. A test calls every handler without a session and expects 401.
- Public writes: `/api/rsvp/respond` (token, rate limited), `/api/whatsapp/webhook` (verify token handshake, signature when an app secret exists, exact phone match, OPEN events only), `/api/whatsapp/inbound` (mandatory shared secret). The inbound route is a second public write endpoint compared with the first version. The existing site forms (contact, join, newsletter and so on) are unchanged.
- Secrets: encrypted at rest, never in any API response, never in the frontend, never in logs (only error names), audit entries list field names only, errors are redacted before storage and display, API errors are generic. No secret, default credential or real guest data in the code, SQL, bridge or tests. `.env.example` has empty values.
- Input: every body goes through size caps and explicit field picking (events, guests, templates, settings, send). No raw body reaches Prisma. Bridge and OpenWA URLs must be https (http only for localhost), no credentials in the URL, metadata addresses refused. Pasted image URLs: https only, private and loopback addresses refused (including after DNS resolution and on every redirect), 3 MB cap, content checked by magic bytes.
- Rate limits: settings, status, prepare, send, retry, sheet detect, media upload (per admin); webhook, inbound and verification (per IP).
- CSRF: the session cookie is SameSite=Lax, so cross-site POSTs do not carry it.
- Known leftovers: `withAdmin` still returns raw error text for failures in its own pre-handler step (existing behaviour); the in-memory limiter is per instance; Drive upload makes the file public by link (existing helper behaviour).

## Not verified
- The app against a live database and a real deployment (Prisma's engine cannot be downloaded in the sandbox; routes were exercised with a mocked database, the SQL separately on real PostgreSQL).
- A real WhatsApp send through Meta, the bridge or OpenWA, a real webhook call from Meta, a real QR scan, and the OpenWA endpoint names (`/sendText`, `/sendImage`, `/getConnectionState` are ported from the reference unchanged).
- A real Google Sheets API call (tab detection, needs the Sheets API enabled), a real Drive upload and download.
- The look of the admin pages and the RSVP page in a browser (no screenshots).
- Arabic wording on the RSVP page, in the default templates and the reply keywords needs a native proofread.
- `maxDuration = 300` on your Vercel plan.

## Deploy
1. Run `invitations.sql` in the Supabase SQL editor (production first, safe to re-run). It needs the existing `Locale` enum.
2. In your clone of `lorajo`: `git checkout -b feature/invitations-rsvp && git am invitations-feature.patch` (if you already applied the first version, apply only the second commit).
3. `pnpm install`, `pnpm prisma generate`, `pnpm test`, `pnpm build`.
4. Vercel environment: make sure `ADMIN_SECRET` and `NEXT_PUBLIC_SITE_URL` are right. Add `INVITE_ENC_KEY` (random, 16+ characters, keep a copy). Optional: `INVITE_SEND_BUDGET_SECONDS`.
5. Push the branch and open the Vercel preview. Settings page, Health panel: every line should be green for what you use.
6. Connect Meta (steps above) or leave Manual. Test with an event that contains only your own number.
7. Enable the Google Sheets API for the Drive service account project if you want tab detection, and share the sheet with the service account email.
8. Merge to main.
