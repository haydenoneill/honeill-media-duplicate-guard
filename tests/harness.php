<?php
/**
 * WordPress, as far as the plugin's database and file work uses it, for the checks that need a real database
 * and real files: the uploads folder is a temporary one and WordPress's tables are stood in for by SQLite, so
 * the plugin's own SQL runs as written. Cut down from HONeill Media Duplicate Manager's.
 */

if (!class_exists('SQLite3')) {
    echo "FAIL the quarantine checks need PHP's sqlite3 extension\n";
    exit(1);
}

define('MINUTE_IN_SECONDS', 60);
define('HOUR_IN_SECONDS', 3600);
define('DAY_IN_SECONDS', 86400);

$root = sys_get_temp_dir() . '/honeill-mdg-' . getmypid();
define('ABSPATH', $root . '/');
$uploads = $root . '/uploads';
mkdir($uploads . '/2024/05', 0777, true);
register_shutdown_function(static function () use ($root): void {
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($it as $f) {
        $f->isDir() && !$f->isLink() ? rmdir($f->getPathname()) : unlink($f->getPathname());
    }
    rmdir($root);
});

/** SQLite behind the few $wpdb methods the plugin uses. MySQL's own syntax is translated where the two differ. */
final class Test_WPDB
{
    public $prefix = 'wp_';
    public $posts = 'wp_posts';
    public $postmeta = 'wp_postmeta';
    public $termmeta = 'wp_termmeta';
    public $usermeta = 'wp_usermeta';
    public $options = 'wp_options';
    public $insert_id = 0;
    public $last_error = '';
    public $fail_inserts_into = '';
    /** @var string[]|null Every query get_results() runs, while this is an array. */
    public $queries = null;
    /** @var SQLite3 */
    public $db;

    public function __construct()
    {
        $this->db = new SQLite3(':memory:');
        $this->db->exec('PRAGMA case_sensitive_like = ON');
        $this->db->exec("CREATE TABLE wp_posts (ID INTEGER PRIMARY KEY AUTOINCREMENT, post_type TEXT DEFAULT 'post', post_status TEXT DEFAULT 'publish', post_title TEXT DEFAULT '', post_content TEXT DEFAULT '', post_excerpt TEXT DEFAULT '')");
        $this->db->exec('CREATE TABLE wp_postmeta (meta_id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER, meta_key TEXT, meta_value TEXT)');
        $this->db->exec('CREATE TABLE wp_termmeta (meta_id INTEGER PRIMARY KEY AUTOINCREMENT, term_id INTEGER, meta_key TEXT, meta_value TEXT)');
        $this->db->exec('CREATE TABLE wp_usermeta (umeta_id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, meta_key TEXT, meta_value TEXT)');
        $this->db->exec('CREATE TABLE wp_options (option_id INTEGER PRIMARY KEY AUTOINCREMENT, option_name TEXT UNIQUE, option_value TEXT, autoload TEXT DEFAULT \'yes\')');
    }

    public function get_charset_collate() { return ''; }
    public function hide_errors() { return true; }
    public function show_errors($show = true) {}
    public function esc_like($text) { return addcslashes($text, '_%\\'); }

    private function quote($value): string
    {
        return $value === null ? 'NULL' : "'" . SQLite3::escapeString((string) $value) . "'";
    }

    public function prepare($sql, ...$args)
    {
        $args = isset($args[0]) && is_array($args[0]) ? $args[0] : $args;
        $i = 0;
        return preg_replace_callback('/%[ds]/', function ($m) use (&$i, $args) {
            $value = $args[$i++];
            return $m[0] === '%d' ? (string) (int) $value : $this->quote($value);
        }, $sql);
    }

    private function translate(string $sql): string
    {
        if (strpos($sql, 'SET SESSION ') === 0) {
            return 'SELECT 1';
        }
        $sql = (string) preg_replace('/CAST\(([a-z_]+) AS BINARY\)/', '$1', $sql);
        $sql = str_replace('INSERT IGNORE INTO', 'INSERT OR IGNORE INTO', $sql);
        // MySQL's LIKE treats a backslash as its escape character without being told.
        return (string) preg_replace("/LIKE ('(?:[^']|'')*')/", "LIKE $1 ESCAPE '\\'", $sql);
    }

    public function get_results($sql)
    {
        if (is_array($this->queries)) {
            $this->queries[] = $sql;
        }
        if (preg_match("/^SHOW TABLES LIKE '(.+)'$/", $sql, $m)) {
            $name = stripslashes($m[1]);
            $found = $this->db->querySingle("SELECT name FROM sqlite_master WHERE type = 'table' AND name = " . $this->quote($name) . ' COLLATE NOCASE');
            return $found ? array((object) array('name' => strtolower($found))) : array(); // as a Windows server answers
        }
        $result = $this->db->query($this->translate($sql));
        $rows = array();
        while ($result && $row = $result->fetchArray(SQLITE3_ASSOC)) {
            $rows[] = (object) array_map(static function ($v) { return $v === null ? null : (string) $v; }, $row);
        }
        return $rows;
    }

