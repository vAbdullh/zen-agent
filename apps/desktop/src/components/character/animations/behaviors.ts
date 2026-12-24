/**
 * Small timer-driven behaviour hooks. Each one owns a single setTimeout chain,
 * stops completely while `paused` (window hidden), and cleans up on change or
 * unmount. No requestAnimationFrame loops: Framer Motion only animates while a
 * target changes, so the character costs ~nothing between behaviours.
 */
import { useEffect, useRef, useState } from 'react';
import type { Expression } from '../../../types/companion';
import type { Gaze } from '../Eyes';
import type { BlinkMode, FloatMode, GazeMode } from './stateVisuals';

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T,>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Random natural blinking, with an occasional double blink. */
export function useBlink(mode: BlinkMode, paused: boolean): boolean {
  const [blinking, setBlinking] = useState(false);

  useEffect(() => {
    setBlinking(false);
    if (mode === 'off' || paused) return;
    const [min, max] = mode === 'slow' ? [4500, 9000] : [2200, 6000];
    let timer: ReturnType<typeof setTimeout>;

    const schedule = () => {
      timer = setTimeout(() => blink(Math.random() < 0.15), rand(min, max));
    };
    const blink = (double: boolean) => {
      setBlinking(true);
      timer = setTimeout(() => {
        setBlinking(false);
        if (double) timer = setTimeout(() => blink(false), 140);
        else schedule();
      }, 110);
    };

    schedule();
    return () => clearTimeout(timer);
  }, [mode, paused]);

  return blinking;
}

const CENTER: Gaze = { x: 0, y: 0 };
const THINK_TARGETS: Gaze[] = [
  { x: -0.55, y: -0.85 },
  { x: 0.6, y: -0.75 },
  { x: 0.1, y: -0.9 },
];
const READ_TARGETS: Gaze[] = [
  { x: -0.4, y: 0.65 },
  { x: 0.1, y: 0.7 },
  { x: 0.35, y: 0.6 },
];

interface GazeOptions {
  paused: boolean;
  reduced: boolean;
  /** Pointer position in window px while hovering the character. */
  pointer: { x: number; y: number } | null;
  origin: { x: number; y: number };
}

/** Where the eyes look: wandering, thinking upward, reading, scanning, or at the cursor. */
export function useGaze(mode: GazeMode, { paused, reduced, pointer, origin }: GazeOptions): Gaze {
  const [gaze, setGaze] = useState<Gaze>(CENTER);

  useEffect(() => {
    if (mode === 'forward') {
      setGaze(CENTER);
      return;
    }
    if (paused) return;
    const slow = reduced ? 2 : 1;
    let timer: ReturnType<typeof setTimeout>;
    let step = 0;

    const next = (): [Gaze, number] => {
      switch (mode) {
        case 'wander': {
          const r = Math.random();
          if (r < 0.5) return [{ x: rand(-0.25, 0.25), y: rand(-0.2, 0.2) }, rand(2200, 5000)];
          if (r < 0.85) {
            const amp = reduced ? 0.5 : 0.9;
            return [{ x: pick([-1, 1]) * rand(0.5, amp), y: rand(-0.5, 0.4) }, rand(1400, 2600)];
          }
          return [CENTER, rand(2500, 5500)];
        }
        case 'up':
          return [THINK_TARGETS[step++ % THINK_TARGETS.length], rand(1600, 3000)];
        case 'down':
          return [READ_TARGETS[step++ % READ_TARGETS.length], rand(1200, 2200)];
        case 'scan':
          return [{ x: step++ % 2 === 0 ? -0.6 : 0.6, y: 0.15 }, 900];
      }
    };

    const tick = () => {
      const [target, delay] = next();
      setGaze(target);
      timer = setTimeout(tick, delay * slow);
    };
    tick();
    return () => clearTimeout(timer);
  }, [mode, paused, reduced]);

  if (pointer) {
    return {
      x: clamp((pointer.x - origin.x) / 55, -1, 1),
      y: clamp((pointer.y - origin.y) / 45, -1, 1),
    };
  }
  return gaze;
}

