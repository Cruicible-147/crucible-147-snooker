import {
  BALL_DIAMETER,
  BALL_LABELS,
  BALL_VALUES,
  COLOR_ORDER,
  MISS_CAP,
  SPOTS,
} from './constants';
import { createInitialBalls, hasOverlap } from './physics';
import type {
  BallColorName,
  BallState,
  BotDifficulty,
  FoulInfo,
  FrameState,
  GameMode,
  ShotSummary,
} from './types';

export function createNewFrame(
  mode: GameMode,
  botDifficulty: BotDifficulty = 'CLUB',
  playerNames?: [string, string]
): FrameState {
  const names: [string, string] =
    playerNames ??
    (mode === 'BOT'
      ? ['Player 1', `${botDifficulty[0]}${botDifficulty.slice(1).toLowerCase()} Bot`]
      : mode === 'PRACTICE'
      ? ['Practice', 'Solo']
      : ['Player 1', 'Player 2']);

  return {
    mode,
    botDifficulty,
    playerNames: names,
    scores: [0, 0],
    currentPlayer: 0,
    currentBreak: 0,
    highestBreak: [0, 0],
    targetPhase: 'RED',
    clearanceIndex: 0,
    freeBallActive: false,
    nominatedColor: null,
    snookered: false,
    consecutiveMisses: 0,
    lastFoul: null,
    bannerMessage: mode === 'PRACTICE' ? 'Solo Practice — Drag to aim, adjust spin & elevation' : 'Break off from the D-zone',
    phase: 'BALL_IN_HAND',
    winner: null,
    balls: createInitialBalls(),
    shotCount: 0,
    respottedBlackMode: false,
  };
}

export function getRedsRemaining(balls: BallState[]): number {
  return balls.filter((b) => !b.potted && b.color === 'red').length;
}

export function getExpectedClearanceColor(frame: FrameState): Exclude<BallColorName, 'cue' | 'red'> {
  if (frame.respottedBlackMode) return 'black';
  return COLOR_ORDER[Math.min(frame.clearanceIndex, COLOR_ORDER.length - 1)];
}

export function getLegalTargetColors(frame: FrameState): BallColorName[] {
  if (frame.respottedBlackMode) return ['black'];
  const redsLeft = getRedsRemaining(frame.balls);

  if (frame.targetPhase === 'RED' && redsLeft > 0) {
    if (frame.freeBallActive) {
      return ['red', ...COLOR_ORDER];
    }
    return ['red'];
  }
  if (frame.targetPhase === 'COLOR') {
    if (frame.nominatedColor) return [frame.nominatedColor];
    return [...COLOR_ORDER];
  }
  const clearanceColor = getExpectedClearanceColor(frame);
  if (frame.freeBallActive) {
    return [clearanceColor, ...COLOR_ORDER];
  }
  return [clearanceColor];
}

export function isColorLegal(frame: FrameState, color: BallColorName): boolean {
  if (color === 'cue') return false;
  return getLegalTargetColors(frame).includes(color);
}

export function getBallOnLabel(frame: FrameState): string {
  if (frame.respottedBlackMode) return 'Re-spotted Black (7)';
  if (frame.freeBallActive) return 'Free Ball!';
  const redsLeft = getRedsRemaining(frame.balls);
  if (frame.targetPhase === 'RED' && redsLeft > 0) return `Red (1) · ${redsLeft} left`;
  if (frame.targetPhase === 'COLOR') {
    return frame.nominatedColor ? `${BALL_LABELS[frame.nominatedColor]} (${BALL_VALUES[frame.nominatedColor]})` : 'Any Colour';
  }
  const c = getExpectedClearanceColor(frame);
  return `${BALL_LABELS[c]} (${BALL_VALUES[c]})`;
}

export function getPointsRemaining(frame: FrameState): number {
  if (frame.respottedBlackMode) return 7;
  const reds = getRedsRemaining(frame.balls);
  let colorsSum = 0;
  for (const b of frame.balls) {
    if (!b.potted && b.color !== 'cue' && b.color !== 'red') {
      colorsSum += b.value;
    }
  }
  // Each remaining red can be followed by a black (7)
  let total = reds * 8 + colorsSum;
  // If currently on a colour after potting a red, add 7 extra points potential
  if (frame.targetPhase === 'COLOR') {
    total += 7;
  }
  return total;
}

/**
 * Official color respotting: own spot if free, else highest-value free spot,
 * else closest open position along X line toward top cushion.
 */
