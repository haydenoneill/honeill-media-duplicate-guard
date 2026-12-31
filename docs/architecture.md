# HONeill Media Duplicate Guard: architecture

- **Requirements:** [requirements.md](requirements.md)
- **Standard:** workspace `docs/wordpress-plugin-standard.md` (naming, layout and help: §8 and workspace ADR 0013)

## Overview

```
 A person picks, drops or pastes images
        │
        ▼
 assets/guard.js ── takes them out of WordPress's queue
        │   SHA-256 of the file, and a copy 300 px wide, both made in the browser
        ▼
 POST honeill-media-duplicate-guard/v1/check
        │   1. same size and hash?      ─┐ table honeill_media_fingerprints
        │   2. else, looks the same?    ─┘ (shared with Media Duplicate Manager)
        ▼
 no match ──▶ back into WordPress's queue, uploaded as usual
 match    ──▶ the question ──▶ use the existing image │ upload it anyway │ don't upload it
```

## Files

| File | What it holds |
|---|---|
| `honeill-media-duplicate-guard.php` | header, version constant, requires, boot |
| `includes/upgrade.php` | options that must exist; the place for one-time moves (none yet) |
| `includes/settings.php` | the settings, how they are cleaned, what is left out |
| `includes/library.php` | getting to know the library: hooks, WP-Cron, time-boxed steps, the lock |
| `includes/guard.php` | the script on upload screens and the REST routes |
| `includes/fingerprints.php` | the fingerprint table (shared file) |
| `includes/admin.php`, `help.php`, `health.php`, `cli.php` | the screen, Help tab, Site Health test, `wp honeill-mdg` |
| `includes/logger.php`, `telemetry.php`, `uninstall.php` | shared files; the last is for `uninstall.php` only |
| `assets/guard.js`, `guard.css` | the check and the question |
| `assets/admin.js`, `admin.css` | the plugin's own screen |
| `tests/` | `run.php` (runs the others), the fingerprint contract and its images, the shared checks (`telemetry.php`, `logger.php`, `uninstall.php`), `look-alikes.php`, `guard.test.js` (needs Node) |
| `tests/check.sh` | every check in one command (the ones CI runs) |
| `tests/guards.sh`, `package.sh`, `ships.txt` | what the repository may hold, and exactly what ships |
| `tests/tools/`, `tests/e2e/` | PHP_CodeSniffer and PHPStan, pinned with Composer; browser tests on a throwaway WordPress (Playwright) |

There is no build step.

## Getting in before the upload

WordPress has two ways in, since 7.1 and 7.2 with a second route behind each of them that prepares images in the browser, and since 7.2 a third.

