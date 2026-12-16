# Marketing site

The marketing site is static HTML at `https://www.gamperklimmek.com`. Vercel serves clean URLs with `trailingSlash: false`; its configuration is in `vercel.json`. Root HTML files remain the English source templates. This reference was created because the `SITE.md` linked from `CLAUDE.md` was absent from this checkout.

## Pages (website-first, December 2026)

Websites, website refreshes and landing pages are the main offer, followed by customer acquisition, marketing, sales, everyday AI and business systems (Home, `#beyond`). Core pages: `/` (index), `/websites`, `/work`, `/story` (About) and `/ai`, each in EN, DE and FR, plus GKC Notes (`/notes`) in EN and DE. `calculator`, `legal` and `operators` keep their existing browser language behavior and generated DE/FR routes. `resources` and `404` remain English with the shared header/footer; `event-quiz` remains German with its own layout. `kit/` and `ki-transparenz-kit.html` are separate. `/businesses`, `/insurance` and `/start` redirect to `/ai` (`vercel.json`).

- **Copy:** `scripts/site-copy.json` holds every text of the core pages in three languages. The EN text also stands in the HTML; the build stops when the two differ. Older pages still use `i18n.js`. A key may exist in only one of the two.
- **Header and footer:** `scripts/partials/`. The build writes them between the `site-header` and `site-footer` markers.
- **Styles and behaviour:** `site.css` and `site.js` (menu, phone booking bar, case-study form, pen and scroll scenes, focus handling).
- **Booking and website check:** write the EN link; the build turns it into the German calendar and the German check, and adds the language to `utm_content`.
- **Two free checks:** the Website Self-Check (`check.gamperklimmek.com`, German at `/de`; seven questions, nothing is scanned, the result stands on the screen) and the Website and AI check (`audit.gamperklimmek.com`, German at `/de/`; first results after about a minute, private report link by email on request). Two separate tools in two other repositories. Say only what they do; a click on the first one sends `self_check_clicked`.
- **Campaign for a landing page** (`/websites#campaign`): always a separate quote, the advertising budget goes from the client to the platform, never a number of inquiries. `check-site.mjs` holds a literal list of every text with a promise word; a new one belongs there only after somebody has read it.
- **Currency:** `/api/currency` reads Vercel's location headers: CHF in Switzerland, EUR in the rest of Europe, USD elsewhere, CHF when unknown. No outside service, nothing stored until a visitor picks a currency (`gk_currency_choice`). Every price carries `data-price-chf`, `-eur` and `-usd`; there is no conversion.
- **Consent:** the cookie notice covers analytics and the CRM only. `ad_storage` always stays `denied`.

## Styles, fonts and motion

`fonts.css` self-hosts Libre Franklin (headings 800, controls 600–700) and Source Serif 4 (body), both variable WOFF2 with `font-display: swap`. The builder stamps both `fonts.css` and `site.css` with content hashes; the quiz receives only its font-link stamp.

`site.css` uses `--ink: #0a0a0f`, `--paper: #f4f1ec`, `--deep: #0d3d47`, `--teal: #1a6b7a`, `--gold: #c9a84c`, `--gold-light: #e8c97a` and white. Full-width fields and unequal columns carry the layout. The correction pen is gold on dark fields and teal on paper. `.site-edit` groups a `del` and its replacement `ins`; `.site-struck` introduces the hero with screen-reader context. Content is complete by default. With an observer, `pen-wait` waits below the viewport and `pen-go` draws once; without an observer, nothing is hidden.

Core section order (IDs):

- Home: hero, words, build, work (with xolo), offers, jess, beyond, check, close.
- Websites: hero, offers (with `#campaign`), process, proof, care, count, questions, close.
- Work: hero, jahresanzeigen, xolo, planet-scuba-mexico, planet-scuba-travel, 200bar, close.
- Story: hero, why, timeline, close.
- AI: hero, coaching, integration, who, cases, questions, close.
- Notes: hero, articles, notes-signup (only while `signup` is true), close.

