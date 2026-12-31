=== HONeill Media Duplicate Guard ===
Contributors: honeill
Tags: media, duplicates, images, media library, upload
Requires at least: 6.5
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Stops duplicate images getting into your media library: checks each image you upload, so you can use the one you already have instead.

== Description ==

WordPress never tells you that an image is already in your media library. People upload the same logo, the same team photo and the same product shot again and again, and the library fills up with copies.

HONeill Media Duplicate Guard checks each image you upload **before** it goes in. If you already have it, you see the two side by side and choose:

* **Use the existing image.** The one you already have goes where you were uploading to: into the block, or selected in the media window.
* **Upload a copy anyway.**
* **Don't upload it.**

It finds two kinds of duplicate:

* **Exact copies:** the same file, whatever it is called now.
* **Look-alikes:** the same picture at another size, saved again, or in another format. You see both pictures before you decide.

**Where it checks:** on WordPress's own upload screens. That is the Media Library, Add New Media File, the block editor (choose, drag or paste), and the "Add media" window that most page builders and field plugins use.

**Where it doesn't:** images that arrive without one of those screens, such as from a phone app or an import, go in without a question, because there is nobody to ask. The plugin still gets to know them, so the next copy you upload is noticed.

Uploading a whole folder? Tick one box to give the same answer for the rest of that upload.

When you activate it, the plugin gets to know the images you already have. After that, every new image is added as it is uploaded. If a check ever fails or takes too long, your upload simply goes ahead.

**An example**

An office of five shares one website. Everyone keeps their own copy of the company logo, so the library has eleven of them. With the Guard on, the next person to upload it is shown the one that is there, clicks "Use the existing image", and the page is done.

**Already full of duplicates?** [HONeill Media Duplicate Manager](https://wordpress.org/plugins/honeill-media-duplicate-manager/) finds and merges the copies you have. Each plugin works without the other, and together they share their results.

**Disclaimer:** This plugin is free software, provided as is and with no warranty, as its GPL licence says. Try it on a staging site first and keep current backups. To the extent the law allows, the author accepts no liability for any loss or damage from using it.

== How to use it ==

1. Activate the plugin. The Plugins screen shows it getting to know your media library. You can carry on working: it continues in the background.
2. Upload images as you always do.
3. If you already have one, choose what to do.
4. **Media → HONeill Media Duplicate Guard** has the settings: how alike pictures must be, and folders, file types or single images that are never offered.

Every setting is explained on the plugin's **Help** tab, along with fixes for the common problems.

== For developers ==

The `honeill_mdg_matches` filter changes which images are offered, and `wp honeill-mdg fingerprint` works through the library from the command line. The [developer documentation on GitHub](https://github.com/haydenoneill/honeill-media-duplicate-guard) has the details.

== External services ==

* **Service:** HONeill plugin usage statistics (`https://plugin-telemetry.haydenoneill.co.uk/api/v1/report` and `/api/v1/forget`), run by the plugin's author, Hayden O'Neill.
* **Only if you opt in.** HONeill Media Duplicate Guard sends nothing until an administrator clicks "Allow" on the one-time notice (or turns it on in the plugin settings). It is off by default and can be turned off at any time.
* **When it connects:** shortly after you opt in, again about an hour later, then once a week, and when you change what you share. When you opt out, it asks for what it sent about your site to be erased, and keeps asking for up to a day if the request fails; when you delete the plugin, it asks once. Anything not erased that way is deleted automatically after 12 months without a report.
* **What is sent:** the plugin name and version, a random ID created for your site, WordPress/PHP/database versions, site language, whether it is a multisite, whether it is a test site (a staging or local copy), the number of published posts and media items, the web server type (for example Apache or nginx, without its version) and the PHP memory limit. Your site's address is not sent, and neither is any content, password or information about your users or visitors. Like every request, it comes from your server's IP address, which is not stored with the report; the company that hosts the service may keep it in its request logs.
* **Feature counts, only with a separate yes (asked as its own question after you allow usage statistics):** how often each answer was chosen when an image was already there, how many of those images were exact copies and how many looked the same, how many of the look-alikes were uploaded anyway, how much was kept out of the media library, how alike pictures must be to count as a match, how many images have a fingerprint and whether that has finished, and whether HONeill Media Duplicate Manager is active too. Never which images, their names, or who chose what. If a count is ever added, sites that already share feature counts are asked again with the new one named, and send it only if they agree.
* **Privacy policy:** https://plugin-telemetry.haydenoneill.co.uk/privacy?utm_source=honeill-media-duplicate-guard&utm_medium=wordpress-org&utm_campaign=usage-statistics
* **Terms of use:** https://plugin-telemetry.haydenoneill.co.uk/terms?utm_source=honeill-media-duplicate-guard&utm_medium=wordpress-org&utm_campaign=usage-statistics

== Installation ==

1. In your WordPress dashboard, go to **Plugins → Add New**, search for "HONeill Media Duplicate Guard", then click **Install Now** and **Activate**.
2. Upload images as you always do.

== Frequently Asked Questions ==

= Does it delete or change anything? =

No. It only decides, with you, whether a new image is uploaded.

= Are my images sent anywhere? =

No. Your browser and your own website do all the work. A small copy of the image is sent to your site to compare, and deleted straight after.

= Will it slow down uploads? =

Checking an image usually takes well under a second. If a check takes more than 15 seconds, the upload goes ahead without it.

= It asked about two pictures that are different. What can I do? =

Choose "Upload it anyway". If it happens often, lower "Visual match strictness" in the settings.

= Does it check videos and documents? =

No, only images.

= Does it work with my page builder? =

If the page builder opens WordPress's own media window, yes. Images added another way, such as by an app or an import, go through without a question, because there is nobody to ask.

= Does it work when my images are kept on another service, such as Amazon S3? =

Only while your own server has the files too. If another plugin moves an image away and deletes it from your server, a copy of that image goes in without a question. The Settings tab says how many images that is.

= Do I need HONeill Media Duplicate Manager as well? =

No. The Guard stops new duplicates; the Manager cleans up old ones. Use either, or both.

= Does it work on a multisite network? =

Yes. Each site has its own media library, so each is checked by itself.

= Where do I find help? =

On the Help tab under Media → HONeill Media Duplicate Guard: getting started, every setting explained, and fixes for common problems. If you're still stuck, ask on the plugin's support forum on WordPress.org.

== Screenshots ==

1. The question you see when an image is already in your media library, with the two side by side.
2. The same picture at another size or in another format: choose which of your images to use.
3. It works in the block editor too: "Use the existing image" puts the one you have in the block.
4. Settings: how alike two pictures must be, what is never offered, and how many duplicates it has caught.

== Changelog ==

= 1.0.0 =
* First release.

== Upgrade Notice ==

= 1.0.0 =
First release.
