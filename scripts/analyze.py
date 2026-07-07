#!/usr/bin/env python3
"""Module 2 — Audio analysis: BPM, key, beat grid, trim points."""

from __future__ import annotations

import argparse
import sys
from datetime import datetime, timezone
from pathlib import Path

import librosa
import numpy as np

from common import ROOT, ensure_dirs, load_tracks, save_tracks

# Krumhansl-Schmuckler major/minor key profiles
MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])

PITCH_CLASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

# Camelot wheel mapping: (pitch_class_index, is_minor) -> Camelot code
# Minor keys: A=8, E=9, B=10, F#=11, C#=12, G#=1, D#=2, A#=3, F=4, C=5, G=6, D=7
# Major keys: B=1, F#=2, C#=3, G#=4, D#=5, A#=6, F=7, C=8, G=9, D=10, A=11, E=12
CAMELOT_MINOR = {8: "8A", 9: "9A", 10: "10A", 11: "11A", 0: "12A", 1: "1A", 2: "2A", 3: "3A", 4: "4A", 5: "5A", 6: "6A", 7: "7A"}
CAMELOT_MAJOR = {11: "1B", 6: "2B", 1: "3B", 8: "4B", 3: "5B", 10: "6B", 5: "7B", 0: "8B", 7: "9B", 2: "10B", 9: "11B", 4: "12B"}


def estimate_bpm(y: np.ndarray, sr: int) -> tuple[float, float]:
    """Return (bpm, beat_grid_offset) using librosa beat tracking."""
    tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr, units="frames")
    bpm = float(np.atleast_1d(tempo)[0])

    # Handle half/double tempo ambiguity for house music range
    while bpm < 80:
        bpm *= 2
    while bpm > 180:
        bpm /= 2

    beat_times = librosa.frames_to_time(beat_frames, sr=sr)
    beat_grid_offset = float(beat_times[0]) if len(beat_times) > 0 else 0.0

    return round(bpm, 1), beat_grid_offset


def estimate_key(y: np.ndarray, sr: int) -> str:
    """Estimate musical key using Krumhansl-Schmuckler, return Camelot notation."""
    chroma = librosa.feature.chroma_cqt(y=y, sr=sr)
    chroma_mean = np.mean(chroma, axis=1)

    best_corr = -1.0
    best_key = "8A"

    for shift in range(12):
        rolled = np.roll(chroma_mean, -shift)
        major_corr = np.corrcoef(rolled, MAJOR_PROFILE)[0, 1]
        minor_corr = np.corrcoef(rolled, MINOR_PROFILE)[0, 1]

        if major_corr > best_corr:
            best_corr = major_corr
            best_key = CAMELOT_MAJOR.get(shift, "8B")
        if minor_corr > best_corr:
            best_corr = minor_corr
            best_key = CAMELOT_MINOR.get(shift, "8A")

    return best_key


def estimate_trim_points(y: np.ndarray, sr: int, bpm: float) -> tuple[float, float]:
    """Detect intro/outro trim as seconds of low-energy content at start/end."""
    hop_length = 1024
    rms = librosa.feature.rms(y=y, hop_length=hop_length)[0]
    rms_db = librosa.amplitude_to_db(rms, ref=np.max)

    threshold_db = -40.0
    bar_duration = (60.0 / bpm) * 4  # 4/4
    bar_frames = max(1, int(bar_duration * sr / hop_length))

    # Intro: find first frame above threshold, add one bar buffer
    above = np.where(rms_db > threshold_db)[0]
    if len(above) == 0:
        intro_trim = 0.0
    else:
        intro_frame = above[0]
        intro_trim = max(0.0, librosa.frames_to_time(intro_frame, sr=sr, hop_length=hop_length) - bar_duration)

    # Outro: find last frame above threshold, add one bar buffer
    if len(above) == 0:
        outro_trim = 0.0
    else:
        outro_frame = above[-1]
        outro_time = librosa.frames_to_time(outro_frame, sr=sr, hop_length=hop_length)
        duration = librosa.get_duration(y=y, sr=sr)
        outro_trim = max(0.0, duration - outro_time - bar_duration)

    return round(intro_trim, 2), round(outro_trim, 2)


def analyze_file(path: Path) -> dict:
    """Analyze a single audio file and return analysis fields."""
    print(f"  Loading {path.name}...")
    y, sr = librosa.load(path, sr=22050, mono=True)
    duration = float(librosa.get_duration(y=y, sr=sr))

    bpm, beat_grid_offset = estimate_bpm(y, sr)
    key = estimate_key(y, sr)
    intro_trim, outro_trim = estimate_trim_points(y, sr, bpm)

    return {
        "bpm": bpm,
        "key": key,
        "duration": round(duration, 2),
        "beat_grid_offset": round(beat_grid_offset, 3),
        "intro_trim": intro_trim,
        "outro_trim": outro_trim,
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
    }


def is_analyzed(track: dict) -> bool:
    return all(k in track for k in ("bpm", "key", "beat_grid_offset", "intro_trim", "outro_trim"))


def analyze(force: bool = False, track_id: str | None = None) -> None:
    ensure_dirs()
    tracks = load_tracks()

    if not tracks:
        print("No tracks in data/tracks.json. Run ingest.py first.", file=sys.stderr)
        sys.exit(1)

    targets = tracks
    if track_id:
        targets = [t for t in tracks if t.get("id") == track_id]
        if not targets:
            print(f"Track id '{track_id}' not found.", file=sys.stderr)
            sys.exit(1)

    print(f"Analyzing {len(targets)} track(s)...")
    print(f"{'Title':<40} {'BPM':>6} {'Key':>4} {'Intro':>7} {'Outro':>7} {'Duration':>9}")
    print("-" * 80)

    for track in targets:
        tid = track["id"]
        if is_analyzed(track) and not force:
            print(f"  [skip] {track.get('title', tid)} (already analyzed)")
            continue

        file_rel = track.get("file")
        if not file_rel:
            print(f"  [skip] {tid}: no file path", file=sys.stderr)
            continue

        path = ROOT / file_rel
        if not path.exists():
            print(f"  [skip] {tid}: file not found at {path}", file=sys.stderr)
            continue

        result = analyze_file(path)
        track.update(result)

        title = track.get("title", tid)[:38]
        print(
            f"  {title:<40} {result['bpm']:>6.1f} {result['key']:>4} "
            f"{result['intro_trim']:>7.1f} {result['outro_trim']:>7.1f} {result['duration']:>9.1f}"
        )

    save_tracks(tracks)
    analyzed_count = sum(1 for t in tracks if is_analyzed(t))
    print(f"\n{analyzed_count}/{len(tracks)} track(s) analyzed. Saved to data/tracks.json")


def main() -> None:
    parser = argparse.ArgumentParser(description="Analyze tracks for BPM, key, beat grid")
    parser.add_argument("--force", action="store_true", help="Re-analyze even if already done")
    parser.add_argument("--id", dest="track_id", help="Analyze a single track by video ID")
    args = parser.parse_args()
    analyze(force=args.force, track_id=args.track_id)


if __name__ == "__main__":
    main()
