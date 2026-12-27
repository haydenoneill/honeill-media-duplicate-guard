# Honeill Media Duplicate Guard: requirements

- **Stage:** Released (1.0.0) · **Decided by Hayden:** 23 December 2026
- **Architecture:** [architecture.md](architecture.md)

## Problem

Media libraries fill up with copies because WordPress never says an image is already there. Honeill Media Duplicate Manager cleans copies up afterwards; this plugin stops them arriving.

## Must

| # | Requirement |
|---|---|
| R1 | Check every image before it is uploaded, on every WordPress screen that uploads to the media library: Media Library, Add New Media File, the media pop-up, the block editor (placeholders, drag and drop, paste). |
| R2 | Find exact copies (the same file, or the full-size original of a scaled-down image) and look-alikes (resized, re-saved, converted). Both are always on. |
| R3 | Offer three choices: use the existing image, upload it anyway, don't upload it. Nothing is uploaded until one is chosen. |
| R4 | With several files, offer the same answer for the rest of that upload, separately for exact copies and look-alikes. |
| R5 | "Use the existing image" finishes what the person was doing: the image is selected in the pop-up, or placed in the block. |
| R6 | Fingerprint the whole library on activation, and every upload after that. |
| R7 | Work without Media Duplicate Manager; with it, share one fingerprint table so nothing is worked out twice. |
| R8 | Settings: visual strictness, and folders, file types and images to leave out. The same meanings as in Media Duplicate Manager. |
| R9 | A failed or slow check never stops an upload. |
| R10 | Keep nothing about an image that wasn't uploaded. |
| R11 | Images only. WordPress 6.5 to 7.2, PHP 7.4 and later, WCAG 2.2 AA, and the workspace plugin standard. |

## Won't (for now)

- Checking uploads with no screen to ask on (REST clients, apps, imports, WP-CLI). They go through and are fingerprinted.
- An image dropped onto the featured image button in WordPress 7.2: WordPress uploads it with a function that no plugin can reach. Clicking the button opens the media window, which is checked.
- Videos, documents and audio.
- Recognising a HEIC photo before upload in a browser that can't open HEIC (all but Safari).
- Recognising an image whose file isn't on this server, because another plugin keeps it only on another service. The Settings tab and Site Health say how many there are.
- Cleaning up copies already in the library: that is Media Duplicate Manager's job.
