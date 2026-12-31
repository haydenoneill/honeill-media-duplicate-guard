<?php
/**
 * Media → HONeill Media Duplicate Guard: the Settings, Diagnostics and Help tabs, and the note on the Plugins
 * screen while the plugin gets to know the library.
 */

if (!defined('ABSPATH')) {
    exit;
}

add_action('admin_menu', 'honeill_mdg_menu');
add_action('admin_enqueue_scripts', 'honeill_mdg_admin_assets');
add_action('admin_notices', 'honeill_mdg_plugins_notice');
add_action('admin_init', 'honeill_mdg_privacy_text');
add_action('admin_post_honeill_mdg_settings', 'honeill_mdg_save_settings');
add_action('admin_post_honeill_mdg_log', 'honeill_mdg_save_log');
add_filter('plugin_action_links_' . plugin_basename(HONEILL_MDG_FILE), 'honeill_mdg_action_links');

function honeill_mdg_menu() {
    add_media_page(__('HONeill Media Duplicate Guard', 'honeill-media-duplicate-guard'), __('HONeill Media Duplicate Guard', 'honeill-media-duplicate-guard'), 'manage_options', 'honeill-media-duplicate-guard', 'honeill_mdg_page');
}

function honeill_mdg_admin_url($tab = 'settings') {
    $url = admin_url('upload.php?page=honeill-media-duplicate-guard');

    return $tab === 'settings' ? $url : add_query_arg('tab', $tab, $url);
}

function honeill_mdg_action_links($links) {
    array_unshift($links, '<a href="' . esc_url(honeill_mdg_admin_url()) . '">' . esc_html__('Settings', 'honeill-media-duplicate-guard') . '</a>');
    return $links;
}

function honeill_mdg_admin_assets($hook) {
    $own = $hook === 'media_page_honeill-media-duplicate-guard';
    if ($own) {
        wp_enqueue_style('honeill-mdg-admin', plugins_url('assets/admin.css', HONEILL_MDG_FILE), array(), HONEILL_MDG_VERSION);
    }
    if ($own || ($hook === 'plugins.php' && honeill_mdg_shows_progress())) {
        wp_enqueue_script('honeill-mdg-admin', plugins_url('assets/admin.js', HONEILL_MDG_FILE), array('wp-api-fetch', 'wp-i18n'), HONEILL_MDG_VERSION, true);
        wp_set_script_translations('honeill-mdg-admin', 'honeill-media-duplicate-guard');
    }
}

/** A form's nonce without the id wp_nonce_field() gives it: a screen holds several forms, and an id must be unique. */
function honeill_mdg_nonce_field($action) {
    echo '<input type="hidden" name="_wpnonce" value="' . esc_attr(wp_create_nonce($action)) . '">';
}

function honeill_mdg_verify($action) {
    if (!current_user_can('manage_options')) {
        wp_die(esc_html__('You do not have permission to do this.', 'honeill-media-duplicate-guard'), '', array('response' => 403));
    }
    check_admin_referer($action);
}

function honeill_mdg_done($message, $tab) {
    set_transient('honeill_mdg_notice_' . get_current_user_id(), $message, MINUTE_IN_SECONDS);
    wp_safe_redirect(honeill_mdg_admin_url($tab));
    exit;
}

function honeill_mdg_shows_progress() {
    return current_user_can('manage_options') && !honeill_mdg_knows_library();
}

/** Only while there is something to say, and only where the plugin was just activated. */
function honeill_mdg_plugins_notice() {
    $screen = get_current_screen();
    if (!$screen || $screen->id !== 'plugins' || !honeill_mdg_shows_progress()) {
        return;
    }
    echo '<div class="notice notice-info">';
    honeill_mdg_progress();
    echo '</div>';
}

/** How far getting to know the library has got. admin.js moves it along while the page is open. */
function honeill_mdg_progress() {
    $total = honeill_mdg_count_images();
    $left = Honeill_MDG_Fingerprints::ready() ? honeill_mdg_left() : $total;
    echo '<div data-honeill-mdg-progress><p><strong>' . esc_html__('HONeill Media Duplicate Guard is getting to know your media library.', 'honeill-media-duplicate-guard') . '</strong> ' . esc_html__('New uploads are already checked against the images it has reached. You can leave this page: it carries on in the background, only more slowly.', 'honeill-media-duplicate-guard') . '</p>';
    echo '<p><progress max="' . esc_attr((string) max(1, $total)) . '" value="' . esc_attr((string) ($total - $left)) . '" aria-label="' . esc_attr__('Images done', 'honeill-media-duplicate-guard') . '"></progress> <span data-honeill-mdg-count>' . esc_html(sprintf(
        /* translators: 1: images done, 2: images in the library. */
        __('%1$s of %2$s images', 'honeill-media-duplicate-guard'),
        number_format_i18n($total - $left),
        number_format_i18n($total)
    )) . '</span></p><p role="status" data-honeill-mdg-said></p></div>';
}

