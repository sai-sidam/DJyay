#!/usr/bin/env python3
"""Module 1 — YouTube playlist ingestion via yt-dlp."""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

from common import (
    AUDIO_DIR,
    ensure_dirs,
    load_tracks,
    require_tool,
    save_tracks,
    upsert_track,
)


def _yt_dlp_base_cmd() -> list[str]:
    """Build yt-dlp command with JS runtime for YouTube extraction."""
    cmd = ["yt-dlp"]
    node = shutil.which("node")
    if node:
        cmd.extend(["--js-runtimes", f"node:{node}"])
        cmd.extend(["--remote-components", "ejs:github"])
    return cmd


def fetch_playlist_entries(url: str) -> list[dict]:
    """Return flat playlist entries with id, title, duration, webpage_url."""
    cmd = _yt_dlp_base_cmd() + [
        "--flat-playlist",
        "--dump-single-json",
        url,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        print(result.stderr, file=sys.stderr)
        sys.exit(1)

    data = json.loads(result.stdout)
    entries: list[dict] = []

    if "entries" in data:
        for entry in data["entries"]:
            if entry is None:
                continue
            entries.append(_normalize_entry(entry))
    else:
        entries.append(_normalize_entry(data))

    return entries


def _normalize_entry(entry: dict) -> dict:
    return {
        "id": entry["id"],
        "title": entry.get("title", "Unknown"),
        "duration": entry.get("duration"),
        "source_url": entry.get("webpage_url") or entry.get("url") or f"https://www.youtube.com/watch?v={entry['id']}",
    }


def download_track(video_id: str, source_url: str) -> Path:
    """Download a single track as mp3. Returns path to audio file."""
    out_path = AUDIO_DIR / f"{video_id}.mp3"
    if out_path.exists() and out_path.stat().st_size > 0:
        print(f"  [cached] {video_id}.mp3")
        return out_path

    print(f"  [download] {video_id}...")
    cmd = _yt_dlp_base_cmd() + [
        "--extract-audio",
        "--audio-format", "mp3",
        "--audio-quality", "0",
        "--output", str(AUDIO_DIR / f"{video_id}.%(ext)s"),
        source_url,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        print(result.stderr, file=sys.stderr)
        sys.exit(1)

    if not out_path.exists():
        # yt-dlp may leave a different extension briefly; find the file
        candidates = list(AUDIO_DIR.glob(f"{video_id}.*"))
        if not candidates:
            print(f"Error: download failed for {video_id}", file=sys.stderr)
            sys.exit(1)
        out_path = candidates[0]

    return out_path


def ingest(url: str) -> None:
    require_tool("yt-dlp")
    require_tool("ffmpeg")
    ensure_dirs()

    print(f"Fetching playlist: {url}")
    entries = fetch_playlist_entries(url)
    print(f"Found {len(entries)} track(s)")

    tracks = load_tracks()

    for entry in entries:
        video_id = entry["id"]
        source_url = entry["source_url"]
        audio_path = download_track(video_id, source_url)

        record = {
            "id": video_id,
            "file": f"audio/{audio_path.name}",
            "title": entry["title"],
            "source_url": source_url,
        }
        if entry.get("duration") is not None:
            record["duration"] = float(entry["duration"])

        tracks = upsert_track(tracks, record)
        print(f"  ✓ {entry['title']}")

    save_tracks(tracks)
    print(f"\nSaved {len(tracks)} track(s) to data/tracks.json")


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest a YouTube playlist")
    parser.add_argument("url", help="YouTube playlist or video URL")
    args = parser.parse_args()
    ingest(args.url)


if __name__ == "__main__":
    main()