XOLO has a full-width scene of its own on Home and a still can wall on `/work`. Its cans are the client's real renders; never draw or generate cans or label text. The menu folds below 1100px, in `site.css` and `site.js` alike.

Client pictures use local long screenshots and phone variants. `.site-shot` scrolls the picture on hover or keyboard focus. The picture link is hidden from assistive technology and the tab order; the project name links to the same destination. Images have dimensions and alt text, and load lazily below the opening. The first Work image stays eager with high priority.

To add a scroll scene, give its wrapper `data-scene="pin"` with a sticky `.site-pin`, or `data-scene="pass"` for a passing scene. Add `data-move` to moving parts, or `data-moves` to their parent; assign each animation in `--m`. Each `sc-` keyframe spans 0–100% of its scene and changes only transform, opacity, clip-path, background-size or stroke-dashoffset. Per-keyframe timing functions are allowed; per-frame custom-property changes are not. Scope hidden starting states to `.scenes`, keeping the ordinary page complete. Text wipes finish in one solid colour. Give readable steps an inherited `--at` position where their text is fully written and still shown; a found-in-page selection uses it when the selected step is not readable. `check-look.mjs` holds the literal allowlist of selectors, properties and conditions allowed to hide content in `site.css` and the cookie notice, so add any new hiding selector there deliberately.

The five core pages enable `.scenes` before CSS only when native view timelines, no reduced-motion preference and a viewport height of at least 480px are available. Otherwise `site.js` enables it when its paused-animation driver starts. `setScenes()` handles resize, rotation and preference changes and collects animations anew. Native scene timelines add no recurring scroll handler; the first scroll only makes the build pictures eager. The fallback drives nearby pin/pass scenes from scroll progress; unavailable or incomplete animation APIs leave the still page. Legacy media-query listeners are supported. The fallback also observes each `main > section` so late layout changes update scene progress. Focus handling moves the page only for `:focus-visible` targets, so pointer taps keep their press and release position while keyboard focus and text fields stay clear of the booking bar. Reduced motion leaves a complete still page. Home builds a real client page from local decorative layers (DE uses German, EN/FR English; separate phone set), then scrolls it. Other scenes correct words, show the four-week process, reveal prices and Jess’ sentence, and move client pictures and names. Page transitions carry the selected client picture.

The AI case list remains readable without script, with disabled checkboxes and a visible email fallback. Contact fields and their notes start hidden inside `#caseform-contact`; case names stay outside. The form uses POST; `site.js` attaches its preventing submit handler before enabling the controls and swapping the fallback for the contact fields. Keep `[hidden]` effective in CSS.

On phones, the Words and Process introductions open their scenes in large type and leave before the first step enters.

If `site.js` fails to load, its `onerror` sets `no-site-js`, clears scene mode and leaves the phone menu and language links open on the complete still page.

Printing holds scenes off through resize and media changes, writes the edits, opens the closing headline and hides the booking bar and cookie notice.

Every `sc-` animation ends fully shown and written (including the soft edge at `calc(100% + 2em) 100%`), except the literal list of intentional exits, each of which must hold an opaque readable interval.

## GKC Notes

Articles of our own, written once here and then shared on LinkedIn and by email. At launch (December 2026) no article is published, so there is no `/notes` page and no link to it; the first one waits for its author's approval and a date. `check-deploy-set.mjs` fails if a Notes page, link or sitemap entry exists while nothing is published. EN at `/notes`, DE at `/de/notes`; there is no French edition, so the French menu leads to the English index and the language switch to `/fr`.

To add an article:

