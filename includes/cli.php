<?php
/**
 * WP-CLI: wp honeill-mdg fingerprint | diagnostics [clear].
 */

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Media Duplicate Guard from the command line.
 */
final class Honeill_MDG_CLI
{
    /** Fingerprint every image that has none yet. */
    public function fingerprint(): void
    {
        do {
            $progress = honeill_mdg_catch_up_step(10.0);
            if ($progress['failed']) {
                WP_CLI::error('The fingerprint table could not be made. See: wp honeill-mdg diagnostics');
            }
            WP_CLI::log(sprintf('%d of %d images', $progress['total'] - $progress['left'], $progress['total']));
            if ($progress['left'] > 0 && !$progress['worked']) {
                sleep(5); // another step is running
            }
        } while ($progress['left'] > 0);
        WP_CLI::success('Every image has a fingerprint.');
    }

    /**
     * Show the plugin's diagnostics, or empty them.
     *
     * ## OPTIONS
     *
     * [<action>]
     * : "clear" empties the diagnostics.
     *
     * @param array<int,string> $args
     */
    public function diagnostics($args): void
    {
        if (($args[0] ?? '') === 'clear') {
            Honeill_MDG_Logger::clear();
            WP_CLI::success('Diagnostics cleared.');
            return;
        }
        $log = Honeill_MDG_Logger::export(50);
        WP_CLI::log($log === '' ? 'Nothing has been logged.' : $log);
    }
}

WP_CLI::add_command('honeill-mdg', 'Honeill_MDG_CLI');
