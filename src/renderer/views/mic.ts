/** Sends what the microphone hears while the remote computer listens, as 16-bit samples. */
export class Mic {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private turn = 0;
  muted = false;
  constructor(private send: (pcm: Uint8Array) => void, private change: (on: boolean) => void) {}

  async start(sampleRate: number, channels: number): Promise<void> {
    this.stop();
    const turn = ++this.turn;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: channels, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    // The remote program may have stopped listening while the person was being asked.
    if (turn !== this.turn) { stream.getTracks().forEach(t => t.stop()); return; }
    const ctx = new AudioContext({ sampleRate, latencyHint: 'interactive' });
    this.stream = stream; this.ctx = ctx;
    const from = ctx.createMediaStreamSource(stream), tap = ctx.createScriptProcessor(1024, channels, 1);
    tap.onaudioprocess = e => {
      const n = e.inputBuffer.length, out = new Int16Array(n * channels);
      if (!this.muted) for (let c = 0; c < channels; c++) { const d = e.inputBuffer.getChannelData(c); for (let i = 0; i < n; i++) out[i * channels + c] = Math.max(-1, Math.min(1, d[i]!)) * 32767; }
      this.send(new Uint8Array(out.buffer));
    };
    from.connect(tap); tap.connect(ctx.destination);
    this.change(true);
  }
  stop(): void {
    this.turn++;
    if (!this.ctx) return;
    this.stream?.getTracks().forEach(t => t.stop()); void this.ctx.close().catch(() => {});
    this.ctx = null; this.stream = null; this.change(false);
  }
}
