import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface AimWheelProps {
  aimAngle: number;
  onNudge: (deltaRad: number) => void;
  disabled?: boolean;
}

export const AimWheel: React.FC<AimWheelProps> = ({ aimAngle, onNudge, disabled = false }) => {
  const lastX = useRef<number | null>(null);
  const smoothDx = useRef<number>(0);
  const holdTimerRef = useRef<number | null>(null);
  const holdIntervalRef = useRef<number | null>(null);
  const [fineMode, setFineMode] = useState(true); // Default to ultra-fine Micro precision!

  // Normalize display angle nicely in [-180°, +180°]
  let deg = ((aimAngle * 180) / Math.PI) % 360;
  if (deg > 180) deg -= 360;
  if (deg < -180) deg += 360;

  // Fine mode: 0.00014 rad/px (~0.008°/px!) — silky long-pot precision!
  // Std mode:  0.00060 rad/px (~0.034°/px) — smooth medium adjustments
  const dragSens = fineMode ? 0.00014 : 0.00060;
  const tapStep = fineMode ? 0.00022 : 0.00087; // 0.013° vs 0.050°

  const stopHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      window.clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  };

  useEffect(() => stopHold, []);

  const startHold = (dir: -1 | 1) => {
    if (disabled) return;
    onNudge(dir * tapStep);
    stopHold();
    holdTimerRef.current = window.setTimeout(() => {
      let ticks = 0;
      holdIntervalRef.current = window.setInterval(() => {
        ticks++;
        // Smooth gentle ramp while holding button down
        const accel = ticks > 20 ? 2.4 : ticks > 8 ? 1.5 : 1.0;
        onNudge(dir * tapStep * accel);
      }, 42);
    }, 220);
  };

  return (
    <div className="bg-[#0e1712]/90 backdrop-blur-md border border-[#d4af37]/35 rounded-2xl px-2.5 py-2 shadow-2xl flex items-center gap-2 select-none">
      {/* Precision Gear Toggle */}
      <button
        type="button"
        onClick={() => setFineMode((v) => !v)}
        disabled={disabled}
        className={`h-8 px-2 rounded-lg text-[9px] font-bold uppercase tracking-[0.12em] border transition cursor-pointer disabled:opacity-40 ${
          fineMode
            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
            : 'bg-[#d4af37]/20 border-[#d4af37]/50 text-[#fff0bf]'
        }`}
        title={fineMode ? 'Ultra-fine micro aim (0.008°/px). Click for Standard.' : 'Standard aim (0.034°/px). Click for Ultra-Fine.'}
      >
        {fineMode ? 'Micro' : 'Std'}
      </button>

      <button
        type="button"
        disabled={disabled}
        onPointerDown={() => startHold(-1)}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        onPointerCancel={stopHold}
        className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/15 active:bg-[#d4af37]/25 border border-white/10 flex items-center justify-center text-[#d4af37] disabled:opacity-40 cursor-pointer touch-none"
        title={`Nudge left (${fineMode ? '0.013°' : '0.050°'} — hold to sweep)`}
      >
        <ChevronLeft className="w-4 h-4" />
      </button>

      {/* Knurled Brass Vernier Wheel */}
      <div
        onPointerDown={(e) => {
          if (disabled) return;
          lastX.current = e.clientX;
          smoothDx.current = 0;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (lastX.current === null || disabled) return;
          const dx = e.clientX - lastX.current;
          lastX.current = e.clientX;
          smoothDx.current = smoothDx.current * 0.45 + dx * 0.55;
          onNudge(smoothDx.current * dragSens);
        }}
        onPointerUp={() => {
          lastX.current = null;
          smoothDx.current = 0;
        }}
        onPointerCancel={() => {
          lastX.current = null;
          smoothDx.current = 0;
        }}
        className={`relative h-8 w-36 sm:w-48 rounded-lg overflow-hidden border border-[#d4af37]/50 bg-gradient-to-b from-[#2b210d] via-[#4a3915] to-[#1f1708] cursor-ew-resize touch-none flex items-center justify-center ${
          disabled ? 'opacity-45' : ''
        }`}
        title="Drag left/right for ultra-smooth micro aiming"
      >
        {/* Knurled vernier ticks scrolling smoothly with angle */}
        <div
          className="absolute inset-0 opacity-70"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, rgba(255,235,165,0.68) 0px, rgba(255,235,165,0.68) 1.5px, transparent 1.5px, transparent 7px)',
            backgroundPositionX: `${-deg * (fineMode ? 24 : 7)}px`,
          }}
        />
        <span className="relative z-10 text-[9px] font-semibold uppercase tracking-[0.14em] text-[#fff4d1] drop-shadow tabular-nums bg-black/35 px-2 py-0.5 rounded">
          {fineMode ? 'Fine Aim' : 'Aim Wheel'} · {deg.toFixed(2)}°
        </span>
        {/* Center red vernier needle */}
        <div className="absolute top-0 bottom-0 left-1/2 w-[2px] -translate-x-1/2 bg-red-400/90 pointer-events-none" />
      </div>

      <button
        type="button"
        disabled={disabled}
        onPointerDown={() => startHold(1)}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        onPointerCancel={stopHold}
        className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/15 active:bg-[#d4af37]/25 border border-white/10 flex items-center justify-center text-[#d4af37] disabled:opacity-40 cursor-pointer touch-none"
        title={`Nudge right (${fineMode ? '0.013°' : '0.050°'} — hold to sweep)`}
      >
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );
};