    public function get_row($sql) { return $this->get_results($sql)[0] ?? null; }
    public function get_var($sql) { $row = $this->get_row($sql); return $row ? array_values((array) $row)[0] : null; }
    public function get_col($sql) { return array_map(static function ($row) { return array_values((array) $row)[0]; }, $this->get_results($sql)); }
    public $fail_queries_matching = '';

    public function query($sql)
    {
        if ($this->fail_queries_matching !== '' && strpos($sql, $this->fail_queries_matching) !== false) {
            return false;
        }
        $this->db->exec($this->translate($sql));
        return $this->db->changes();
    }

    public function insert($table, $data)
    {
        if ($this->fail_inserts_into === $table) {
            return false;
        }
        $this->db->exec("INSERT INTO {$table} (" . implode(', ', array_keys($data)) . ') VALUES (' . implode(', ', array_map(array($this, 'quote'), $data)) . ')');
        $this->insert_id = $this->db->lastInsertRowID();
        return 1;
    }

    private function where(array $where): string
    {
        $parts = array();
        foreach ($where as $column => $value) {
            $parts[] = $column . ' = ' . $this->quote($value);
        }
        return implode(' AND ', $parts);
    }

    public function update($table, $data, $where)
    {
        $set = array();
        foreach ($data as $column => $value) {
            $set[] = $column . ' = ' . $this->quote($value);
        }
        $this->db->exec("UPDATE {$table} SET " . implode(', ', $set) . ' WHERE ' . $this->where($where));
        return $this->db->changes();
    }

    public function delete($table, $where)
    {
        $this->db->exec("DELETE FROM {$table} WHERE " . $this->where($where));
        return $this->db->changes();
    }
}
$GLOBALS['wpdb'] = $wpdb = new Test_WPDB();
$wpdb->db->exec("ALTER TABLE wp_posts ADD COLUMN post_mime_type TEXT DEFAULT ''");
$GLOBALS['stub'] = array('basedir' => $uploads, 'filters' => array(), 'scheduled' => array());

function add_action(...$a) {}
function __($s) { return $s; }
function _n($single, $plural, $n) { return (int) $n === 1 ? $single : $plural; }
function sanitize_key($k) { return preg_replace('/[^a-z0-9_\-]/', '', strtolower((string) $k)); }
function absint($n) { return abs((int) $n); }
function wp_basename($p) { return basename((string) $p); }
function wp_delete_file($file) { if (!empty($file)) { @unlink($file); } }
function number_format_i18n($n) { return (string) $n; }
function wp_check_filetype($file) { $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION)); $types = array('jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif', 'pdf' => 'application/pdf'); return array('ext' => $ext, 'type' => $types[$ext] ?? false); }
function wp_slash($value) { return is_array($value) ? array_map('wp_slash', $value) : (is_string($value) ? addslashes($value) : $value); }
function wp_unslash($value) { return is_array($value) ? array_map('wp_unslash', $value) : (is_string($value) ? stripslashes($value) : $value); }
function is_serialized($data) { return is_string($data) && (bool) preg_match('/^([adObis]):/', trim($data)) && (trim($data) === 'b:0;' || @unserialize(trim($data)) !== false); }
function maybe_serialize($data) { return is_array($data) || is_object($data) ? serialize($data) : $data; }
function maybe_unserialize($data) { return is_serialized($data) ? @unserialize(trim($data)) : $data; }
function wp_schedule_single_event($time, $hook) { $GLOBALS['stub']['scheduled'][] = $hook; }
function get_transient($name) { $v = get_option('_transient_' . $name, null); return $v === null ? false : $v; }
function set_transient($name, $value, $expires = 0) { return update_option('_transient_' . $name, $value); }
function add_option($name, $value, $deprecated = '', $autoload = null) { return get_option($name, null) === null ? update_option($name, $value) : false; }
function delete_option($name) { global $wpdb; return (bool) $wpdb->delete('wp_options', array('option_name' => $name)); }
function get_post($id) { global $wpdb; return $wpdb->get_row($wpdb->prepare('SELECT * FROM wp_posts WHERE ID = %d', $id)); }
function get_post_type($id) { $post = get_post($id); return $post ? $post->post_type : false; }
function metadata_exists($type, $id, $key) { global $wpdb; return (bool) $wpdb->get_var($wpdb->prepare('SELECT 1 FROM wp_postmeta WHERE post_id = %d AND meta_key = %s', $id, $key)); }
function wp_get_attachment_metadata($id) { $meta = get_post_meta($id, '_wp_attachment_metadata', true); return is_array($meta) ? $meta : array(); }
function add_filter($hook, $callback) { $GLOBALS['stub']['filters'][$hook][] = $callback; }
function apply_filters($hook, $value, ...$more) { foreach ($GLOBALS['stub']['filters'][$hook] ?? array() as $callback) { $value = $callback($value, ...$more); } return $value; }
function register_rest_route($namespace, $route) { $GLOBALS['stub']['routes'][] = $namespace . $route; }
function wp_next_scheduled($hook) { return in_array($hook, $GLOBALS['stub']['scheduled'], true); }
function wp_schedule_event($time, $schedule, $hook) { $GLOBALS['stub']['scheduled'][] = $hook; }

