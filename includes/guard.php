<?php
/**
 * The check before an upload: the script on every screen that uploads to the media library, and the REST
 * routes it asks. Nothing is stored about the file being checked: its small copy is deleted straight after.
 */

if (!defined('ABSPATH')) {
    exit;
}

add_action('wp_enqueue_media', 'honeill_mdg_enqueue');
add_action('enqueue_block_editor_assets', 'honeill_mdg_enqueue');
add_action('admin_enqueue_scripts', 'honeill_mdg_enqueue_media_new');
add_action('rest_api_init', 'honeill_mdg_routes');

/** Add New Media File has its own uploader, without the media pop-up's scripts. */
function honeill_mdg_enqueue_media_new($hook) {
    if ($hook === 'media-new.php') {
        honeill_mdg_enqueue();
    }
}

function honeill_mdg_enqueue() {
    if (!current_user_can('upload_files')) {
        return;
    }
    wp_enqueue_style('honeill-mdg-guard', plugins_url('assets/guard.css', HONEILL_MDG_FILE), array(), HONEILL_MDG_VERSION);
    wp_enqueue_script('honeill-mdg-guard', plugins_url('assets/guard.js', HONEILL_MDG_FILE), array('wp-api-fetch', 'wp-i18n', 'wp-plupload'), HONEILL_MDG_VERSION, true);
    wp_set_script_translations('honeill-mdg-guard', 'honeill-media-duplicate-guard');
}

function honeill_mdg_routes() {
    $namespace = 'honeill-media-duplicate-guard/v1';
    $can_upload = static function () {
        return current_user_can('upload_files');
    };
    register_rest_route($namespace, '/check', array(
        'methods' => 'POST',
        'callback' => 'honeill_mdg_check',
        'permission_callback' => $can_upload,
        'args' => array(
            'size' => array('type' => 'integer', 'minimum' => 1, 'required' => true),
            'sha256' => array('type' => 'string', 'pattern' => '^([a-f0-9]{64})?$', 'default' => ''),
            'post' => array('type' => 'integer', 'minimum' => 0, 'default' => 0, 'description' => 'The post being edited, if there is one.'),
            'image' => array('type' => 'string', 'format' => 'binary', 'description' => 'A PNG or JPEG copy a few hundred pixels wide, sent as a file.'),
        ),
    ));
    register_rest_route($namespace, '/chosen', array(
        'methods' => 'POST',
        'callback' => 'honeill_mdg_chosen',
        'permission_callback' => $can_upload,
        'args' => array(
            'choice' => array('type' => 'string', 'enum' => array('use', 'upload', 'skip'), 'required' => true),
            'kind' => array('type' => 'string', 'enum' => array('exact', 'similar'), 'required' => true),
            'size' => array('type' => 'integer', 'minimum' => 0, 'default' => 0),
        ),
    ));
    register_rest_route($namespace, '/catch-up', array(
        'methods' => 'POST',
        'callback' => static function () {
            return honeill_mdg_catch_up_step(4.0);
        },
        'permission_callback' => static function () {
            return current_user_can('manage_options');
        },
    ));
}

/**
 * Is this image in the library already? An exact copy is looked for first, by size and SHA-256; if there is
 * none, one that looks the same, from the small copy the browser made ("image").
 */
function honeill_mdg_check(WP_REST_Request $request) {
    $answer = array('kind' => 'none', 'matches' => array(), 'sure' => honeill_mdg_knows_library());

    // Look-alikes first, though an exact copy counts for more: the search for one reads the files of that size again and
    // empties the row of an image that has changed since (image optimisers change every upload), fingerprint included.
    $files = $request->get_file_params();
    $found = isset($files['image']) ? honeill_mdg_look_alikes((array) $files['image']) : array();

    $ids = honeill_mdg_offerable(Honeill_MDG_Fingerprints::find_exact((int) $request['size'], (string) $request['sha256']), (int) $request['post']);
    if ($ids) {
        $answer['kind'] = 'exact';
        $answer['matches'][] = honeill_mdg_describe($ids[0]); // the oldest: the others are the same file
        return $answer;
    }

    foreach (array_slice(honeill_mdg_offerable(array_keys($found), (int) $request['post']), 0, 5) as $id) {
        $answer['kind'] = 'similar';
        $answer['matches'][] = honeill_mdg_describe($id);
    }

    return $answer;
}

/** @return int[] The IDs that may be offered: not left out in Settings or by the filter, and in the language of the post. */
function honeill_mdg_offerable(array $ids, $post = 0) {
    $language = $ids && $post ? Honeill_MDG_Fingerprints::language($post, (string) get_post_type($post)) : '';
    // WPML knows no language for an image where it doesn't translate media. One that Polylang knows none for is in no gallery.
    $fitting = function_exists('pll_get_post_language') ? array($language) : array($language, '');
    $ids = array_filter($ids, static function ($id) use ($language, $fitting) {
        return !honeill_mdg_is_excluded($id) && ($language === '' || in_array(Honeill_MDG_Fingerprints::language($id), $fitting, true));
    });

    /**
     * The images about to be offered instead of an upload, best match first.
     *
     * @param int[] $ids Attachment IDs. Remove one to never offer it; an empty list lets the upload through.
     */
    return array_values(array_map('absint', (array) apply_filters('honeill_mdg_matches', array_values($ids))));
}

