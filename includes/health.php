<?php
/**
 * Site Health: whether new uploads can be checked against the whole library.
 */

if (!defined('ABSPATH')) {
    exit;
}

add_filter('site_status_tests', 'honeill_mdg_health_tests');
function honeill_mdg_health_tests($tests) {
    $tests['direct']['honeill_mdg'] = array(
        'label' => __('HONeill Media Duplicate Guard', 'honeill-media-duplicate-guard'),
        'test' => 'honeill_mdg_health',
    );
    return $tests;
}

function honeill_mdg_health() {
    $result = array(
        'label' => __('New images are checked for duplicates', 'honeill-media-duplicate-guard'),
        'status' => 'good',
        'badge' => array('label' => __('HONeill Media Duplicate Guard', 'honeill-media-duplicate-guard'), 'color' => 'blue'),
        'description' => '<p>' . esc_html__('HONeill Media Duplicate Guard knows every image in your media library and checks each image you upload against them.', 'honeill-media-duplicate-guard') . '</p>',
        'actions' => '<p><a href="' . esc_url(honeill_mdg_admin_url()) . '">' . esc_html__('Open HONeill Media Duplicate Guard', 'honeill-media-duplicate-guard') . '</a></p>',
        'test' => 'honeill_mdg',
    );
    if (!Honeill_MDG_Fingerprints::ready()) {
        $result['status'] = 'recommended';
        $result['label'] = __('New images can\'t be checked for duplicates', 'honeill-media-duplicate-guard');
        $result['description'] = '<p>' . esc_html__('The database table for image fingerprints could not be made. Ask your host whether the site\'s database user may create tables.', 'honeill-media-duplicate-guard') . '</p>';
    } elseif (!function_exists('imagecreatetruecolor') && !class_exists('Imagick')) {
        $result['status'] = 'recommended';
        $result['label'] = __('Only exact copies of images can be recognised', 'honeill-media-duplicate-guard');
        $result['description'] = '<p>' . esc_html__('This server has neither the GD nor the Imagick PHP extension, so images that only look the same can\'t be found. Ask your host to turn one of them on.', 'honeill-media-duplicate-guard') . '</p>';
    } elseif (honeill_mdg_knows_library() && honeill_mdg_unreadable()) {
        $unreadable = honeill_mdg_unreadable();
        $result['status'] = 'recommended';
        $result['label'] = __('Copies of some images can\'t be recognised', 'honeill-media-duplicate-guard');
        /* translators: %s: number of images. */
        $result['description'] = '<p>' . esc_html(sprintf(_n('The file of %s image in your media library can\'t be read on this server: it is kept only on another service, or it is missing. A copy of it goes in without a question.', 'The files of %s images in your media library can\'t be read on this server: they are kept only on another service, or they are missing. A copy of one of them goes in without a question.', $unreadable, 'honeill-media-duplicate-guard'), number_format_i18n($unreadable))) . '</p>';
    } elseif (!honeill_mdg_knows_library()) {
        $result['status'] = 'recommended';
        $result['label'] = __('HONeill Media Duplicate Guard is still getting to know your media library', 'honeill-media-duplicate-guard');
        $result['description'] = '<p>' . esc_html__('Until it has finished, a copy of an image it hasn\'t reached yet can be uploaded without a question. Open its screen and leave it open to finish sooner.', 'honeill-media-duplicate-guard') . '</p>';
    }
    return Honeill_MDG_Logger::health($result, honeill_mdg_admin_url('diagnostics'));
}
