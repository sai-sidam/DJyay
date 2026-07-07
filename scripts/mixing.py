"""Professional DJ mixing constants and calculations."""

from __future__ import annotations

# Standard house-music blend lengths (in bars, 4/4)
CROSSFADE_BARS = 8
MIN_CROSSFADE_BARS = 4
MIN_PLAY_BARS = 8  # minimum full playback before a transition
TEMPO_RAMP_BARS = 16  # bars to ramp incoming rate back to 1.0 after mix
MIN_CROSSFADE_LEAD = 0.5  # seconds buffer before track ends


def bar_duration(bpm: float) -> float:
    return (60.0 / bpm) * 4


def crossfade_duration(track: dict) -> tuple[float, int]:
    """
    Compute crossfade length for a track, adapting bar count to fit shorter tracks.
    Returns (duration_seconds, bars_used).
    """
    bpm = track["bpm"]
    bar = bar_duration(bpm)
    duration = track["duration"]
    intro = track.get("intro_trim", 0.0)
    outro = track.get("outro_trim", 0.0)
    usable = duration - intro - outro

    for bars in range(CROSSFADE_BARS, MIN_CROSSFADE_BARS - 1, -1):
        fade = bar * bars
        play_time = usable - fade
        if play_time >= bar * MIN_PLAY_BARS:
            return round(fade, 3), bars

    bars = MIN_CROSSFADE_BARS
    return round(bar * bars, 3), bars


def compute_crossfade_start(track: dict, fade_duration: float) -> float:
    """Bar-aligned crossfade start with enough room for the full blend."""
    duration = track["duration"]
    outro_trim = track.get("outro_trim", 0.0)
    bpm = track["bpm"]
    beat_grid_offset = track.get("beat_grid_offset", 0.0)

    raw_start = duration - outro_trim
    max_start = duration - fade_duration - MIN_CROSSFADE_LEAD
    raw_start = min(raw_start, max(0.0, max_start))

    bar = bar_duration(bpm)
    bars_from_start = (raw_start - beat_grid_offset) / bar
    snapped = beat_grid_offset + round(bars_from_start) * bar
    snapped = min(snapped, max(0.0, max_start))
    return round(max(0.0, snapped), 3)


def tempo_ramp_duration(bpm: float) -> float:
    return round(bar_duration(bpm) * TEMPO_RAMP_BARS, 3)
