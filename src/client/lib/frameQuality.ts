export interface LocalFrameQuality {
  ok: boolean;
  reason: 'ok' | 'too_dark' | 'too_bright' | 'moving' | 'blurry';
  message: string;
}

const ANALYSIS_SIZE = 64;

export class LocalFrameAnalyzer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private prevLuma: Float32Array | null = null;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = ANALYSIS_SIZE;
    this.canvas.height = ANALYSIS_SIZE;
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Canvas 2D context niet beschikbaar.');
    }
    this.ctx = ctx;
  }

  reset(): void {
    this.prevLuma = null;
  }

  analyze(video: HTMLVideoElement): LocalFrameQuality {
    if (video.readyState < 2 || video.videoWidth === 0) {
      return { ok: false, reason: 'moving', message: 'Camera wordt gestart...' };
    }

    this.ctx.drawImage(video, 0, 0, ANALYSIS_SIZE, ANALYSIS_SIZE);
    const { data } = this.ctx.getImageData(0, 0, ANALYSIS_SIZE, ANALYSIS_SIZE);
    const totalPixels = ANALYSIS_SIZE * ANALYSIS_SIZE;
    const luma = new Float32Array(totalPixels);

    let sumLuma = 0;
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      luma[p] = y;
      sumLuma += y;
    }

    const avgLuma = sumLuma / totalPixels;
    if (avgLuma < 36) {
      this.prevLuma = luma;
      return {
        ok: false,
        reason: 'too_dark',
        message: 'Beeld is te donker. Ga naar buitenlicht of doe een lamp aan.',
      };
    }
    if (avgLuma > 235) {
      this.prevLuma = luma;
      return {
        ok: false,
        reason: 'too_bright',
        message: 'Te veel tegenlicht. Draai iets weg van de zon.',
      };
    }

    // Bewegingsdetectie t.o.v. vorig frame
    if (this.prevLuma) {
      let diffSum = 0;
      for (let p = 0; p < totalPixels; p++) {
        diffSum += Math.abs(luma[p] - this.prevLuma[p]);
      }
      const avgDiff = diffSum / totalPixels;
      if (avgDiff > 19) {
        this.prevLuma = luma;
        return {
          ok: false,
          reason: 'moving',
          message: 'Beweeg iets rustiger en houd de camera kort stil.',
        };
      }
    }
    this.prevLuma = luma;

    // Eenvoudige scherpte-inschatting (gemiddeld horizontaal/verticaal contrast)
    let edgeSum = 0;
    let edgeCount = 0;
    for (let y = 1; y < ANALYSIS_SIZE - 1; y++) {
      for (let x = 1; x < ANALYSIS_SIZE - 1; x++) {
        const idx = y * ANALYSIS_SIZE + x;
        const gx = Math.abs(luma[idx + 1] - luma[idx - 1]);
        const gy = Math.abs(luma[idx + ANALYSIS_SIZE] - luma[idx - ANALYSIS_SIZE]);
        edgeSum += gx + gy;
        edgeCount++;
      }
    }

    const avgEdge = edgeSum / edgeCount;
    if (avgEdge < 6.5) {
      return {
        ok: false,
        reason: 'blurry',
        message: 'Beeld is onscherp of te dichtbij. Neem iets meer afstand.',
      };
    }

    return { ok: true, reason: 'ok', message: 'Beeld is scherp' };
  }
}

export function captureFrameDataUrl(
  video: HTMLVideoElement,
  maxWidth = 768,
  quality = 0.7
): string {
  const scale = Math.min(1, maxWidth / Math.max(1, video.videoWidth));
  const w = Math.round(video.videoWidth * scale);
  const h = Math.round(video.videoHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Kan frame niet vastleggen.');
  }
  ctx.drawImage(video, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

export async function captureHighResBlob(
  video: HTMLVideoElement,
  maxWidth = 1920,
  quality = 0.85
): Promise<Blob> {
  const scale = Math.min(1, maxWidth / Math.max(1, video.videoWidth));
  const w = Math.round(video.videoWidth * scale);
  const h = Math.round(video.videoHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Kan foto niet vastleggen.');
  }
  ctx.drawImage(video, 0, 0, w, h);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Foto-compressie mislukt.'));
      },
      'image/jpeg',
      quality
    );
  });
}
