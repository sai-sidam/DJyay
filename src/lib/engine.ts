/**
 * Two-deck autonomous mixer.
 * AudioContext is created on start() (user gesture required by browsers).
 */

import { Deck } from "./deck";
import { equalPowerGains } from "./crossfade";
import {
  fallbackCrossfadeDuration,
  snapToBeat,
  type EngineState,
  type EngineStatus,
  type QueueEntry,
  type Track,
} from "./types";

const CROSSFADE_STEPS = 64;
const PRELOAD_AT_PROGRESS = 0.5;
const DEFAULT_TEST_LEAD_IN = 5;

export interface EngineCallbacks {
  onStateChange?: (state: EngineState) => void;
  onTrackChange?: (index: number) => void;
  onTick?: (status: EngineStatus) => void;
}

export class Engine {
  private ctx: AudioContext | null = null;
  private deckA: Deck | null = null;
  private deckB: Deck | null = null;
  private activeDeck: "A" | "B" = "A";

  private tracks: Track[] = [];
  private queue: QueueEntry[] = [];
  private trackMap = new Map<string, Track>();
  private rawAudio = new Map<string, ArrayBuffer>();
  private buffers = new Map<string, AudioBuffer>();

  private currentIndex = 0;
  private state: EngineState = "idle";
  private crossfadeEndTime: number | null = null;
  private rafId: number | null = null;
  private preloadedIndex: number | null = null;

  /** Dev/testing: start each track near its crossfade point. */
  private testMode = false;
  private testLeadIn = DEFAULT_TEST_LEAD_IN;

  private callbacks: EngineCallbacks;

  constructor(callbacks: EngineCallbacks = {}) {
    this.callbacks = callbacks;
  }

  setTestMode(enabled: boolean): void {
    this.testMode = enabled;
  }

  isTestMode(): boolean {
    return this.testMode;
  }

  setTestLeadIn(seconds: number): void {
    this.testLeadIn = Math.max(1, Math.min(30, seconds));
  }

  getTestLeadIn(): number {
    return this.testLeadIn;
  }

  /** Load track metadata only — no audio decoding until start(). */
  load(tracks: Track[], queue: QueueEntry[]): void {
    this.tracks = tracks;
    this.queue = queue;
    this.trackMap.clear();
    for (const t of tracks) {
      this.trackMap.set(t.id, t);
    }
  }

