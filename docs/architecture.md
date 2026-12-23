# Honeill Media Duplicate Guard: architecture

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
| `includes/logger.php`, `telemetry.php` | shared files |
| `assets/guard.js`, `guard.css` | the check and the question |
| `assets/admin.js`, `admin.css` | the plugin's own screen |
| `tests/` | `run.php` (runs the others), the fingerprint contract and its images, telemetry checks |

There is no build step.

## Getting in before the upload

WordPress has two ways in, and since 7.1 and 7.2 a second route behind each of them that prepares images in the browser.

- **plupload** (Media Library, media pop-up, Add New Media File). WordPress 7.2 binds its own `FilesAdded` handler at priority 100, which takes images away and uploads them through the REST API. The Guard binds at **1000**, removes the batch, returns `false` so nothing else sees it, and calls `addFile()` for each file that should go ahead. That fires `FilesAdded` again, the Guard lets files it has dealt with straight through (a `WeakSet`), and they take whichever route that version of WordPress uses. Binding happens where WordPress's own script does it: `wp.Uploader.prototype.init`, and `wpUploaderInit.init` on Add New Media File. Uploaders whose action isn't `upload-attachment` are left alone.
- **The block editor's `mediaUpload` setting.** The editor writes its settings again whenever they change, so the Guard looks after each change and wraps the function if it isn't wrapped. The wrapper keeps the original's properties, because nested editors look for `__isMediaUploadInterceptor`. With that property (7.1 and later) each file is reported by itself, so existing images are too; without it every call carries the whole list so far, so existing images are added to each. Calls marked `isTransportOnly` come from behind the setting and pass through.

**Using the existing image** copies what a finished upload does: in the pop-up it goes through `wp.Uploader.queue`, which selects it; on Add New Media File it gets the same row; a block is handed the attachment in the shape an upload returns. On the Media Library screen its details open.

**When it can't check** (an error, no answer in 15 seconds, a file the browser can't read) the upload goes ahead. `crypto.subtle` only exists on https, so on http an exact copy is found as a look-alike. Files over 256 MB aren't hashed, over 100 MB not decoded.

**Several files** are checked one after another, one upload at a time, so there is only ever one question. The same file twice in one upload is caught in the browser, because the first isn't in the library yet.

## The check

`POST /check` needs `upload_files` and WordPress's REST nonce. It takes `size`, `sha256` and an optional `image`. The image must be a real upload, a PNG or JPEG, at most 1,024 pixels a side and 2 MB; it is given a proper file name in the temporary folder, fingerprinted, and deleted. Exact copies answer with the oldest one; look-alikes with the five closest. Settings and `honeill_mdg_matches` are applied to both.

`POST /chosen` adds one to the counts of answers and of matches. `POST /catch-up` (administrators) does one step of the library.

Measured on MariaDB: with 25,000 images an exact lookup takes 3 ms and a look-alike 0.1 s; with 100,000, 3 ms and 0.4 s.

## Getting to know the library

`catch_up()` in the shared file works through images with no row, or no visual fingerprint. `honeill_mdg_catch_up_step()` runs it for a few seconds behind a lock (an option, taken over after two minutes): from WP-Cron, from `assets/admin.js` while the plugin's screen or the Plugins screen is open, and from WP-CLI. It starts on activation, on the first admin page of each site in a network, and when the table has gone. A daily step picks up images added without WordPress's upload steps. Until `honeill_mdg_caught_up` is set, "no match" means "not known yet" (`sure` is false in the answer).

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
| Cron | `honeill_mdg_daily`, `_catch_up`, `_telemetry_send`, `_telemetry_forget` | |

Nothing is stored about an image that wasn't uploaded, or about who chose what.

## Names and upgrades

Every name has had the `honeill_mdg_` prefix from the start, apart from the shared table and its option. There is nothing to move, so `includes/upgrade.php` has no move code and there is no `tests/upgrade.php`; if a name is ever renamed, both come from another Honeill plugin.

## Help

Media → Honeill Media Duplicate Guard → Help, with the standard's six sections. The renderer above `honeill_mdg_help_sections()` is shared.

## Testing

- `php tests/run.php`: settings, the catch-up and its lock, matches and what is left out, counts, the Public API, uninstall, the fingerprint contract, telemetry consent. SQLite stands in for the database.
- In a real browser, before each release, on the oldest and newest WordPress supported and on the last before 7.1: each upload screen, each answer, several files, the same file twice, an image and gallery block, the pop-up from a block, a failing and a silent check, http, keyboard only, 320 pixels wide. 1.0.0 was run this way on 6.5, 7.0, 7.1 and 7.2, with and without 7.2's in-browser route.
