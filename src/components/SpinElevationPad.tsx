import React, { useRef } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { snookerAudio } from '../game/audio';

interface SpinElevationPadProps {
  spinX: number;
  spinY: number;
  elevationDeg: number;
  onSpinChange: (spinX: number, spinY: number) => void;
  onElevationChange: (deg: number) => void;
  onClose?: () => void;
  disabled?: boolean;
}

export const SpinElevationPad: React.FC<SpinElevationPadProps> = ({
  spinX,
  spinY,
  elevationDeg,
  onSpinChange,
  onElevationChange,
  onClose,
  disabled = false,
}) => {
  const padRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el || disabled) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.39;
    let dx = (clientX - cx) / maxR;
    let dy = -(clientY - cy) / maxR; // up is +topspin
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    onSpinChange(Number(dx.toFixed(2)), Number(dy.toFixed(2)));
  };

  const elevationLabel =
    elevationDeg < 5
      ? 'Level Cue'
      : elevationDeg < 22
      ? 'Swerve'
      : elevationDeg < 48
      ? 'Semi-Massé'
      : 'Full Massé';

  const tipPctX = 50 + spinX * 36;
  const tipPctY = 50 - spinY * 36;

  return (
    <div className="bg-[#0e1712]/90 backdrop-blur-md border border-[#d4af37]/35 rounded-2xl p-3 shadow-2xl w-[184px] sm:w-[196px]">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#d4af37]">
          Spin &amp; Angle
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              snookerAudio.playChalk();
              onSpinChange(0, 0);
              onElevationChange(0);
            }}
            disabled={disabled}
            className="text-[10px] text-[#c7c0b0] hover:text-white flex items-center gap-0.5 disabled:opacity-40 cursor-pointer"
            title="Center tip & level cue"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="w-5 h-5 rounded-md bg-white/10 hover:bg-white/20 flex items-center justify-center text-[#e5e0d4] cursor-pointer"
              title="Hide Spin & Angle panel"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Interactive Cue Ball Face */}
      <div
        ref={padRef}
        onPointerDown={(e) => {
          if (disabled) return;
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromPointer(e.clientX, e.clientY);
          snookerAudio.playChalk();
        }}
        onPointerMove={(e) => {
          if (!dragging.current || disabled) return;
          updateFromPointer(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
        className={`relative mx-auto w-[108px] h-[108px] rounded-full cursor-crosshair touch-none ${
          disabled ? 'opacity-50' : ''
        }`}
        style={{
          background:
            'radial-gradient(circle at 34% 28%, #ffffff 0%, #f1ece1 45%, #c7beb0 82%, #7d766b 100%)',
          boxShadow: 'inset 0 -6px 14px rgba(0,0,0,0.35), 0 4px 12px rgba(0,0,0,0.45)',
        }}
      >
        {/* Crosshair guides */}
        <div className="absolute inset-x-3 top-1/2 h-px bg-black/15 -translate-y-1/2 pointer-events-none" />
        <div className="absolute inset-y-3 left-1/2 w-px bg-black/15 -translate-x-1/2 pointer-events-none" />
        <div className="absolute inset-[14px] rounded-full border border-dashed border-black/15 pointer-events-none" />

        {/* Contact point indicator */}
        <div
          className="absolute w-3.5 h-3.5 rounded-full bg-red-600 border-2 border-white shadow-md -translate-x-1/2 -translate-y-1/2 pointer-events-none transition-transform duration-75"
          style={{ left: `${tipPctX}%`, top: `${tipPctY}%` }}
        />

        {/* Quick axis labels */}
        <span className="absolute top-1 left-1/2 -translate-x-1/2 text-[8px] font-bold text-black/45 pointer-events-none">
          TOP
        </span>
        <span className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[8px] font-bold text-black/45 pointer-events-none">
          SCREW
        </span>
      </div>

      {/* Numeric English readouts */}
      <div className="flex justify-between text-[10px] text-[#c7c0b0] mt-2 px-1 tabular-nums">
        <span>Side: <strong className="text-white">{spinX > 0 ? `R ${Math.round(spinX * 100)}` : spinX < 0 ? `L ${Math.round(-spinX * 100)}` : '0'}</strong></span>
        <span>V: <strong className="text-white">{spinY > 0 ? `T ${Math.round(spinY * 100)}` : spinY < 0 ? `B ${Math.round(-spinY * 100)}` : '0'}</strong></span>
      </div>

      {/* Cue Elevation Angle Slider (Massé / Swerve) */}
      <div className="mt-3 pt-2.5 border-t border-white/10">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#d4af37]">
            Cue Angle
          </span>
          <span className="text-[10px] font-semibold text-white tabular-nums">
            {elevationDeg}° · <span className="text-emerald-300">{elevationLabel}</span>
          </span>
        </div>

        {/* Mini side-profile cue stick elevation preview */}
        <div className="relative h-9 rounded-lg bg-black/35 border border-white/10 overflow-hidden mb-2 flex items-end justify-center">
          {/* Baize line */}
          <div className="w-full h-1.5 bg-emerald-700/90" />
          {/* Cue ball */}
          <div className="absolute bottom-1.5 left-[62%] w-3.5 h-3.5 rounded-full bg-[#f4efe4] shadow" />
          {/* Elevated cue stick */}
          <div
            className="absolute bottom-[13px] left-[62%] w-[58px] h-[3px] origin-left rounded-full"
            style={{
              background: 'linear-gradient(90deg, #38bdf8 0%, #e7c68b 18%, #6d3b1e 100%)',
              transform: `translate(-1px, 0) rotate(${-(180 - elevationDeg)}deg)`,
            }}
          />
        </div>

        <input
          type="range"
          min={0}
          max={82}
          step={1}
          value={elevationDeg}
          disabled={disabled}
          onChange={(e) => onElevationChange(Number(e.target.value))}
          className="snooker-slider w-full"
        />
      </div>
    </div>
  );
};