export function respotColor(balls: BallState[], color: Exclude<BallColorName, 'cue' | 'red'>): void {
  const ball = balls.find((b) => b.color === color && b.potted);
  if (!ball) return;

  const trySpot = (x: number, z: number) => {
    if (!hasOverlap(balls, x, z, ball.id)) {
      ball.x = x;
      ball.y = 0;
      ball.z = z;
      ball.vx = 0;
      ball.vy = 0;
      ball.vz = 0;
      ball.wx = 0;
      ball.wy = 0;
      ball.wz = 0;
      ball.potted = false;
      ball.pocketId = null;
      return true;
    }
    return false;
  };

  // 1. Own spot
  if (trySpot(SPOTS[color].x, SPOTS[color].z)) return;

  // 2. Highest-value unoccupied color spot (black -> yellow)
  for (let i = COLOR_ORDER.length - 1; i >= 0; i--) {
    const c = COLOR_ORDER[i];
    if (trySpot(SPOTS[c].x, SPOTS[c].z)) return;
  }

  // 3. Slide toward top cushion along centre line
  for (let step = 1; step <= 25; step++) {
    const x = Math.min(SPOTS.black.x + step * (BALL_DIAMETER * 0.6), 1.73);
    if (trySpot(x, 0)) return;
  }
  // 4. Fallback toward baulk along centre line
  for (let step = 1; step <= 25; step++) {
    const x = Math.max(SPOTS.black.x - step * (BALL_DIAMETER * 0.6), -1.73);
    if (trySpot(x, 0)) return;
  }
}

function isLineBlocked(balls: BallState[], x1: number, z1: number, x2: number, z2: number, ignoreIds: Set<string>): boolean {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) return false;
  const blockDistSq = (BALL_DIAMETER - 0.002) * (BALL_DIAMETER - 0.002);

  for (const b of balls) {
    if (b.potted || ignoreIds.has(b.id)) continue;
    const t = Math.max(0, Math.min(1, ((b.x - x1) * dx + (b.z - z1) * dz) / lenSq));
    if (t <= 0.02 || t >= 0.98) continue;
    const px = x1 + t * dx;
    const pz = z1 + t * dz;
    const ex = b.x - px;
    const ez = b.z - pz;
    if (ex * ex + ez * ez < blockDistSq) return true;
  }
  return false;
}

export function isPlayerSnookered(frame: FrameState): boolean {
  const cue = frame.balls.find((b) => b.color === 'cue');
  if (!cue || cue.potted) return false;
  const legal = getLegalTargetColors(frame);
  const targets = frame.balls.filter((b) => !b.potted && legal.includes(b.color));
  if (targets.length === 0) return false;

  for (const t of targets) {
    const ignore = new Set([cue.id, t.id]);
    if (!isLineBlocked(frame.balls, cue.x, cue.z, t.x, t.z, ignore)) {
      return false;
    }
  }
  return true;
}

function checkFrameEnd(frame: FrameState): boolean {
  const redsLeft = getRedsRemaining(frame.balls);
  const colorsLeft = frame.balls.filter((b) => !b.potted && b.color !== 'cue' && b.color !== 'red');
  if (redsLeft === 0 && colorsLeft.length === 0) {
    if (frame.scores[0] > frame.scores[1]) {
      frame.winner = 0;
      frame.phase = 'FRAME_OVER';
      frame.bannerMessage = `${frame.playerNames[0]} wins the frame ${frame.scores[0]}–${frame.scores[1]}!`;
      return true;
    } else if (frame.scores[1] > frame.scores[0]) {
      frame.winner = 1;
      frame.phase = 'FRAME_OVER';
      frame.bannerMessage = `${frame.playerNames[1]} wins the frame ${frame.scores[1]}–${frame.scores[0]}!`;
      return true;
    } else {
      // Official Re-spotted Black on a tie!
      frame.respottedBlackMode = true;
      respotColor(frame.balls, 'black');
      frame.phase = 'BALL_IN_HAND';
      frame.bannerMessage = 'Scores tied! Re-spotted Black — cue ball in the D';
      return false;
    }
  }
  return false;
}

/**
 * Evaluates a completed shot under full British Snooker rules.
 */
