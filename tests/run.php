<?php
/**
 * Logic and Public API checks that don't need WordPress. Run: php tests/run.php
 */

require __DIR__ . '/harness.php';

$root_dir = dirname(__DIR__);
$fixtures = __DIR__ . '/fixtures/fingerprints';
$add = static function (string $name, string $folder = '2024/05', string $status = 'inherit') use ($wpdb, $uploads, $fixtures): int {
    if (!is_dir($uploads . '/' . $folder)) {
        mkdir($uploads . '/' . $folder, 0777, true);
    }
    $file = $folder . '/' . uniqid() . '-' . $name;
    copy($fixtures . '/' . $name, $uploads . '/' . $file);
    $wpdb->insert('wp_posts', array('post_type' => 'attachment', 'post_status' => $status, 'post_title' => $name, 'post_mime_type' => 'image/png'));
    $id = (int) $wpdb->insert_id;
    update_post_meta($id, '_wp_attached_file', $file);
    return $id;
};

// --- Settings
check('folders: slashes trimmed, anything that climbs out dropped', honeill_mdg_clean_folders("/2019/03/\n../secret\na/../b\npress kit, logos"), array('2019/03', 'press kit', 'logos'));
check('types: dots and case don\'t matter', honeill_mdg_clean_types('.GIF, svg gif'), array('gif', 'svg'));
check('ids: only numbers, once each', honeill_mdg_clean_ids('12, x, 7 12 0'), array(12, 7));
check('settings: defaults', honeill_mdg_settings(), array('strictness' => 6, 'folders' => array(), 'types' => array(), 'ids' => array()));
update_option('honeill_mdg_settings', array('strictness' => 99));
check('settings: strictness stays within the shared limit', honeill_mdg_settings()['strictness'], 20);
delete_option('honeill_mdg_settings');

// --- Getting to know the library
Honeill_MDG_Fingerprints::install();
check('a library with no images is known from the start', honeill_mdg_knows_library(), true);
$wpdb->query('DROP TABLE ' . Honeill_MDG_Fingerprints::table());
delete_option(Honeill_MDG_Fingerprints::OPTION);
$photo = $add('photo.png');
$logo = $add('logo.png');
$binned = $add('wide.png', '2024/05', 'trash');
check('before the table is made, the library isn\'t known', honeill_mdg_knows_library(), false);
honeill_mdg_setup();
check('set-up books the catch-up and the daily task', $GLOBALS['stub']['scheduled'], array('honeill_mdg_daily', 'honeill_mdg_catch_up'));
Honeill_MDG_Fingerprints::install();
check('both images are still to do; the binned one doesn\'t count', array(honeill_mdg_count_images(), honeill_mdg_left()), array(2, 2));
add_option('honeill_mdg_lock', time());
$step = honeill_mdg_catch_up_step(5);
check('a step leaves the work to the one already running', array($step['worked'], $step['left']), array(false, 2));
update_option('honeill_mdg_lock', time() - 600);
$step = honeill_mdg_catch_up_step(5);
check('a step takes over from one that never finished, and finishes', $step, array('total' => 2, 'left' => 0, 'worked' => true, 'failed' => false));
check('the lock is gone and the library is known', array(get_option('honeill_mdg_lock'), honeill_mdg_knows_library()), array(false, true));

// --- The table and the files can go afterwards
$wpdb->query('DROP TABLE ' . Honeill_MDG_Fingerprints::table());
$known = honeill_mdg_knows_library();
honeill_mdg_daily();
check('a table that went on its own is made again by the daily step, and filled', array($known, honeill_mdg_left(), honeill_mdg_knows_library()), array(true, 0, true));
$moved = get_attached_file($logo);
rename($moved, $moved . '.elsewhere');
$wpdb->query('DELETE FROM ' . Honeill_MDG_Fingerprints::table());
honeill_mdg_catch_up_step(5);
check('an image whose file isn\'t on this server is counted as one that can\'t be recognised', array(honeill_mdg_left(), honeill_mdg_unreadable(), honeill_mdg_telemetry_metrics(array())['images_fingerprinted']), array(0, 1, 1));
rename($moved . '.elsewhere', $moved);
honeill_mdg_activate();
honeill_mdg_catch_up_step(5);
check('and looked at again when the plugin is switched on', array(honeill_mdg_left(), honeill_mdg_unreadable()), array(0, 0));

