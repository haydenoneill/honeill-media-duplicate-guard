<?php
/**
 * Runs when the plugin is deleted: removes its settings, counts, log and scheduled tasks, and the image
 * fingerprints unless Honeill Media Duplicate Manager is there and still uses them, on every site of a
 * multisite network. No image is touched.
 */

if (!defined('WP_UNINSTALL_PLUGIN')) {
    exit;
}

function honeill_mdg_uninstall_site() {
    global $wpdb;

    $install_id = (string) get_option('honeill_mdg_install_id', '');
    $pending = get_option('honeill_mdg_telemetry_forget', array());
    $erase = array();
    if ($install_id !== '' && get_option('honeill_mdg_telemetry') === 'yes') {
        $erase[] = $install_id;
    }
    // An erase request that hadn't been confirmed yet is sent once more.
    if (is_array($pending) && !empty($pending['id']) && $pending['id'] !== $install_id) {
        $erase[] = (string) $pending['id'];
    }
    foreach ($erase as $id) {
        wp_safe_remote_post('https://plugin-telemetry.haydenoneill.co.uk/api/v1/forget', array(
            'timeout' => 5,
            'headers' => array('Content-Type' => 'application/json'),
            'body' => wp_json_encode(array('install_id' => $id, 'plugin' => 'honeill-media-duplicate-guard')),
        ));
    }

    foreach (array('upgraded', 'settings', 'totals', 'caught_up', 'lock', 'log_db', 'log_level', 'telemetry', 'telemetry_counts', 'telemetry_counts_list', 'telemetry_counts_asked', 'telemetry_forget', 'install_id') as $option) {
        delete_option('honeill_mdg_' . $option);
    }
    foreach (array('daily', 'catch_up', 'telemetry_send', 'telemetry_forget') as $hook) {
        wp_unschedule_hook('honeill_mdg_' . $hook);
    }
    delete_metadata('user', 0, 'honeill_mdg_telemetry_later', '', true);

    // phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter -- the plugin's own tables and notices, removed on uninstall
    $wpdb->query('DROP TABLE IF EXISTS ' . $wpdb->prefix . 'honeill_mdg_log');
    // Only a cache: a Media Duplicate Manager that was missed here (renamed folder) just builds it again.
    if (!is_dir(WP_PLUGIN_DIR . '/honeill-media-duplicate-manager')) {
        $wpdb->query('DROP TABLE IF EXISTS ' . $wpdb->prefix . 'honeill_media_fingerprints');
        delete_option('honeill_media_fingerprints_db');
    }
    $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s", $wpdb->esc_like('_transient_honeill_mdg_') . '%', $wpdb->esc_like('_transient_timeout_honeill_mdg_') . '%'));
    // phpcs:enable

    // The shared "don't ask" choice belongs to every Honeill plugin: only the last one removes it.
    if (count((array) glob(WP_PLUGIN_DIR . '/honeill-*', GLOB_ONLYDIR)) <= 1) {
        delete_option('honeill_plugins_telemetry_declined');
        delete_metadata('user', 0, 'honeill_plugins_telemetry_later', '', true);
    }
}

if (is_multisite()) {
    foreach (get_sites(array('fields' => 'ids', 'number' => 0)) as $honeill_mdg_site_id) {
        switch_to_blog((int) $honeill_mdg_site_id);
        honeill_mdg_uninstall_site();
        restore_current_blog();
    }
} else {
    honeill_mdg_uninstall_site();
}
