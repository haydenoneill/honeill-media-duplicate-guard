<?php
/**
 * One-time upgrades, run on the first request after the plugin's files change version.
 *
 * Every stored name has had the honeill_mdg_ prefix since the first release, so there are no earlier names to
 * move. If one is ever renamed, bring in the shared move from another Honeill plugin's includes/upgrade.php.
 */

if (!defined('ABSPATH')) {
    exit;
}

function honeill_mdg_upgrade() {
    if (get_option('honeill_mdg_upgraded') === HONEILL_MDG_VERSION) {
        return;
    }

    // Which list of feature counts the site agreed to (includes/telemetry.php): read on requests, so it has to
    // exist and load with the other options.
    add_option('honeill_mdg_telemetry_counts_list', 0, '', true);

    // The log level is read on every log call, so it has to exist and load with the other options.
    add_option('honeill_mdg_log_level', array('level' => 2), '', true);

    update_option('honeill_mdg_upgraded', HONEILL_MDG_VERSION, true);
}
