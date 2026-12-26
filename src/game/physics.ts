import {
  BALL_DIAMETER,
  BALL_FRICTION_THROW,
  BALL_RADIUS,
  BALL_RESTITUTION,
  BALL_VALUES,
  BAULK_X,
  CUSHION_RESTITUTION,
  CUSHION_SEGMENTS,
  D_RADIUS,
  GRAVITY,
  JAW_KNUCKLE_RADIUS,
  MAX_SHOT_SPEED,
  MIN_SHOT_SPEED,
  MU_ROLL,
  MU_SLIDE,
  MU_SPIN_DECAY,
  PHYSICS_DT,
  POCKETS,
  SIDE_SPIN_CUSHION_FACTOR,
  SLEEP_SPEED,
  SLEEP_SPIN,
  SPOTS,
  TABLE_HALF_LEN,
  TABLE_HALF_WID,
} from './constants';
import type { BallState, ShotInput, ShotPrediction, ShotSummary, TrajectoryPoint } from './types';

export function cloneBalls(balls: BallState[]): BallState[] {
  return balls.map((b) => ({ ...b }));
}

export function createInitialBalls(): BallState[] {
  const balls: BallState[] = [];

  // Cue ball starts inside the D
  balls.push({
    id: 'cue',
    color: 'cue',
    value: 0,
    x: BAULK_X - 0.14,
    y: 0,
    z: -0.09,
    vx: 0,
    vy: 0,
    vz: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    potted: false,
    pocketId: null,
  });

  // 6 Colours on official spots
  (['yellow', 'green', 'brown', 'blue', 'pink', 'black'] as const).forEach((color) => {
    balls.push({
      id: color,
      color,
      value: BALL_VALUES[color],
      x: SPOTS[color].x,
      y: 0,
      z: SPOTS[color].z,
      vx: 0,
      vy: 0,
      vz: 0,
      wx: 0,
      wy: 0,
      wz: 0,
      potted: false,
      pocketId: null,
    });
  });

  // 15 Reds triangle just behind Pink
  const gap = 0.0018;
  const rowDx = Math.sqrt(3) * (BALL_RADIUS + gap * 0.5);
  const startX = SPOTS.pink.x + BALL_DIAMETER + 0.005;
  let redIdx = 1;
  for (let row = 0; row < 5; row++) {
    const x = startX + row * rowDx;
    for (let col = 0; col <= row; col++) {
      const z = (col - row / 2) * (BALL_DIAMETER + gap);
      balls.push({
        id: `red-${redIdx++}`,
        color: 'red',
        value: 1,
        x,
        y: 0,
        z,
        vx: 0,
        vy: 0,
        vz: 0,
        wx: 0,
        wy: 0,
        wz: 0,
        potted: false,
        pocketId: null,
      });
    }
  }

  return balls;
}

export function isInsideD(x: number, z: number): boolean {
  if (x > BAULK_X + 0.002) return false;
  const dx = x - BAULK_X;
  const dz = z;
  return dx * dx + dz * dz <= (D_RADIUS + 0.002) * (D_RADIUS + 0.002);
}

export function clampToD(x: number, z: number): { x: number; z: number } {
  const clampedX = Math.min(BAULK_X, Math.max(-TABLE_HALF_LEN + BALL_RADIUS + 0.015, x));
  const dx = clampedX - BAULK_X;
  const dz = z;
  const dist = Math.hypot(dx, dz);
  const maxR = D_RADIUS - 0.004;
  if (dist > maxR && dist > 1e-6) {
    return {
      x: BAULK_X + (dx / dist) * maxR,
      z: (dz / dist) * maxR,
    };
  }
  return { x: clampedX, z };
}

export function hasOverlap(balls: BallState[], x: number, z: number, ignoreId: string): boolean {
  const minDistSq = (BALL_DIAMETER + 0.002) * (BALL_DIAMETER + 0.002);
  for (const b of balls) {
    if (b.potted || b.id === ignoreId) continue;
    const dx = b.x - x;
    const dz = b.z - z;
    if (dx * dx + dz * dz < minDistSq) return true;
  }
  return false;
}

/**
 * Applies a cue strike to the cue ball with true spin (top/back/side English)
 * and cue elevation angle (0–82° for authentic swerve / massé curves).
 */
