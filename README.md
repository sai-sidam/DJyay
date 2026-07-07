# DJyay

An autonomous DJ that takes a YouTube playlist of house music and plays it as a continuous, beatmatched set — no mixing required.

## Quick start

```bash
# Setup (once)
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt yt-dlp
npm install

# Run everything — test tracks
python scripts/run.py --test --serve

# Run everything — real playlist
python scripts/run.py "https://youtube.com/playlist?list=..." --serve
```

That's it. One command ingests, analyzes, plans the set, and opens the player. Tap **Start DJ Set** once (browser audio policy), then the set runs itself.

## What it does automatically

- **Downloads** tracks from YouTube (cached locally, skips re-downloads)
- **Analyzes** BPM, musical key (Camelot), beat grid, intro/outro trim points
- **Orders** the set by BPM proximity + harmonic key compatibility
- **Crossfades** using bar-length blends (8 bars by default, shorter on brief tracks)
- **Beatmatches** transitions via playback-rate adjustment, then ramps back to normal tempo
- **Aligns** mix points to bar boundaries on the beat grid

No crossfade sliders, no skip buttons, no manual queue editing.

## Mixing logic

Crossfade duration is computed per track from its BPM:

| Parameter | Value |
|-----------|-------|
| Default blend | 8 bars (~16s at 120 BPM) |
| Minimum blend | 4 bars (auto-used on short tracks) |
| Tempo ramp after mix | 16 bars back to native speed |
| Crossfade curve | Equal-power (no volume dip) |

These values live in [`scripts/mixing.py`](scripts/mixing.py) and are written into `data/queue.json` at plan time.

## Prerequisites

- **Python 3.11+**
- **ffmpeg** — `brew install ffmpeg`
- **yt-dlp** — `brew install yt-dlp` (keep updated; needs Node.js for YouTube)
- **Node.js 18+**

## Project structure

```
scripts/
  run.py          One-command pipeline (ingest → analyze → plan)
  ingest.py       YouTube download
  analyze.py      BPM / key / beat grid analysis
  plan.py         Set ordering + mix timing
  mixing.py       Professional mix constants
src/              Autonomous Web Audio playback engine
audio/            Cached downloads
data/             tracks.json + queue.json
```

## Individual scripts

If you need to re-run a step:

```bash
python scripts/ingest.py "https://youtube.com/playlist?list=..."
python scripts/analyze.py          # add --force to re-analyze
python scripts/plan.py             # add --bpm-only to ignore key
npm run dev
```
