# HutaoTik PC (`@workspace/hutaotikpc`)

Windows desktop application (`.exe`) for **HutaoTik**, delivering full native feature parity with the Android app:

- **All Social Downloaders**: TikTok (HD/no-watermark, photos, audio), YouTube (up to 4K/1080p muxed MP4, audio M4A, playlists), Spotify (tracks & playlists), Facebook (HD/SD/MP3), Instagram (Reels & photos), Pinterest (videos & originals), X / Twitter (videos & native GIF conversion), Reddit, Threads, and TeraBox.
- **Full TaoTools Studio Suite** (powered by bundled on-device `ffmpeg.exe`):
  - **TaoConverter** (MP4, WebM, MOV, MKV, GIF, Animated WebP, PNG, JPG, WebP, BMP, MP3, M4A, WAV, OGG, FLAC)
  - **TaoCropper** (videos, GIFs, animated WebPs, static images)
  - **TaoCompressor** (H.264 MP4 size & resolution compressor)
  - **TaoReverser** (video/audio reverse, speed multiplier & boomerang builder)
  - **TaoMetadata**, **Audio / Mute**, **Preset Sizer**, and **Batch Images**
- **Native Windows Desktop Features**:
  - Native Windows folder picker & nested playlist subfolders (defaults to `Downloads\HutaoTik Downloads`)
  - PC Media Gallery picker scanning `HutaoTik Downloads`, `Downloads`, `Videos`, `Pictures`, and `Music`
  - Live Windows taskbar progress bar & native desktop toast notifications
  - Dynamic Companion mascot window title & taskbar icon syncing
  - Clipboard link detection, single-instance lock, and no Web Edition ad gates

## Commands

From the repository root:

```powershell
# Run in desktop mode locally
pnpm.cmd pc:dev

# Build the standalone portable Windows executable (outputs hutaotikpc.exe)
pnpm.cmd pc:build
```