1. Add an entry to `scripts/notes/index.json`: `id`, `date`, `author`, `image`, and per language `slug`, `title`, `metaTitle`, `description`, `imageAlt`. With `"date": null` it stays unpublished. The newest date becomes the large opening, all others become rows.
2. Write the body in `scripts/notes/<id>.en.html` and `scripts/notes/<id>.de.html` with paragraphs, `h2`, lists, links, `strong` and `em` only; other tags, `time` among them, are not part of the format and can fail the checks. Write links in their English form, internal ones as `/path`, `/path#id` or `#id`, never with `.html` (the build would not translate such a link); the build turns them into the German page, calendar and check. Copy links to the calendar and the two checks from the first article or from `scripts/check-site.mjs`, because their address and label are checked exactly.
3. Put the pictures into `assets/img/site/`: `<image>-2000.webp` (2000 x 1116), `<image>-900.webp` (900 x 900), `<image>-share-en.jpg` and `<image>-share-de.jpg` (1200 x 630).
4. `npm run build:lang`, then `npm test`. The build writes the pages, the sitemap and the language links, and removes pages of unpublished articles. An address that was published once should stay.

`signup` in the same file switches the newsletter form on. Leave it `false` until the confirmation email (double opt-in) is live in FEA Create for both forms.

## Internationalization

`i18n.js` contains the EN/DE/FR dictionaries, plus dormant ES/IT data that no page uses. Since 2026-11-17 the root EN pages stay English: no browser-language detection, no in-place translation on load. The EN/DE/FR buttons navigate to the page's hreflang alternate, using the alternate's path on the current origin (so previews stay on the preview). Pages without DE/FR versions (`resources`) hide the switcher. In-place translation remains only as a fallback for pages without alternates.

Other runtime behaviour (2026-11-17): the cookie banner and consent placeholders follow `document.documentElement.lang` (EN/DE/FR); at up to 560px the notice is compact and its visually hidden heading remains available to screen readers. The old newsletter section on `/ai` is gone; GKC Notes has its own two forms (see above), behind the same consent gate. The `api/` handlers accept only the production origins and this project's previews, require the hidden `website` honeypot field from every caller, cap and type-check inputs, return 502 when the CRM step fails, and rate-limit per instance in memory (no KV, so the limit is per warm instance).

On generated pages, `<html lang="de|fr" data-static-lang="de|fr">` selects the language immediately. Initial page load does **not** call `applyTranslations`; the HTML already contains translated content. `t()` remains available for dynamic calculator text. A language button on a static page stores `gk_lang` and navigates to its matching hreflang URL; if no alternate exists, it uses the previous translation fallback. Pages without `data-static-lang` retain their previous behavior.

### Statische Sprachseiten

Nach jeder Textänderung an den HTML-Vorlagen, den Übersetzungen oder den Metadaten die Sprachseiten neu bauen und prüfen:

```sh
bun run build:lang
bun run test
```

Node.js 20 oder neuer genügt; es gibt keine Paketabhängigkeiten und kein notwendiges `npm install`. Die Skripte lösen ihre Dateipfade relativ zum Repository auf.

Der Build erzeugt `de/<seite>.html` und `fr/<seite>.html` für `index`, `websites`, `work`, `story`, `ai`, `calculator`, `operators` und `legal`. Die Startseiten sind öffentlich `/de` und `/fr`; weitere Seiten beispielsweise `/de/websites`. Die generierten Dateien mit der Änderung übernehmen; sie nicht von Hand bearbeiten. Es wird weder veröffentlicht noch automatisch deployt.

Die Quellen sind:

- Die acht HTML-Dateien im Stammverzeichnis als Strukturvorlagen, `scripts/site-copy.json` (Kernseiten) und `i18n.js` (ältere Seiten) als Übersetzungsquellen.
- `scripts/lang-meta.json` für DE/FR-Titel (50–60 Zeichen), Beschreibungen (120–155 Zeichen), die Domain, geschützte Produktnamen und die enge Allowlist unveränderter Namen, Adressen und technischer Kennungen. Zahlen und Symbole brauchen keine Übersetzung.
- `scripts/lang-bindings.json` für explizite Zuordnungen bisher unmarkierter Textknoten und Attribute zu Übersetzungskeys. Der Generator markiert diese **nur in der erzeugten Kopie**, damit die EN-Vorlagen unverändert bleiben. Neue unmarkierte Prosa muss hier eine geprüfte Zuordnung erhalten; beliebige englische Sätze gehören nicht in die Allowlist. Die ergänzten `static.*`-Übersetzungen stehen vor dem Engine-Abschnitt in `i18n.js`.