- **plupload** (Media Library, media pop-up, Add New Media File). WordPress 7.2 binds its own `FilesAdded` handler at priority 100, which takes images away and uploads them through the REST API. The Guard binds at **1000**, removes the batch, returns `false` so nothing else sees it, and calls `addFile()` for each file that should go ahead. That fires `FilesAdded` again, the Guard lets files it has dealt with straight through (a `WeakSet`), and they take whichever route that version of WordPress uses. Binding happens where WordPress's own script does it: `wp.Uploader.prototype.init` (when the script loads, and again when every script has run, because some plugins put their own `init` in its place), and `wpUploaderInit.init` on Add New Media File. What plupload notes beside a file, the folder it was dropped with, is put back on it, because folder plugins file images by it. Uploaders that don't send WordPress's action (`upload-attachment`) to WordPress's address (`async-upload.php`) are left alone: that is a plugin uploading something of its own. plupload queues a batch file by file and fires `FilesAdded` at the end; a file that is queued while an earlier upload is running could start in between, so the Guard marks each one as not ready on `FileFiltered` and clears the mark as plupload fires `FilesAdded`, before any handler, so that a plugin that stops or replaces those handlers can still upload. plupload takes a file that isn't ready for a finished one, and would call the queue complete while new files wait in it: the Guard holds that back until after `FilesAdded`, because a plugin that empties the queue at that moment would lose them. Other plugins' `FileFiltered` handlers hear of an image only when it is added back, or one that lists uploads would list it twice.
- **The block editor's `mediaUpload` setting.** The editor writes its settings again whenever they change, so the Guard looks after each change and wraps the function if it isn't wrapped. The wrapper keeps the original's properties, because nested editors look for `__isMediaUploadInterceptor`. Where the browser makes the sizes (7.1 and later, Chromium) each file is reported by itself, so existing images are too; everywhere else every call carries the whole list so far, so existing images are added to each. The property alone doesn't tell the two apart: Firefox and Safari, on https, get a function that has it and reports whole lists, so the Guard asks `wp.uploadMedia` whether the browser makes the sizes. The block hears about existing images before anything is uploaded. While files are checked and asked about, saving and autosaving are held back (`lockPostSaving`), as newer versions of WordPress do during an upload: otherwise a page could go out with an empty image. Calls marked `isTransportOnly` come from behind the setting and pass through.
- **What is dropped on WordPress 7.2's media field** (`MediaEdit` in `@wordpress/media-utils`, used for the featured image). The field uploads it with a function inside its own package that no setting leads to. So the Guard catches the `drop` itself, before the field does, checks its files, and makes the drop again with the ones that go on. With "Don't upload it" there is no second drop: a refused upload would make the field empty itself. For "Use the existing image" the file is dropped too, and a `wp.apiFetch` middleware answers its request with the existing image. It does so only until `dispatchEvent` returns, by when the field has sent everything, so no other request to the site can be taken for one of these. The field is known by its class, `media-edit__picker-button`; should a later WordPress change it, the image goes in unchecked and the journeys say so. The field's button opens the media window, which is plupload. A click into the text can take the field off the screen while its files are checked, and WordPress's own upload would have gone on all the same. So where nothing takes the second drop, the image is uploaded with `wp.mediaUtils.uploadMedia()` (or the existing one is used) and set as the featured image, if it is still the same post (`setFeaturedImage()`); for any other field a notice says that it was not uploaded. Saving is held back until then, as for blocks. A browser that can't make a drop with files in it keeps the first one, unchecked.

**Using the existing image** copies what a finished upload does: in the pop-up it goes through `wp.Uploader.queue`, which selects it, and through the uploader's own `added` and `success`, by which a plugin's upload field made with `wp.Uploader` takes it; on Add New Media File it gets the same row; a block is handed the attachment in the shape an upload returns. On the Media Library screen its details open. If it can't be loaded in 15 seconds (it was deleted while the question was open, say), the file is uploaded after all.

**When it can't check** (an error, no answer in 15 seconds, a file the browser can't read) the upload goes ahead. The 15 seconds cover the whole check: reading and opening the file, making the small copy and asking the site. The only wait without a limit is for the person's answer. Once a check has run out of time, the rest of that batch goes ahead unchecked, or the waits would add up. `crypto.subtle` only exists on https, so on http an exact copy is found as a look-alike. Files over 256 MB aren't hashed, over 100 MB not decoded.

**Several files** are checked one after another, one upload at a time, so there is only ever one question. Uploads that arrive while others are still being dealt with form one batch with them, until the last file of all has been handed back: the block editor uploads each image of a gallery by itself, and to the person that is one upload. A batch shares an answer given for the rest ("Do this for every duplicate"), the files on their way, a check that ran out of time, and what is said in the corner. The question opens with the focus on its title, so that keys pressed while typing answer nothing; Escape means "don't upload it", for that file only. Each is decided and handed back by itself, so an error with one, in WordPress or in another plugin's handler, leaves the others alone. The same file twice in one batch is caught in the browser, because the first isn't in the library yet.

## The check

`POST /check` needs `upload_files` and WordPress's REST nonce. It takes `size`, `sha256`, the `post` being edited and an optional `image`. The image must be a real upload, a PNG or JPEG, at most 1,024 pixels a side and 2 MB; it is given a proper file name in the temporary folder, fingerprinted, and deleted, also when the comparison fails. Exact copies answer with the oldest one; look-alikes, asked about only when there is no exact copy, with the five closest. Settings and `honeill_mdg_matches` are applied to both.

