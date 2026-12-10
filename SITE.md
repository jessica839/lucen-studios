# Marketing site

The marketing site is static HTML at `https://www.gamperklimmek.com`. Vercel serves clean URLs with `trailingSlash: false`; its configuration is in `vercel.json`. Root HTML files remain the English source templates. This reference was created because the `SITE.md` linked from `CLAUDE.md` was absent from this checkout.

## Pages (website-first, December 2026)

Websites, website refreshes and landing pages are the main offer; AI integration and training come second. Core pages: `/` (index), `/websites`, `/work`, `/story` (About) and `/ai`, each in EN, DE and FR. `calculator`, `legal`, `operators`, `resources` and `404` keep their content and use the shared header and footer. `/businesses`, `/insurance` and `/start` redirect to `/ai` (`vercel.json`).

- **Copy:** `scripts/site-copy.json` holds every text of the core pages in three languages. The EN text also stands in the HTML; the build stops when the two differ. Older pages still use `i18n.js`. A key may exist in only one of the two.
- **Header and footer:** `scripts/partials/`. The build writes them between the `site-header` and `site-footer` markers.
- **Styles and behaviour:** `site.css` and `site.js` (menu, phone booking bar, case-study form, focus handling).
- **Booking and website check:** write the EN link; the build turns it into the German calendar and the German check, and adds the language to `utm_content`.
- **Currency:** `/api/currency` reads Vercel's location headers: CHF in Switzerland, EUR in the rest of Europe, USD elsewhere, CHF when unknown. No outside service, nothing stored until a visitor picks a currency (`gk_currency_choice`). Every price carries `data-price-chf`, `-eur` and `-usd`; there is no conversion.
- **Consent:** the cookie notice covers analytics and the CRM only. `ad_storage` always stays `denied`.

## Internationalization

`i18n.js` contains the EN/DE/FR dictionaries, plus dormant ES/IT data that no page uses. Since 2026-11-17 the root EN pages stay English: no browser-language detection, no in-place translation on load. The EN/DE/FR buttons navigate to the page's hreflang alternate, using the alternate's path on the current origin (so previews stay on the preview). Pages without DE/FR versions (`resources`) hide the switcher. In-place translation remains only as a fallback for pages without alternates.

Other runtime behaviour (2026-11-17): the cookie banner and consent placeholders follow `document.documentElement.lang` (EN/DE/FR). The newsletter is the GoHighLevel form `P7rkFHPH4cRMVQgSEH80`, embedded behind the same consent gate as the contact form (the old custom `fetch` posted to a URL that answers 404). The `api/` handlers accept only the production origins and this project's previews, require the hidden `website` honeypot field from every caller, cap and type-check inputs, return 502 when the CRM step fails, and rate-limit per instance in memory (no KV, so the limit is per warm instance).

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

Interne Links führen, sofern vorhanden, zur gleichen Sprachfassung; ausgeschlossene Ziele bleiben auf ihren ursprünglichen Routen. Assets erhalten Root-Pfade, lokale Skripte einen zehnstelligen SHA-256-Inhaltshash als `?v=…`. Bei Skriptänderungen deshalb ebenfalls neu bauen. Fragmente, reine Query-URLs und externe Protokolle bleiben erhalten. Ein `noscript`-Stil macht Elemente mit Scroll-Einblendung auch ohne JavaScript sichtbar.

Canonical, Open-Graph-/Twitter-Metadaten und Seiten-JSON-LD werden pro Sprache gesetzt. Organisationsdaten bleiben erhalten. Alle drei Fassungen erhalten denselben EN/DE/FR/x-default-Satz; an den EN-Dateien wird ausschließlich der markierte `static-language-alternates`-Block eingefügt. Die Sitemap enthält jede der 24 Fassungen mit vollständigem Alternate-Satz; vorhandene andere Einträge bleiben bestehen.

`scripts/check-lang-pages.mjs` liest die Dateien mit einem eigenen Parser und prüft Übersetzungen, Metadaten, Links, Sitemap, Preise und Organisationsdaten. Für die Sprachprobe wird kein JavaScript ausgeführt: Gezählt werden eindeutige deutsche, französische und englische Stoppwörter im sichtbaren Body-Text. Mehr als 60 % **der erkannten Stoppworttreffer** müssen zur Zielsprache gehören; Eigennamen und Fachbegriffe zählen nicht zum Nenner. Anschließend muss ein erneuter Build bytegleiche Dateien liefern, einschliesslich aller EN-Vorlagen und noch nicht getrackter Ausgaben. Zusätzliche Regressionstests prüfen Parser-Grenzfälle und das i18n-Laufzeitverhalten.

Für die Prüfung dieses Sprachseiten-Changes vergleicht `node scripts/check-lang-pages.mjs --check-en-baseline` zusätzlich die EN-Vorlagen mit Git `HEAD`: Nur der hreflang-Block darf abweichen. Diese optionale Prüfung braucht Git. Der normale Test braucht kein Git und erlaubt spätere bewusste Textänderungen an den Vorlagen.

Ausgeschlossen bleiben `resources` (unvollständige Übersetzungsabdeckung), `ki-transparenz-kit` und `event-quiz` (bereits deutsch) sowie ES/IT. Andere Vorlagen wie `operators-new`, `dive-suite`, `kit/` und E-Mail-Vorlagen gehören ebenfalls nicht zum definierten Acht-Seiten-Build.

### Offene Punkte

Fremde Buchungsformulare bestimmen ihre Sprache selbst. Einzelne fest codierte dynamische Meldungen, etwa `Sending...` beim E-Mail-Versand des Rechners, sind durch den statischen HTML-Build nicht übersetzt. Die offiziellen Produktnamen Business Systems Review, Implementation Sprint, Website Refresh und Website Care bleiben auch auf DE/FR-Seiten erhalten.