/** Simulated speech: mouth openness 0..1 in syllable-like bursts with word gaps. */
export function useSpeech(active: boolean, paused: boolean, reduced: boolean): number {
  const [open, setOpen] = useState(0);

  useEffect(() => {
    setOpen(0);
    if (!active || paused) return;
    const amplitude = reduced ? 0.5 : 1;
    const [min, max] = reduced ? [160, 260] : [80, 170];
    let timer: ReturnType<typeof setTimeout>;
    let syllables = 0;

    const tick = () => {
      syllables++;
      if (syllables > 2 && Math.random() < 0.18) {
        syllables = 0;
        setOpen(0);
        timer = setTimeout(tick, rand(220, 380));
        return;
      }
      setOpen(rand(0.25, 1) * amplitude);
      timer = setTimeout(tick, rand(min, max));
    };
    tick();
    return () => clearTimeout(timer);
  }, [active, paused, reduced]);

  return open;
}

const BORED_AFTER_MS = 90_000;

/**
 * Ambient idle personality: an occasional curious glance, and boredom after a
 * long time without interaction. Returns a temporary expression or null.
 */
export function useIdleBehavior(enabled: boolean, paused: boolean, lastInteraction: number): Expression | null {
  const [expression, setExpression] = useState<Expression | null>(null);
  const lastInteractionRef = useRef(lastInteraction);
  lastInteractionRef.current = lastInteraction;

  useEffect(() => {
    setExpression(null);
    if (!enabled || paused) return;
    let timer: ReturnType<typeof setTimeout>;

    const schedule = () => {
      timer = setTimeout(() => {
        const bored = Date.now() - lastInteractionRef.current > BORED_AFTER_MS;
        setExpression(bored ? 'bored' : 'curious');
        timer = setTimeout(
          () => {
            setExpression(null);
            schedule();
          },
          bored ? 6000 : 1800,
        );
      }, rand(15_000, 35_000));
    };
    schedule();
    return () => clearTimeout(timer);
  }, [enabled, paused]);

  // A fresh interaction immediately cancels boredom.
  useEffect(() => {
    setExpression((current) => (current === 'bored' ? null : current));
  }, [lastInteraction]);

  return expression;
}

const FLOAT = {
  normal: { periodMs: 4600, ampY: 2.4, ampX: 0.9, breathe: 0 },
  slow: { periodMs: 6800, ampY: 1.2, ampX: 0.3, breathe: 0.012 },
} as const;
/** ~12 fps: at <3.5 px/s the steps are sub-pixel, so the motion still reads smooth. */
const FLOAT_TICK_MS = 80;

/**
 * Gentle floating drift written straight to the element's transform at a low
 * frame rate. A CSS infinite animation would force the transparent WebView2
 * window to re-composite at 60 fps forever (~25% of a core measured); this
 * costs roughly a fifth of that. Stops entirely when `mode` is 'still'.
 */
export function useFloat(ref: React.RefObject<HTMLElement | null>, mode: FloatMode) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (mode === 'still') {
      el.style.transform = '';
      return;
    }
    const { periodMs, ampY, ampX, breathe } = FLOAT[mode];
    const start = performance.now();
    const tick = () => {
      const t = (performance.now() - start) / periodMs;
      const y = Math.sin(t * Math.PI * 2) * ampY;
      const x = Math.sin(t * Math.PI * 2 * 0.58 + 1.3) * ampX;
      const s = 1 + Math.sin(t * Math.PI * 2) * breathe;
      el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${s.toFixed(4)})`;
    };
    tick();
    const timer = setInterval(tick, FLOAT_TICK_MS);
    return () => {
      clearInterval(timer);
      el.style.transform = '';
    };
  }, [ref, mode]);
}
