import type { PointerEvent as ReactPointerEvent } from 'react';

interface Props {
  label: string;
  value: number;
  onChange: (width: number) => void;
  min: number;
  max: number;
  reset: number; // width restored on double-click
  edge: 'right' | 'left'; // which edge of the panel this handle sits on: dragging away from the panel widens it
}

// Vertical drag handle that doubles as the panel border. Mouse/touch drag, arrow keys (Shift = bigger steps), double-click to reset.
export default function ResizeHandle({ label, value, onChange, min, max, reset, edge }: Props) {
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)));
  const dir = edge === 'right' ? 1 : -1;

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    const startX = e.clientX;
    const startW = value;
    el.setPointerCapture(e.pointerId);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    document.body.dataset.resizing = ''; // panels follow the pointer without their open/close animation
    const move = (ev: PointerEvent) => onChange(clamp(startW + dir * (ev.clientX - startX)));
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      delete document.body.dataset.resizing;
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title={`${label} (drag to resize, double-click to reset)`}
      onPointerDown={onPointerDown}
      onDoubleClick={() => onChange(reset)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        const d = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
        if (!d) return;
        e.preventDefault();
        onChange(clamp(value + dir * d));
      }}
      className="relative z-20 w-px shrink-0 cursor-col-resize touch-none bg-border transition-colors outline-none before:absolute before:inset-y-0 before:-left-1.5 before:w-3 hover:bg-primary focus-visible:bg-primary active:bg-primary"
    />
  );
}
