import { motion } from 'framer-motion';
import { SPRING_SOFT, TALK } from './animations/motion';
import type { MouthShape } from './animations/expressions';
import { MOUTH } from './geometry';

/** Always 10 numbers in the same order, so Framer Motion can morph between shapes. */
export function mouthPath(m: MouthShape): string {
  const cy = MOUTH.cy + m.y;
  const f = (n: number) => n.toFixed(2);
  const lx = MOUTH.cx - m.width;
  const rx = MOUTH.cx + m.width;
  const ly = cy + m.tilt;
  const ry = cy - m.tilt;
  return `M ${f(lx)} ${f(ly)} Q ${f(MOUTH.cx)} ${f(cy + m.top)} ${f(rx)} ${f(ry)} Q ${f(MOUTH.cx)} ${f(cy + m.bottom)} ${f(lx)} ${f(ly)} Z`;
}

interface MouthProps {
  shape: MouthShape;
  /** Fast, short tweens while talking; springs for expression changes. */
  talking: boolean;
}

export function Mouth({ shape, talking }: MouthProps) {
  const d = mouthPath(shape);
  const transition = talking ? TALK : SPRING_SOFT;
  return (
    <g>
      <motion.path className="zen-mouth-rim" initial={false} animate={{ d }} transition={transition} />
      <motion.path className="zen-mouth" initial={false} animate={{ d }} transition={transition} />
    </g>
  );
}
