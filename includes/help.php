<?php
/**
 * The Help tab: getting started, each setting in plain English, troubleshooting, privacy, everything for
 * developers, and where to get help. The other screens stay for site owners; code samples live here.
 *
 * Shared across the HONeill plugins: everything above honeill_mdg_help_sections() is the same in each copy
 * apart from the prefix and text domain; honeill_mdg_help_sections() is this plugin's own content.
 */

if (!defined('ABSPATH')) {
    exit;
}

/** The Help tab's address, optionally at one section: start, settings, troubleshooting, privacy, developers or support. */
function honeill_mdg_help_url($section = '') {
    return honeill_mdg_admin_url('help') . ($section === '' ? '' : '#honeill-mdg-help-' . $section);
}

function honeill_mdg_help_tab() {
    $sections = honeill_mdg_help_sections();
    echo '<div class="honeill-mdg-help"><nav class="honeill-mdg-help__nav" aria-label="' . esc_attr__('Help topics', 'honeill-media-duplicate-guard') . '"><ul>';
    foreach ($sections as $id => $section) {
        echo '<li><a href="#honeill-mdg-help-' . esc_attr($id) . '">' . esc_html($section['title']) . '</a></li>';
    }
    echo '</ul></nav>';
    foreach ($sections as $id => $section) {
        echo '<section id="honeill-mdg-help-' . esc_attr($id) . '" aria-labelledby="honeill-mdg-help-' . esc_attr($id) . '-title">';
        echo '<h2 id="honeill-mdg-help-' . esc_attr($id) . '-title">' . esc_html($section['title']) . '</h2>';
        echo wp_kses_post($section['html']);
        if (isset($section['after']) && is_callable($section['after'])) {
            call_user_func($section['after']); // a form, which wp_kses_post() would strip
        }
        echo '</section>';
    }
    echo '</div>';
}

/** @param string[] $steps Plain text, in order. */
function honeill_mdg_help_steps(array $steps) {
    return '<ol><li>' . implode('</li><li>', array_map('esc_html', $steps)) . '</li></ol>';
}

/**
 * @param array<string,string> $terms Name => explanation, both plain text.
 * @param bool                 $code  Whether the names are code (hooks, functions, commands).
 */
function honeill_mdg_help_terms(array $terms, $code = false) {
    $html = '<dl>';
    foreach ($terms as $term => $text) {
        $html .= '<dt>' . ($code ? '<code>' . esc_html($term) . '</code>' : esc_html($term)) . '</dt><dd>' . esc_html($text) . '</dd>';
    }
    return $html . '</dl>';
}

function honeill_mdg_help_code($code) {
    return '<pre><code>' . esc_html($code) . '</code></pre>';
}

/** The usage statistics paragraph of "Privacy and your data": the same promise in every HONeill plugin. */
function honeill_mdg_help_statistics() {
    return '<p>' . esc_html__('Usage statistics are off unless an administrator turns them on. When they are on, the plugin sends its author, Hayden O\'Neill, a short technical report once a week: a random ID for the site, the plugin, WordPress, PHP and database versions, language, web server type, memory limit, whether it is a multisite network or a test site, and how many posts and media items it has. Your site\'s address, its content and anything about an individual visitor are not sent. Where the plugin can also send feature counts (a few figures about how it is used), that is a separate question, and they are only sent with their own yes. Turning statistics off, or deleting the plugin, asks for what was sent to be erased.', 'honeill-media-duplicate-guard')
        . ' <a href="' . esc_url(Honeill_MDG_Telemetry::PRIVACY_URL) . '" rel="noreferrer">' . esc_html__('What is sent and why', 'honeill-media-duplicate-guard') . '</a></p>';
}

/** The "Get help" section, the same in every HONeill plugin. */
function honeill_mdg_help_support($diagnostics_url) {
    return '<p>' . esc_html__('If something isn\'t working and Troubleshooting above doesn\'t cover it:', 'honeill-media-duplicate-guard') . '</p><ol>'
        . '<li>' . sprintf(
            /* translators: %s: link to the Diagnostics tab. */
            esc_html__('Open %s and copy the text under "Copy for support". Passwords, keys and IP addresses are already removed from it.', 'honeill-media-duplicate-guard'),
            '<a href="' . esc_url($diagnostics_url) . '">' . esc_html__('Diagnostics', 'honeill-media-duplicate-guard') . '</a>'
        ) . '</li>'
        . '<li>' . sprintf(
            /* translators: %s: link to the support forum. */
            esc_html__('Post it, with what you expected to happen, on the %s. It\'s free, and the plugin\'s author answers there.', 'honeill-media-duplicate-guard'),
            '<a href="https://wordpress.org/support/plugin/honeill-media-duplicate-guard/">' . esc_html__('plugin\'s support forum on WordPress.org', 'honeill-media-duplicate-guard') . '</a>'
        ) . '</li></ol>'
        . '<p>' . sprintf(
            /* translators: %s: link to GitHub. */
            esc_html__('Found a bug, or want to see how something works? The code and its issue list are on %s. Please report security problems privately, through the Security tab there, not on the forum.', 'honeill-media-duplicate-guard'),
            '<a href="https://github.com/haydenoneill/honeill-media-duplicate-guard">GitHub</a>'
        ) . '</p>';
}

