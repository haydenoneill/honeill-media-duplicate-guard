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
    /**
     * Fingerprint every image that has none yet.
     */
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
        $unreadable = honeill_mdg_unreadable();
        WP_CLI::success($unreadable ? sprintf('Every image has been looked at. The files of %d can\'t be read on this server.', $unreadable) : 'Every image has a fingerprint.');
    }

    /**
     * Show the plugin's diagnostics, or empty them.
     *
     * ## OPTIONS
     *
     * [<action>]
     * : "clear" empties the diagnostics.
     *
     * [--limit=<limit>]
     * : How many entries. Default 50.
     *
     * [--format=<format>]
     * : table, json or csv. Default table.
     *
     * @param array<int,string>    $args
     * @param array<string,string> $assoc
     */
    public function diagnostics($args, $assoc): void
    {
        Honeill_MDG_Logger::cli($args, $assoc);
    }
}

WP_CLI::add_command('honeill-mdg', 'Honeill_MDG_CLI');
