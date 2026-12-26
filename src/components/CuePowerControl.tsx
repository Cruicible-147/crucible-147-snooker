import React, { useRef, useState } from 'react';

interface CuePowerControlProps {
  power: number; // current resting / pulled power (0..1)
  disabled?: boolean;
  onPowerChange: (power: number) => void;
  onShoot: (power: number) => void;
}

/**
 * Interactive real-time Pull-Back Cue Stick control (Snooker Stars style).
 * Grab anywhere inside the vertical cue slot and pull straight down to draw
 * back both the 2D cue graphic AND the 3D cue on the table.
 * Release to strike! Push back to top (< 6%) to cancel safely.
 */
export const CuePowerControl: React.FC<CuePowerControlProps> = ({
  power,
  disabled = false,
  onPowerChange,
  onShoot,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const startYRef = useRef(0);
  const livePowerRef = useRef(0);
  const [pulling, setPulling] = useState(false);
  const [livePower, setLivePower] = useState(0);

  const MAX_PULL_PX = 165;

  const beginPull = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    draggingRef.current = true;
    startYRef.current = e.clientY;
    livePowerRef.current = 0;
    setPulling(true);
    setLivePower(0);
    onPowerChange(0);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const movePull = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    const dy = e.clientY - startYRef.current;
    const next = Math.max(0, Math.min(1, dy / MAX_PULL_PX));
    livePowerRef.current = next;
    setLivePower(next);
    onPowerChange(next);
  };

  const endPull = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const firedPower = livePowerRef.current;
    setPulling(false);
    setLivePower(0);
    if (firedPower >= 0.06 && !disabled) {
      onShoot(firedPower);
    } else {
      onPowerChange(0.0);
    }
  };

  const displayPower = pulling ? livePower : power;
  const cueOffsetPx = displayPower * 138;
  const pct = Math.round(displayPower * 100);

  // Color shifts from emerald -> amber -> crimson as you pull hard
  const powerColor =
    pct < 40 ? '#34d399' : pct < 75 ? '#fbbf24' : '#f87171';

  return (
    <div className="flex flex-col items-center gap-1.5 select-none">
      <div
        ref={trackRef}
        onPointerDown={beginPull}
        onPointerMove={movePull}
        onPointerUp={endPull}
        onPointerCancel={() => {
          draggingRef.current = false;
          setPulling(false);
          setLivePower(0);
          onPowerChange(0);
        }}
        className={`relative w-[64px] sm:w-[70px] h-[230px] sm:h-[260px] rounded-full border transition-all touch-none overflow-hidden shadow-2xl ${
          disabled
            ? 'bg-[#0e1511]/55 border-white/10 opacity-45 cursor-not-allowed'
            : pulling
            ? 'bg-[#0e1913]/92 border-[#e5c158] shadow-[0_0_24px_rgba(212,175,55,0.35)] cursor-grabbing'
            : 'bg-[#0e1913]/88 border-[#d4af37]/45 hover:border-[#e5c158] cursor-grab'
        }`}
        title="Grab and pull down to draw back the cue, release to shoot"
      >
        {/* Subtle vertical graduated power ticks */}
        <div className="absolute inset-y-4 inset-x-0 pointer-events-none flex flex-col justify-between items-center opacity-40">
          {[...Array(11)].map((_, i) => (
            <div
              key={i}
              className={`h-px bg-[#f3efe6] ${i % 5 === 0 ? 'w-7 opacity-80' : 'w-3.5 opacity-45'}`}
            />
          ))}
        </div>

        {/* Live power fill glow rising from top downward (matches cue pull!) */}
        <div
          className="absolute top-0 inset-x-0 transition-none pointer-events-none"
          style={{
            height: `${pct}%`,
            background: `linear-gradient(180deg, rgba(52,211,153,0.28) 0%, rgba(251,191,36,0.38) 55%, rgba(239,68,68,0.48) 100%)`,
          }}
        />

        {/* Mini visual Cue Ball at very top */}
        <div
          className="absolute top-2.5 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full pointer-events-none shadow-md"
          style={{
            background: 'radial-gradient(circle at 35% 30%, #ffffff, #e8e0cf 70%, #a59d8d)',
          }}
        />

        {/* Realistic 2D Snooker Cue Stick pulled straight down in real time */}
        <div
          className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none"
          style={{ top: `${36 + cueOffsetPx}px` }}
        >
          {/* Blue chalked leather tip */}
          <div className="w-[10px] h-[5px] rounded-t-sm bg-[#2563eb] shadow-sm" />
          {/* Brass ferrule */}
          <div className="w-[10px] h-[6px] bg-gradient-to-r from-[#a88218] via-[#fce28b] to-[#8a6510]" />
          {/* Tapered ash shaft */}
          <div
            className="w-[11px] h-[88px]"
            style={{
              clipPath: 'polygon(10% 0%, 90% 0%, 100% 100%, 0% 100%)',
              background: 'linear-gradient(90deg, #b89562 0%, #f3dfb8 45%, #a8834d 100%)',
            }}
          />
          {/* Ebony spliced butt */}
          <div
            className="w-[14px] h-[145px] rounded-b-sm"
            style={{
              background:
                'linear-gradient(90deg, #17100c 0%, #3d2418 42%, #140d09 100%)',
              borderTop: '2px solid #d4af37',
            }}
          />
        </div>

        {/* Instruction hint when idle */}
        {!pulling && !disabled && (
          <div className="absolute bottom-3 inset-x-0 text-center pointer-events-none">
            <span className="text-[8.5px] font-bold uppercase tracking-[0.08em] text-[#fff1c2]/95 drop-shadow bg-black/60 px-2 py-0.5 rounded-full whitespace-nowrap">
              Pull Cue
            </span>
          </div>
        )}
      </div>

      {/* Crisp power percentage pill */}
      <div
        className="px-2.5 py-0.5 rounded-full bg-[#0c1410]/90 border border-white/15 text-[11px] font-bold tabular-nums shadow"
        style={{ color: pulling ? powerColor : '#e8e2d4' }}
      >
        {pulling ? `${pct}% · Release` : 'Pull to Hit'}
      </div>
    </div>
  );
};