Where Polylang or WPML gives images a language, only those in the language of the post are offered: a `[gallery]` on a page leaves out an image in another language (seen with Polylang). The language is asked for in the shared file (`language()`), and the post is the one the media pop-up works for. With no post (the Media Library, the site editor) there is nothing to go by, and every image is offered. WPML's part goes by its documented filter and hasn't been tried on a real site.

A file can change after its fingerprint was made: image optimisers rewrite uploads in the background, and WordPress's own image editor writes a new file for the same image. So every look-alike's file is looked at again, and one that has changed gets a new fingerprint before it is offered. The look-alikes are found before the exact copy is looked for, because that search (in the shared file) empties the rows of changed files, and the picture would be missed.

`POST /chosen` adds one to the counts of answers and of matches. `POST /catch-up` (administrators) does one step of the library.

Measured on MariaDB: with 25,000 images an exact lookup takes 3 ms and a look-alike 0.1 s; with 100,000, 3 ms and 0.4 s.

## Getting to know the library

`catch_up()` in the shared file works through images with no row, or no visual fingerprint. `honeill_mdg_catch_up_step()` runs it for a few seconds behind a lock (an option, taken over after two minutes): from WP-Cron, from `assets/admin.js` while the plugin's screen or the Plugins screen is open, and from WP-CLI. It starts on activation, on the first admin page of each site in a network, and when the table has gone (looked at on activation and once a day, because the option that says it is there can outlive it). A daily step picks up images added without WordPress's upload steps. An image whose file can't be read on this server (kept only on another service, or missing) can't be recognised: the Settings tab and Site Health say how many there are, and activation looks at them again. Until `honeill_mdg_caught_up` is set, "no match" means "not known yet" (`sure` is false in the answer), unless the library has no images at all.

## The shared table

Media Duplicate Manager's `docs/architecture.md`, "Fingerprints", is the reference for the rows, their states and the rules. In short: each plugin has its own copy of `includes/fingerprints.php`; the contract is the table; a column never changes meaning; `SCHEMA` only goes up; rows are a cache. `tests/fingerprints-contract.php` and its images are the same in both plugins and must pass in both. On uninstall the table goes only if the other plugin's folder isn't there.

## What is stored