function honeill_mdg_page() {
    $tabs = array(
        'settings' => __('Settings', 'honeill-media-duplicate-guard'),
        'diagnostics' => __('Diagnostics', 'honeill-media-duplicate-guard'),
        'help' => __('Help', 'honeill-media-duplicate-guard'),
    );
    $tab = isset($_GET['tab']) ? sanitize_key(wp_unslash($_GET['tab'])) : 'settings'; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- choosing a tab to view
    $tab = isset($tabs[$tab]) ? $tab : 'settings';

    echo '<div class="wrap honeill-mdg-page"><h1>' . esc_html__('HONeill Media Duplicate Guard', 'honeill-media-duplicate-guard') . '</h1>';
    echo '<nav class="nav-tab-wrapper" aria-label="' . esc_attr__('HONeill Media Duplicate Guard sections', 'honeill-media-duplicate-guard') . '">';
    foreach ($tabs as $key => $label) {
        echo '<a href="' . esc_url(honeill_mdg_admin_url($key)) . '" class="nav-tab' . ($key === $tab ? ' nav-tab-active' : '') . '"' . ($key === $tab ? ' aria-current="page"' : '') . '>' . esc_html($label) . '</a>';
    }
    echo '</nav>';

    $notice = get_transient('honeill_mdg_notice_' . get_current_user_id());
    if (is_string($notice)) {
        delete_transient('honeill_mdg_notice_' . get_current_user_id());
        echo '<div class="notice notice-success is-dismissible"><p>' . esc_html($notice) . '</p></div>';
    }

    if ($tab === 'help') {
        honeill_mdg_help_tab();
    } elseif ($tab === 'diagnostics') {
        honeill_mdg_diagnostics_tab();
    } else {
        honeill_mdg_settings_tab();
    }
    echo '</div>';
}

function honeill_mdg_settings_tab() {
    echo '<p>' . esc_html__('Each image you upload is checked before it goes in. If you already have it, or one that looks the same, you are asked whether to use that one instead.', 'honeill-media-duplicate-guard') . ' <a href="' . esc_url(honeill_mdg_help_url('start')) . '">' . esc_html__('How it works', 'honeill-media-duplicate-guard') . '</a></p>';

    echo '<h2>' . esc_html__('Your media library', 'honeill-media-duplicate-guard') . '</h2>';
    $unreadable = honeill_mdg_unreadable();
    if (honeill_mdg_knows_library() && $unreadable) {
        $images = honeill_mdg_count_images();
        /* translators: 1: number of images that can be recognised, 2: number of images in the library. */
        echo '<p>' . esc_html(sprintf(__('New uploads are checked against %1$s of the %2$s images in your media library. The files of the others can\'t be read on this server, so a copy of one of those goes in without a question.', 'honeill-media-duplicate-guard'), number_format_i18n($images - $unreadable), number_format_i18n($images))) . ' <a href="' . esc_url(honeill_mdg_help_url('troubleshooting')) . '">' . esc_html__('Why files can\'t be read', 'honeill-media-duplicate-guard') . '</a></p>';
    } elseif (honeill_mdg_knows_library()) {
        $images = honeill_mdg_count_images();
        /* translators: %s: number of images. */
        echo '<p>' . esc_html(!$images ? __('Your media library has no images yet. Each one you upload is checked against the ones before it.', 'honeill-media-duplicate-guard') : sprintf(_n('New uploads are checked against the %s image in your media library.', 'New uploads are checked against all %s images in your media library.', $images, 'honeill-media-duplicate-guard'), number_format_i18n($images))) . '</p>';
    } else {
        honeill_mdg_progress();
    }

    $totals = honeill_mdg_totals();
    if ($totals['use'] + $totals['skip'] > 0) {
        /* translators: 1: number of images, 2: file size, such as 12 MB. */
        echo '<p>' . esc_html(sprintf(_n('So far it has kept %1$s duplicate out of the library (%2$s, not counting the smaller sizes WordPress would have made).', 'So far it has kept %1$s duplicates out of the library (%2$s, not counting the smaller sizes WordPress would have made).', $totals['use'] + $totals['skip'], 'honeill-media-duplicate-guard'), number_format_i18n($totals['use'] + $totals['skip']), size_format($totals['bytes'], 1) ?: '0 B')) . '</p>';
    } else {
        echo '<p>' . esc_html__('No duplicates caught yet. When one is, the number kept out of your library is shown here.', 'honeill-media-duplicate-guard') . '</p>';
    }

    $settings = honeill_mdg_settings();
    echo '<h2>' . esc_html__('Settings', 'honeill-media-duplicate-guard') . '</h2>';
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
    honeill_mdg_nonce_field('honeill_mdg_settings');
    echo '<input type="hidden" name="action" value="honeill_mdg_settings"><table class="form-table" role="presentation">';
    honeill_mdg_row('strictness', __('Visual match strictness', 'honeill-media-duplicate-guard'), __('From 1 to 20. Lower is stricter: 6 suits most sites. Exact copies are always found.', 'honeill-media-duplicate-guard'), '<input type="number" min="1" max="' . esc_attr((string) Honeill_MDG_Fingerprints::MAX_DISTANCE) . '" class="small-text" value="' . esc_attr((string) $settings['strictness']) . '"');
    honeill_mdg_row('folders', __('Folders to leave out', 'honeill-media-duplicate-guard'), __('Images in these folders are never offered as a match. One folder inside uploads on each line, such as 2019/03.', 'honeill-media-duplicate-guard'), '<textarea rows="4" class="regular-text"', implode("\n", $settings['folders']));
    honeill_mdg_row('types', __('File types to leave out', 'honeill-media-duplicate-guard'), __('Such as gif, svg.', 'honeill-media-duplicate-guard'), '<input type="text" class="regular-text" value="' . esc_attr(implode(', ', $settings['types'])) . '"');
    honeill_mdg_row('ids', __('Images to leave out', 'honeill-media-duplicate-guard'), __('Attachment IDs, with commas between them.', 'honeill-media-duplicate-guard'), '<input type="text" class="regular-text" value="' . esc_attr(implode(', ', $settings['ids'])) . '"');
    echo '</table>';
    submit_button(__('Save settings', 'honeill-media-duplicate-guard'), 'primary', 'submit', true, array('id' => ''));
    echo '</form><h2>' . esc_html__('Usage statistics', 'honeill-media-duplicate-guard') . '</h2>';
    Honeill_MDG_Telemetry::render_setting();
}

