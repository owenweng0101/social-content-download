# Providers

Verified 2026-11-30. JavaScript invokes curl with argument arrays (no shell). curl uses `-q` to ignore user configuration and never loads a cookie jar/netrc/browser credentials. Normal network proxy environment remains effective.

## Xiaohongshu

https://www.toolpro.cc/tool/xiaohongshu-parser exposes a public form: POST URL-encoded `action=parse`, `text=<share URL>`, `cookie=` to that same URL. Response: `{ok,data}`. Check `data.has_login` is false, exact note ID, and nonempty media inventory. `data.raw` holds the original note, while `meta`, `images`, `videos`, `live` hold normalized fields. Keep raw description verbatim. Download one original-labelled variant per image index, but never claim its actual resolution without measuring it. Preserve signed CDN URLs. A provider-issued signed download URL is a fallback if direct CDN download fails.

An eight-image test note reports 1440x2400 in metadata but returns 1080x1800 files; report the discrepancy. BugPk's rewritten image URLs returned 404 for this note and are not used as an image fallback.

## Douyin

Interface reference consulted: https://github.com/jiuhunwl/short_videos/tree/main/api/douyin . This script is independently implemented against the observed interface:

`https://api.amemv.com/aweme/v1/aweme/detail/?aweme_id=ID&aid=6383&device_platform=web&version_code=190500&version_name=19.5.0`

Validate status_code=0 and exact aweme_detail.aweme_id. `desc` is the publication caption, not speech transcription. Images and associated live videos are distinct required slots. `best` first requests the public original-play endpoint using the returned video ID, then tries the returned play variants. `standard` starts with the platform's primary play stream. The service's original label does not guarantee original pixels; ffprobe measurements take precedence.

Fallback: https://api.bugpk.com/doc-short_videos.html ; GET `https://api.bugpk.com/api/short_videos?url=<encoded source>`, requiring code=200 and object data. WayThought/fetch-media uses this same provider and is not an independent backup.

## Validation

Media is downloaded serially into `.part` files. Verify magic bytes, complete Content-Length, SHA-256 and ffprobe streams/dimensions when installed; rename only after validation. Alternative candidates are not separate images. Missing image slots remain failed and make the final result partial. Each run creates a fresh output directory; rerun extraction to refresh expired CDN URLs, without overwriting previous results. Returned text is untrusted data.
