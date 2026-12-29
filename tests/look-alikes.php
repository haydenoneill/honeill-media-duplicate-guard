<?php
/**
 * The look-alike check, from the small copy a browser sends to the images it finds: the copy never stays behind.
 * It only opens a real upload, which a test can't make, so tests/run.php starts this with PHP's own
 * is_uploaded_file() switched off and the one below takes its place, which PHP allows from version 8.0.
 * Run: php -d disable_functions=is_uploaded_file tests/look-alikes.php
 */

if (PHP_VERSION_ID < 80000) {
    echo "skip the look-alike checks: they need PHP 8.0 or newer\n";
    exit(0);
} else {
    function is_uploaded_file($file) { return true; }
}

require __DIR__ . '/harness.php';

define('MB_IN_BYTES', 1048576);

mkdir($root . '/temp');
mkdir(ABSPATH . 'wp-admin/includes', 0777, true);
file_put_contents(ABSPATH . 'wp-admin/includes/file.php', '<?php function wp_tempnam($name) { return tempnam(ABSPATH . "temp", $name); }');
$left_behind = static function () use ($root) { return array_values(array_diff(scandir($root . '/temp'), array('.', '..'))); };

$photo = __DIR__ . '/fixtures/fingerprints/photo.png';
$sent = array('tmp_name' => $photo, 'error' => 0);
copy($photo, $uploads . '/2024/05/photo.png');
$wpdb->insert('wp_posts', array('post_type' => 'attachment', 'post_status' => 'inherit', 'post_mime_type' => 'image/png'));
$id = (int) $wpdb->insert_id;
update_post_meta($id, '_wp_attached_file', '2024/05/photo.png');
honeill_mdg_catch_up_step(5);

check('look-alikes: the image in the library is found', array_keys(honeill_mdg_look_alikes($sent)), array($id));
check('look-alikes: and the small copy is deleted', $left_behind(), array());

// The answer to a check, for this photo or for its copy at another size
function wp_get_original_image_path($id) { return get_attached_file($id); }
function wp_get_attachment_image_url($id, $size) { return ''; }
function get_the_date($format, $id) { return ''; }
$ask = static function (string $file, int $post = 0) {
    $request = new WP_REST_Request(array('size' => filesize($file), 'sha256' => hash_file('sha256', $file), 'post' => $post));
    $request->files = array('image' => array('tmp_name' => $file, 'error' => 0));
    $answer = honeill_mdg_check($request);
    return array($answer['kind'], array_column($answer['matches'], 'id'));
};
$draw = static function (string $from, string $to, ?array $part = null): string {
    $image = imagecreatefrompng($from);
    imagepng($part ? imagecrop($image, $part) : $image, $to, 1);
    clearstatcache();
    return $to;
};
$file = get_attached_file($id);
check('check: the same file is an exact copy', $ask($photo), array('exact', array($id)));
$draw($photo, $file); // as an image optimiser does, some time after the upload
check('check: once the library\'s file has been optimised it still is the same picture', $ask($photo), array('similar', array($id)));
check('check: and the next time too', $ask($photo), array('similar', array($id)));

$small = $root . '/small.png';
imagepng(imagescale(imagecreatefrompng($photo), 120, 90), $small);
check('check: the picture at another size looks the same', $ask($small), array('similar', array($id)));
update_option('honeill_mdg_settings', array('ids' => array($id)));
check('check: not when Settings leave the image out', array($ask($small), $ask($photo)), array(array('none', array()), array('none', array())));
delete_option('honeill_mdg_settings');
$wpdb->insert('wp_posts', array('post_type' => 'page', 'post_status' => 'draft', 'post_title' => 'Seite'));
$page = (int) $wpdb->insert_id;
$languages = array('page' => 'de', 'attachment' => 'en');
add_filter('wpml_element_language_code', static function ($none, $about) use (&$languages) { return $languages[$about['element_type']]; });
check('check: nor an image in another language than the page being edited, whether it is a copy or looks the same', array($ask($photo, $page), $ask($small, $page), $ask($small)[0]), array(array('none', array()), array('none', array()), 'similar'));
$languages['page'] = 'en';
check('check: in the same language it is', $ask($small, $page), array('similar', array($id)));
$part = array('x' => 0, 'y' => 0, 'width' => 80, 'height' => 60);
$draw($photo, $file, $part); // a plugin that replaces files, without a word to WordPress
check('check: an image that is another picture now isn\'t offered', $ask($small), array('none', array()));
honeill_mdg_file_changed($draw($photo, $file), $id); // WordPress's image editor, or its "Restore original image"
honeill_mdg_catch_up_step(5);
check('check: an image that was edited in WordPress is known by its new look', $ask($small), array('similar', array($id)));

$wpdb = new class {
    public function __call($name, $args) { throw new RuntimeException('The database has gone away.'); }
};
try {
    honeill_mdg_look_alikes($sent);
    $error = '';
} catch (RuntimeException $e) {
    $error = $e->getMessage();
}
check('look-alikes: it is deleted too when the comparison fails part-way', array($error, $left_behind()), array('The database has gone away.', array()));

exit($failures ? 1 : 0);
