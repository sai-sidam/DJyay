#!/usr/bin/env python3
"""Module 3 — Set planning: greedy queue ordering with BPM + Camelot key."""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
import os
from typing import Any

from common import DATA_DIR, QUEUE_JSON, ensure_dirs, load_tracks
from mixing import crossfade_duration, compute_crossfade_start, tempo_ramp_duration

W_BPM = 1.0
W_KEY = 4.0


def camelot_distance(a: str, b: str) -> float:
    """Return harmonic distance between two Camelot keys (lower = better)."""
    if a == b:
        return 0.0

    num_a, letter_a = int(a[:-1]), a[-1]
    num_b, letter_b = int(b[:-1]), b[-1]

    if num_a == num_b and letter_a != letter_b:
        return 1.0

    diff = abs(num_a - num_b)
    diff = min(diff, 12 - diff)
    if diff == 1 and letter_a == letter_b:
        return 1.0

    if diff == 2 and letter_a == letter_b:
        return 2.0

    return 3.0 + diff * 0.5


def greedy_order(tracks: list[dict], bpm_only: bool = False) -> list[dict]:
    """Greedy nearest-neighbor ordering by BPM (+ key if not bpm_only)."""
    if not tracks:
        return []

    remaining = list(tracks)
    ordered: list[dict] = []
    current = remaining.pop(0)
    ordered.append(current)

    while remaining:
        best_score = float("inf")
        best_idx = 0

        for i, candidate in enumerate(remaining):
            bpm_dist = abs(current["bpm"] - candidate["bpm"])
            if bpm_only:
                score = bpm_dist
            else:
                key_dist = camelot_distance(current.get("key", "8A"), candidate.get("key", "8A"))
                score = W_BPM * bpm_dist + W_KEY * key_dist

            if score < best_score:
                best_score = score
                best_idx = i

        current = remaining.pop(best_idx)
        ordered.append(current)

    return ordered


def build_queue(ordered: list[dict]) -> list[dict[str, Any]]:
    """Build queue with per-track crossfade timing derived from BPM."""
    queue: list[dict[str, Any]] = []

    for i, track in enumerate(ordered):
        fade_secs, fade_bars = crossfade_duration(track)
        entry: dict[str, Any] = {
            "track_id": track["id"],
            "crossfade_start": compute_crossfade_start(track, fade_secs),
            "crossfade_duration": fade_secs,
            "crossfade_bars": fade_bars,
            "tempo_ramp_duration": tempo_ramp_duration(track["bpm"]),
        }

        if i + 1 < len(ordered):
            next_track = ordered[i + 1]
            entry["incoming_rate_at_start"] = round(track["bpm"] / next_track["bpm"], 4)
        else:
            entry["incoming_rate_at_start"] = 1.0

        queue.append(entry)

    return queue


def save_queue(queue: list[dict[str, Any]]) -> None:
    ensure_dirs()
    fd, tmp_path = tempfile.mkstemp(suffix=".json", dir=DATA_DIR)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(queue, f, indent=2)
            f.write("\n")
        os.replace(tmp_path, QUEUE_JSON)
    except Exception:
        os.unlink(tmp_path)
        raise


def plan(bpm_only: bool = False) -> None:
    tracks = load_tracks()

    analyzed = [t for t in tracks if "bpm" in t and "duration" in t]
    if not analyzed:
        print("No analyzed tracks found. Run analyze.py first.", file=sys.stderr)
        sys.exit(1)

    mode = "BPM-only" if bpm_only else "BPM + key"
    print(f"Planning set ({mode}) for {len(analyzed)} track(s)...")

    ordered = greedy_order(analyzed, bpm_only=bpm_only)
    queue = build_queue(ordered)

    save_queue(queue)

    print(f"\n{'#':<4} {'Title':<36} {'BPM':>6} {'Key':>4} {'Fade':>6} {'Start@':>8}")
    print("-" * 72)
    for i, (track, entry) in enumerate(zip(ordered, queue), 1):
        title = track.get("title", track["id"])[:34]
        fade_label = f"{entry['crossfade_bars']}b"
        print(
            f"{i:<4} {title:<36} {track['bpm']:>6.1f} {track.get('key', '?'):>4} "
            f"{fade_label:>6} {entry['crossfade_start']:>7.1f}s"
        )

    print(f"\nSaved queue ({len(queue)} entries) to data/queue.json")


def main() -> None:
    parser = argparse.ArgumentParser(description="Plan DJ set queue")
    parser.add_argument("--bpm-only", action="store_true", help="Order by BPM only (ignore key)")
    args = parser.parse_args()
    plan(bpm_only=args.bpm_only)


if __name__ == "__main__":
    main()
