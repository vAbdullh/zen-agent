import { Character } from '../character/Character';
import { EXPRESSION_POSES } from '../character/animations/expressions';
import { TINT } from '../character/animations/stateVisuals';

/** Static mini ZEN for the chat header — same components, no behaviour. */
export function Avatar({ size = 46 }: { size?: number }) {
  return (
    <div className="chat-avatar" style={{ width: size, height: size * (84 / 108) }}>
      <Character
        still
        cropped
        pose={EXPRESSION_POSES.neutral}
        gaze={{ x: 0, y: 0 }}
        blinking={false}
        talking={false}
        tint={TINT.graphite}
        tilt={0}
        indicator={null}
        float="still"
      />
    </div>
  );
}