export function applyCueStrike(cue: BallState, shot: ShotInput): void {
  const power = Math.max(0.04, Math.min(1, shot.power));
  const elevRad = (Math.max(0, Math.min(82, shot.elevationDeg)) * Math.PI) / 180;
  const speed = MIN_SHOT_SPEED + Math.pow(power, 1.28) * (MAX_SHOT_SPEED - MIN_SHOT_SPEED);

  const dirX = Math.cos(shot.aimAngle);
  const dirZ = Math.sin(shot.aimAngle);

  const cosE = Math.cos(elevRad);
  const sinE = Math.sin(elevRad);
  const horizFactor = 0.28 + 0.72 * cosE;
  const v0 = speed * horizFactor;

  cue.vx = dirX * v0;
  cue.vz = dirZ * v0;

  // Slight hop on steep elevation with firm stroke
  if (shot.elevationDeg >= 40 && power >= 0.5 && shot.spinY > -0.3) {
    cue.vy = Math.min(0.55, sinE * power * 0.55);
  } else {
    cue.vy = 0;
  }

  // Rigid-body sphere impulse: omega = (5 / 2) * (offset / R^2) * v
  // With max practical chalked tip offset = 0.68 * R -> max spin factor = 1.70 * v / R
  const tipOffset = 0.68;
  const maxSpinFactor = 2.5 * tipOffset; // 1.70
  const baseRoll = speed / BALL_RADIUS;

  // Vertical tip offset: +1 = full topspin (follow), 0 = center/stun, -1 = full backspin (screw)
  const fwdSpin = shot.spinY * maxSpinFactor * baseRoll * (0.45 + 0.55 * cosE);
  // Horizontal tip offset: +1 = right English, -1 = left English
  const sideSpin = shot.spinX * maxSpinFactor * baseRoll;

  // Forward roll axis: moving along +X gives wz = -v/R, moving along +Z gives wx = +v/R
  cue.wx = dirZ * fwdSpin;
  cue.wz = -dirX * fwdSpin;

  // Tilted cue splits side spin into:
  // 1) Vertical-axis English (wy) that throws off cushions
  // 2) Horizontal swerve axis aligned with aim direction (dirX, dirZ) that creates true curved massé!
  cue.wy = sideSpin * (0.35 + 0.65 * cosE);
  const swerveSpin = sideSpin * sinE * 1.45;
  cue.wx += dirX * swerveSpin;
  cue.wz += dirZ * swerveSpin;
}

export interface PhysicsCallbacks {
  onBallCollision?: (speed: number, a: BallState, b: BallState) => void;
  onCushionCollision?: (speed: number, b: BallState) => void;
  onPocket?: (b: BallState, pocketId: string) => void;
}

/**
 * Exact collision response between a moving ball and all 6 straight cushion rails
 * plus the 12 rounded pocket jaw knuckles. Prevents sticking and produces true snooker rebounds.
 */