| Where | Name | Notes |
|---|---|---|
| Table | `{prefix}honeill_media_fingerprints` | One row per image, shared; its layout version is in option `honeill_media_fingerprints_db` |
| Table | `{prefix}honeill_mdg_log` | Diagnostics, 30 days and 1,000 rows |
| Option | `honeill_mdg_settings` | Strictness, and the folders, types and IDs left out |
| Option | `honeill_mdg_totals` | How often each answer was chosen, how many matches were exact and how many look-alikes, look-alikes uploaded anyway, and the bytes not uploaded. Shown in part on the Settings tab, and sent as feature counts where a site agreed to them |
| Option | `honeill_mdg_caught_up`, `_lock` | When the library was first finished (0 while it isn't); the step now running |
| Option | `honeill_mdg_upgraded`, `_log_level`, `_log_db`, `_telemetry`, `_telemetry_counts`, `_telemetry_counts_list`, `_telemetry_counts_asked`, `_telemetry_forget`, `_install_id` | The upgrade marker, and the shared logger and telemetry |
| Transient | `honeill_mdg_notice_{user}` | A one-shot notice |
| Transient | `honeill_mdg_log_refused` | Set for an hour when the database refuses the log's table, so it isn't asked for on every request |
| Cron | `honeill_mdg_daily`, `_catch_up`, `_telemetry_send`, `_telemetry_forget` | |

Nothing is stored about an image that wasn't uploaded, or about who chose what.

## Names and upgrades

Every name has had the `honeill_mdg_` prefix from the start, apart from the shared table and its option. There is nothing to move, so `includes/upgrade.php` has no move code and there is no `tests/upgrade.php`; if a name is ever renamed, both come from another HONeill plugin.

## Help

Media → HONeill Media Duplicate Guard → Help, with the standard's six sections. The renderer above `honeill_mdg_help_sections()` is shared.

## Testing

- `tests/check.sh`: everything below in one command, stopping at the first failure; `--quick` leaves the browser tests out, and a check's name runs it alone. CI runs the same checks, one a job.
- `php tests/run.php`: settings, the catch-up and its lock, a table or files that have gone, matches and what is left out, counts, the Public API, uninstall, the fingerprint contract, telemetry consent, the look-alike check, its small copy, and images whose files changed after they were fingerprinted. SQLite stands in for the database. When Node is installed it also runs `tests/guard.test.js`: what the upload script does with files when a check, a question, an uploader or a block fails, what uploads that arrive together share, and what a block, WordPress's media field or a plugin's upload field is told.
- Coding standards and static analysis, with the tools pinned in `tests/tools` (`composer.lock`): PHPCompatibilityWP from the plugin's `Requires PHP` up, WordPress's checks as `.phpcs.xml.dist` selects them, and PHPStan as `phpstan.neon.dist` sets it (level 5, read as the oldest PHP in `tests/e2e/plugin.json`, with the WordPress and WP-CLI stubs; `phpstan-baseline.neon` holds the findings known and not fixed yet).
- `tests/guards.sh`: no file is named like a confidential document, an environment file, a database export or a private key, none names a staging host, and the package is exactly the files in `tests/ships.txt`. `tests/package.sh` builds the package from this folder the way `git archive` does, through the `export-ignore` rules in `.gitattributes`.
- `tests/e2e`: Playwright in Chromium against a throwaway WordPress. `boot.sh` builds the site with the plugin installed from its package, and a must-use plugin (`test-site.php`) answers every request to another host itself and sends no email. `plugin.json` lists the plugin's screens, admin-post actions and REST routes with who may use them. The specs check that the plugin activates with nothing in the debug log; the journeys of this plugin (below); that every screen opens with no error and no axe violation of WCAG 2.0, 2.1 or 2.2 at levels A and AA, each with one `h1`, and every control reachable with Tab and showing its focus; that visitors, subscribers and editors are turned away from what they may not use, and an administrator without a valid nonce from every action and route; that the code registers no action or route `plugin.json` doesn't list; and that uninstalling removes everything the plugin stored, with no PHP error in the whole run and no request sent to another site.
- The journeys (`tests/e2e/specs/02-journeys.spec.js`) start with a library that has no images, and then upload real files: on the Media Library and Add New Media File, a new image, each answer to the question, several files at once, and a check the site answers with an error; an image block, a gallery block, one answer for a whole gallery, the media pop-up and an image dropped on the featured image button in the block editor, also when that button is gone before the check is done; an upload field that a plugin made with `wp.Uploader`; checks that are never answered, answered too late or stuck in the browser; files added while others are being sent; the question at 320 pixels wide, from the keyboard and under axe; images from before the plugin was there; an image whose file was optimised or has gone; the settings and the log. Each file has to arrive exactly once. The test site answers at `localhost`, where WordPress 7.2 makes the sizes in the browser, and at `127.0.0.1`, where the server makes them, and the uploads run at both.
- CI (`.github/workflows/ci.yml`), on every pull request and push to `main`, once a week, and before a release: PHP syntax and the tests on PHP 7.4 and 8.4, coding standards, static analysis, the guards, WordPress Plugin Check on the packaged build, and the browser tests on the latest WordPress. The weekly run also tries WordPress nightly.
- Before raising "Tested up to", and before each release: `tests/check.sh`, and the journeys on the oldest WordPress supported and on the last before 7.2 (`cd tests/e2e && WP_VERSION=6.5 pnpm exec playwright test 02-journeys`, then `7.1`). By hand, as only Chromium is automated: an upload with each answer in Firefox and in Safari, and on a site without https. 1.0.0 was tried by hand on 6.5, 7.0, 7.1 and 7.2, with and without 7.2's in-browser route.
- A new screen, admin-post or AJAX action or REST route is added to `tests/e2e/plugin.json` in the same change, and a new shipped file to `tests/ships.txt`.
