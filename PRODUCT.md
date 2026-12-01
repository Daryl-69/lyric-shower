# Product

<!-- impeccable:product-schema 1 -->

## Platform

web (Electron overlay on Windows)

## Stack

Electron desktop overlay (user's choice over a browser page), a Python helper for the Windows media session, plain HTML/CSS/JS renderer. No build step.

## Users

One listener at their own Windows PC, often at night, playing music in Apple Music or YouTube Music while working or relaxing, who wants the lyrics on screen as styled, word-synced type.

## Product Purpose

Show the lyrics of whatever is playing, lit word by word in time with the singer, in the look of the Verci/Needle setups seen in Instagram reels, plus an album-coloured screen-edge glow like Lumn. Success: the words land with the singer and the screen looks like those reels.

## Constraints

- Must sync with Apple Music for Windows and YouTube Music in the browser.
- Apple Music for Windows reports no song position; timing is estimated from song start (confirmed 2026-12-01).
- Lyrics come from LRCLIB; no account, no key, no data leaves the PC beyond the song lookup.
- Overlay never takes clicks.
