# Honeill Media Duplicate Guard

Stops duplicate images getting into a WordPress media library: every image is checked before it is uploaded, and if the library already has it, or one that looks the same, the person uploading can use that one instead.

[![WordPress.org](https://img.shields.io/wordpress/plugin/v/honeill-media-duplicate-guard?label=WordPress.org)](https://wordpress.org/plugins/honeill-media-duplicate-guard/)
![Requires WordPress 6.5+](https://img.shields.io/badge/WordPress-6.5%2B-21759b)
![Requires PHP 7.4+](https://img.shields.io/badge/PHP-7.4%2B-777bb4)
![License GPLv2+](https://img.shields.io/badge/license-GPLv2%2B-blue)

**Install it from WordPress.org:** <https://wordpress.org/plugins/honeill-media-duplicate-guard/>

This file is for developers. Site owners: the description and FAQs are in [`readme.txt`](readme.txt), and the plugin has a **Help** tab under **Media → Honeill Media Duplicate Guard**. How the plugin is put together is in [`docs/architecture.md`](docs/architecture.md).

## What it does

- **Checks before uploading**, in the browser, on the Media Library, Add New Media File, the media pop-up and the block editor. A check that fails or takes too long lets the upload through.
- **Exact copies** are found by size and SHA-256, including the full-size original WordPress keeps beside a scaled-down image. **Look-alikes** (resized, re-saved, converted) are found with a perceptual visual hash.
- **Asks**: use the existing image, upload it anyway, or don't upload it, with one answer for a whole batch if wanted.
- **Works alone, or with [Honeill Media Duplicate Manager](https://github.com/haydenoneill/honeill-media-duplicate-manager)**, which cleans up copies already there. They share one table of fingerprints.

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

Every Honeill plugin follows the same standard. The prefix is `honeill_mdg_` (`Honeill_MDG_` / `HONEILL_MDG_` for classes and constants, `honeill-mdg-` for CSS, HTML ids and handles, `honeillMdg` in JavaScript). The table `{prefix}honeill_media_fingerprints` and its option have the shared `honeill_media_` name because Media Duplicate Manager uses them too. A short main file, one area per file in `includes/`, CSS and JS in `assets/`: the file-by-file map is in [`docs/architecture.md`](docs/architecture.md).

## Diagnostics

The Diagnostics tab keeps the plugin's own log in `{prefix}honeill_mdg_log`: errors and warnings by default, for 30 days (at most 1,000 entries). Site Health says when uploads can't be checked against the whole library, and why.

## Privacy

Nothing leaves the site apart from the opt-in usage statistics below. The small copy of an image made for the check is deleted straight after, and nothing is kept about an image that wasn't uploaded, or about who chose what.

## Usage statistics (opt-in)

Off by default, and nothing is sent until an administrator says yes. Then, once a week, the plugin sends its author basic site information: the plugin version, a random ID for the site, the site address, WordPress/PHP/database versions, language, whether it's a multisite, user/post/page/media counts, the web server's name (without its version), the theme name and the PHP memory limit. The site address can identify a person or business, so it's treated as personal data. Counts of what the plugin itself has done are a separate question with their own yes, and never include content. When a version adds to those counts, a site that already agreed is asked again, with the addition named, and sends it only after a yes. Opting out or deleting the plugin asks for the site's data to be erased, retrying for up to a day; anything left is deleted after 12 months without a report. Full details: the External services section of `readme.txt`, the [privacy policy](https://plugin-telemetry.haydenoneill.co.uk/privacy?utm_source=honeill-media-duplicate-guard&utm_medium=github&utm_campaign=usage-statistics) and [terms](https://plugin-telemetry.haydenoneill.co.uk/terms?utm_source=honeill-media-duplicate-guard&utm_medium=github&utm_campaign=usage-statistics). The code is in `includes/telemetry.php`.

## Development

Checks that don't need WordPress run with `php tests/run.php` (CI runs them too). Releasing: bump `Version:` and `HONEILL_MDG_VERSION`, `Stable tag:` and the changelog in `readme.txt`, merge to `main`, then run `wp-release`. There is no build step.

## Security

Please report a vulnerability privately: see [SECURITY.md](SECURITY.md).

## Licence

GPLv2 or later. See [LICENSE](LICENSE).
