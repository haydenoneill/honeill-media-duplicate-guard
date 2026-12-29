<?php
/**
 * Runs when the plugin is deleted: removes its settings, counts, log and scheduled tasks, and the image
 * fingerprints unless HONeill Media Duplicate Manager is there and still uses them, on every site of a
 * multisite network. No image is touched.
 */

if (!defined('WP_UNINSTALL_PLUGIN')) {
    exit;
}

require_once __DIR__ . '/includes/uninstall.php'; // the log, the usage statistics and each site of a network

honeill_mdg_uninstall(array('honeill_mdg'), static function () {
    global $wpdb;

    foreach (array('upgraded', 'settings', 'totals', 'caught_up', 'lock') as $option) {
        delete_option('honeill_mdg_' . $option);
    }
    foreach (array('daily', 'catch_up') as $hook) {
        wp_unschedule_hook('honeill_mdg_' . $hook);
    }

    // phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter -- the plugin's own table and notices, removed on uninstall
    // Only a cache: a Media Duplicate Manager that was missed here (renamed folder) just builds it again.
    if (!is_dir(WP_PLUGIN_DIR . '/honeill-media-duplicate-manager')) {
        $wpdb->query('DROP TABLE IF EXISTS ' . $wpdb->prefix . 'honeill_media_fingerprints');
        delete_option('honeill_media_fingerprints_db');
    }
    $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s", $wpdb->esc_like('_transient_honeill_mdg_') . '%', $wpdb->esc_like('_transient_timeout_honeill_mdg_') . '%'));
    // phpcs:enable
});
