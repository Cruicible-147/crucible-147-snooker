import React, { useRef, useState } from 'react';

interface CuePowerControlProps {
  power: number;                   // current live pull (0..1)
  minPowerToReach?: number | null; // exact minimum pull needed just to touch object ball
  recommendedPower?: number | null;// ideal smooth potting speed
  lastShotPower?: number | null;   // subtle memory marker from previous shot
  canReachTarget?: boolean;        // whether current live pull reaches target ball
  hasTargetBall?: boolean;         // true when aiming at an object ball
  disabled?: boolean;
  onPowerChange: (power: number) => void;
  onShoot: (power: number) => void;
}

/**
 * Interactive real-time Pull-Back Cue Stick control with live Power Learning markers:
 * - White/cyan "Reach" tick: exact minimum pull needed just to reach the object ball
 * - Emerald band: comfortable potting speed ("Ideal" zone)
 * - Amber dashed tick: your previous shot's pull % (helps build muscle memory!)
 */
export const CuePowerControl: React.FC<CuePowerControlProps> = ({
  power,
  minPowerToReach = null,
  recommendedPower = null,
  lastShotPower = null,
  canReachTarget = true,
  hasTargetBall = false,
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

  const MAX_PULL_PX = 180;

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
  const cueOffsetPx = displayPower * 146;
  const pct = Math.round(displayPower * 100);

  // Sweet-spot band geometry along track (matches cue pullback height)
  const idealMin = minPowerToReach !== null ? Math.min(0.88, minPowerToReach + 0.06) : null;
  const idealMax = recommendedPower !== null ? Math.min(0.94, recommendedPower + 0.08) : null;

  // Smart live status feedback while pulling
  let statusText = 'Pull to Hit';
  let statusColor = '#e8e2d4';
  if (pulling) {
    if (hasTargetBall && !canReachTarget) {
      statusText = `${pct}% · Short!`;
      statusColor = '#fbbf24';
    } else if (pct < 24) {
      statusText = `${pct}% · Touch`;
      statusColor = '#7dd3fc';
    } else if (idealMin !== null && idealMax !== null && displayPower >= idealMin && displayPower <= idealMax) {
      statusText = `${pct}% · Ideal`;
      statusColor = '#34d399';
    } else if (pct < 68) {
      statusText = `${pct}% · Medium`;
      statusColor = '#34d399';
    } else if (pct < 86) {
      statusText = `${pct}% · Firm`;
      statusColor = '#fbbf24';
    } else {
      statusText = `${pct}% · Power!`;
      statusColor = '#f87171';
    }
  } else if (hasTargetBall && minPowerToReach !== null) {
    statusText = `Min ${Math.round(minPowerToReach * 100)}%`;
    statusColor = '#cbd5e1';
  }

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
        className={`relative w-[66px] sm:w-[74px] h-[238px] sm:h-[268px] rounded-full border transition-all touch-none overflow-hidden shadow-2xl ${
          disabled
            ? 'bg-[#0e1511]/55 border-white/10 opacity-45 cursor-not-allowed'
            : pulling && hasTargetBall && !canReachTarget
            ? 'bg-[#1a160c]/92 border-amber-400 shadow-[0_0_20px_rgba(251,191,36,0.35)] cursor-grabbing'
            : pulling
            ? 'bg-[#0e1913]/92 border-[#e5c158] shadow-[0_0_24px_rgba(212,175,55,0.35)] cursor-grabbing'
            : 'bg-[#0e1913]/88 border-[#d4af37]/45 hover:border-[#e5c158] cursor-grab'
        }`}
        title="Pull straight down to set power and release to strike. Markers show minimum reach and ideal zone."
      >
        {/* Emerald "Ideal" potting speed band */}
        {idealMin !== null && idealMax !== null && idealMax > idealMin && (
          <div
            className="absolute inset-x-0 bg-emerald-400/20 border-y border-emerald-400/45 pointer-events-none"
            style={{
              top: `${Math.round(idealMin * 100)}%`,
              height: `${Math.max(4, Math.round((idealMax - idealMin) * 100))}%`,
            }}
          />
        )}

        {/* Graduated power ticks */}
        <div className="absolute inset-y-4 inset-x-0 pointer-events-none flex flex-col justify-between items-center opacity-40">
          {[...Array(11)].map((_, i) => (
            <div
              key={i}
              className={`h-px bg-[#f3efe6] ${i % 5 === 0 ? 'w-8 opacity-80' : 'w-3.5 opacity-45'}`}
            />
          ))}
        </div>

        {/* Exact Minimum "Reach" Marker line (teaches power needed to hit object ball!) */}
        {hasTargetBall && minPowerToReach !== null && (
          <div
            className="absolute inset-x-1 flex items-center pointer-events-none z-10"
            style={{ top: `${Math.round(minPowerToReach * 100)}%` }}
          >
            <div className="w-full h-[2px] bg-sky-300 shadow-[0_0_6px_rgba(125,211,252,0.9)]" />
          </div>
        )}

        {/* Previous Shot Memory Tick (amber dashed line) */}
        {lastShotPower !== null && lastShotPower > 0.05 && (
          <div
            className="absolute inset-x-2 h-0 border-t border-dashed border-amber-300/75 pointer-events-none z-10"
            style={{ top: `${Math.round(lastShotPower * 100)}%` }}
          />
        )}

        {/* Live power fill glow from top downward */}
        <div
          className="absolute top-0 inset-x-0 transition-none pointer-events-none"
          style={{
            height: `${pct}%`,
            background:
              hasTargetBall && !canReachTarget && pulling
                ? 'linear-gradient(180deg, rgba(251,191,36,0.22) 0%, rgba(245,158,11,0.42) 100%)'
                : 'linear-gradient(180deg, rgba(52,211,153,0.26) 0%, rgba(251,191,36,0.36) 58%, rgba(239,68,68,0.48) 100%)',
          }}
        />

        {/* Mini visual Cue Ball at very top */}
        <div
          className="absolute top-2.5 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full pointer-events-none shadow-md z-10"
          style={{
            background: 'radial-gradient(circle at 35% 30%, #ffffff, #e8e0cf 70%, #a59d8d)',
          }}
        />

        {/* Realistic 2D Snooker Cue Stick pulled straight down in real time */}
        <div
          className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none z-10"
          style={{ top: `${36 + cueOffsetPx}px` }}
        >
          <div className="w-[10px] h-[5px] rounded-t-sm bg-[#2563eb] shadow-sm" />
          <div className="w-[10px] h-[6px] bg-gradient-to-r from-[#a88218] via-[#fce28b] to-[#8a6510]" />
          <div
            className="w-[11px] h-[92px]"
            style={{
              clipPath: 'polygon(10% 0%, 90% 0%, 100% 100%, 0% 100%)',
              background: 'linear-gradient(90deg, #b89562 0%, #f3dfb8 45%, #a8834d 100%)',
            }}
          />
          <div
            className="w-[14px] h-[150px] rounded-b-sm"
            style={{
              background: 'linear-gradient(90deg, #17100c 0%, #3d2418 42%, #140d09 100%)',
              borderTop: '2px solid #d4af37',
            }}
          />
        </div>

        {/* Instruction hint when idle */}
        {!pulling && !disabled && (
          <div className="absolute bottom-3 inset-x-0 text-center pointer-events-none z-20">
            <span className="text-[8.5px] font-bold uppercase tracking-[0.08em] text-[#fff1c2]/95 drop-shadow bg-black/65 px-2 py-0.5 rounded-full whitespace-nowrap">
              Pull Cue
            </span>
          </div>
        )}
      </div>

      {/* Live Power Status Pill */}
      <div
        className="px-2.5 py-0.5 rounded-full bg-[#0c1410]/92 border border-white/15 text-[11px] font-bold tabular-nums shadow whitespace-nowrap"
        style={{ color: statusColor }}
      >
        {statusText}
      </div>
    </div>
  );
};
