import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface AimWheelProps {
  aimAngle: number;
  onNudge: (deltaRad: number) => void;
  disabled?: boolean;
}

export const AimWheel: React.FC<AimWheelProps> = ({ aimAngle, onNudge, disabled = false }) => {
  const lastX = useRef<number | null>(null);
  const wheelDeg = ((aimAngle * 180) / Math.PI) % 360;

  return (
    <div className="bg-[#0e1712]/88 backdrop-blur-md border border-[#d4af37]/30 rounded-2xl px-2.5 py-2 shadow-2xl flex items-center gap-2">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onNudge(-0.0025)}
        className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-[#d4af37] disabled:opacity-40 cursor-pointer"
        title="Fine aim left (0.14°)"
      >
        <ChevronLeft className="w-4 h-4" />
      </button>

      {/* Drag horizontal knurled brass wheel for ultra-fine micro aiming */}
      <div
        onPointerDown={(e) => {
          if (disabled) return;
          lastX.current = e.clientX;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (lastX.current === null || disabled) return;
          const dx = e.clientX - lastX.current;
          lastX.current = e.clientX;
          onNudge(dx * 0.0014);
        }}
        onPointerUp={() => {
          lastX.current = null;
        }}
        onPointerCancel={() => {
          lastX.current = null;
        }}
        className={`relative h-8 w-36 sm:w-44 rounded-lg overflow-hidden border border-[#d4af37]/45 bg-gradient-to-b from-[#2b210d] via-[#4a3915] to-[#1f1708] cursor-ew-resize touch-none flex items-center justify-center ${
          disabled ? 'opacity-45' : ''
        }`}
        title="Drag left or right for precision micro aiming"
      >
        {/* Knurled tick marks scrolling with aim angle */}
        <div
          className="absolute inset-0 opacity-65"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, rgba(255,235,165,0.65) 0px, rgba(255,235,165,0.65) 1.5px, transparent 1.5px, transparent 8px)',
            backgroundPositionX: `${-wheelDeg * 3.5}px`,
          }}
        />
        <span className="relative z-10 text-[9px] font-semibold uppercase tracking-[0.18em] text-[#fff2c2] drop-shadow">
          Fine Aim Wheel
        </span>
        {/* Center brass needle */}
        <div className="absolute top-0 bottom-0 left-1/2 w-[2px] -translate-x-1/2 bg-red-400/90 pointer-events-none" />
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={() => onNudge(0.0025)}
        className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-[#d4af37] disabled:opacity-40 cursor-pointer"
        title="Fine aim right (0.14°)"
      >
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );
};