function get_option($name, $default = false)
{
    global $wpdb;
    $row = $wpdb->get_row($wpdb->prepare('SELECT option_value FROM wp_options WHERE option_name = %s', $name));
    return $row ? maybe_unserialize($row->option_value) : $default;
}

function update_option($name, $value, $autoload = null)
{
    global $wpdb;
    $wpdb->db->exec('INSERT OR REPLACE INTO wp_options (option_id, option_name, option_value) VALUES ((SELECT option_id FROM wp_options WHERE option_name = ' . "'" . SQLite3::escapeString($name) . "'), '" . SQLite3::escapeString($name) . "', '" . SQLite3::escapeString((string) maybe_serialize($value)) . "')");
    return true;
}

function get_post_meta($id, $key = '', $single = false)
{
    global $wpdb;
    $row = $wpdb->get_row($wpdb->prepare('SELECT meta_value FROM wp_postmeta WHERE post_id = %d AND meta_key = %s ORDER BY meta_id ASC', $id, $key));
    return $row ? maybe_unserialize($row->meta_value) : '';
}

function update_post_meta($id, $key, $value)
{
    global $wpdb;
    $value = maybe_serialize(wp_unslash($value));
    if (metadata_exists('post', $id, $key)) {
        return (bool) $wpdb->update('wp_postmeta', array('meta_value' => $value), array('post_id' => $id, 'meta_key' => $key));
    }
    return (bool) $wpdb->insert('wp_postmeta', array('post_id' => $id, 'meta_key' => $key, 'meta_value' => $value));
}

function get_attached_file($id)
{
    $relative = (string) get_post_meta($id, '_wp_attached_file', true);
    return $relative === '' ? false : $GLOBALS['stub']['basedir'] . '/' . $relative;
}

$failures = 0;
function check(string $name, $actual, $expected): void
{
    global $failures;
    if ($actual === $expected) {
        echo "ok   {$name}\n";
        return;
    }
    $failures++;
    echo "FAIL {$name}\n     expected " . var_export($expected, true) . "\n     actual   " . var_export($actual, true) . "\n";
}

/** dbDelta, near enough: the plugin's own column lists, as SQLite tables. */
function dbDelta($queries)
{
    global $wpdb;
    foreach ((array) $queries as $sql) {
        preg_match('/CREATE TABLE (\S+) \((.+)\)/s', $sql, $m);
        preg_match('/PRIMARY KEY\s+\(([a-z0-9_]+)\)/', $sql, $key);
        $primary = $key[1] ?? 'id';
        $columns = $primary === 'id' ? array('id INTEGER PRIMARY KEY AUTOINCREMENT') : array();
        foreach (explode("\n", trim($m[2])) as $line) {
            if (preg_match('/^\s*([a-z0-9_]+) ([a-z]+)/', $line, $c) && $c[1] !== 'id') {
                $columns[] = $c[1] . (strpos($c[2], 'int') !== false ? ' INTEGER' : ' TEXT') . ($c[1] === $primary ? ' PRIMARY KEY' : '') . (preg_match("/DEFAULT (NULL|0|'[^']*')/", $line, $d) ? ' DEFAULT ' . $d[1] : (strpos($line, 'NOT NULL') !== false ? ' NOT NULL' : ''));
            }
        }
        $wpdb->db->exec("CREATE TABLE IF NOT EXISTS {$m[1]} (" . implode(', ', $columns) . ')');
    }
}

final class Honeill_MDG_Logger
{
    public static function __callStatic($name, $args) { $GLOBALS['stub']['logged'][] = $args[0] ?? $name; }
}
final class WP_REST_Request extends ArrayObject
{
    public $files = array();

    public function get_file_params() { return $this->files; }
}

foreach (array('fingerprints', 'settings', 'library', 'guard') as $file) {
    require dirname(__DIR__) . '/includes/' . $file . '.php';
}
