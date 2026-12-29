<?php
/**
 * Plugin Name: HONeill Media Duplicate Guard
 * Description: Stops duplicate images getting into your media library. Checks every image before it is uploaded and, if you already have it (or one that looks the same), lets you use that one instead.
 * Version: 1.0.0
 * Author: Hayden O'Neill
 * License: GPLv2 or later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain: honeill-media-duplicate-guard
 * Requires at least: 6.5
 * Requires PHP: 7.4
 *
 * HONeill Media Duplicate Guard is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by the Free
 * Software Foundation, either version 2 of the License, or (at your option) any
 * later version. It is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR
 * A PARTICULAR PURPOSE. See the GNU General Public License for more details.
 */

if (!defined('ABSPATH')) {
    exit;
}

const HONEILL_MDG_VERSION = '1.0.0';
const HONEILL_MDG_FILE = __FILE__;

require_once __DIR__ . '/includes/upgrade.php';
honeill_mdg_upgrade();

require_once __DIR__ . '/includes/logger.php';
Honeill_MDG_Logger::boot();
require_once __DIR__ . '/includes/telemetry.php';
Honeill_MDG_Telemetry::boot(__FILE__, HONEILL_MDG_VERSION, array('media_page_honeill-media-duplicate-guard'), static function () {
    return __('how often each answer was chosen when an image was already there, how many of those images were exact copies and how many looked the same, how many of the look-alikes were uploaded anyway, how much was kept out of the media library, how alike pictures must be to count as a match, how many images have a fingerprint and whether that has finished, and whether HONeill Media Duplicate Manager is active too (never which images, or who chose what)', 'honeill-media-duplicate-guard');
});
require_once __DIR__ . '/includes/fingerprints.php';
require_once __DIR__ . '/includes/settings.php';
require_once __DIR__ . '/includes/library.php';
require_once __DIR__ . '/includes/guard.php';
require_once __DIR__ . '/includes/health.php';
require_once __DIR__ . '/includes/help.php';
require_once __DIR__ . '/includes/admin.php';
if (defined('WP_CLI') && WP_CLI) {
    require_once __DIR__ . '/includes/cli.php';
}

register_activation_hook(__FILE__, 'honeill_mdg_activate');
register_deactivation_hook(__FILE__, 'honeill_mdg_deactivate');