// --- Matches
$sha = hash_file('sha256', $fixtures . '/photo.png');
$size = filesize($fixtures . '/photo.png');
check('an exact copy is found by size and hash', Honeill_MDG_Fingerprints::find_exact($size, $sha), array($photo));
$wide = $fixtures . '/wide.png';
check('a binned image is never found', Honeill_MDG_Fingerprints::find_exact(filesize($wide), hash_file('sha256', $wide)), array());
check('the same picture looks alike', array_key_first(Honeill_MDG_Fingerprints::find_similar($fixtures . '/photo.png', 6)), $photo);
check('offered: nothing left out', honeill_mdg_offerable(array($photo, $logo)), array($photo, $logo));
update_option('honeill_mdg_settings', array('ids' => array($photo)));
check('offered: not an image left out by ID', honeill_mdg_offerable(array($photo, $logo)), array($logo));
$press = $add('photo.png', 'press');
$pressed = $add('photo.png', 'pressroom');
update_option('honeill_mdg_settings', array('folders' => array('press')));
check('offered: not one in a folder left out, though a folder with a longer name is fine', honeill_mdg_offerable(array($press, $pressed)), array($pressed));
update_option('honeill_mdg_settings', array('types' => array('png')));
check('offered: not one of a type left out', honeill_mdg_offerable(array($photo, $press)), array());
delete_option('honeill_mdg_settings');

// --- A site in several languages: a gallery shows only the images in the language of its page
$wpdb->insert('wp_posts', array('post_type' => 'page', 'post_status' => 'draft', 'post_title' => 'Seite'));
$page = (int) $wpdb->insert_id;
$languages = array('page' => array($page => 'de'), 'attachment' => array($photo => 'en', $logo => 'de'));
$all = array($photo, $logo, $press);
check('languages: with no plugin for them everything is offered', honeill_mdg_offerable($all, $page), $all);
add_filter('wpml_element_language_code', static function ($none, $about) use (&$languages) { return $languages[$about['element_type']][$about['element_id']] ?? null; });
check('languages: WPML: an image in the language of the page, or with none', honeill_mdg_offerable($all, $page), array($logo, $press));
check('languages: WPML: everything where no post is being edited', honeill_mdg_offerable($all), $all);
$translated = false;
if (true) { // so that these two are there only from here on
    function pll_is_translated_post_type($type) { return $GLOBALS['translated']; }
    function pll_get_post_language($id) { return $GLOBALS['languages']['page'][$id] ?? $GLOBALS['languages']['attachment'][$id] ?? false; }
}
check('languages: Polylang: everything while it leaves media alone', honeill_mdg_offerable($all, $page), $all);
$translated = true;
check('languages: Polylang: only an image in the language of the page once it translates them', honeill_mdg_offerable($all, $page), array($logo));
check('languages: Polylang: everything where no post is being edited', honeill_mdg_offerable($all), $all);
$translated = false;

check('only a real upload is ever opened', honeill_mdg_look_alikes(array('tmp_name' => $fixtures . '/photo.png', 'error' => 0)), array());