function resolveCushionCollisions(
  b: BallState,
  summary?: ShotSummary,
  callbacks?: PhysicsCallbacks
): void {
  let collided = false;
  let maxImpact = 0;

  for (const seg of CUSHION_SEGMENTS) {
    const sx = seg.x2 - seg.x1;
    const sz = seg.z2 - seg.z1;
    const segLenSq = sx * sx + sz * sz;
    if (segLenSq < 1e-8) continue;

    // Projection along the straight rail segment
    const proj = ((b.x - seg.x1) * sx + (b.z - seg.z1) * sz) / segLenSq;

    if (proj >= 0 && proj <= 1) {
      // Interior straight cushion face collision
      const signedDist = (b.x - seg.x1) * seg.nx + (b.z - seg.z1) * seg.nz;
      if (signedDist < BALL_RADIUS && signedDist > -0.05) {
        // Push cleanly out onto playing surface
        const pen = BALL_RADIUS - signedDist;
        b.x += seg.nx * pen;
        b.z += seg.nz * pen;

        const vn = b.vx * seg.nx + b.vz * seg.nz;
        if (vn < 0) {
          const impact = -vn;
          maxImpact = Math.max(maxImpact, impact);
          // Tangent unit vector along rail face
          const tx = -seg.nz;
          const tz = seg.nx;
          const vt = b.vx * tx + b.vz * tz;

          // Reflect normal velocity with lively snooker restitution
          const newVn = impact * CUSHION_RESTITUTION;

          // Running / check side spin effect scaled cleanly by impact speed (prevents low-speed jitter!)
          const spinEffect = Math.min(1, impact / 0.75) * b.wy * BALL_RADIUS * SIDE_SPIN_CUSHION_FACTOR;
          const newVt = vt * 0.96 - spinEffect;

          b.vx = seg.nx * newVn + tx * newVt;
          b.vz = seg.nz * newVn + tz * newVt;

          // Cushion absorbs part of side English and adds tiny cloth-matching roll
          b.wy *= 0.62;
          collided = true;
        }
      }
    } else {
      // Endpoint rounded pocket jaw knuckle collision (smooth authentic jaw rattle!)
      const ex = proj < 0 ? seg.x1 : seg.x2;
      const ez = proj < 0 ? seg.z1 : seg.z2;
      // Knuckle center sits slightly inside the rubber cushion behind the nose corner
      const kx = ex - seg.nx * JAW_KNUCKLE_RADIUS;
      const kz = ez - seg.nz * JAW_KNUCKLE_RADIUS;

      const dx = b.x - kx;
      const dz = b.z - kz;
      const distSq = dx * dx + dz * dz;
      const minDist = BALL_RADIUS + JAW_KNUCKLE_RADIUS;

      if (distSq < minDist * minDist && distSq > 1e-10) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;

        // Separate ball cleanly from jaw knuckle
        const pen = minDist - dist;
        b.x += nx * pen;
        b.z += nz * pen;

        const vn = b.vx * nx + b.vz * nz;
        if (vn < 0) {
          const impact = -vn;
          maxImpact = Math.max(maxImpact, impact);
          b.vx -= (1 + CUSHION_RESTITUTION * 0.92) * vn * nx;
          b.vz -= (1 + CUSHION_RESTITUTION * 0.92) * vn * nz;
          b.wy *= 0.7;
          collided = true;
        }
      }
    }
  }

  if (collided && maxImpact > 0.04) {
    if (summary && summary.firstHitColor !== null) {
      summary.anyRailAfterContact = true;
    }
    callbacks?.onCushionCollision?.(maxImpact, b);
  }
}

