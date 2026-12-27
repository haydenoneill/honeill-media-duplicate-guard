<?php
/**
 * Knowing the library: fingerprints for the images already there (in steps, from WP-Cron and while the
 * plugin's screen or the Plugins screen is open) and for every upload from then on.
 */

if (!defined('ABSPATH')) {
    exit;
}

add_filter('wp_generate_attachment_metadata', array('Honeill_MDG_Fingerprints', 'on_upload'), 20, 2);
add_filter('update_attached_file', 'honeill_mdg_file_changed', 20, 2);
add_action('delete_attachment', array('Honeill_MDG_Fingerprints', 'forget'));
add_action('admin_init', 'honeill_mdg_setup');
add_action('honeill_mdg_catch_up', 'honeill_mdg_catch_up');
add_action('honeill_mdg_daily', 'honeill_mdg_daily');

/** On admin pages as well as on activation, so each site of a network, and a site made later, is set up too. */
function honeill_mdg_setup() {
    if (!wp_next_scheduled('honeill_mdg_daily')) {
        wp_schedule_event(time() + DAY_IN_SECONDS, 'daily', 'honeill_mdg_daily');
    }
    if (get_transient(Honeill_MDG_Fingerprints::OPTION . '_failed')) {
        return; // the table was refused less than an hour ago
    }
    // Also when the table has gone: Honeill Media Duplicate Manager may have been deleted with it.
    if (get_option('honeill_mdg_caught_up') === false || !Honeill_MDG_Fingerprints::ready()) {
        honeill_mdg_start_catch_up();
    }
}

function honeill_mdg_start_catch_up() {
    update_option('honeill_mdg_caught_up', 0, true);
    if (!wp_next_scheduled('honeill_mdg_catch_up')) {
        wp_schedule_single_event(time(), 'honeill_mdg_catch_up');
    }
}

/** Activation starts again: images may have been added while the plugin was off. What is done already costs nothing. */
function honeill_mdg_activate() {
    Honeill_MDG_Logger::maybe_install();
    honeill_mdg_check_table();
    Honeill_MDG_Fingerprints::install();
    honeill_mdg_look_again();
    honeill_mdg_start_catch_up();
    honeill_mdg_setup();
}

function honeill_mdg_deactivate() {
    wp_clear_scheduled_hook('honeill_mdg_daily');
    wp_clear_scheduled_hook('honeill_mdg_catch_up');
}

/** WordPress's image editor gives an image another file: what was made from the one before goes, and it is read again. */
function honeill_mdg_file_changed($file, $id) {
    global $wpdb;

    // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- the shared table. A new upload has no row yet
    if (Honeill_MDG_Fingerprints::ready() && $wpdb->update(Honeill_MDG_Fingerprints::table(), array('stat' => '', 'visual_hash' => '', 'visual_info' => '', 'visual_skipped' => ''), array('attachment_id' => (int) $id)) && !wp_next_scheduled('honeill_mdg_catch_up')) {
        wp_schedule_single_event(time() + MINUTE_IN_SECONDS, 'honeill_mdg_catch_up');
    }

    return $file;
}

/** A partial restore or a clean-up tool can take the table and leave the option that says it is there. */
function honeill_mdg_check_table() {
    global $wpdb;

    // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- whether the table is there now
    if (Honeill_MDG_Fingerprints::ready() && !$wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like(Honeill_MDG_Fingerprints::table())))) {
        delete_option(Honeill_MDG_Fingerprints::OPTION);
        honeill_mdg_start_catch_up();
    }
}

/** Images whose file couldn't be read before are read again: it can be back on this server. */
function honeill_mdg_look_again() {
    global $wpdb;

    if (Honeill_MDG_Fingerprints::ready()) {
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- the shared table; an empty `stat` asks for the row to be read again
        $wpdb->update(Honeill_MDG_Fingerprints::table(), array('stat' => '', 'visual_skipped' => ''), array('stat' => '0:0'));
    }
}

function honeill_mdg_daily() {
    Honeill_MDG_Logger::prune();
    honeill_mdg_check_table();
    honeill_mdg_catch_up(); // anything added without WordPress's own upload steps (an import, a sync)
}

