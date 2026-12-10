/**
 * Korte overzichtsvideo-opname met graceful degradation:
 * als MediaRecorder niet beschikbaar is of faalt op een toestel,
 * geeft stop() geruisloos null terug zodat de 4 foto's gewoon doorgaan.
 */
export class SafeVideoRecorder {
  private recorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private mimeType = 'video/mp4';
  private stopTimer: number | null = null;
  private active = false;

  isSupported(): boolean {
    return typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined';
  }

  start(stream: MediaStream, maxSeconds = 12): boolean {
    if (!this.isSupported() || this.active) return false;

    try {
      const candidates = [
        'video/mp4;codecs=avc1',
        'video/mp4',
        'video/webm;codecs=vp8',
        'video/webm',
      ];
      const chosen = candidates.find((type) => {
        try {
          return MediaRecorder.isTypeSupported(type);
        } catch {
          return false;
        }
      });

      const options: MediaRecorderOptions = {
        videoBitsPerSecond: 1_200_000,
      };
      if (chosen) {
        options.mimeType = chosen;
        this.mimeType = chosen.split(';')[0];
      }

      this.chunks = [];
      const rec = new MediaRecorder(stream, options);
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.chunks.push(ev.data);
        }
      };
      rec.onerror = () => {
        this.cleanup();
      };

      rec.start(1000);
      this.recorder = rec;
      this.active = true;

      this.stopTimer = window.setTimeout(() => {
        if (this.recorder && this.recorder.state === 'recording') {
          try {
            this.recorder.stop();
          } catch {
            this.cleanup();
          }
        }
      }, maxSeconds * 1000);

      return true;
    } catch {
      this.cleanup();
      return false;
    }
  }

  async stop(): Promise<{ blob: Blob; mimeType: string } | null> {
    if (this.stopTimer !== null) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }

    const rec = this.recorder;
    if (!rec) {
      this.cleanup();
      return null;
    }

    try {
      if (rec.state === 'recording') {
        await new Promise<void>((resolve) => {
          const fallbackTimer = window.setTimeout(resolve, 1500);
          rec.onstop = () => {
            clearTimeout(fallbackTimer);
            resolve();
          };
          try {
            rec.stop();
          } catch {
            clearTimeout(fallbackTimer);
            resolve();
          }
        });
      }

      if (this.chunks.length === 0) {
        this.cleanup();
        return null;
      }

      const blob = new Blob(this.chunks, { type: this.mimeType });
      this.cleanup();
      if (blob.size < 1024) return null;
      return { blob, mimeType: this.mimeType };
    } catch {
      this.cleanup();
      return null;
    }
  }

  private cleanup(): void {
    if (this.stopTimer !== null) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    this.recorder = null;
    this.chunks = [];
    this.active = false;
  }
}