export function stepPhysics(
  balls: BallState[],
  dt: number,
  summary?: ShotSummary,
  callbacks?: PhysicsCallbacks
): boolean {
  let anyMoving = false;
  const minDist = BALL_DIAMETER;
  const minDistSq = minDist * minDist;

  // 1. Integrate motion, spin, cloth friction & massé curve
  for (const b of balls) {
    if (b.potted) continue;

    // Vertical gravity (for slight jump/hop shots)
    if (b.y > 0 || b.vy > 0) {
      b.vy -= GRAVITY * dt;
      b.y += b.vy * dt;
      if (b.y <= 0) {
        b.y = 0;
        b.vy = Math.abs(b.vy) > 0.14 ? -b.vy * 0.34 : 0;
      }
    }

    const onCloth = b.y <= 0.002;
    const speed = Math.hypot(b.vx, b.vz);
    const spinMag = Math.hypot(b.wx, b.wy, b.wz);

    if (speed < SLEEP_SPEED && spinMag < SLEEP_SPIN && b.y <= 0.001 && Math.abs(b.vy) < 0.01) {
      b.vx = 0;
      b.vz = 0;
      b.wx = 0;
      b.wy = 0;
      b.wz = 0;
      continue;
    }

    anyMoving = true;

    if (onCloth) {
      // Bottom contact point relative slip velocity against baize:
      // v_contact = v_center + w x (0, -R, 0) = (vx + wz*R, 0, vz - wx*R)
      const relX = b.vx + b.wz * BALL_RADIUS;
      const relZ = b.vz - b.wx * BALL_RADIUS;
      const relSpeed = Math.hypot(relX, relZ);

      if (relSpeed > 0.015) {
        // Sliding phase: friction brings contact slip toward pure rolling
        const decel = MU_SLIDE * GRAVITY;
        const ux = relX / relSpeed;
        const uz = relZ / relSpeed;
        const impulse = Math.min(decel * dt, relSpeed / 3.5);

        b.vx -= ux * impulse;
        b.vz -= uz * impulse;

        // Exact solid-sphere torque update (5 / 2R)
        // Automatically produces stun, screw back, follow, AND true curved massé swerve!
        const angImpulse = (2.5 * impulse) / BALL_RADIUS;
        b.wx += uz * angImpulse;
        b.wz -= ux * angImpulse;
      } else {
        // Pure rolling phase
        if (speed > 0.0001) {
          const rollDecel = MU_ROLL * GRAVITY * dt;
          const nextSpeed = Math.max(0, speed - rollDecel);
          const ratio = nextSpeed / speed;
          b.vx *= ratio;
          b.vz *= ratio;
        }
        // Keep angular velocity cleanly matched to rolling
        b.wx = b.vz / BALL_RADIUS;
        b.wz = -b.vx / BALL_RADIUS;
      }

      // Decay vertical-axis side English (wy)
      if (Math.abs(b.wy) > 0.001) {
        const wyDecel = MU_SPIN_DECAY * dt * 28;
        if (Math.abs(b.wy) <= wyDecel) b.wy = 0;
        else b.wy -= Math.sign(b.wy) * wyDecel;
      }
    }

    b.x += b.vx * dt;
    b.z += b.vz * dt;
  }

  // 2. Pocket capture checks (clean pocket mouth & rear funnel)
  for (const b of balls) {
    if (b.potted) continue;
    let pocketed = false;
    for (const p of POCKETS) {
      const dx = b.x - p.x;
      const dz = b.z - p.z;
      const d = Math.hypot(dx, dz);
      // Capture inside pocket bowl OR if ball passed beyond the table rail edge near this pocket
      const pastEdge = Math.abs(b.x) > TABLE_HALF_LEN + 0.012 || Math.abs(b.z) > TABLE_HALF_WID + 0.012;
      if (d < p.captureRadius || (pastEdge && d < p.captureRadius * 1.45)) {
        b.potted = true;
        b.pocketId = p.id;
        b.vx = 0;
        b.vy = 0;
        b.vz = 0;
        b.wx = 0;
        b.wy = 0;
        b.wz = 0;
        if (summary) {
          if (b.color === 'cue') summary.cuePotted = true;
          else summary.potted.push(b.color);
        }
        callbacks?.onPocket?.(b, p.id);
        pocketed = true;
        break;
      }
    }
    if (pocketed) continue;

    // 3. Exact straight rail + pocket jaw knuckle collisions
    resolveCushionCollisions(b, summary, callbacks);
  }

  // 4. Ball-to-ball elastic collisions with friction throw & spin transfer
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    if (a.potted) continue;
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j];
      if (b.potted) continue;
      if (Math.abs(a.y - b.y) > BALL_DIAMETER * 0.9) continue;

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDistSq || distSq < 1e-12) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;

      // Separate overlap symmetrically
      const overlap = (minDist - dist) * 0.5;
      a.x -= nx * overlap;
      a.z -= nz * overlap;
      b.x += nx * overlap;
      b.z += nz * overlap;

      const rvx = a.vx - b.vx;
      const rvz = a.vz - b.vz;
      const velAlongNormal = rvx * nx + rvz * nz;
      if (velAlongNormal <= 0) continue;

      if (summary && summary.firstHitColor === null) {
        if (a.color === 'cue') summary.firstHitColor = b.color;
        else if (b.color === 'cue') summary.firstHitColor = a.color;
      }

      const impulse = (1 + BALL_RESTITUTION) * velAlongNormal * 0.5;
      a.vx -= impulse * nx;
      a.vz -= impulse * nz;
      b.vx += impulse * nx;
      b.vz += impulse * nz;

      // Tangent throw from relative velocity & side spin
      const tx = -nz;
      const tz = nx;
      const velAlongTangent = rvx * tx + rvz * tz;
      const throwImpulse = velAlongTangent * BALL_FRICTION_THROW + (a.wy - b.wy) * BALL_RADIUS * 0.04;
      a.vx -= throwImpulse * tx;
      a.vz -= throwImpulse * tz;
      b.vx += throwImpulse * tx;
      b.vz += throwImpulse * tz;

      // Slight opposite side-spin gear transfer
      const transfer = (a.wy - b.wy) * 0.12;
      a.wy -= transfer;
      b.wy += transfer;

      callbacks?.onBallCollision?.(velAlongNormal, a, b);
    }
  }

  return anyMoving;
}

/**
 * Predicts the real curved trajectory of the cue ball including spin & massé elevation,
 * cushion bounces, ghost-ball impact point, object-ball path, and post-impact cue deflection.
 */