/**
 * @param array<string,mixed> $upload One entry of $_FILES: a PNG or JPEG a few hundred pixels wide.
 * @return array<int,int> Attachment ID => how many of 64 bits differ, closest first.
 */
function honeill_mdg_look_alikes(array $upload) {
    $sent = isset($upload['tmp_name']) && is_string($upload['tmp_name']) ? $upload['tmp_name'] : '';
    if ($sent === '' || !empty($upload['error']) || !is_uploaded_file($sent) || filesize($sent) > 2 * MB_IN_BYTES) {
        return array();
    }
    $dims = @getimagesize($sent); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- anything that isn't an image is turned away here
    $types = array(IMAGETYPE_PNG => '.png', IMAGETYPE_JPEG => '.jpg');
    if (!is_array($dims) || !isset($types[$dims[2]]) || $dims[0] > 1024 || $dims[1] > 1024) {
        return array();
    }

    // The shared fingerprint code goes by the file's extension, which PHP's own temporary file doesn't have.
    require_once ABSPATH . 'wp-admin/includes/file.php';
    $temp = wp_tempnam('honeill-mdg');
    $file = $temp . $types[$dims[2]];
    try {
        return copy($sent, $file) ? honeill_mdg_find_similar($file) : array();
    } finally {
        wp_delete_file($file);
        wp_delete_file($temp);
    }
}

/**
 * Look-alikes by what their files are now. An image can change after its fingerprint was made (cropped in WordPress's
 * image editor, optimised, replaced, deleted from the server): one that did gets a new fingerprint before it is offered.
 *
 * @return array<int,int> Attachment ID => how many of 64 bits differ, closest first.
 */
function honeill_mdg_find_similar($file) {
    $strictness = honeill_mdg_settings()['strictness'];
    $found = Honeill_MDG_Fingerprints::find_similar($file, $strictness);
    $changed = 0;
    foreach (array_keys($found) as $id) {
        $row = Honeill_MDG_Fingerprints::size($id); // reads the file's size and time again
        if ($row && $row->visual_hash === '') {
            Honeill_MDG_Fingerprints::visual($id);
            $changed++;
        }
    }

    return $changed ? Honeill_MDG_Fingerprints::find_similar($file, $strictness) : $found;
}

/** @return array<string,mixed> What the question shows about an image in the library. */
function honeill_mdg_describe($id) {
    $meta = wp_get_attachment_metadata($id);
    $file = (string) wp_get_original_image_path($id);
    $file = $file !== '' ? $file : (string) get_attached_file($id);

    return array(
        'id' => (int) $id,
        'name' => wp_basename($file),
        'thumbnail' => (string) wp_get_attachment_image_url($id, 'medium'),
        'width' => (int) ($meta['width'] ?? 0),
        'height' => (int) ($meta['height'] ?? 0),
        'date' => (string) get_the_date('', $id),
    );
}

/** Counts what was chosen, for the plugin's own screen and the feature counts. Numbers only: not which file, or who. */
function honeill_mdg_chosen(WP_REST_Request $request) {
    $totals = honeill_mdg_totals();
    $totals[$request['choice']]++;
    $totals[$request['kind']]++;
    if ($request['choice'] !== 'upload') {
        $totals['bytes'] += min((int) $request['size'], wp_max_upload_size());
    } elseif ($request['kind'] === 'similar') {
        $totals['similar_upload']++;
    }
    // ponytail: read, add, write; two people choosing in the same instant can lose one count.
    update_option('honeill_mdg_totals', $totals, false);

    return array('ok' => true);
}

/** @return array{use:int,upload:int,skip:int,bytes:int,exact:int,similar:int,similar_upload:int} */
function honeill_mdg_totals() {
    $none = array('use' => 0, 'upload' => 0, 'skip' => 0, 'bytes' => 0, 'exact' => 0, 'similar' => 0, 'similar_upload' => 0);
    $saved = get_option('honeill_mdg_totals', array());

    return array_map('intval', array_intersect_key(is_array($saved) ? $saved : array(), $none)) + $none;
}

add_filter('honeill_mdg_telemetry_metrics', 'honeill_mdg_telemetry_metrics');
/** The feature counts, sent only with their own yes. The telemetry site keeps only the names it knows. */
function honeill_mdg_telemetry_metrics($metrics) {
    $totals = honeill_mdg_totals();
    $images = honeill_mdg_count_images();

    return array_merge((array) $metrics, array(
        'matches_exact' => $totals['exact'],
        'matches_similar' => $totals['similar'],
        'chose_existing' => $totals['use'],
        'chose_upload' => $totals['upload'],
        'chose_skip' => $totals['skip'],
        'similar_uploaded' => $totals['similar_upload'],
        'bytes_kept_out' => $totals['bytes'],
        'strictness' => (string) honeill_mdg_settings()['strictness'],
        'images_fingerprinted' => Honeill_MDG_Fingerprints::ready() ? max(0, $images - honeill_mdg_left() - honeill_mdg_unreadable()) : 0,
        'library_done' => honeill_mdg_knows_library(),
        'with_manager' => class_exists('Honeill_MDM', false),
    ));
}