/** @return array<string,array{title:string,html:string}> */
function honeill_mdg_help_sections() {
    $sections = array();

    $sections['start'] = array(
        'title' => __('Getting started', 'honeill-media-duplicate-guard'),
        'html' => '<p>' . esc_html__('This plugin checks each image you upload before it goes in. If your media library already has it, or one that looks the same, you are asked whether to use that one instead, so copies don\'t build up.', 'honeill-media-duplicate-guard') . '</p>'
            . honeill_mdg_help_steps(array(
                __('Activate the plugin. It starts getting to know the images you already have; the Settings tab shows how far it has got. A big library can take a while, and it carries on by itself.', 'honeill-media-duplicate-guard'),
                __('Upload images as you always do: in the Media Library, in a page or post, or in any "Add media" window.', 'honeill-media-duplicate-guard'),
                __('If an image is already there, a question appears with the two side by side. "Use the existing image" puts the one you already have where you were uploading to, "Upload a copy anyway" carries on, and "Don\'t upload it" stops that file.', 'honeill-media-duplicate-guard'),
                __('Uploading several at once? Tick the box above the buttons to give the same answer for the rest of that upload.', 'honeill-media-duplicate-guard'),
            ))
            . '<p>' . esc_html__('To clean up copies that are already in your library, use HONeill Media Duplicate Manager. The two plugins work on their own or together, and together they share their results, so nothing is worked out twice.', 'honeill-media-duplicate-guard') . '</p>',
    );

    $sections['settings'] = array(
        'title' => __('Settings explained', 'honeill-media-duplicate-guard'),
        'html' => honeill_mdg_help_terms(array(
            __('Visual match strictness', 'honeill-media-duplicate-guard') => __('How alike two pictures must be before you are asked about them. Lower is stricter. Leave it at 6 to begin with; lower it if you are asked about pictures that are clearly different, and raise it a little if resized or re-saved copies slip through. Exact copies are always found, whatever this says.', 'honeill-media-duplicate-guard'),
            __('Folders to leave out', 'honeill-media-duplicate-guard') => __('Images in these folders are never offered as a match: for example a folder another plugin fills. Folders are inside the uploads folder, such as 2019/03, one on each line.', 'honeill-media-duplicate-guard'),
            __('File types to leave out', 'honeill-media-duplicate-guard') => __('Images of these types are never offered as a match, such as gif, svg.', 'honeill-media-duplicate-guard'),
            __('Images to leave out', 'honeill-media-duplicate-guard') => __('Single images that are never offered as a match, by their ID (the number at the end of the address when you open an image in the Media Library).', 'honeill-media-duplicate-guard'),
            __('Usage statistics', 'honeill-media-duplicate-guard') => __('Whether this site sends the plugin\'s author basic technical details once a week. Off unless you turn it on. See Privacy and your data below.', 'honeill-media-duplicate-guard'),
            __('What to record (Diagnostics tab)', 'honeill-media-duplicate-guard') => __('How much the plugin writes to its log. "Errors and warnings" is right for everyday use. Choose "Everything" while you look into a problem; it switches itself off after 24 hours.', 'honeill-media-duplicate-guard'),
        )),
    );

    $sections['troubleshooting'] = array(
        'title' => __('Troubleshooting', 'honeill-media-duplicate-guard'),
        'html' => honeill_mdg_help_terms(array(
            __('A duplicate was uploaded and nobody was asked', 'honeill-media-duplicate-guard') => __('Look at the Settings tab: if the plugin is still getting to know your library, images it hasn\'t reached yet can\'t be recognised. Otherwise, check that the image isn\'t in something Settings leaves out. On a site that translates its media with Polylang or WPML, only images in the language of the post you are editing are offered, because a gallery can leave out one in another language. If the upload was made by an app, an import or another plugin\'s own upload button, see the next entry.', 'honeill-media-duplicate-guard'),
            __('Which uploads are checked?', 'honeill-media-duplicate-guard') => __('Every image added through WordPress\'s own upload screens: the Media Library, Add New Media File, the "Add media" window (which most page builders and field plugins use too) and the block editor. Uploads with no such screen, such as phone apps, imports, WP-CLI and other programs, always go through, because there is nobody to ask. Their images are recognised from then on.', 'honeill-media-duplicate-guard'),
            __('It asks about pictures that aren\'t the same', 'honeill-media-duplicate-guard') => __('Lower "Visual match strictness" in Settings. Plain logos and icons can look alike to a computer, so check the two pictures before you choose.', 'honeill-media-duplicate-guard'),
            __('My site\'s address starts with http, not https', 'honeill-media-duplicate-guard') => __('Browsers only let a page read a file\'s exact fingerprint on https. On http the plugin still finds copies by how they look, so an exact copy is shown as one that looks the same.', 'honeill-media-duplicate-guard'),
            __('iPhone photos (HEIC)', 'honeill-media-duplicate-guard') => __('WordPress turns these into JPEG as they are uploaded, and most browsers can\'t open them beforehand. Outside Safari, the same HEIC photo uploaded twice may not be recognised.', 'honeill-media-duplicate-guard'),
            __('My images are kept on another service', 'honeill-media-duplicate-guard') => __('Some plugins move images to a service such as Amazon S3 and delete them from this server. A file that isn\'t here can\'t be compared, so a copy of such an image goes in without a question. The Settings tab says how many images that is. If the files come back to this server, switch the plugin off and on, and it looks at them again.', 'honeill-media-duplicate-guard'),
            __('The library check isn\'t moving', 'honeill-media-duplicate-guard') => __('It runs in the background whenever the site is visited. Open the Settings tab and leave it open: it then carries on at full speed. If it says it can\'t start, ask your host whether the site\'s database user may create tables.', 'honeill-media-duplicate-guard'),
            __('An upload took longer to start', 'honeill-media-duplicate-guard') => __('Each image is read and compared first, which usually takes well under a second. If a check takes more than 15 seconds or fails, the upload simply goes ahead.', 'honeill-media-duplicate-guard'),
        )),
    );

    $sections['privacy'] = array(
        'title' => __('Privacy and your data', 'honeill-media-duplicate-guard'),
        'html' => '<p>' . esc_html__('Everything happens between your browser and your own site. To check an image, your browser sends the file\'s size, a fingerprint of it and a copy a few hundred pixels wide to your site. The small copy is deleted as soon as it has been compared, and nothing is kept about an image you decide not to upload.', 'honeill-media-duplicate-guard') . '</p>'
            . '<p>' . esc_html__('The plugin stores a fingerprint and a file size for each image in the media library, your settings, a log of problems, and counts of the duplicates it found and the answers chosen (not by whom, or for which image).', 'honeill-media-duplicate-guard') . '</p>'
            . honeill_mdg_help_statistics()
            . '<p>' . esc_html__('Deleting the plugin removes all of that. If HONeill Media Duplicate Manager is installed too, the image fingerprints stay, because it uses them.', 'honeill-media-duplicate-guard') . '</p>',
    );

    $sections['developers'] = array(
        'title' => __('For developers', 'honeill-media-duplicate-guard'),
        'html' => honeill_mdg_help_terms(array(
            'honeill_mdg_matches (filter)' => __('The attachment IDs about to be offered instead of an upload, best match first. Remove one to never offer it; return an empty array to let the upload through.', 'honeill-media-duplicate-guard'),
            'honeill_mdg_log_days, honeill_mdg_log_max_rows (filters)' => __('How long log entries are kept (30 days) and how many (1,000).', 'honeill-media-duplicate-guard'),
            'wp honeill-mdg fingerprint' => __('Works through the images that have no fingerprint yet, start to finish.', 'honeill-media-duplicate-guard'),
            'wp honeill-mdg diagnostics [clear]' => __('Shows the log, or empties it.', 'honeill-media-duplicate-guard'),
            'honeill_media_fingerprints (table)' => __('One row per image, shared with HONeill Media Duplicate Manager. Read it if you like, but don\'t write to it.', 'honeill-media-duplicate-guard'),
        ), true)
            . honeill_mdg_help_code("// Never offer images from the press folder.\nadd_filter( 'honeill_mdg_matches', function ( \$ids ) {\n    return array_filter( \$ids, function ( \$id ) {\n        return ! has_term( 'press', 'media_folder', \$id );\n    } );\n} );"),
    );

    $sections['support'] = array(
        'title' => __('Get help', 'honeill-media-duplicate-guard'),
        'html' => honeill_mdg_help_support(honeill_mdg_admin_url('diagnostics')),
    );

    return $sections;
}