export function predictShot(
  balls: BallState[],
  shot: ShotInput,
  isColorLegalFn: (color: BallState['color']) => boolean
): ShotPrediction {
  const simBalls = cloneBalls(balls);
  const cue = simBalls.find((b) => b.color === 'cue');
  if (!cue || cue.potted) {
    return {
      cuePath: [],
      impactPoint: null,
      hitBallId: null,
      hitBallColor: null,
      objectPath: [],
      postCuePath: [],
      isLegalFirstHit: false,
    };
  }

  // Use preview power floor so guidelines remain clear even at low charge
  const previewShot: ShotInput = {
    ...shot,
    power: Math.max(0.32, shot.power),
  };
  applyCueStrike(cue, previewShot);

  const cuePath: TrajectoryPoint[] = [{ x: cue.x, y: cue.y + BALL_RADIUS, z: cue.z }];
  const postCuePath: TrajectoryPoint[] = [];
  const objectPath: TrajectoryPoint[] = [];

  let hitBallId: string | null = null;
  let hitBallColor: BallState['color'] | null = null;
  let impactPoint: TrajectoryPoint | null = null;
  let hitBallIndex = -1;
  let postSteps = 0;

  const summary: ShotSummary = {
    firstHitColor: null,
    potted: [],
    cuePotted: false,
    anyRailAfterContact: false,
    shotHadSpin: Math.abs(shot.spinX) > 0.05 || Math.abs(shot.spinY) > 0.05,
    shotWasElevated: shot.elevationDeg > 2,
  };

  // Compact Snooker Stars-style guideline caps (clean, readable, never cluttered!)
  const MAX_CUE_GUIDE_DIST = 1.05;   // max distance if aiming into open space
  const MAX_OBJECT_STUB_DIST = 0.25; // crisp ~4.8 ball-diameter object-ball line (doesn't touch pocket)
  const MAX_POST_CUE_DIST = 0.19;    // short crisp white-ball departure stub
  let cueTravelDist = 0;
  let objectStubDist = 0;
  let postCueDist = 0;

  const maxSteps = 420;
  for (let s = 0; s < maxSteps; s++) {
    const prevCueX = cue.x;
    const prevCueZ = cue.z;
    const moving = stepPhysics(simBalls, PHYSICS_DT, summary, {
      onBallCollision: (_spd, a, b) => {
        if (hitBallId === null && (a.color === 'cue' || b.color === 'cue')) {
          const target = a.color === 'cue' ? b : a;
          hitBallId = target.id;
          hitBallColor = target.color;
          hitBallIndex = simBalls.indexOf(target);
          impactPoint = { x: cue.x, y: cue.y + BALL_RADIUS, z: cue.z };
          postCuePath.push({ x: cue.x, y: cue.y + BALL_RADIUS, z: cue.z });
          objectPath.push({ x: target.x, y: target.y + BALL_RADIUS, z: target.z });
        }
      },
    });

    if (hitBallId === null) {
      cueTravelDist += Math.hypot(cue.x - prevCueX, cue.z - prevCueZ);
      if (s % 2 === 0) {
        cuePath.push({ x: cue.x, y: cue.y + BALL_RADIUS, z: cue.z });
      }
      if (cue.potted || cueTravelDist >= MAX_CUE_GUIDE_DIST) break;
    } else {
      postSteps++;
      const hitBallRef = hitBallIndex >= 0 ? simBalls[hitBallIndex] : null;
      if (postSteps % 2 === 0) {
        if (!cue.potted && postCueDist < MAX_POST_CUE_DIST) {
          const lastP = postCuePath[postCuePath.length - 1];
          const segD = lastP ? Math.hypot(cue.x - lastP.x, cue.z - lastP.z) : 0;
          postCueDist += segD;
          postCuePath.push({ x: cue.x, y: cue.y + BALL_RADIUS, z: cue.z });
        }
        if (hitBallRef && !hitBallRef.potted && objectStubDist < MAX_OBJECT_STUB_DIST) {
          const lastO = objectPath[objectPath.length - 1];
          const segO = lastO ? Math.hypot(hitBallRef.x - lastO.x, hitBallRef.z - lastO.z) : 0;
          objectStubDist += segO;
          objectPath.push({ x: hitBallRef.x, y: hitBallRef.y + BALL_RADIUS, z: hitBallRef.z });
        }
      }
      if ((objectStubDist >= MAX_OBJECT_STUB_DIST && postCueDist >= MAX_POST_CUE_DIST) || postSteps > 75) break;
    }

    if (!moving) break;
  }

  return {
    cuePath,
    impactPoint,
    hitBallId,
    hitBallColor,
    objectPath,
    postCuePath,
    isLegalFirstHit: hitBallColor ? isColorLegalFn(hitBallColor) : true,
  };
}
