// 60 fps TypeScript port of device/companion_motion.py
export type MoodName = "idle" | "peek-left" | "peek-right" | "nod" | "tilt" | "sleepy" | "bounce";

type PoseTuple = readonly [number, number, number, number, number];
type Keyframe = readonly [number, PoseTuple];

const REST: PoseTuple = [0, 0, 1, 0, 0];

const LOOK: readonly Keyframe[] = [
  [0, REST],
  [330, [0.94, -0.15, 0.91, 4, -1]],
  [1290, [0.97, -0.21, 1, 26, -5]],
  [2050, [0.85, -0.18, 0.97, 26, -5]],
  [2440, [0.52, 0.03, 0.94, 19, -3]],
  [3320, REST],
];

const NOD: readonly Keyframe[] = [
  [0, REST],
  [350, [0, -0.25, 1, 0, -3.5]],
  [950, [0, 0.7, 0.43, 0, 10]],
  [1240, [0, 0.6, 0.72, 0, 10]],
  [1810, [0, -0.28, 0.94, 0, -6]],
  [2150, [0, 0.21, 0.7, 0, 2]],
  [2540, REST],
];

const TILT: readonly Keyframe[] = [
  [0, REST],
  [460, [0.57, -0.8, 1, 6, -4]],
  [1110, [0.92, -0.43, 0.83, 19, -11]],
  [1660, [0.74, -0.52, 1, 19, -11]],
  [2070, [0.45, -0.4, 0.95, 13, -7]],
  [2850, REST],
];

const SLEEPY: readonly Keyframe[] = [
  [0, REST],
  [760, [-0.12, 0.4, 0.3, -4, 5]],
  [1280, [-0.16, 0.62, 0.08, -6, 9]],
  [1750, [-0.1, 0.64, 0.08, -6, 9]],
  [2240, [0.12, -0.43, 1, 1.5, -3]],
  [2770, REST],
];

const BOUNCE: readonly Keyframe[] = [
  [0, REST],
  [340, [0, 0.31, 0.42, 0, 4]],
  [1020, [0.18, -0.72, 0.86, 7, -13]],
  [1320, [0.16, -0.65, 1, 7, -13]],
  [1820, [0.1, 0.23, 0.49, 4, 3]],
  [2150, [-0.09, -0.32, 0.9, -1, -3]],
  [2580, REST],
];

const GESTURES: readonly Exclude<MoodName, "idle">[] = [
  "peek-left",
  "peek-right",
  "nod",
  "tilt",
  "sleepy",
  "bounce",
];
const SCORES: readonly (readonly Keyframe[])[] = [LOOK, LOOK, NOD, TILT, SLEEPY, BOUNCE];
const HEAD_DELAY = 160;

export interface FacePose {
  gazeX: number;
  gazeY: number;
  opening: number;
  yaw: number;
  pitch: number;
  mood: MoodName;
}

function sampleScore(
  score: readonly Keyframe[],
  elapsed: number,
  initial: PoseTuple,
  direction: number,
  offset: number,
  count: number,
): number[] {
  for (let i = 1; i < score.length; i++) {
    const [end, pose] = score[i];
    if (elapsed < end) {
      const [start, prev] = score[i - 1];
      let t = (elapsed - start) / (end - start);
      if (t < 0) t = 0;
      t = t * t * (3 - 2 * t);
      const out: number[] = [];
      for (let ch = offset; ch < offset + count; ch++) {
        const sign = ch === 0 || ch === 3 ? direction : 1;
        const a = i === 1 ? initial[ch] : prev[ch] * sign;
        const b = pose[ch] * sign;
        out.push(a + (b - a) * t);
      }
      return out;
    }
  }
  return Array.from(REST.slice(offset, offset + count));
}

export class TuantuanMotion {
  private index: number | null = null;
  private lastIndex = -1;
  private startedMs = 0;
  private initial: PoseTuple = REST;
  private direction = 1;
  private tiltDir = 1;
  private nextBlinkMs = 2400;
  private remaining: number[] = [];

  private rawPose(nowMs: number): PoseTuple {
    if (this.index === null) return REST;
    const age = Math.max(0, nowMs - this.startedMs);
    const score = SCORES[this.index];
    const gaze = sampleScore(score, age, this.initial, this.direction, 0, 3);
    const head = sampleScore(score, age - HEAD_DELAY, this.initial, this.direction, 3, 2);
    return [gaze[0], gaze[1], gaze[2], head[0], head[1]];
  }

  pet(nowMs: number, requested?: Exclude<MoodName, "idle">): void {
    this.initial = this.rawPose(nowMs);
    if (this.remaining.length === 0) {
      this.remaining = [2, 3, 4, 5];
      for (let i = this.remaining.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = this.remaining[i];
        this.remaining[i] = this.remaining[j];
        this.remaining[j] = tmp;
      }
      const first = this.lastIndex === 0 || this.lastIndex === 1 ? 1 - this.lastIndex : Math.floor(Math.random() * 2);
      this.remaining.push(1 - first, first);
    }
    let idx: number;
    if (requested) {
      idx = GESTURES.indexOf(requested);
      const pos = this.remaining.indexOf(idx);
      if (pos >= 0) this.remaining.splice(pos, 1);
    } else {
      idx = this.remaining.pop()!;
    }
    this.index = idx;
    this.lastIndex = idx;
    if (GESTURES[idx] === "tilt") {
      this.tiltDir *= -1;
      this.direction = this.tiltDir;
    } else {
      this.direction = idx === 0 ? -1 : 1;
    }
    this.startedMs = nowMs;
  }

  update(nowMs: number): FacePose {
    if (this.index !== null) {
      const score = SCORES[this.index];
      const end = score[score.length - 1][0] + HEAD_DELAY;
      if (nowMs - this.startedMs >= end) {
        this.index = null;
      }
    }
    const [gazeX, gazeY, rawOpen, yaw, pitch] = this.rawPose(nowMs);
    let opening = rawOpen;
    const blinkAge = nowMs - this.nextBlinkMs;
    if (blinkAge >= 0 && blinkAge < 180) {
      const blinkOpen = blinkAge < 70 ? 1 - blinkAge / 70 : (blinkAge - 70) / 110;
      opening = Math.min(opening, Math.max(0.06, blinkOpen));
    } else if (blinkAge >= 180) {
      this.nextBlinkMs = nowMs + 2800 + Math.random() * 4200;
    }
    return {
      gazeX,
      gazeY,
      opening,
      yaw,
      pitch,
      mood: this.index === null ? "idle" : GESTURES[this.index],
    };
  }
}
