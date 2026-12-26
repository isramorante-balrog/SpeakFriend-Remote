/** Plays what the RDP engine hands over: blocks of 16-bit samples, one after another. */
export type SoundMessage = { type: 'wave'; sampleRate: number; channels: number; data: Uint8Array } | { type: 'volume'; left: number; right: number } | { type: 'close' };

const AHEAD = 0.08, LATE = 0.6;
export class Speaker {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private at = 0;
  private level = 1;
  private quiet = false;
  /** Seconds of sound received, for tests. */
  played = 0;

  set muted(v: boolean) { this.quiet = v; this.apply(); }
  get muted(): boolean { return this.quiet; }
  private apply(): void { if (this.gain) this.gain.gain.value = this.quiet ? 0 : this.level; }

  push = (m: SoundMessage): void => {
    // The server sends a logarithmic level; squaring it is close enough to what is heard.
    if (m.type === 'volume') { this.level = Math.max(m.left, m.right) ** 2; this.apply(); return; }
    if (m.type === 'close') { this.at = 0; return; }
    if (!this.ctx) { this.ctx = new AudioContext({ latencyHint: 'interactive' }); this.gain = this.ctx.createGain(); this.gain.connect(this.ctx.destination); this.apply(); }
    const ctx = this.ctx, frames = Math.floor(m.data.byteLength / 2 / m.channels);
    if (!frames) return;
    // A browser keeps sound off until the person clicks something in the page.
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    const view = new DataView(m.data.buffer, m.data.byteOffset, m.data.byteLength), buf = ctx.createBuffer(m.channels, frames, m.sampleRate);
    for (let c = 0; c < m.channels; c++) { const out = buf.getChannelData(c); for (let i = 0; i < frames; i++) out[i] = view.getInt16((i * m.channels + c) * 2, true) / 32768; }
    this.played += buf.duration;
    const now = ctx.currentTime;
    // After a pause, start a little later so the next blocks arrive in time; if too much piles up, skip ahead.
    if (this.at < now) this.at = now + AHEAD; else if (this.at > now + LATE) return;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.connect(this.gain!); src.start(this.at);
    this.at += buf.duration;
  };
  close(): void { void this.ctx?.close().catch(() => {}); this.ctx = null; this.gain = null; }
}