  private async ensureAudio(): Promise<AudioContext> {
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        await this.ctx.resume();
      }
      return this.ctx;
    }

    this.ctx = new AudioContext();
    this.deckA = new Deck(this.ctx);
    this.deckB = new Deck(this.ctx);

    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }

    return this.ctx;
  }

  private crossfadeDurationForEntry(entry: QueueEntry, track: Track): number {
    return (
      entry.crossfade_duration ??
      fallbackCrossfadeDuration(track.bpm, track.duration)
    );
  }

  private tempoRampDurationForEntry(entry: QueueEntry, track: Track): number {
    return entry.tempo_ramp_duration ?? (60 / track.bpm) * 4 * 16;
  }

  private introOffset(track: Track): number {
    return snapToBeat(
      track.intro_trim ?? 0,
      track.bpm,
      track.beat_grid_offset ?? 0
    );
  }

  /** Seconds before crossfade_start where test playback should begin. */
  private preCrossfadePosition(entry: QueueEntry, track: Track): number {
    const intro = this.introOffset(track);
    const target = entry.crossfade_start - this.testLeadIn;
    return Math.max(intro, Math.max(0, target));
  }

  /** Where the active outgoing deck should begin for the current queue index. */
  private playbackStartOffset(
    entry: QueueEntry,
    track: Track,
    index: number
  ): number {
    const intro = this.introOffset(track);
    if (!this.testMode || index >= this.queue.length - 1) {
      return intro;
    }
    return this.preCrossfadePosition(entry, track);
  }

  private getNextTrack(index: number): Track | undefined {
    const entry = this.queue[index + 1];
    return entry ? this.trackMap.get(entry.track_id) : undefined;
  }

  private bpmGapForTransition(): number | null {
    if (this.state !== "crossfading") return null;
    const current = this.getCurrentTrack();
    const next = this.getNextTrack(this.currentIndex);
    if (!current || !next) return null;
    return Math.round(Math.abs(current.bpm - next.bpm) * 10) / 10;
  }

  private async fetchRawAudio(trackId: string): Promise<ArrayBuffer> {
    const cached = this.rawAudio.get(trackId);
    if (cached) return cached;

    const track = this.trackMap.get(trackId);
    if (!track) throw new Error(`Unknown track: ${trackId}`);

    const response = await fetch(`/${track.file}`);
    if (!response.ok) {
      throw new Error(`Failed to load ${track.file} (${response.status})`);
    }
    const data = await response.arrayBuffer();
    this.rawAudio.set(trackId, data);
    return data;
  }

  private async preloadTrack(index: number): Promise<void> {
    if (!this.ctx) return;
    if (index < 0 || index >= this.queue.length) return;

    const entry = this.queue[index];
    if (this.buffers.has(entry.track_id)) return;

    const raw = await this.fetchRawAudio(entry.track_id);
    const audioBuffer = await this.ctx.decodeAudioData(raw.slice(0));
    this.buffers.set(entry.track_id, audioBuffer);
    this.preloadedIndex = index;
  }

  private getActiveDeck(): Deck {
    if (!this.deckA || !this.deckB) throw new Error("Audio not initialized");
    return this.activeDeck === "A" ? this.deckA : this.deckB;
  }

  private getInactiveDeck(): Deck {
    if (!this.deckA || !this.deckB) throw new Error("Audio not initialized");
    return this.activeDeck === "A" ? this.deckB : this.deckA;
  }

  private getCurrentTrack(): Track | undefined {
    const entry = this.queue[this.currentIndex];
    return entry ? this.trackMap.get(entry.track_id) : undefined;
  }

  private setState(state: EngineState): void {
    this.state = state;
    this.callbacks.onStateChange?.(state);
  }

  private buildStatus(
    position: number,
    timeUntilCrossfade: number | null
  ): EngineStatus {
    return {
      state: this.state,
      currentIndex: this.currentIndex,
      position,
      timeUntilCrossfade,
      activeDeck: this.activeDeck,
      bpmGap: this.bpmGapForTransition(),
      testMode: this.testMode,
    };
  }

  /** Seek the active deck to just before the planned crossfade point. */
  async skipToNextTransition(): Promise<void> {
    if (this.state !== "playing") return;
    if (this.currentIndex >= this.queue.length - 1) return;

    const ctx = await this.ensureAudio();
    const entry = this.queue[this.currentIndex];
    const track = this.getCurrentTrack();
    if (!entry || !track) return;

    const target = this.preCrossfadePosition(entry, track);
    const deck = this.getActiveDeck();
    const now = ctx.currentTime;
    deck.seekTo(now, target);

    if (this.currentIndex + 1 < this.queue.length) {
      await this.preloadTrack(this.currentIndex + 1);
    }
  }

  /** After a crossfade in test mode, jump to the pre-crossfade window on the new track. */
  private seekActiveToTestPosition(): void {
    if (!this.ctx || !this.testMode) return;
    if (this.currentIndex >= this.queue.length - 1) return;

    const entry = this.queue[this.currentIndex];
    const track = this.getCurrentTrack();
    if (!entry || !track) return;

    const target = this.preCrossfadePosition(entry, track);
    const deck = this.getActiveDeck();
    const now = this.ctx.currentTime;
    deck.seekTo(now, target);

    if (this.currentIndex + 1 < this.queue.length) {
      this.preloadTrack(this.currentIndex + 1).catch(console.error);
    }
  }

  async start(): Promise<void> {
    if (this.queue.length === 0) {
      throw new Error("No tracks in queue");
    }
    if (this.state !== "idle") return;

    const ctx = await this.ensureAudio();

    const entry = this.queue[this.currentIndex];
    const track = this.getCurrentTrack();
    if (!track) throw new Error("No track at index 0");

    await this.preloadTrack(this.currentIndex);
    const buf = this.buffers.get(track.id);
    if (!buf) throw new Error(`Could not decode ${track.title}`);

    const deck = this.getActiveDeck();
    deck.load(buf);

    const startOffset = this.playbackStartOffset(
      entry,
      track,
      this.currentIndex
    );
    const now = ctx.currentTime + 0.05;
    deck.setGain(1, now);
    deck.play(now, startOffset, 1);

    this.setState("playing");
    this.callbacks.onTrackChange?.(this.currentIndex);
    this.startTickLoop();

    if (this.queue.length > 1) {
      this.preloadTrack(this.currentIndex + 1).catch(console.error);
    }
  }

  private async beginCrossfade(now: number): Promise<void> {
    if (this.state === "crossfading") return;
    if (this.currentIndex >= this.queue.length - 1) return;

    const nextIndex = this.currentIndex + 1;
    const nextEntry = this.queue[nextIndex];
    const nextTrack = this.trackMap.get(nextEntry.track_id);
    const currentTrack = this.getCurrentTrack();
    const currentEntry = this.queue[this.currentIndex];

    if (!nextTrack || !currentTrack) return;

    if (!this.buffers.has(nextTrack.id)) {
      await this.preloadTrack(nextIndex);
    }
    const nextBuffer = this.buffers.get(nextTrack.id);
    if (!nextBuffer) return;

    const outgoing = this.getActiveDeck();
    const incoming = this.getInactiveDeck();
    incoming.load(nextBuffer);

    const matchedRate = currentEntry.incoming_rate_at_start ?? 1;
    const fadeDuration = this.crossfadeDurationForEntry(currentEntry, currentTrack);
    const rampDuration = this.tempoRampDurationForEntry(currentEntry, nextTrack);

    const incomingOffset = snapToBeat(
      nextTrack.intro_trim ?? 0,
      nextTrack.bpm,
      nextTrack.beat_grid_offset ?? 0
    );

    outgoing.cancelGainAutomation(now);
    incoming.cancelGainAutomation(now);

    incoming.play(now, incomingOffset, matchedRate);
    incoming.setGain(0, now);

    this.crossfadeEndTime = now + fadeDuration;
    this.setState("crossfading");

    for (let i = 0; i <= CROSSFADE_STEPS; i++) {
      const t = i / CROSSFADE_STEPS;
      const time = now + t * fadeDuration;
      const gains = equalPowerGains(t);
      outgoing.setGain(gains.gainA, time);
      incoming.setGain(gains.gainB, time);
    }

    const rampStart = now + fadeDuration;
    incoming.rampRate(1.0, rampStart, rampDuration);
  }

  private completeCrossfade(): void {
    if (!this.ctx) return;

    const outgoing = this.getActiveDeck();
    const incoming = this.getInactiveDeck();
    const now = this.ctx.currentTime;

    outgoing.stop(now);
    outgoing.setGain(0, now);

    incoming.cancelGainAutomation(now);
    incoming.setGain(1, now);

    this.activeDeck = this.activeDeck === "A" ? "B" : "A";
    this.currentIndex++;
    this.crossfadeEndTime = null;

    this.setState("playing");
    this.callbacks.onTrackChange?.(this.currentIndex);

    if (this.testMode) {
      this.seekActiveToTestPosition();
    } else if (this.currentIndex + 1 < this.queue.length) {
      this.preloadTrack(this.currentIndex + 1).catch(console.error);
    }
  }

  private startTickLoop(): void {
    this.stopTickLoop();
    const tick = () => {
      this.tick();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopTickLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick(): void {
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const deck = this.getActiveDeck();
    const track = this.getCurrentTrack();
    const entry = this.queue[this.currentIndex];

    if (!track || !entry) return;

    const position = deck.getCurrentPosition(now);

    if (
      this.state === "crossfading" &&
      this.crossfadeEndTime !== null &&
      now >= this.crossfadeEndTime
    ) {
      this.completeCrossfade();
      return;
    }

    const shouldPreload =
      this.testMode ||
      position / track.duration > PRELOAD_AT_PROGRESS;

    if (
      this.state === "playing" &&
      this.currentIndex + 1 < this.queue.length &&
      shouldPreload &&
      this.preloadedIndex !== this.currentIndex + 1
    ) {
      this.preloadTrack(this.currentIndex + 1).catch(console.error);
    }

    if (
      this.state === "playing" &&
      this.currentIndex < this.queue.length - 1 &&
      position >= entry.crossfade_start
    ) {
      this.beginCrossfade(now).catch(console.error);
      return;
    }

    if (
      this.state === "playing" &&
      this.currentIndex < this.queue.length - 1 &&
      !deck.isPlaying()
    ) {
      this.beginCrossfade(now).catch(console.error);
      return;
    }

    const timeUntilCrossfade =
      this.state === "playing" && this.currentIndex < this.queue.length - 1
        ? Math.max(0, entry.crossfade_start - position)
        : null;

    this.callbacks.onTick?.(
      this.buildStatus(position, timeUntilCrossfade)
    );
  }

  getStatus(): EngineStatus {
    const deck = this.deckA ?? this.deckB;
    const now = this.ctx?.currentTime ?? 0;
    const entry = this.queue[this.currentIndex];
    const position = deck ? deck.getCurrentPosition(now) : 0;

    return this.buildStatus(
      position,
      entry && this.currentIndex < this.queue.length - 1
        ? Math.max(0, entry.crossfade_start - position)
        : null
    );
  }

  getTracks(): Track[] {
    return this.tracks;
  }

  getQueue(): QueueEntry[] {
    return this.queue;
  }

  destroy(): void {
    this.stopTickLoop();
    if (this.ctx && this.deckA && this.deckB) {
      const now = this.ctx.currentTime;
      this.deckA.stop(now);
      this.deckB.stop(now);
      this.ctx.close();
    }
  }
}
