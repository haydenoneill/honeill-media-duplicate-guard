# Honeill Media Duplicate Guard

Checks every image before it is uploaded and offers the one already in the media library instead. It stands between people and their uploads, so it must never lose, block or repeat one. Built to the same standard as the other Honeill plugins (workspace `docs/wordpress-plugin-standard.md`; naming, layout and help are §8 and ADR 0013).

- Read first: `README.md` (Public API), `readme.txt`, `docs/requirements.md`, `docs/architecture.md`.
- Documents: `README.md`, `readme.txt`, the Help tab, `docs/architecture.md` and this file keep the layout every Honeill plugin uses. Update them in the same change as the code they describe.
- Names: `honeill_mdg_` for every code name, `Honeill_MDG_` / `HONEILL_MDG_` for classes and constants, `honeill-mdg-` for CSS, HTML ids and handles, `honeillMdg` in JavaScript. The slug `honeill-media-duplicate-guard` stays for the text domain, admin page and REST namespace; WP-CLI is `wp honeill-mdg`.
- Layout: a short main file, one area per file in `includes/`, CSS and JS only in `assets/`, no file over about 800 lines, no build step.
- Shared files: `includes/logger.php`, `includes/telemetry.php`, `tests/telemetry.php`, the renderer at the top of `includes/help.php` and the Help rules at the end of `assets/admin.css` are the same in every Honeill plugin apart from the prefix: change them in all together. `includes/fingerprints.php`, `tests/fingerprints-contract.php` and `tests/fixtures/fingerprints/` are shared with Honeill Media Duplicate Manager only: change both plugins together, never what a column means, and never re-encode the images.
- Uploads: a check that fails, is slow or can't be made lets the upload through. A file goes back to WordPress once. Don't call WordPress's upload functions directly: hand files back to its queue, so any version's own route is used.
- New WordPress versions change how uploads work (7.1 and 7.2 both did). Before raising "Tested up to", run the browser checks listed in `docs/architecture.md`, "Testing".
- Works alone: never require Media Duplicate Manager, and never call its code.
- Admin forms: `honeill_mdg_verify()`, sanitise, act, notice, `wp_safe_redirect()`, exit. Print nonces with `honeill_mdg_nonce_field()` and give submit buttons `array('id' => '')`, so ids never repeat.
- Help: anything a site owner could get stuck on gets an entry in `includes/help.php`.
- Stored names: add an option, table or cron hook to `uninstall.php` when you add it (a test checks options).
- Privacy: nothing about an image that wasn't uploaded is stored or logged, and nothing about who chose what.
- Checks: `php tests/run.php`. CI also runs PHP 7.4 and 8.4 syntax, PHPCompatibility, `.phpcs.xml.dist` (any finding fails; a deliberate exception gets a `phpcs:ignore` saying why) and Plugin Check.
- Style: match the existing code and `.editorconfig` (4 spaces in PHP and CSS, tabs in JS, no `=` or `=>` lined up), no comments that restate the code, British English, every string translatable.
- Releases: bump `Version:` and `HONEILL_MDG_VERSION` in the main file, `Stable tag:` and the changelog in `readme.txt` in one PR; after merging, Hayden runs `wp-release`.
