# OpenPaper L and OpenPaper 7: what the frame expects

Findings from reading the offline firmware source, `paperlesspaper/paperlesspaper-firmware-offline` at commit `9bc585d` (2026-11-16). Line references are to `src/main.cpp` and `src/epaper_display.cpp` at that commit. Re-check them when you upgrade the firmware.

Both frames run the same firmware, built for one panel or the other, and everything here holds for both unless it says otherwise. What is said about the OpenPaper L has been checked on a real one, except where noted. **The OpenPaper 7 has only been read about in the source, not tried.**

## Which firmware

The frame ships with **cloud firmware**. It gets images from paperlesspaper's AWS IoT backend over MQTT, and you can't point it at your own URL. This project needs the **offline firmware**, which downloads an image from a URL you set:

- Repository: https://github.com/paperlesspaper/paperlesspaper-firmware-offline
- Flashing and settings: https://paperlesspaper.github.io/paperlesspaper-firmware-offline/ (Web Bluetooth or Web Serial, so Chrome, Edge or Opera). The UI is in German.
- **Back up the certificate partition before flashing.** It holds the device's cloud certificates. Erasing all of flash or uploading a filesystem image deletes them, and only paperlesspaper support can reissue them, so without a backup there's no way back to the cloud firmware.

Not used here: paperlesspaper also has a cloud "Open Integration" API (https://docs.paperlesspaper.de) where their cloud screenshots a page you host. It works with the stock firmware but depends on their service.

## Display

| | OpenPaper L | OpenPaper 7 |
|---|---|---|
| In the firmware | `epd13` | `epd7` |
| Panel | 13.3" Spectra 6 (EL133UF3), driven by 2 controllers of 600×1600 each | 7.3" Spectra 6 |
| Raster (`IMG_WIDTH`/`IMG_HEIGHT` in `epaper_display.h`) | **1200 × 1600, portrait**. The product page's "1600×1200" is the same panel described landscape | **800 × 480, landscape** |
| Colours | black, white, red, yellow, blue and green | the same |

Pixel codes (`acep_palette` in `main.cpp`; the web UI's `SPECTRA_COLOR_INDICES`):

| code | colour | device RGB | roughly how it looks on the panel |
|---|---|---|---|
| 0 | black | `#000000` | `#1f2226` |
| 1 | blue | `#0000ff` | `#416ce1` |
| 2 | green | `#00ff00` | `#067406` |
| 3 | red | `#ff0000` | `#ea4843` |
| 4 | *(unused)* | | |
| 5 | yellow | `#ffff00` | `#dbd529` |
| 6 | white | `#ffffff` | `#d6d6d6` |

The "panel" column comes from the web UI's `spectra6Custom` palette. We use it only for previews.

## Image format we serve

`convertBmp()` passes a BMP through untouched (no dithering) when **all** of these hold:

- uncompressed (`BI_RGB`), 4 bits per pixel
- top-down: the header height is **negative** (`-1600`, `-480`)
- exactly the size of the raster: 1200 × 1600, or 800 × 480

The pixel bytes are then copied to flash, and `showImage` streams them to the panel controllers. Each nibble is a pixel code from the table above, **high nibble = left pixel**, 600 bytes per row (400 on the OpenPaper 7), so no row padding. The BMP colour table is ignored on this path. We still fill it so desktop viewers show something sensible. `src/device/bmp.ts` mirrors `buildBmp()` from the web UI, and `test/device.test.ts` checks every one of these conditions.

Anything else (24/32-bit BMP, other sizes, baseline JPEG) gets dithered on the device. PNG isn't supported. Progressive JPEG decodes at 1/8 resolution. Max file size is 6 MB.

## HTTP contract

**Request.** The firmware sends `GET <downloadUrl>`:

- The URL can be at most **128 characters**. Both `http://` and `https://` work, but **TLS certificates are not verified**.
- Optional Basic auth (`httpAuthUser` / `httpAuthPassword`).
- HTTP timeout is 10 s (`http.setTimeout(10000)`), so serve pre-rendered bytes rather than rendering while the frame waits.
- Headers are not forwarded across redirects, except an http→https 301.

**Telemetry headers** sent on every image request (`addTelemetryHeaders`):

| header | example |
|---|---|
| `X-OpenPaper-Battery-Millivolts` | `5120`, measured before WiFi is switched on |
| `X-OpenPaper-USB-Connected` | `0` / `1` |
| `X-OpenPaper-Charging` | `0` / `1` (charger mode only) |
| `X-OpenPaper-Firmware-Version` | `0.1.35` |
| `X-OpenPaper-Display` | `epd7` / `epd13` |
| `X-OpenPaper-Wakeup` | `timer` / `button` / `motion` / `reset` |
| `X-OpenPaper-WiFi-RSSI` | dBm |
| `X-OpenPaper-Orientation` | `0`–`3`, see [below](#which-way-up) |

Below 4.0 V on 4×AA without USB, the frame skips updates.

**Caching:**

- The frame stores the `ETag` (preferred) or `Last-Modified` it receives, at most 128 characters.
- On the next wake it sends `If-None-Match` / `If-Modified-Since`.
- A `304`, or a `200` with the same validator, skips the download and the panel refresh. That saves battery and avoids a visible flash.
- So keep the ETag stable when the image hasn't changed. Our render is deterministic and the ETag is a hash of the BMP.

**Next wake:**

- Response header `X-OpenPaper-Sleep-Seconds: N` with 60 ≤ N ≤ 86400. It's honoured on `200` and on `304`.
- Without the header, the frame sleeps for its configured `timeout` (default 1 h).
- After a failed download it retries after 5 min, 15 min, 1 h, then at the normal interval.

**Settings JSON** (optional, `fetchRemoteSettings`). We serve it as `/settings.json` from `src/device/settings.ts`; how to use it is in [deploy.md](deploy.md#changing-the-frames-own-settings).

- The frame fetches it on each wake, before the image, with the same telemetry headers. At most 4 KB.
- Keys: `timeout`, `downloadUrl`, `httpAuthUser`, `httpAuthPassword`, `motionWakeup`, `autoRotation`, `chargerMode`. We offer `downloadUrl`, `httpAuthPassword`, `motionWakeup` and `autoRotation`.
- Keys that are missing or of the wrong type are ignored, and strings over 128 characters too. What was applied is stored on the frame, so it already holds for the image request of the same wake.
- The Basic login is sent only if the file has the same protocol, host and port as `downloadUrl`. Its own address can only be changed over Bluetooth.
- `ETag` and `304` work as for the image. Any other answer is ignored, and the image is fetched as usual.

## Which way up

With `autoRotation` on (the default), the frame reads its accelerometer at every wake and sends the side it stands on:

| `X-OpenPaper-Orientation` | how it stands | what the firmware does with the picture |
|---|---|---|
| `1` | upright | nothing |
| `3` | upright, turned over | half a turn |
| `0` | on its long side | nothing |
| `2` | on the other long side | half a turn |
| not sent | the sensor gave no reading | nothing |

- What the frame shows can be set for each of the four (`src/shows.ts`), so it can be turned upside down to show something else. `2` and `3` show the same as `0` and `1` until they are set.
- The side is only read when the frame wakes. For it to react to being turned, `motionWakeup` has to be on.
- **The firmware never makes a quarter turn.** So we do (`src/device/orientation.ts`): on the L for `0` and `2`, on the OpenPaper 7, whose raster lies down, for `1` and `3`. The image that is sent always has the size of the raster.
- Which of the two long sides is `0` can't be read from the source. We take the left side of the upright picture to be up, which fits how the firmware turns its own text on the OpenPaper 7, but it has not been checked on a frame. If a landscape board hangs upside down, change `LANDSCAPE_OVER` in `orientation.ts`.
- That `1` and `3` are the upright sides on the OpenPaper 7 too is taken from the L.
- `0` is also what a frame **lying flat** sends, because it is the value the firmware starts from. So a frame on a table gets the landscape board.
- The firmware skips drawing when the ETag is the one it has, also when it has been turned over since. So the ETag for `2` and `3` ends in `-over`, also when the image is the same.
- With `autoRotation` off the side is still sent, but the firmware leaves the picture alone, and we always send the upright board.

## Frame settings to use

In the offline firmware web UI:

- WiFi: your network.
- Download URL: `https://<worker>.<subdomain>.workers.dev/frame.bmp` (keep it ≤ 128 chars)
- Settings JSON URL: `https://<worker>.<subdomain>.workers.dev/settings.json`, on the same host as the image
- HTTP user: which frame it is, such as `kitchen`. HTTP password: `FRAME_PASSWORD`
- Timeout: anything. The server's `X-OpenPaper-Sleep-Seconds` overrides it after the first fetch.

## Which frame gets what

`X-OpenPaper-Display` says which frame is asking, and the answer is an image for that one. A request without it is taken to come from an L. Which one of several it is, the user name of its login says. All use the same addresses and the same password, and each gets its own image, wake times and settings file. An L and a 7 with the same user name are still told apart: the second to call is given a name of its own, such as `kitchen-7`.

A frame that has not asked for anything in 30 days is not drawn for any more. When it comes back, it first gets the image it had, and the new one at the wake after that.
