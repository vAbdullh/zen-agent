import { motion } from 'framer-motion';
import { BLINK, GAZE, SPRING_SHAPE } from './animations/motion';
import type { EyeShape } from './animations/expressions';
import { EYE, EYE_SHIFT, PUPIL } from './geometry';

export interface Gaze {
  x: number;
  y: number;
}

interface EyeProps {
  side: 'l' | 'r';
  cx: number;
  shape: EyeShape;
  gaze: Gaze;
  blinking: boolean;
  pupilScale: number;
}


/** Arc eye: same command structure for every curvature so it morphs smoothly. */
function arcPath(cx: number, cy: number, curve: number, halfWidth: number) {
  const f = (n: number) => n.toFixed(2);
  return `M ${f(cx - halfWidth)} ${f(cy)} Q ${f(cx)} ${f(cy + curve)} ${f(cx + halfWidth)} ${f(cy)}`;
}

/**
 * One floating eye: a graphite shape (lid-shaded at the top), a near-black
 * pupil with a faint tinted iris ring and catch-lights. The pupil is clipped
 * by the eye outline, so blinking and half-closed lids hide it naturally.
 */
function Eye({ side, cx, shape, gaze, blinking, pupilScale }: EyeProps) {
  const isArc = shape.arc !== null;
  const width = EYE.w * shape.width;
  const height = Math.max(2, EYE.h * (blinking ? 0.06 : shape.open));
  const ex = cx + gaze.x * EYE_SHIFT.x;
  const ey = EYE.cy + shape.lift + gaze.y * EYE_SHIFT.y;
  const px = ex + gaze.x * PUPIL.rangeX * shape.width;
  // As the upper lid lowers, the pupil sits lower so the lid covers its top
  // (instead of a pupil clipped evenly like a coin in a slot).
  const lidDrop = Math.max(0, 1 - shape.open) * 7;
  const py = ey + lidDrop + gaze.y * PUPIL.rangeY * Math.min(1, shape.open);

  const outline = {
    attrX: ex - width / 2,
    attrY: ey - height / 2,
    width,
    height,
    rx: Math.min(width, height) / 2,
  };
  const outlineTransition = { ...(blinking ? BLINK : SPRING_SHAPE), attrX: GAZE };
  const clipId = `zen-eye-clip-${side}`;
  const shown = isArc ? 0 : 1;

  return (
    <g>
      <defs>
        <clipPath id={clipId}>
          <motion.rect initial={false} animate={outline} transition={outlineTransition} />
        </clipPath>
      </defs>

      <motion.g initial={false} animate={{ opacity: shown }} transition={{ duration: 0.15 }}>
        <motion.rect className="zen-sclera" initial={false} animate={outline} transition={outlineTransition} />
        <g clipPath={`url(#${clipId})`}>
          <motion.g initial={false} animate={{ x: px, y: py, scale: pupilScale }} transition={GAZE}>
            <circle r={PUPIL.r} className="zen-pupil" />
            <circle r={PUPIL.r - 1.2} className="zen-iris" />
            <circle cx={-2.6} cy={-2.8} r={2.2} className="zen-glint" />
            <circle cx={2.5} cy={2.6} r={1} className="zen-glint zen-glint-soft" />
          </motion.g>
          {/* Lid shadow: depth at the top of the eye. */}
          <motion.rect className="zen-lid-shade" initial={false} animate={outline} transition={outlineTransition} />
        </g>
        <motion.rect className="zen-eye-rim" initial={false} animate={outline} transition={outlineTransition} />
      </motion.g>

      <motion.path
        className="zen-eye-arc"
        initial={false}
        animate={{ d: arcPath(ex, ey, shape.arc ?? 0, width / 2), opacity: isArc ? 1 : 0 }}
        transition={SPRING_SHAPE}
      />
    </g>
  );
}

interface EyesProps {
  left: EyeShape;
  right: EyeShape;
  gaze: Gaze;
  blinking: boolean;
  pupilScale: number;
}

export function Eyes({ left, right, gaze, blinking, pupilScale }: EyesProps) {
  return (
    <g>
      <Eye side="l" cx={EYE.leftX} shape={left} gaze={gaze} blinking={blinking} pupilScale={pupilScale} />
      <Eye side="r" cx={EYE.rightX} shape={right} gaze={gaze} blinking={blinking} pupilScale={pupilScale} />
    </g>
  );
}
