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
        'label' => __('Honeill Media Duplicate Guard', 'honeill-media-duplicate-guard'),
        'test' => 'honeill_mdg_health',
    );
    return $tests;
}

function honeill_mdg_health() {
    $result = array(
        'label' => __('New images are checked for duplicates', 'honeill-media-duplicate-guard'),
        'status' => 'good',
        'badge' => array('label' => __('Media', 'honeill-media-duplicate-guard'), 'color' => 'blue'),
        'description' => '<p>' . esc_html__('Honeill Media Duplicate Guard knows every image in your media library and checks each upload against them.', 'honeill-media-duplicate-guard') . '</p>',
        'actions' => '<p><a href="' . esc_url(honeill_mdg_admin_url()) . '">' . esc_html__('Open Honeill Media Duplicate Guard', 'honeill-media-duplicate-guard') . '</a></p>',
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
    } elseif (!honeill_mdg_knows_library()) {
        $result['status'] = 'recommended';
        $result['label'] = __('Honeill Media Duplicate Guard is still getting to know your media library', 'honeill-media-duplicate-guard');
        $result['description'] = '<p>' . esc_html__('Until it has finished, a copy of an image it hasn\'t reached yet can be uploaded without a question. Open its screen and leave it open to finish sooner.', 'honeill-media-duplicate-guard') . '</p>';
    }
    return $result;
}
