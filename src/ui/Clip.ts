/** Saves a replay as a video: the frame, a title, the seat and the circled move, burned in. */
export class Clip {
  active = false;
  private cv = document.createElement('canvas');
  private g = this.cv.getContext('2d')!;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private t0 = 0;
  private mime = '';
  name = 'clip';

  static supported() {
    return typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype;
  }

  start(name: string, audio: MediaStream | null) {
    if (!Clip.supported()) return false;
    this.cv.width = 1280;
    this.cv.height = 720;
    const stream = this.cv.captureStream(30);
    audio?.getAudioTracks().forEach((t) => stream.addTrack(t));
    const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    this.mime = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
    try {
      this.rec = new MediaRecorder(stream, { mimeType: this.mime || undefined, videoBitsPerSecond: 8_000_000 });
    } catch {
      return false;
    }
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(250);
    this.name = name;
    this.active = true;
    this.t0 = performance.now();
    return true;
  }

  /** draw one frame of the clip from the game canvas, right after it rendered */
  frame(src: HTMLCanvasElement, seat: string, circled: string, circledAge: number) {
    if (!this.active) return;
    const g = this.g;
    const W = this.cv.width,
      H = this.cv.height;
    // cover-fit the game frame into 16:9
    const sa = src.width / src.height,
      da = W / H;
    let sw = src.width,
      sh = src.height,
      sx = 0,
      sy = 0;
    if (sa > da) {
      sw = sh * da;
      sx = (src.width - sw) / 2;
    } else {
      sh = sw / da;
      sy = (src.height - sh) / 2;
    }
    g.drawImage(src, sx, sy, sw, sh, 0, 0, W, H);
    const age = (performance.now() - this.t0) / 1000;
    // a soft title and the seat, bottom left
    g.save();
    const grad = g.createLinearGradient(0, H - 150, 0, H);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = grad;
    g.fillRect(0, H - 150, W, 150);
    g.fillStyle = 'rgba(232,199,122,0.9)';
    g.font = '600 13px Inter, sans-serif';
    g.letterSpacing = '4px';
    g.fillText('UNDER THEIR NOSES', 44, H - 70);
    g.letterSpacing = '0px';
    g.fillStyle = 'rgba(243,234,219,0.95)';
    g.font = 'italic 500 34px "Bodoni Moda Variable", Didot, serif';
    g.fillText(seat, 44, H - 34);
    // the circled move, large
    if (circled) {
      const a = Math.min(1, circledAge * 4);
      g.globalAlpha = a;
      g.textAlign = 'center';
      g.font = 'italic 500 58px "Bodoni Moda Variable", Didot, serif';
      g.shadowColor = 'rgba(0,0,0,0.9)';
      g.shadowBlur = 18;
      g.fillStyle = '#ffd27a';
      g.fillText(circled, W / 2, 96);
    }
    g.restore();
    // a fade in from black at the start
    if (age < 0.4) {
      g.fillStyle = `rgba(0,0,0,${1 - age / 0.4})`;
      g.fillRect(0, 0, W, H);
    }
  }

  stop(): Promise<void> {
    const rec = this.rec;
    this.active = false;
    if (!rec) return Promise.resolve();
    return new Promise((res) => {
      rec.onstop = () => {
        const blob = new Blob(this.chunks, { type: this.mime || 'video/webm' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `under-their-noses-${this.name}.${this.mime.includes('mp4') ? 'mp4' : 'webm'}`;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        this.rec = null;
        res();
      };
      rec.stop();
    });
  }
}
