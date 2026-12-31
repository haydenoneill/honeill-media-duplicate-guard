# HONeill Media Duplicate Guard

Stops duplicate images getting into a WordPress media library: each image uploaded through WordPress's own screens is checked first, and if the library already has it, or one that looks the same, the person uploading can use that one instead.

[![WordPress.org](https://img.shields.io/wordpress/plugin/v/honeill-media-duplicate-guard?label=WordPress.org)](https://wordpress.org/plugins/honeill-media-duplicate-guard/)
![Requires WordPress 6.5+](https://img.shields.io/badge/WordPress-6.5%2B-21759b)
![Requires PHP 7.4+](https://img.shields.io/badge/PHP-7.4%2B-777bb4)
![License GPLv2+](https://img.shields.io/badge/license-GPLv2%2B-blue)

**Install it from WordPress.org:** <https://wordpress.org/plugins/honeill-media-duplicate-guard/>

This file is for developers. Site owners: the description and FAQs are in [`readme.txt`](readme.txt), and the plugin has a **Help** tab under **Media → HONeill Media Duplicate Guard**. How the plugin is put together is in [`docs/architecture.md`](docs/architecture.md).

## What it does

- **Checks before uploading**, in the browser, on the Media Library, Add New Media File, the media pop-up and the block editor. A check that fails or takes too long lets the upload through.
- **Exact copies** are found by size and SHA-256, including the full-size original WordPress keeps beside a scaled-down image. **Look-alikes** (resized, re-saved, converted) are found with a perceptual visual hash.
- **Asks**: use the existing image, upload it anyway, or don't upload it, with one answer for a whole batch if wanted.
- **Works alone, or with [HONeill Media Duplicate Manager](https://github.com/haydenoneill/honeill-media-duplicate-manager)**, which cleans up copies already there. They share one table of fingerprints.

Uploads with nobody to ask (REST clients, apps, imports, WP-CLI) go through, and are fingerprinted.

## Using it

```php
// Never offer images from the press folder.
add_filter( 'honeill_mdg_matches', function ( $ids ) {
    return array_filter( $ids, function ( $id ) {
        return ! has_term( 'press', 'media_folder', $id );
    } );
} );
```

The question shows the name and a thumbnail of the matching image, whoever uploaded it. On a site where people may only see their own media, use the same filter to keep other people's out.

Where Polylang or WPML translates the media library, only images in the language of the post being edited are offered.

## Public API

Never renamed or removed in a minor release.

| Name | Kind | What it does |
|---|---|---|
| `honeill_mdg_matches` | filter | The attachment IDs about to be offered, best match first. An empty array lets the upload through |
| `honeill_mdg_log_days`, `honeill_mdg_log_max_rows` | filters | How long log entries are kept (30 days), and how many (1,000) |
| `honeill_mdg_telemetry_metrics` | filter | The feature counts sent with usage statistics, when shared |
| `wp honeill-mdg fingerprint` | WP-CLI | Fingerprints every image that has none yet |
| `wp honeill-mdg diagnostics [clear]` | WP-CLI | Shows the log, or empties it |

The REST routes under `honeill-media-duplicate-guard/v1` serve the plugin's own scripts and are not part of the Public API.

## Naming and layout

Every HONeill plugin follows the same standard. The prefix is `honeill_mdg_` (`Honeill_MDG_` / `HONEILL_MDG_` for classes and constants, `honeill-mdg-` for CSS, HTML ids and handles, `honeillMdg` in JavaScript). The table `{prefix}honeill_media_fingerprints` and its option have the shared `honeill_media_` name because Media Duplicate Manager uses them too. A short main file, one area per file in `includes/`, CSS and JS in `assets/`: the file-by-file map is in [`docs/architecture.md`](docs/architecture.md).

## Diagnostics

The Diagnostics tab keeps the plugin's own log in `{prefix}honeill_mdg_log`: errors and warnings by default, for 30 days (at most 1,000 entries). Site Health says when uploads can't be checked against the whole library, and why.

## Privacy

Nothing leaves the site apart from the opt-in usage statistics below. The small copy of an image made for the check is deleted straight after, and nothing is kept about an image that wasn't uploaded, or about who chose what.

## Usage statistics (opt-in)

Off by default, and nothing is sent until an administrator says yes. Then, once a week, the plugin sends its author a short technical report: the plugin version, a random ID for the site, WordPress/PHP/database versions, language, whether it's a multisite or a test site, post and media counts, the web server's name (without its version) and the PHP memory limit. Neither the report nor the request's headers say which site it is. Counts of what the plugin itself has done are a separate question with their own yes, and never include content. When a version adds to those counts, a site that already agreed is asked again, with the addition named, and sends it only after a yes. Opting out asks for what was sent to be erased, retrying for up to a day; deleting the plugin asks once. Anything left is deleted after 12 months without a report. Full details: the External services section of `readme.txt`, the [privacy policy](https://plugin-telemetry.haydenoneill.co.uk/privacy?utm_source=honeill-media-duplicate-guard&utm_medium=github&utm_campaign=usage-statistics) and [terms](https://plugin-telemetry.haydenoneill.co.uk/terms?utm_source=honeill-media-duplicate-guard&utm_medium=github&utm_campaign=usage-statistics). The code is in `includes/telemetry.php`.

## Development

`tests/check.sh` runs every check CI runs except WordPress's Plugin Check, in one command, and stops at the first that fails:

- PHP syntax, and the logic and Public API checks that don't need WordPress (`php tests/run.php`, which also runs `tests/guard.test.js`, the upload script's, when Node is installed).
- PHPCompatibility from PHP 7.4 up, WordPress's security, database, translation and API checks (`.phpcs.xml.dist`) and PHPStan (`phpstan.neon.dist`), with the tools pinned in `tests/tools`.
- Guards on what this repository holds and what the plugin ships: the package has to be exactly the files in `tests/ships.txt`, and the version the same everywhere (`tests/guards.sh`).
- Browser tests of the plugin as it ships, on a real WordPress (`tests/e2e`): activation, real uploads on every upload screen, accessibility and keyboard use of every screen, also in a window 320 pixels wide, who may do what, and a clean uninstall.

`tests/check.sh --quick` leaves the browser tests out, and `tests/check.sh --help` lists the checks. It needs Git, PHP 7.4 or newer and Composer; the browser tests also need Node 22.12 or newer with pnpm, and a MySQL or MariaDB server that is running. They look for it at `127.0.0.1:3306` and sign in as `root` with no password unless `WP_DB_HOST`, `WP_DB_USER` and `WP_DB_PASSWORD` say otherwise, build a throwaway WordPress in `~/.cache/honeill-e2e`, and use a database of their own. The first run installs the pinned tools into `tests/tools/vendor` and `tests/e2e/node_modules`. None of this ships.

Releasing: bump `Version:` and `HONEILL_MDG_VERSION`, `Stable tag:` and the changelog in `readme.txt`, merge to `main`, then run `wp-release`. It pushes a signed tag, and the release workflow verifies it, runs the same checks as CI and deploys to WordPress.org. There is no build step.

## Security

Please report a vulnerability privately: see [SECURITY.md](SECURITY.md).

## Licence

GPLv2 or later. See [LICENSE](LICENSE).

You're free to change it and pass it on. If you publish a changed copy, please give it a name of its own, and take out the usage statistics (`includes/telemetry.php`) or point them at a service and a privacy policy of your own: as they are, they come to me.
