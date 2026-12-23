<?php
/**
 * The settings: how alike two pictures must be, and what is never offered as a match. The same choices, limits
 * and clean-up rules as Honeill Media Duplicate Manager's.
 */

if (!defined('ABSPATH')) {
    exit;
}

const HONEILL_MDG_STRICTNESS = 6;

/** @return array{strictness:int,folders:string[],types:string[],ids:int[]} */
function honeill_mdg_settings() {
    $saved = get_option('honeill_mdg_settings', array());
    $saved = is_array($saved) ? $saved : array();

    return array(
        'strictness' => max(1, min(Honeill_MDG_Fingerprints::MAX_DISTANCE, (int) ($saved['strictness'] ?? HONEILL_MDG_STRICTNESS))),
        'folders' => array_map('strval', (array) ($saved['folders'] ?? array())),
        'types' => array_map('strval', (array) ($saved['types'] ?? array())),
        'ids' => array_map('intval', (array) ($saved['ids'] ?? array())),
    );
}

/** @return string[] Folders inside uploads, without slashes at either end. Anything but plain names is dropped. */
function honeill_mdg_clean_folders($text) {
    $folders = array();
    foreach ((array) preg_split('/[\r\n,]+/', (string) $text) as $line) {
        $folder = trim(str_replace('\\', '/', (string) $line), "/ \t");
        if ($folder !== '' && preg_match('#^[A-Za-z0-9._ /-]+$#', $folder) && !preg_match('#(^|/)\.\.?(/|$)#', $folder)) {
            $folders[$folder] = true;
        }
    }

    return array_slice(array_map('strval', array_keys($folders)), 0, 50);
}

/** @return string[] File extensions, lower case, without the dot. */
function honeill_mdg_clean_types($text) {
    preg_match_all('/[a-z0-9]{1,8}/', strtolower((string) $text), $found);

    return array_slice(array_values(array_unique($found[0])), 0, 30);
}

/** @return int[] */
function honeill_mdg_clean_ids($text) {
    preg_match_all('/\d{1,18}/', (string) $text, $found);

    return array_slice(array_values(array_unique(array_filter(array_map('intval', $found[0])))), 0, 500);
}

/** Whether Settings say this image is never offered as a match. */
function honeill_mdg_is_excluded($id) {
    $settings = honeill_mdg_settings();
    if (in_array((int) $id, $settings['ids'], true)) {
        return true;
    }
    if (!$settings['folders'] && !$settings['types']) {
        return false;
    }
    $file = (string) get_post_meta($id, '_wp_attached_file', true);
    foreach ($settings['folders'] as $folder) {
        if (strpos($file, $folder . '/') === 0) {
            return true;
        }
    }

    return in_array(strtolower((string) pathinfo($file, PATHINFO_EXTENSION)), $settings['types'], true);
}
