import { motion } from 'framer-motion';
import { SPRING_SOFT } from './animations/motion';
import type { BrowShape } from './animations/expressions';
import { BROW, EYE } from './geometry';
import type { Gaze } from './Eyes';

function Brow({ cx, shape, gazeY }: { cx: number; shape: BrowShape; gazeY: number }) {
  return (
    <motion.g
      style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
      initial={false}
      animate={{ y: shape.y + gazeY * 1.5, rotate: shape.rotate, opacity: shape.opacity }}
      transition={SPRING_SOFT}
    >
      {/* Light hairline underlay keeps the brow readable on dark wallpapers. */}
      <line className="zen-brow-rim" x1={cx - BROW.halfWidth} y1={BROW.y} x2={cx + BROW.halfWidth} y2={BROW.y} />
      <line className="zen-brow" x1={cx - BROW.halfWidth} y1={BROW.y} x2={cx + BROW.halfWidth} y2={BROW.y} />
    </motion.g>
  );
}

interface EyebrowsProps {
  left: BrowShape;
  right: BrowShape;
  gaze: Gaze;
}

export function Eyebrows({ left, right, gaze }: EyebrowsProps) {
  return (
    <g>
      <Brow cx={EYE.leftX} shape={left} gazeY={gaze.y} />
      <Brow cx={EYE.rightX} shape={right} gazeY={gaze.y} />
    </g>
  );
}
