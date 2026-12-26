import { BALL_DIAMETER, BAULK_X, D_RADIUS, POCKETS } from './constants';
import { clampToD, hasOverlap } from './physics';
import { getLegalTargetColors } from './rules';
import type { BallState, BotDifficulty, FrameState, ShotInput } from './types';

export function findBestDPlacementForBot(frame: FrameState): { x: number; z: number } {
  const cue = frame.balls.find((b) => b.color === 'cue');
  const ignoreId = cue?.id ?? 'cue';
  const legalColors = getLegalTargetColors(frame);
  const targets = frame.balls.filter((b) => !b.potted && legalColors.includes(b.color));

  let bestPos: { x: number; z: number } = clampToD(BAULK_X - 0.14, -0.09);
  let bestScore = -Infinity;

  const candidates: Array<{ x: number; z: number }> = [];
  for (let gx = 0; gx <= 4; gx++) {
    const x = BAULK_X - (gx / 4) * (D_RADIUS - 0.03);
    for (let gz = -4; gz <= 4; gz++) {
      const z = (gz / 4) * (D_RADIUS - 0.03);
      const clamped = clampToD(x, z);
      candidates.push(clamped);
    }
  }

  for (const c of candidates) {
    if (hasOverlap(frame.balls, c.x, c.z, ignoreId)) continue;
    let score = -Math.abs(c.z) * 0.2;
    for (const t of targets) {
      for (const p of POCKETS) {
        const tpx = p.x - t.x;
        const tpz = p.z - t.z;
        const tpd = Math.hypot(tpx, tpz);
        if (tpd < 0.05) continue;
        const gx = t.x - (tpx / tpd) * BALL_DIAMETER;
        const gz = t.z - (tpz / tpd) * BALL_DIAMETER;
        const cgx = gx - c.x;
        const cgz = gz - c.z;
        const cgd = Math.hypot(cgx, cgz);
        if (cgd < 0.04) continue;
        const align = (cgx / cgd) * (tpx / tpd) + (cgz / cgd) * (tpz / tpd);
        if (align < 0.25) continue;
        const clearCue = isPathClear(frame.balls, c.x, c.z, gx, gz, new Set([ignoreId, t.id]));
        const clearObj = isPathClear(frame.balls, t.x, t.z, p.x, p.z, new Set([ignoreId, t.id]));
        if (clearCue && clearObj) {
          score = Math.max(score, align * 3 - (cgd + tpd) * 0.5);
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestPos = c;
    }
  }
  return bestPos;
}

function isPathClear(
  balls: BallState[],
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  ignoreIds: Set<string>
): boolean {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) return true;
  const clearanceSq = (BALL_DIAMETER + 0.004) * (BALL_DIAMETER + 0.004);

  for (const b of balls) {
    if (b.potted || ignoreIds.has(b.id)) continue;
    const t = Math.max(0, Math.min(1, ((b.x - x1) * dx + (b.z - z1) * dz) / lenSq));
    if (t <= 0.01 || t >= 0.99) continue;
    const px = x1 + t * dx;
    const pz = z1 + t * dz;
    const ex = b.x - px;
    const ez = b.z - pz;
    if (ex * ex + ez * ez < clearanceSq) return false;
  }
  return true;
}

export function chooseBotShot(frame: FrameState, difficulty: BotDifficulty): ShotInput {
  const cue = frame.balls.find((b) => b.color === 'cue');
  if (!cue || cue.potted) {
    return { aimAngle: 0, power: 0.4, spinX: 0, spinY: 0, elevationDeg: 0 };
  }

  const legalColors = getLegalTargetColors(frame);
  const targets = frame.balls.filter((b) => !b.potted && legalColors.includes(b.color));

  if (targets.length === 0) {
    return { aimAngle: 0, power: 0.35, spinX: 0, spinY: 0, elevationDeg: 0 };
  }

  let bestScore = -Infinity;
  let bestShot: ShotInput | null = null;

  for (const target of targets) {
    for (const pocket of POCKETS) {
      // Vector from target ball to pocket
      const tpx = pocket.x - target.x;
      const tpz = pocket.z - target.z;
      const tpDist = Math.hypot(tpx, tpz);
      if (tpDist < 0.05) continue;

      const tpnx = tpx / tpDist;
      const tpnz = tpz / tpDist;

      // Ghost ball position behind target along the line to pocket
      const ghostX = target.x - tpnx * BALL_DIAMETER;
      const ghostZ = target.z - tpnz * BALL_DIAMETER;

      // Cue to ghost vector
      const cgx = ghostX - cue.x;
      const cgz = ghostZ - cue.z;
      const cgDist = Math.hypot(cgx, cgz);
      if (cgDist < 0.04) continue;

      const cgnx = cgx / cgDist;
      const cgnz = cgz / cgDist;

      // Cut angle alignment (1 = dead straight, 0 = 90 deg impossible)
      const alignment = cgnx * tpnx + cgnz * tpnz;
      if (alignment < 0.18) continue;

      // Obstruction checks
      const cueClear = isPathClear(frame.balls, cue.x, cue.z, ghostX, ghostZ, new Set([cue.id, target.id]));
      const objClear = isPathClear(frame.balls, target.x, target.z, pocket.x, pocket.z, new Set([cue.id, target.id]));
      if (!cueClear || !objClear) continue;

      // Prefer higher-value colours when on colour, straighter cuts, shorter distances
      const valueBonus = frame.targetPhase === 'COLOR' ? target.value * 0.15 : 0;
      const score = alignment * 3.0 - (cgDist + tpDist) * 0.65 + valueBonus;

      if (score > bestScore) {
        bestScore = score;
        const angle = Math.atan2(cgz, cgx);
        // Calibrated for MAX_SHOT_SPEED = 8.8 m/s (POWER_CURVE_EXP = 1.48)
        const idealPower = Math.min(0.68, Math.max(0.24, 0.22 + (cgDist + tpDist) * 0.095 + (1 - alignment) * 0.14));
        bestShot = {
          aimAngle: angle,
          power: idealPower,
          spinX: 0,
          // Avoid following straight in-off the pocket on dead-straight pots; slight stun holds cue ball safe!
          spinY: difficulty === 'PRO' ? (alignment > 0.92 ? -0.35 : 0) : 0,
          elevationDeg: 0,
        };
      }
    }
  }

  // Fallback safety / escape shot: prefer an unobstructed legal ball before blind hitting
  if (!bestShot) {
    let chosen = targets[0];
    let bestSafetyDist = Infinity;
    for (const t of targets) {
      const clear = isPathClear(frame.balls, cue.x, cue.z, t.x, t.z, new Set([cue.id, t.id]));
      const d = Math.hypot(t.x - cue.x, t.z - cue.z) + (clear ? 0 : 10);
      if (d < bestSafetyDist) {
        bestSafetyDist = d;
        chosen = t;
      }
    }
    const dReal = Math.hypot(chosen.x - cue.x, chosen.z - cue.z);
    const angle = Math.atan2(chosen.z - cue.z, chosen.x - cue.x);
    bestShot = {
      aimAngle: angle,
      power: Math.min(0.46, Math.max(0.22, 0.20 + dReal * 0.09)),
      spinX: 0,
      spinY: 0,
      elevationDeg: 0,
    };
  }

  // Apply realistic difficulty variance
  const angleSpread = difficulty === 'CLUB' ? 0.045 : difficulty === 'COUNTY' ? 0.018 : 0.005;
  const powerSpread = difficulty === 'CLUB' ? 0.08 : difficulty === 'COUNTY' ? 0.035 : 0.015;

  return {
    ...bestShot,
    aimAngle: bestShot.aimAngle + (Math.random() - 0.5) * angleSpread,
    power: Math.max(0.18, Math.min(0.85, bestShot.power + (Math.random() - 0.5) * powerSpread)),
  };
}

/**
 * Computes the highest-probability legal shot angle deterministically (zero randomness)
 * so the player's camera aligns cleanly with a sensible shot at the start of every turn
 * instead of staring into an empty cushion from the previous shot.
 */
export function getSuggestedAimAngle(frame: FrameState): number {
  const cue = frame.balls.find((b) => b.color === 'cue');
  if (!cue || cue.potted) return 0;

  // Classic opening break: line up cleanly with an unobstructed outer red in the 15-red pack
  // (avoids clipping the blue or pink balls straight down the center line!)
  if (frame.shotCount === 0) {
    const outerReds = frame.balls.filter((b) => b.color === 'red' && !b.potted);
    let chosenRed = outerReds.find((b) => b.id === 'red-15') || outerReds[0];
    let bestBreakScore = -Infinity;
    for (const r of outerReds) {
      const clear = isPathClear(frame.balls, cue.x, cue.z, r.x, r.z, new Set([cue.id, r.id]));
      const score = (clear ? 10 : 0) + Math.abs(r.z) * 2 - r.x * 0.1;
      if (score > bestBreakScore) {
        bestBreakScore = score;
        chosenRed = r;
      }
    }
    if (chosenRed) {
      return Math.atan2(chosenRed.z - cue.z, chosenRed.x - cue.x);
    }
    return 0;
  }

  const legalColors = getLegalTargetColors(frame);
  const targets = frame.balls.filter((b) => !b.potted && legalColors.includes(b.color));
  if (targets.length === 0) return 0;

  let bestScore = -Infinity;
  let bestAngle: number | null = null;

  for (const target of targets) {
    for (const pocket of POCKETS) {
      const tpx = pocket.x - target.x;
      const tpz = pocket.z - target.z;
      const tpDist = Math.hypot(tpx, tpz);
      if (tpDist < 0.05) continue;
      const tpnx = tpx / tpDist;
      const tpnz = tpz / tpDist;

      const ghostX = target.x - tpnx * BALL_DIAMETER;
      const ghostZ = target.z - tpnz * BALL_DIAMETER;
      const cgx = ghostX - cue.x;
      const cgz = ghostZ - cue.z;
      const cgDist = Math.hypot(cgx, cgz);
      if (cgDist < 0.04) continue;

      const cgnx = cgx / cgDist;
      const cgnz = cgz / cgDist;
      const alignment = cgnx * tpnx + cgnz * tpnz;
      if (alignment < 0.22) continue;

      const cueClear = isPathClear(frame.balls, cue.x, cue.z, ghostX, ghostZ, new Set([cue.id, target.id]));
      const objClear = isPathClear(frame.balls, target.x, target.z, pocket.x, pocket.z, new Set([cue.id, target.id]));
      if (!cueClear || !objClear) continue;

      const valueBonus = frame.targetPhase === 'COLOR' ? target.value * 0.12 : 0;
      const score = alignment * 3.0 - (cgDist + tpDist) * 0.65 + valueBonus;
      if (score > bestScore) {
        bestScore = score;
        bestAngle = Math.atan2(cgz, cgx);
      }
    }
  }

  if (bestAngle !== null) return bestAngle;

  // Fallback when no clear pot exists: point at nearest unobstructed legal ball
  let chosen = targets[0];
  let bestDist = Infinity;
  for (const t of targets) {
    const clear = isPathClear(frame.balls, cue.x, cue.z, t.x, t.z, new Set([cue.id, t.id]));
    const d = Math.hypot(t.x - cue.x, t.z - cue.z) + (clear ? 0 : 10);
    if (d < bestDist) {
      bestDist = d;
      chosen = t;
    }
  }
  return Math.atan2(chosen.z - cue.z, chosen.x - cue.x);
}