/** One row of the settings table. $control is an escaped opening tag without its end; $text makes it a textarea. */
function honeill_mdg_row($name, $label, $description, $control, $text = null) {
    $id = 'honeill-mdg-' . $name;
    echo '<tr><th scope="row"><label for="' . esc_attr($id) . '">' . esc_html($label) . '</label></th><td>';
    // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- every value in $control is escaped where the row is written, just above
    echo $control . ' id="' . esc_attr($id) . '" name="' . esc_attr($name) . '" aria-describedby="' . esc_attr($id) . '-description">' . ($text === null ? '' : esc_textarea($text) . '</textarea>');
    echo '<p class="description" id="' . esc_attr($id) . '-description">' . esc_html($description) . '</p></td></tr>';
}

function honeill_mdg_save_settings() {
    honeill_mdg_verify('honeill_mdg_settings');
    $text = static function ($key) {
        return isset($_POST[$key]) ? sanitize_textarea_field(wp_unslash($_POST[$key])) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- honeill_mdg_verify() above
    };
    $strictness = (int) $text('strictness');
    update_option('honeill_mdg_settings', array(
        'strictness' => $strictness > 0 ? min(Honeill_MDG_Fingerprints::MAX_DISTANCE, $strictness) : HONEILL_MDG_STRICTNESS,
        'folders' => honeill_mdg_clean_folders($text('folders')),
        'types' => honeill_mdg_clean_types($text('types')),
        'ids' => honeill_mdg_clean_ids($text('ids')),
    ), false);
    honeill_mdg_done(__('Settings saved.', 'honeill-media-duplicate-guard'), 'settings');
}

function honeill_mdg_save_log() {
    honeill_mdg_verify('honeill_mdg_log');
    honeill_mdg_done(Honeill_MDG_Logger::save(), 'diagnostics');
}

function honeill_mdg_privacy_text() {
    if (!function_exists('wp_add_privacy_policy_content')) {
        return;
    }
    $content = '<p class="privacy-policy-tutorial">' . esc_html__('HONeill Media Duplicate Guard compares each image someone uploads with the ones already in the media library, on your own server. It collects nothing about visitors, and keeps no note of who uploaded an image or what they chose. If people outside your own team can upload images to this site, you can use the text below.', 'honeill-media-duplicate-guard') . '</p>'
        . '<p><strong class="privacy-policy-tutorial">' . esc_html__('Suggested text:', 'honeill-media-duplicate-guard') . ' </strong>'
        . esc_html__('When you upload an image to this site, we first compare it with the images already here, using the file\'s size, a fingerprint of it and a small copy. The small copy is deleted straight after the comparison. A fingerprint is kept for each image in the media library until the image is deleted.', 'honeill-media-duplicate-guard') . '</p>';
    wp_add_privacy_policy_content(__('HONeill Media Duplicate Guard', 'honeill-media-duplicate-guard'), wp_kses_post($content));
}

function honeill_mdg_diagnostics_tab() {
    Honeill_MDG_Logger::screen(array(
        'action' => 'honeill_mdg_log',
        'about' => __('What the plugin has been doing and anything that went wrong: whether it could make its table, and when it has finished with your library.', 'honeill-media-duplicate-guard'),
        'never' => __('Nothing is noted about an image you decide not to upload.', 'honeill-media-duplicate-guard'),
        'help' => honeill_mdg_help_url('troubleshooting'),
    ));
}
