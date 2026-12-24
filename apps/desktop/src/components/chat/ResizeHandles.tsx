import { currentWindow } from '../../services/native';

type Direction = 'North' | 'South' | 'East' | 'West' | 'NorthEast' | 'NorthWest' | 'SouthEast' | 'SouthWest';

const HANDLES: { dir: Direction; className: string }[] = [
  { dir: 'North', className: 'rh-n' },
  { dir: 'South', className: 'rh-s' },
  { dir: 'East', className: 'rh-e' },
  { dir: 'West', className: 'rh-w' },
  { dir: 'NorthEast', className: 'rh-ne' },
  { dir: 'NorthWest', className: 'rh-nw' },
  { dir: 'SouthEast', className: 'rh-se' },
  { dir: 'SouthWest', className: 'rh-sw' },
];

/** Resize grips living in the transparent margin around the frameless chat panel. */
export function ResizeHandles() {
  return (
    <>
      {HANDLES.map(({ dir, className }) => (
        <div
          key={dir}
          className={`resize-handle ${className}`}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            void currentWindow().startResizeDragging(dir);
          }}
        />
      ))}
    </>
  );
}