`[data-i18n]` ersetzt den Elementinhalt. Zusammen mit `[data-i18n-attr]` wird ausschließlich das bezeichnete Attribut übersetzt; `[data-i18n-ph]` setzt den Platzhalter. Ergänzende Attributzuordnungen erhalten `data-static-i18n-<attribut>`, damit ein Element gleichzeitig Text und zugängliche Beschriftungen übersetzen kann. Kommentare und Skript-/Style-Inhalte sind keine Übersetzungstexte. Fehlende Keys und unbekannte unmarkierte Texte führen zu einer Fehlerliste und verhindern das Schreiben der Ausgaben.

Interne Links führen, sofern vorhanden, zur gleichen Sprachfassung; ausgeschlossene Ziele bleiben auf ihren ursprünglichen Routen. Assets erhalten Root-Pfade; lokale Skripte, `site.css` und `fonts.css` erhalten einen zehnstelligen SHA-256-Inhaltshash als `?v=…`. Bei Änderungen deshalb ebenfalls neu bauen. Bei `event-quiz.html` aktualisiert der Build ausschließlich den Versionswert von `fonts.css`. Fragmente, reine Query-URLs und externe Protokolle bleiben erhalten. Ohne `.scenes` bleiben alle Szenen vollständig und still; ein vorhandener `noscript`-Stil sichert ältere `.reveal`-Elemente ab.

Canonical, Open-Graph-/Twitter-Metadaten und Seiten-JSON-LD werden pro Sprache gesetzt. Organisationsdaten bleiben erhalten. Alle drei Fassungen erhalten denselben EN/DE/FR/x-default-Satz; an den EN-Dateien wird ausschließlich der markierte `static-language-alternates`-Block eingefügt. Die Sitemap enthält jede der 24 Fassungen mit vollständigem Alternate-Satz; vorhandene andere Einträge bleiben bestehen.

`scripts/check-lang-pages.mjs` liest die Dateien mit einem eigenen Parser und prüft Übersetzungen, Metadaten, Links, Sitemap, Preise und Organisationsdaten. Für die Sprachprobe wird kein JavaScript ausgeführt: Gezählt werden eindeutige deutsche, französische und englische Stoppwörter im sichtbaren Body-Text. Mehr als 60 % **der erkannten Stoppworttreffer** müssen zur Zielsprache gehören; Eigennamen und Fachbegriffe zählen nicht zum Nenner. Anschließend muss ein erneuter Build bytegleiche Dateien liefern, einschliesslich aller EN-Vorlagen und noch nicht getrackter Ausgaben. Zusätzliche Regressionstests prüfen Parser-Grenzfälle und das i18n-Laufzeitverhalten.

Für die Prüfung dieses Sprachseiten-Changes vergleicht `node scripts/check-lang-pages.mjs --check-en-baseline` zusätzlich die EN-Vorlagen mit Git `HEAD`: Nur der hreflang-Block darf abweichen. Diese optionale Prüfung braucht Git. Der normale Test braucht kein Git und erlaubt spätere bewusste Textänderungen an den Vorlagen.

Ausgeschlossen bleiben `resources` (unvollständige Übersetzungsabdeckung), `ki-transparenz-kit` und `event-quiz` (bereits deutsch) sowie ES/IT. Andere Vorlagen wie `operators-new`, `dive-suite`, `kit/` und E-Mail-Vorlagen gehören ebenfalls nicht zum definierten Acht-Seiten-Build.

### Offene Punkte

Fremde Buchungsformulare bestimmen ihre Sprache selbst. Einzelne fest codierte dynamische Meldungen, etwa `Sending...` beim E-Mail-Versand des Rechners, sind durch den statischen HTML-Build nicht übersetzt. Die offiziellen Produktnamen Business Systems Review, Implementation Sprint, Website Refresh und Website Care bleiben auch auf DE/FR-Seiten erhalten.
