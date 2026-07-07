/** Single-deck Web Audio wrapper. All timing uses AudioContext clock. */

export class Deck {
  readonly gainNode: GainNode;
  private source: AudioBufferSourceNode | null = null;
  private buffer: AudioBuffer | null = null;
  private startedAt = 0;
  private offset = 0;
  private rate = 1;
  private playing = false;
  private endedPosition = 0;

  constructor(private readonly ctx: AudioContext) {
    this.gainNode = ctx.createGain();
    this.gainNode.connect(ctx.destination);
    this.gainNode.gain.value = 0;
  }

  load(buffer: AudioBuffer): void {
    this.buffer = buffer;
  }

  getBuffer(): AudioBuffer | null {
    return this.buffer;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getPlaybackRate(): number {
    return this.source?.playbackRate.value ?? this.rate;
  }

  play(atContextTime: number, offset: number, rate = 1): void {
    if (!this.buffer) return;

    const safeOffset = Math.max(0, Math.min(offset, this.buffer.duration - 0.01));

    this.stop(atContextTime);

    const source = this.ctx.createBufferSource();
    source.buffer = this.buffer;
    source.playbackRate.value = rate;
    source.connect(this.gainNode);

    source.start(atContextTime, safeOffset);

    this.source = source;
    this.startedAt = atContextTime;
    this.offset = safeOffset;
    this.rate = rate;
    this.playing = true;
    this.endedPosition = offset;

    source.onended = () => {
      if (this.source === source) {
        this.endedPosition = this.getCurrentPosition(this.ctx.currentTime);
        this.playing = false;
        this.source = null;
      }
    };
  }

  stop(atContextTime: number): void {
    if (this.source) {
      this.endedPosition = this.getCurrentPosition(atContextTime);
      try {
        this.source.stop(atContextTime);
      } catch {
        // already stopped
      }
      this.source.disconnect();
      this.source = null;
    }
    this.playing = false;
  }

  cancelGainAutomation(atContextTime: number): void {
    this.gainNode.gain.cancelScheduledValues(atContextTime);
  }

  setGain(value: number, atContextTime: number): void {
    this.gainNode.gain.setValueAtTime(value, atContextTime);
  }

  rampGain(toValue: number, atContextTime: number, duration: number): void {
    this.gainNode.gain.setValueAtTime(
      this.gainNode.gain.value,
      atContextTime
    );
    this.gainNode.gain.linearRampToValueAtTime(
      toValue,
      atContextTime + duration
    );
  }

  setRate(rate: number, atContextTime: number): void {
    if (this.source) {
      this.source.playbackRate.setValueAtTime(rate, atContextTime);
    }
    this.rate = rate;
  }

  rampRate(toRate: number, atContextTime: number, duration: number): void {
    if (this.source) {
      const currentRate = this.source.playbackRate.value;
      this.source.playbackRate.setValueAtTime(currentRate, atContextTime);
      this.source.playbackRate.linearRampToValueAtTime(
        toRate,
        atContextTime + duration
      );
    }
  }

  getCurrentPosition(contextTime: number): number {
    if (!this.playing) return this.endedPosition;
    const rate = this.source?.playbackRate.value ?? this.rate;
    return (contextTime - this.startedAt) * rate + this.offset;
  }

  /** Restart at a new buffer offset, preserving rate and gain. */
  seekTo(atContextTime: number, offset: number): void {
    const rate = this.getPlaybackRate();
    const gain = this.gainNode.gain.value;
    this.play(atContextTime, offset, rate);
    this.setGain(gain, atContextTime);
  }
}