// --- Counts
function wp_max_upload_size() { return 1000; }
honeill_mdg_chosen(new WP_REST_Request(array('choice' => 'use', 'kind' => 'exact', 'size' => 400)));
honeill_mdg_chosen(new WP_REST_Request(array('choice' => 'skip', 'kind' => 'similar', 'size' => 999999)));
honeill_mdg_chosen(new WP_REST_Request(array('choice' => 'upload', 'kind' => 'similar', 'size' => 50)));
check('counts: what was kept out, and never more than an upload can be', honeill_mdg_totals(), array('use' => 1, 'upload' => 1, 'skip' => 1, 'bytes' => 1400, 'exact' => 1, 'similar' => 2, 'similar_upload' => 1));
update_option('honeill_mdg_totals', array('use' => 3, 'bytes' => 10));
check('counts: ones saved before a kind was noted are kept', array(honeill_mdg_totals()['use'], honeill_mdg_totals()['similar']), array(3, 0));
$metrics = honeill_mdg_telemetry_metrics(array());
check('feature counts: the names the telemetry site knows', array_keys($metrics), array('matches_exact', 'matches_similar', 'chose_existing', 'chose_upload', 'chose_skip', 'similar_uploaded', 'bytes_kept_out', 'strictness', 'images_fingerprinted', 'library_done', 'with_manager'));
check('feature counts: only numbers, a yes or no, and the strictness from its fixed list', array($metrics['chose_existing'], $metrics['strictness'], $metrics['images_fingerprinted'] > 0, $metrics['library_done'], $metrics['with_manager']), array(3, '6', true, true, false));
$named = array('matches_exact' => 'exact copies', 'matches_similar' => 'looked the same', 'chose_existing' => 'each answer', 'chose_upload' => 'each answer', 'chose_skip' => 'each answer', 'similar_uploaded' => 'the look-alikes were uploaded anyway', 'bytes_kept_out' => 'how much was kept out', 'strictness' => 'how alike pictures must be', 'images_fingerprinted' => 'how many images have a fingerprint', 'library_done' => 'whether that has finished', 'with_manager' => 'whether HONeill Media Duplicate Manager is active');
foreach (array('honeill-media-duplicate-guard.php' => 'the question', 'readme.txt' => 'the readme') as $file => $where) {
    $text = (string) file_get_contents($root_dir . '/' . $file);
    $missing = array_filter(array_keys($metrics), static function ($count) use ($named, $text) { return strpos($text, $named[$count] ?? "\0") === false; });
    check("feature counts: each one sent is named in {$where}", array_values($missing), array());
}

// --- Public API: README's list. Never renamed or removed in a minor release.
add_filter('honeill_mdg_matches', static function ($ids) use ($photo) { return array_diff($ids, array($photo)); });
check('API: honeill_mdg_matches can remove a match', honeill_mdg_offerable(array($photo, $logo)), array($logo));

// --- What is stored is removed
$code = '';
foreach (array_merge(glob($root_dir . '/*.php'), glob($root_dir . '/includes/*.php')) as $file) {
    $code .= basename($file) === 'uninstall.php' ? '' : file_get_contents($file);
}
preg_match_all("/(?:add|update)_option\('honeill_mdg_([a-z_]+)'/", $code, $options);
$uninstall = file_get_contents($root_dir . '/uninstall.php') . file_get_contents($root_dir . '/includes/uninstall.php');
$forgotten = array_filter(array_unique($options[1]), static function ($name) use ($uninstall) { return strpos($uninstall, "'" . $name . "'") === false; });
check('uninstall removes every option', array_values($forgotten), array());
check('versions agree', array(preg_match('/^ \* Version: (.+)$/m', (string) file_get_contents($root_dir . '/honeill-media-duplicate-guard.php'), $header), preg_match('/^Stable tag: (.+)$/m', (string) file_get_contents($root_dir . '/readme.txt'), $stable), $header[1] ?? '', preg_match("/HONEILL_MDG_VERSION = '" . preg_quote($stable[1] ?? 'x', '/') . "'/", $code)), array(1, 1, $stable[1] ?? 'x', 1));

foreach (array('fingerprints-contract.php', 'telemetry.php', 'logger.php', 'uninstall.php') as $other) {
    passthru(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(__DIR__ . '/' . $other), $code_out);
    $failures += $code_out ? 1 : 0;
}
passthru(escapeshellarg(PHP_BINARY) . ' -d disable_functions=is_uploaded_file ' . escapeshellarg(__DIR__ . '/look-alikes.php'), $code_out);
$failures += $code_out ? 1 : 0;

// The check in the browser is JavaScript, so its checks need Node (CI has it); 127 is the shell saying Node isn't installed
passthru('node ' . escapeshellarg(__DIR__ . '/guard.test.js'), $code_out);
if ($code_out === 127) {
    echo "skip the upload script's checks: Node isn't installed\n";
} else {
    $failures += $code_out ? 1 : 0;
}

echo $failures ? "\n{$failures} check(s) failed.\n" : "\nAll checks passed.\n";
exit($failures ? 1 : 0);
