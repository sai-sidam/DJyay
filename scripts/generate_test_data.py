#!/usr/bin/env python3
"""Generate synthetic test tracks for pipeline validation (no YouTube required)."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT / "audio"
DATA_DIR = ROOT / "data"
TRACKS_JSON = DATA_DIR / "tracks.json"

# Known BPM values for validation
TEST_TRACKS = [
    {"id": "test_120", "title": "Test Track 120 BPM", "bpm": 120.0},
    {"id": "test_124", "title": "Test Track 124 BPM", "bpm": 124.0},
    {"id": "test_128", "title": "Test Track 128 BPM", "bpm": 128.0},
]

SR = 22050
DURATION = 30  # seconds — short for fast analysis


def generate_house_beat(bpm: float, duration: float, sr: int) -> np.ndarray:
    """Generate a simple four-on-the-floor beat pattern at the given BPM."""
    n_samples = int(duration * sr)
    t = np.arange(n_samples) / sr
    y = np.zeros(n_samples)

    beat_interval = 60.0 / bpm
    beat_times = np.arange(0, duration, beat_interval)

    for i, bt in enumerate(beat_times):
        idx = int(bt * sr)
        if idx >= n_samples:
            break
        # Kick on every beat, hi-hat on off-beats
        kick_len = min(int(0.05 * sr), n_samples - idx)
        kick = np.sin(2 * np.pi * 60 * np.arange(kick_len) / sr) * np.exp(
            -np.arange(kick_len) / (0.01 * sr)
        )
        y[idx : idx + kick_len] += kick * 0.8

        if i % 2 == 1:
            hat_idx = idx
            hat_len = min(int(0.02 * sr), n_samples - hat_idx)
            hat = np.random.randn(hat_len) * np.exp(-np.arange(hat_len) / (0.005 * sr))
            y[hat_idx : hat_idx + hat_len] += hat * 0.15

    # Add a simple bass tone in A minor for key detection
    bass = 0.1 * np.sin(2 * np.pi * 110 * t)  # A2
    y += bass

    # Normalize
    peak = np.max(np.abs(y))
    if peak > 0:
        y /= peak * 1.1

    return y.astype(np.float32)


def main() -> None:
    AUDIO_DIR.mkdir(exist_ok=True)
    DATA_DIR.mkdir(exist_ok=True)

    records = []
    for track in TEST_TRACKS:
        video_id = track["id"]
        wav_path = AUDIO_DIR / f"{video_id}.wav"
        mp3_path = AUDIO_DIR / f"{video_id}.mp3"

        print(f"Generating {track['title']} ({track['bpm']} BPM)...")
        y = generate_house_beat(track["bpm"], DURATION, SR)
        sf.write(wav_path, y, SR)

        # Convert to mp3 via ffmpeg if available
        if mp3_path.exists():
            mp3_path.unlink()
        result = subprocess.run(
            ["ffmpeg", "-y", "-i", str(wav_path), "-q:a", "2", str(mp3_path)],
            capture_output=True,
        )
        if result.returncode == 0:
            wav_path.unlink()
            audio_file = f"audio/{video_id}.mp3"
        else:
            audio_file = f"audio/{video_id}.wav"

        records.append(
            {
                "id": video_id,
                "file": audio_file,
                "title": track["title"],
                "source_url": f"https://example.com/{video_id}",
                "duration": float(DURATION),
            }
        )

    with open(TRACKS_JSON, "w", encoding="utf-8") as f:
        json.dump(records, f, indent=2)
        f.write("\n")

    print(f"\nGenerated {len(records)} test tracks in audio/")
    print(f"Wrote metadata to data/tracks.json")
    print("\nNext steps:")
    print("  python scripts/analyze.py")
    print("  python scripts/plan.py")
    print("  npm run dev")


if __name__ == "__main__":
    main()
