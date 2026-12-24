import { AnimatePresence, motion } from 'framer-motion';
import type { Indicator } from './stateVisuals';

const fade = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.25 },
};

function SleepZs() {
  return (
    <g className="zen-indicator zen-zs">
      <text x={146} y={42} fontSize={9}>z</text>
      <text x={154} y={30} fontSize={11}>z</text>
      <text x={163} y={17} fontSize={13}>z</text>
    </g>
  );
}

function ThinkingDots() {
  return (
    <g className="zen-indicator zen-dots">
      <circle cx={145} cy={34} r={2.2} />
      <circle cx={153} cy={26} r={2.9} />
      <circle cx={163} cy={18} r={3.6} />
    </g>
  );
}

function ProcessingRing() {
  return (
    <g className="zen-indicator">
      <circle cx={157} cy={24} r={7} className="zen-ring-track" />
      <circle cx={157} cy={24} r={7} className="zen-ring" />
    </g>
  );
}

function Sparkles() {
  const star = 'M 0 -5 Q 0.9 -0.9 5 0 Q 0.9 0.9 0 5 Q -0.9 0.9 -5 0 Q -0.9 -0.9 0 -5 Z';
  const spots = [
    { x: 30, y: 44, s: 1, d: 0 },
    { x: 154, y: 30, s: 1.3, d: 0.08 },
    { x: 152, y: 108, s: 0.8, d: 0.16 },
  ];
  return (
    <g className="zen-indicator zen-sparkles">
      {spots.map(({ x, y, s, d }) => (
        <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
          <motion.path
            d={star}
            initial={{ scale: 0, rotate: -30, opacity: 0 }}
            animate={{ scale: [0, s * 1.2, s], rotate: 0, opacity: [0, 1, 0.85] }}
            transition={{ duration: 0.5, delay: d, ease: 'easeOut' }}
          />
        </g>
      ))}
    </g>
  );
}

function Question() {
  return (
    <g className="zen-indicator zen-question">
      <text x={150} y={34} fontSize={18}>?</text>
    </g>
  );
}

const RENDER: Record<Exclude<Indicator, null>, () => React.JSX.Element> = {
  sleep: SleepZs,
  thinking: ThinkingDots,
  processing: ProcessingRing,
  sparkles: Sparkles,
  question: Question,
};

/** Small status glyphs floating at the character's upper right. */
export function Indicators({ indicator }: { indicator: Indicator }) {
  const Component = indicator ? RENDER[indicator] : null;
  return (
    <AnimatePresence>
      {Component && (
        <motion.g key={indicator} {...fade}>
          <Component />
        </motion.g>
      )}
    </AnimatePresence>
  );
}