export function resolveShot(prevFrame: FrameState, summary: ShotSummary): FrameState {
  const frame: FrameState = {
    ...prevFrame,
    scores: [...prevFrame.scores] as [number, number],
    highestBreak: [...prevFrame.highestBreak] as [number, number],
    balls: prevFrame.balls.map((b) => ({ ...b })),
    shotCount: prevFrame.shotCount + 1,
    lastFoul: null,
  };

  const p = frame.currentPlayer;
  const opp: 0 | 1 = p === 0 ? 1 : 0;
  const legalColors = getLegalTargetColors(frame);
  const redsLeftBefore = prevFrame.balls.filter((b) => !b.potted && b.color === 'red').length;

  // Free Practice Mode: never penalize, just score & respot cue/colors cleanly
  if (frame.mode === 'PRACTICE') {
    const cue = frame.balls.find((b) => b.color === 'cue');
    if (summary.cuePotted && cue) {
      cue.potted = false;
      cue.pocketId = null;
      cue.x = SPOTS.brown.x - 0.14;
      cue.z = 0;
      frame.bannerMessage = 'Cue ball returned to D-zone';
      frame.phase = 'BALL_IN_HAND';
    } else if (summary.potted.length > 0) {
      const gained = summary.potted.reduce((acc, c) => acc + BALL_VALUES[c], 0);
      frame.scores[0] += gained;
      frame.currentBreak += gained;
      frame.highestBreak[0] = Math.max(frame.highestBreak[0], frame.currentBreak);
      // Respot colours if reds remain
      if (getRedsRemaining(frame.balls) > 0) {
        summary.potted.forEach((c) => {
          if (c !== 'red' && c !== 'cue') respotColor(frame.balls, c);
        });
      }
      frame.bannerMessage = `Potted ${summary.potted.map((c) => BALL_LABELS[c]).join(', ')} (+${gained}) · Break ${frame.currentBreak}`;
      frame.phase = 'AIMING';
    } else {
      frame.currentBreak = 0;
      frame.bannerMessage = summary.firstHitColor ? `Contact: ${BALL_LABELS[summary.firstHitColor]}` : 'No contact';
      frame.phase = 'AIMING';
    }
    return frame;
  }

  // --- Official British Snooker Foul Evaluation ---
  let foulReason: string | null = null;
  let penaltyBase = 4;
  let isMiss = false;

  const bumpPenalty = (color: BallColorName | null) => {
    if (!color) return;
    penaltyBase = Math.max(penaltyBase, BALL_VALUES[color]);
  };

  if (summary.cuePotted) {
    foulReason = 'In-off (cue ball potted)';
    bumpPenalty(summary.firstHitColor);
  }

  if (summary.firstHitColor === null) {
    foulReason = foulReason ?? 'Foul and a miss — failed to hit a ball on';
    isMiss = true;
    bumpPenalty(legalColors[0]);
  } else if (!legalColors.includes(summary.firstHitColor)) {
    foulReason = foulReason ?? `Hit ${BALL_LABELS[summary.firstHitColor]} first (not ball on)`;
    isMiss = true;
    bumpPenalty(summary.firstHitColor);
    bumpPenalty(legalColors[0]);
  }

  // Check potted balls legality
  const pottedNonCue = summary.potted.filter((c) => c !== 'cue');
  if (pottedNonCue.length > 0 && !foulReason) {
    const firstLegalPot = legalColors.includes(pottedNonCue[0]);
    if (!firstLegalPot) {
      foulReason = `Potted ${BALL_LABELS[pottedNonCue[0]]} when not on`;
      bumpPenalty(pottedNonCue[0]);
    } else {
      // Check if multiple wrong colors potted
      const illegalPots = pottedNonCue.filter((c) => {
        if (frame.targetPhase === 'RED' && !frame.freeBallActive) return c !== 'red';
        return !legalColors.includes(c);
      });
      if (illegalPots.length > 0) {
        foulReason = `Potted illegal ball (${BALL_LABELS[illegalPots[0]]})`;
        illegalPots.forEach(bumpPenalty);
      }
    }
  }

  // Handle Foul
  if (foulReason) {
    frame.scores[opp] += penaltyBase;
    frame.currentBreak = 0;
    frame.freeBallActive = false;
    frame.nominatedColor = null;

    if (isMiss) {
      frame.consecutiveMisses += 1;
    } else {
      frame.consecutiveMisses = 0;
    }

    // Respot any potted colours (reds always stay potted)
    for (const c of pottedNonCue) {
      if (c !== 'red') {
        respotColor(frame.balls, c);
      }
    }

    // If cue ball potted, restore it to D-zone
    const cue = frame.balls.find((b) => b.color === 'cue');
    if (summary.cuePotted && cue) {
      cue.potted = false;
      cue.pocketId = null;
      cue.x = SPOTS.brown.x - 0.14;
      cue.z = 0;
    }

    // Switch turn to opponent
    frame.currentPlayer = opp;
    const snookeredAfterFoul = !summary.cuePotted && isPlayerSnookered(frame);

    const foulInfo: FoulInfo = {
      points: penaltyBase,
      reason: foulReason,
      isMiss,
      missCount: frame.consecutiveMisses,
      canAskReplay: isMiss && frame.consecutiveMisses < MISS_CAP,
      freeBallAvailable: snookeredAfterFoul,
      byPlayer: p,
    };

    frame.lastFoul = foulInfo;

    if (frame.respottedBlackMode) {
      // Foul on re-spotted black immediately ends the frame!
      frame.winner = opp;
      frame.phase = 'FRAME_OVER';
      frame.bannerMessage = `Foul on re-spotted Black! ${frame.playerNames[opp]} wins!`;
      return frame;
    }

    frame.bannerMessage = `Foul (+${penaltyBase} to ${frame.playerNames[opp]}): ${foulReason}${
      frame.consecutiveMisses >= MISS_CAP ? ' — 3rd miss cap reached!' : ''
    }`;

    if (summary.cuePotted) {
      frame.phase = 'BALL_IN_HAND';
    } else if (frame.mode === 'BOT' && opp === 1) {
      // Bot automatically accepts playing from here (with free ball if snookered)
      if (snookeredAfterFoul) frame.freeBallActive = true;
      frame.phase = 'BOT_THINKING';
    } else {
      frame.phase = 'FOUL_CHOICE';
    }

    // Update target phase if last red was accidentally potted during foul
    if (getRedsRemaining(frame.balls) === 0 && frame.targetPhase === 'RED') {
      frame.targetPhase = 'COLOR_CLEARANCE';
      frame.clearanceIndex = 0;
    }
    return frame;
  }

  // --- Legal Shot ---
  frame.consecutiveMisses = 0;
  frame.freeBallActive = false;
  frame.nominatedColor = null;

  if (pottedNonCue.length > 0) {
    let pointsGained = 0;
    if (prevFrame.freeBallActive) {
      // Free ball scores the value of the ball-on
      const onValue = redsLeftBefore > 0 ? 1 : BALL_VALUES[getExpectedClearanceColor(prevFrame)];
      pointsGained = onValue;
      // Respot the nominated free ball if it was a colour
      for (const c of pottedNonCue) {
        if (c !== 'red') respotColor(frame.balls, c);
      }
    } else {
      for (const c of pottedNonCue) {
        pointsGained += BALL_VALUES[c];
      }
    }

    frame.scores[p] += pointsGained;
    frame.currentBreak += pointsGained;
    frame.highestBreak[p] = Math.max(frame.highestBreak[p], frame.currentBreak);

    // Advance target phase
    if (frame.targetPhase === 'RED' || (prevFrame.freeBallActive && redsLeftBefore > 0)) {
      frame.targetPhase = 'COLOR';
      frame.bannerMessage = `${frame.playerNames[p]} potted ${pottedNonCue.map((c) => BALL_LABELS[c]).join(', ')} (+${pointsGained}) — On a Colour! Break: ${frame.currentBreak}`;
    } else if (frame.targetPhase === 'COLOR') {
      // Respot the potted colour when reds remain or just after the last red
      for (const c of pottedNonCue) {
        if (c !== 'red') respotColor(frame.balls, c);
      }
      if (getRedsRemaining(frame.balls) > 0) {
        frame.targetPhase = 'RED';
        frame.bannerMessage = `${frame.playerNames[p]} potted ${pottedNonCue.map((c) => BALL_LABELS[c]).join(', ')} (+${pointsGained}) — Break: ${frame.currentBreak}`;
      } else {
        frame.targetPhase = 'COLOR_CLEARANCE';
        frame.clearanceIndex = 0;
        frame.bannerMessage = `Final colours! Next: Yellow (2) · Break: ${frame.currentBreak}`;
      }
    } else if (frame.targetPhase === 'COLOR_CLEARANCE') {
      frame.clearanceIndex += 1;
      const nextColor = COLOR_ORDER[frame.clearanceIndex];
      frame.bannerMessage = nextColor
        ? `${frame.playerNames[p]} potted ${BALL_LABELS[pottedNonCue[0]]} (+${pointsGained}) — Next: ${BALL_LABELS[nextColor]}`
        : `Frame complete!`;
    }

    frame.snookered = false;
    if (checkFrameEnd(frame)) return frame;

    frame.phase = frame.mode === 'BOT' && p === 1 ? 'BOT_THINKING' : 'AIMING';
    return frame;
  }

  // Legal safety / miss without pot -> switch turn
  frame.currentBreak = 0;
  frame.currentPlayer = opp;
  if (getRedsRemaining(frame.balls) > 0) {
    frame.targetPhase = 'RED';
  } else {
    frame.targetPhase = 'COLOR_CLEARANCE';
    // Ensure clearanceIndex points to lowest colour still on table
    while (
      frame.clearanceIndex < COLOR_ORDER.length &&
      frame.balls.find((b) => b.color === COLOR_ORDER[frame.clearanceIndex])?.potted
    ) {
      frame.clearanceIndex++;
    }
  }

  frame.snookered = isPlayerSnookered(frame);
  frame.bannerMessage = frame.snookered
    ? `${frame.playerNames[opp]} is SNOOKERED! Try a swerve, massé, or cushion escape.`
    : `${frame.playerNames[opp]}'s turn — ${getBallOnLabel(frame)}`;

  frame.phase = frame.mode === 'BOT' && opp === 1 ? 'BOT_THINKING' : 'AIMING';
  return frame;
}
