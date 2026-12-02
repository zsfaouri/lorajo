# Full content control: notes

Branch `feature/full-content-control`. Goal: every visible string of the public site, in English and Arabic, is edited in the admin through labelled form fields, and a save shows on the live site at once. With nothing edited the site renders exactly as before.

## How to edit any text

1. **A text that belongs to one page** (a title, a paragraph, a button, a caption, a photo): Admin > **Pages**, open the page, open the block, change the field, press **Save**. Each block says "Appears on the page as: ..." so you can tell which part of the page it is. "View page" opens the public page.
   - **Who we are** lists all seven parts of the public page from top to bottom (banner, statement, Identity, What we do, Founding members, closing block, photos), including the small headings such as "01 / Identity" and the headline that used to be fixed in the code. A part that has never been saved shows the built-in text and is stored the first time you press Save.
   - English and Arabic are separate pages: edit `who-we-are` (EN) and `who-we-are` (AR).
2. **A text shared by the whole site** (header, footer small print, the Join us form, hints inside boxes, buttons, messages, the photo gallery and archive labels, the invitation reply page, the page-not-found screen, default SEO texts): Admin > **Site texts**. Search for any word you see on the site, change the English and Arabic values side by side, press **Save** in that group. "Reset to default" brings the original wording back.
3. **Footer** (description, location, phone, email, credit, social links, link list): Admin > **Footer**, Edit. It is now a form.
4. **Menu labels**: Admin > Navigation (unchanged). Members, Gallery, Events, Articles: their own admin pages (unchanged).
5. **From the site itself**: while you are logged in to the admin, every public page shows a small "Edit this page" button in the bottom right corner that opens the right editor. Visitors never get it.

Good to know:

- A form only saves the fields you changed. Everything else stored for that block is left exactly as it was, including data the form does not show.
- "Reset to default" removes your value, so the site shows the built-in text again.
- A few older fields say "If you clear this field the site shows the default text again". New fields can be saved empty to show nothing.
- Pictures: paste an image address. For an uploaded picture use Media, then Copy URL.
- "Advanced (JSON)" at the bottom of a block is for technical use only. Nothing requires it.

## How it works (for developers)

- `src/lib/site-text.ts`: registry of every shared string (key, group, label, English and Arabic default). `src/lib/site-text-server.ts`: `getSiteTexts(locale)` (one query per request, falls back to the defaults on any error, including a missing table) and `getT(locale)`. Client components receive only the keys they need (`src/lib/site-text-keys.ts`, `pickTexts`).
- `src/lib/content-schema.ts`: for every section type, the merged Who we are page and the footer: the fields, their labels, kinds (text, textarea, paragraphs, link, image, list) and defaults. Components take their defaults from it (`def`, `defList`, `defLink`, `defItem`); asking for a key the schema does not list is a compile error, and a test reads the component sources to make sure every content key they read is in the schema.
- `src/lib/content-form.ts`: stored JSON to form values and back as a patch of changed fields; server-side validation (unknown keys rejected, types checked, lengths clamped, links and image addresses restricted to safe schemes).
- `src/lib/page-editor.ts`: what the editor shows and how a save is written. No admin route for pages, sections, footer columns or site texts passes a request body to Prisma any more.
- `src/lib/revalidate.ts`: `revalidatePublicContent()` after every such save. The public pages were already rendered per request (`force-dynamic` and `noStore`), which is why a save is visible immediately; the revalidation keeps that true if caching is ever introduced.
- Table `SiteText` (`site-text.sql`, Prisma model `SiteText`). No seed: defaults live in code.

## Deploy

1. Run `site-text.sql` on the production database (Supabase SQL editor). It is idempotent. The code tolerates the table being absent (defaults are shown; the Site texts admin page reports it), so the order is not critical, but run the SQL first.
2. Apply the patch: `git am full-content-control.patch` on top of `origin/main` (commit `926577e`), or merge the branch.
3. Build and deploy as usual (`pnpm build` runs `prisma generate`).
4. Check: open `/en/who-we-are` (unchanged). Log in, Admin > Pages > who-we-are (EN) > "3. Identity", change the small heading, Save, reload the public page. Then Reset to default and Save. Do the same once in Admin > Site texts > Header.

## Still not editable, and why

- **Text inside images** (logo, photos, invitation card backgrounds): replace the image.
- **The association-name rewrite**: `normalizeAssociationName` in `src/lib/cms-data.ts` replaces "The Association of Old Residents of Jabal Al-Luweibdeh" (four spellings) in stored content with "luweibdeh old residents association". It was there before and was kept so the look does not change, but it means that exact phrase can not be shown as typed. To remove it without a visible change: first replace the phrase inside the stored texts in the admin (now possible field by field), then delete the function and its three call sites.
- **Field-level validation messages on the Join us form** come from the validation library. The browser blocks those cases before sending, so they are practically never seen. Success, rate limit, unavailable and the generic failure are editable.
- **Date wording** (month names) comes from the locale formatter.
- **Invisible SEO data**: JSON-LD (organization name, address, phone, "knowsAbout"), meta keywords, author. The visible titles and descriptions are editable.
- **Fallback content** in `src/lib/fallback-data.ts` (shown only if the database is unreachable).
- **Non-text settings** of a block (accent colour, aspect ratio, animation switches) and the block's look ("variant"): Advanced (JSON).
- **Hiding some older fields completely**: see "If you clear this field" above.

The full list of strings, their previous source and where they are edited now is in `content-audit.md`.

## Behaviour changes in the admin (none on the public site)

- Page editor: forms instead of JSON; the Who we are page shows its seven blocks instead of its two raw sections (those remain reachable under Advanced (JSON) in each block). "Add block" offers only the block types the site can display (five types that only rendered "Unsupported section" were removed from the list; existing ones are untouched).
- Admin APIs for pages, sections and footer columns now accept only known fields. The old request shapes of the previous editor are still accepted.
- Deleting or reordering sections is limited to the page in the address.
- The 404 screen is now a file in the project (`src/app/not-found.tsx`) that reproduces the framework's screen exactly, so its texts can be edited.

## Not verified here

- Nothing was run against the production database: the editor, Site texts and footer saves were exercised through the route tests with an in-memory stand-in for Prisma, and `site-text.sql` against an in-process Postgres (PGlite), not against Supabase.
- The generated form was server-rendered in tests and the admin pages compile in the production build, but the admin screens were not clicked through in a browser (no database or login available in the build environment).
- The no-visual-change comparison used the fallback content (database unreachable) plus synthetic section content. Production rows were not available, so a row holding an unexpected value under one of the new keys (`kicker`, `sideLabel`, `heroTitle`, ...) would show that value. These key names were chosen because the existing code and seed never wrote them.
- The floating "Edit this page" button was not seen in a browser.
