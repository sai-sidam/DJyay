"""Shared utilities for DJyay Python scripts."""

from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT / "audio"
DATA_DIR = ROOT / "data"
TRACKS_JSON = DATA_DIR / "tracks.json"
QUEUE_JSON = DATA_DIR / "queue.json"


def ensure_dirs() -> None:
    AUDIO_DIR.mkdir(exist_ok=True)
    DATA_DIR.mkdir(exist_ok=True)


def require_tool(name: str) -> None:
    if shutil.which(name) is None:
        print(f"Error: '{name}' not found on PATH.", file=sys.stderr)
        print(f"Install it and retry.", file=sys.stderr)
        sys.exit(1)


def load_tracks() -> list[dict[str, Any]]:
    if not TRACKS_JSON.exists():
        return []
    with open(TRACKS_JSON, encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, list):
        raise ValueError("tracks.json must be a JSON array")
    return data


def save_tracks(tracks: list[dict[str, Any]]) -> None:
    ensure_dirs()
    fd, tmp_path = tempfile.mkstemp(suffix=".json", dir=DATA_DIR)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(tracks, f, indent=2)
            f.write("\n")
        os.replace(tmp_path, TRACKS_JSON)
    except Exception:
        os.unlink(tmp_path)
        raise


def upsert_track(tracks: list[dict[str, Any]], record: dict[str, Any]) -> list[dict[str, Any]]:
    track_id = record["id"]
    for i, t in enumerate(tracks):
        if t.get("id") == track_id:
            merged = {**t, **record}
            tracks[i] = merged
            return tracks
    tracks.append(record)
    return tracks


def track_by_id(tracks: list[dict[str, Any]], track_id: str) -> dict[str, Any] | None:
    for t in tracks:
        if t.get("id") == track_id:
            return t
    return None
