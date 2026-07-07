export interface Track {
  id: string;
  file: string;
  title: string;
  source_url?: string;
  bpm: number;
  key: string;
  duration: number;
  beat_grid_offset: number;
  intro_trim: number;
  outro_trim: number;
  analyzed_at?: string;
}

export interface QueueEntry {
  track_id: string;
  crossfade_start: number;
  crossfade_duration: number;
  crossfade_bars: number;
  tempo_ramp_duration: number;
  incoming_rate_at_start: number;
}

export type EngineState = "idle" | "playing" | "crossfading";

export interface EngineStatus {
  state: EngineState;
  currentIndex: number;
  position: number;
  timeUntilCrossfade: number | null;
  activeDeck: "A" | "B";
  /** Absolute BPM difference between outgoing and incoming track during a transition. */
  bpmGap: number | null;
  testMode: boolean;
}

export function isTrack(obj: unknown): obj is Track {
  if (typeof obj !== "object" || obj === null) return false;
  const t = obj as Record<string, unknown>;
  return (
    typeof t.id === "string" &&
    typeof t.file === "string" &&
    typeof t.title === "string" &&
    typeof t.bpm === "number" &&
    typeof t.key === "string" &&
    typeof t.duration === "number"
  );
}

export function parseTracks(data: unknown): Track[] {
  if (!Array.isArray(data)) throw new Error("tracks.json must be an array");
  const tracks = data.filter(isTrack);
  if (tracks.length === 0) throw new Error("No valid tracks found");
  return tracks;
}

export function parseQueue(data: unknown): QueueEntry[] {
  if (!Array.isArray(data)) throw new Error("queue.json must be an array");
  return data as QueueEntry[];
}

export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function barDuration(bpm: number): number {
  return (60 / bpm) * 4;
}

export function snapToBeat(
  time: number,
  bpm: number,
  beatGridOffset: number
): number {
  const bar = barDuration(bpm);
  const t = Math.max(0, time);
  // Before the first detected beat, start at the beat grid offset (never negative)
  if (t <= beatGridOffset) {
    return Math.max(0, beatGridOffset);
  }
  const bars = (t - beatGridOffset) / bar;
  return beatGridOffset + Math.round(bars) * bar;
}

/** Fallback if queue entry lacks planned crossfade duration (legacy data). */
export function fallbackCrossfadeDuration(bpm: number, trackDuration: number): number {
  const bar = barDuration(bpm);
  const ideal = bar * 8;
  const max = trackDuration - bar * 8 - 0.5;
  return Math.max(bar * 4, Math.min(ideal, max));
}