/** The WP-Cron step: does ten seconds' work and books the next one while there is more. */
function honeill_mdg_catch_up() {
    $progress = honeill_mdg_catch_up_step(10.0);
    if ($progress['left'] > 0 && !wp_next_scheduled('honeill_mdg_catch_up')) {
        wp_schedule_single_event(time() + ($progress['worked'] ? 0 : 5 * MINUTE_IN_SECONDS), 'honeill_mdg_catch_up');
    }
}

/**
 * One time-boxed step. Two at once would only do the same work twice, so a lock keeps them apart.
 *
 * @return array{total:int,left:int,worked:bool,failed:bool} Images in the library, how many are still to do, whether this step did any, and whether it can't.
 */
function honeill_mdg_catch_up_step($seconds) {
    if (!Honeill_MDG_Fingerprints::install()) {
        Honeill_MDG_Logger::error('no_table', __('The table for image fingerprints could not be made, so duplicates can\'t be recognised. The database user may not be allowed to create tables: ask your host.', 'honeill-media-duplicate-guard'));
        return array('total' => 0, 'left' => 0, 'worked' => false, 'failed' => true);
    }
    $total = honeill_mdg_count_images();
    $lock = (int) get_option('honeill_mdg_lock', 0);
    if ($lock && $lock > time() - 2 * MINUTE_IN_SECONDS) {
        return array('total' => $total, 'left' => max(1, honeill_mdg_left()), 'worked' => false, 'failed' => false);
    }
    if ($lock) {
        delete_option('honeill_mdg_lock'); // a step that never finished
    }
    if (!add_option('honeill_mdg_lock', time(), '', false)) {
        return array('total' => $total, 'left' => max(1, honeill_mdg_left()), 'worked' => false, 'failed' => false);
    }
    $step = Honeill_MDG_Fingerprints::catch_up((float) $seconds);
    delete_option('honeill_mdg_lock');

    if ($step['left'] < 1 && !get_option('honeill_mdg_caught_up')) {
        update_option('honeill_mdg_caught_up', time(), true);
        $unreadable = honeill_mdg_unreadable();
        Honeill_MDG_Logger::info('caught_up', $unreadable ? __('Every image in the media library has been looked at, but the files of some can\'t be read on this server.', 'honeill-media-duplicate-guard') : __('Every image in the media library has a fingerprint.', 'honeill-media-duplicate-guard'), array('images' => $total, 'unreadable' => $unreadable));
    }

    return array('total' => $total, 'left' => $step['left'] > 0 ? max(1, honeill_mdg_left()) : 0, 'worked' => $step['done'] > 0, 'failed' => false);
}

function honeill_mdg_count_images() {
    global $wpdb;

    // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- live state, for a progress bar
    return (int) $wpdb->get_var("SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type = 'attachment' AND post_status = 'inherit' AND post_mime_type LIKE 'image/%'");
}

/** Images without a finished row, each counted once (the shared file's own count is of steps, two an image). */
function honeill_mdg_left() {
    global $wpdb;

    $table = Honeill_MDG_Fingerprints::table();
    // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter -- the shared table, named from the site prefix; no input
    return (int) $wpdb->get_var("SELECT COUNT(*) FROM {$wpdb->posts} p LEFT JOIN {$table} f ON f.attachment_id = p.ID WHERE p.post_type = 'attachment' AND p.post_status = 'inherit' AND p.post_mime_type LIKE 'image/%' AND (f.attachment_id IS NULL OR f.stat = '' OR (f.visual_hash = '' AND f.visual_skipped = ''))");
}

/**
 * Images whose file this server couldn't read when it was looked at: kept only on another service, or gone. Nothing is
 * known about what is in them, so nobody is asked about a copy of one.
 */
function honeill_mdg_unreadable() {
    global $wpdb;

    $table = Honeill_MDG_Fingerprints::table();
    // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter -- the shared table, named from the site prefix; no input
    return Honeill_MDG_Fingerprints::ready() ? (int) $wpdb->get_var("SELECT COUNT(*) FROM {$wpdb->posts} p INNER JOIN {$table} f ON f.attachment_id = p.ID WHERE p.post_type = 'attachment' AND p.post_status = 'inherit' AND p.post_mime_type LIKE 'image/%' AND f.stat = '0:0'") : 0;
}

/** Whether "no match" can be trusted yet, or some of the library has still to be looked at. */
function honeill_mdg_knows_library() {
    return Honeill_MDG_Fingerprints::ready() && (int) get_option('honeill_mdg_caught_up', 0) > 0;
}
