import {
  BALL_DIAMETER,
  BALL_RADIUS,
  BALL_RESTITUTION,
  BALL_VALUES,
  BAULK_X,
  CUSHION_RESTITUTION,
  D_RADIUS,
  GRAVITY,
  MASSE_CURVE_GAIN,
  MAX_SHOT_SPEED,
  MIDDLE_MOUTH_HALF,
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
  CORNER_MOUTH_HALF,
  BALL_FRICTION_THROW,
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
    z: -0.1,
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
  const gap = 0.0022;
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
  const clampedX = Math.min(BAULK_X, Math.max(-TABLE_HALF_LEN + BALL_RADIUS + 0.01, x));
  const dx = clampedX - BAULK_X;
  const dz = z;
  const dist = Math.hypot(dx, dz);
  const maxR = D_RADIUS - 0.003;
  if (dist > maxR && dist > 1e-6) {
    return {
      x: BAULK_X + (dx / dist) * maxR,
      z: (dz / dist) * maxR,
    };
  }
  return { x: clampedX, z };
}

export function hasOverlap(balls: BallState[], x: number, z: number, ignoreId: string): boolean {
  const minDistSq = (BALL_DIAMETER + 0.003) * (BALL_DIAMETER + 0.003);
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
 * and cue elevation angle (0–85° for authentic swerve / massé curves).
 */
export function applyCueStrike(cue: BallState, shot: ShotInput): void {
  const power = Math.max(0.02, Math.min(1, shot.power));
  const elevRad = (Math.max(0, Math.min(85, shot.elevationDeg)) * Math.PI) / 180;
  const speed = MIN_SHOT_SPEED + Math.pow(power, 1.32) * (MAX_SHOT_SPEED - MIN_SHOT_SPEED);

  const dirX = Math.cos(shot.aimAngle);
  const dirZ = Math.sin(shot.aimAngle);
  const rightX = -dirZ;
  const rightZ = dirX;

  // Horizontal launch speed reduces with steeper cue elevation (energy goes into spin + downward push)
  const cosE = Math.cos(elevRad);
  const sinE = Math.sin(elevRad);
  const horizFactor = 0.28 + 0.72 * cosE;
  const v0 = speed * horizFactor;

  cue.vx = dirX * v0;
  cue.vz = dirZ * v0;

  // Slight hop/jump on very steep elevation with hard strike
  if (shot.elevationDeg >= 38 && power >= 0.45 && shot.spinY > -0.35) {
    cue.vy = Math.min(0.62, sinE * power * 0.65);
  } else {
    cue.vy = 0;
  }

  // Angular velocity imparted by off-center tip strike (r_tip ~ 0.65 * R max)
  const spinScale = (speed / BALL_RADIUS) * 0.62;
  const fwdSpin = shot.spinY * spinScale * (0.45 + 0.55 * cosE); // top (+)/back (-)
  const sideSpin = shot.spinX * spinScale;                        // right (+)/left (-)

  // Pure roll axis for forward motion (dirX, dirZ) is (wx, wz) = (-dirZ, dirX) * w_fwd
  cue.wx = -dirZ * fwdSpin;
  cue.wz = dirX * fwdSpin;

  // Tilted side spin from elevated cue creates BOTH vertical-axis English (wy)
  // AND horizontal-axis swerve spin aligned with the shot direction (dirX, dirZ)!
  // That horizontal swerve spin produces the classic curved massé trajectory.
  const swerveComponent = sideSpin * sinE * 2.15;
  cue.wy = sideSpin * (0.35 + 0.65 * cosE);
  cue.wx += rightX * (-swerveComponent * 0.0) + dirX * swerveComponent;
  cue.wz += rightZ * (-swerveComponent * 0.0) + dirZ * swerveComponent;
}

export interface PhysicsCallbacks {
  onBallCollision?: (speed: number, a: BallState, b: BallState) => void;
  onCushionCollision?: (speed: number, b: BallState) => void;
  onPocket?: (b: BallState, pocketId: string) => void;
}

function isNearPocketMouth(x: number, z: number): boolean {
  // End cushions (+/- X)
  if (Math.abs(Math.abs(z) - TABLE_HALF_WID) < CORNER_MOUTH_HALF) return true;
  // Side cushions (+/- Z)
  if (Math.abs(Math.abs(x) - TABLE_HALF_LEN) < CORNER_MOUTH_HALF) return true;
  if (Math.abs(x) < MIDDLE_MOUTH_HALF) return true;
  return false;
}

export function stepPhysics(
  balls: BallState[],
  dt: number,
  summary?: ShotSummary,
  callbacks?: PhysicsCallbacks
): boolean {
  let anyMoving = false;
  const minX = -TABLE_HALF_LEN + BALL_RADIUS;
  const maxX = TABLE_HALF_LEN - BALL_RADIUS;
  const minZ = -TABLE_HALF_WID + BALL_RADIUS;
  const maxZ = TABLE_HALF_WID - BALL_RADIUS;
  const minDist = BALL_DIAMETER;
  const minDistSq = minDist * minDist;

  // 1. Integrate motion, spin, cloth friction & massé swerve
  for (const b of balls) {
    if (b.potted) continue;

    // Vertical gravity (for slight jump shots)
    if (b.y > 0 || b.vy > 0) {
      b.vy -= GRAVITY * dt;
      b.y += b.vy * dt;
      if (b.y <= 0) {
        b.y = 0;
        b.vy = Math.abs(b.vy) > 0.16 ? -b.vy * 0.36 : 0;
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
      // Relative slip velocity of the bottom contact point of the ball against the cloth
      // v_contact = v_center + w x (0, -R, 0)
      // (wx, wy, wz) x (0, -R, 0) = (wz*R, 0, -wx*R)
      const relX = b.vx + b.wz * BALL_RADIUS;
      const relZ = b.vz - b.wx * BALL_RADIUS;
      const relSpeed = Math.hypot(relX, relZ);

      if (relSpeed > 0.018) {
        // Sliding phase: strong cloth friction pulls contact point toward pure rolling
        const decel = MU_SLIDE * GRAVITY;
        const ux = relX / relSpeed;
        const uz = relZ / relSpeed;
        const impulse = Math.min(decel * dt, relSpeed / 3.5);

        b.vx -= ux * impulse;
        b.vz -= uz * impulse;

        // Spin evolves toward rolling (factor 5/2 for solid sphere)
        const angImpulse = (2.5 * impulse) / BALL_RADIUS;
        b.wx += uz * angImpulse * 0.85;
        b.wz -= ux * angImpulse * 0.85;

        // Extra lateral massé/swerve curve proportional to vertical spin * elevation tilt
        // Cross product between horizontal spin axis and cloth normal curves ball smoothly
        const horizSpin = Math.hypot(b.wx, b.wz);
        if (horizSpin > 1 && Math.abs(b.wy) > 0.1) {
          const curveAx = (b.wz * 0.0 + (-b.wz)) * 0.0; // kept for clarity below
          void curveAx;
          const swerveScale = MASSE_CURVE_GAIN * dt;
          b.vx += -uz * Math.sign(b.wy) * Math.min(1, horizSpin / 80) * swerveScale * 0.35;
          b.vz += ux * Math.sign(b.wy) * Math.min(1, horizSpin / 80) * swerveScale * 0.35;
        }
      } else {
        // Pure rolling phase
        if (speed > 0.0001) {
          const rollDecel = MU_ROLL * GRAVITY * dt;
          const nextSpeed = Math.max(0, speed - rollDecel);
          const ratio = nextSpeed / speed;
          b.vx *= ratio;
          b.vz *= ratio;
        }
        // Keep angular velocity synced with rolling
        b.wx = b.vz / BALL_RADIUS;
        b.wz = -b.vx / BALL_RADIUS;
      }

      // Decay vertical-axis side English (wy)
      if (Math.abs(b.wy) > 0.001) {
        const wyDecel = MU_SPIN_DECAY * dt * 32;
        if (Math.abs(b.wy) <= wyDecel) b.wy = 0;
        else b.wy -= Math.sign(b.wy) * wyDecel;
      }
    }

    b.x += b.vx * dt;
    b.z += b.vz * dt;
  }

  // 2. Pocket capture checks
  for (const b of balls) {
    if (b.potted) continue;
    for (const p of POCKETS) {
      const dx = b.x - p.x;
      const dz = b.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < p.captureRadius) {
        // Slight magnetic drop when well inside mouth
        if (d < p.captureRadius * 0.86 || b.y < 0.05) {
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
          break;
        }
      }
    }
  }

  // 3. Cushion rebounds (skip pocket mouth openings)
  for (const b of balls) {
    if (b.potted) continue;
    let hitCushion = false;
    let impactSpeed = 0;

    if (b.x < minX && !isNearPocketMouth(b.x, b.z)) {
      b.x = minX;
      impactSpeed = Math.abs(b.vx);
      b.vx = Math.abs(b.vx) * CUSHION_RESTITUTION;
      // Side English shifts rebound angle along Z
      b.vz += b.wy * BALL_RADIUS * SIDE_SPIN_CUSHION_FACTOR;
      b.wy *= 0.62;
      hitCushion = true;
    } else if (b.x > maxX && !isNearPocketMouth(b.x, b.z)) {
      b.x = maxX;
      impactSpeed = Math.abs(b.vx);
      b.vx = -Math.abs(b.vx) * CUSHION_RESTITUTION;
      b.vz -= b.wy * BALL_RADIUS * SIDE_SPIN_CUSHION_FACTOR;
      b.wy *= 0.62;
      hitCushion = true;
    }

    if (b.z < minZ && !isNearPocketMouth(b.x, b.z)) {
      b.z = minZ;
      impactSpeed = Math.max(impactSpeed, Math.abs(b.vz));
      b.vz = Math.abs(b.vz) * CUSHION_RESTITUTION;
      b.vx -= b.wy * BALL_RADIUS * SIDE_SPIN_CUSHION_FACTOR;
      b.wy *= 0.62;
      hitCushion = true;
    } else if (b.z > maxZ && !isNearPocketMouth(b.x, b.z)) {
      b.z = maxZ;
      impactSpeed = Math.max(impactSpeed, Math.abs(b.vz));
      b.vz = -Math.abs(b.vz) * CUSHION_RESTITUTION;
      b.vx += b.wy * BALL_RADIUS * SIDE_SPIN_CUSHION_FACTOR;
      b.wy *= 0.62;
      hitCushion = true;
    }

    // Clamp loose edge escapes (rounded jaw safety)
    const hardLimitX = TABLE_HALF_LEN + 0.04;
    const hardLimitZ = TABLE_HALF_WID + 0.04;
    if (b.x < -hardLimitX) { b.x = -hardLimitX; b.vx = Math.abs(b.vx) * 0.5; }
    if (b.x > hardLimitX) { b.x = hardLimitX; b.vx = -Math.abs(b.vx) * 0.5; }
    if (b.z < -hardLimitZ) { b.z = -hardLimitZ; b.vz = Math.abs(b.vz) * 0.5; }
    if (b.z > hardLimitZ) { b.z = hardLimitZ; b.vz = -Math.abs(b.vz) * 0.5; }

    if (hitCushion && impactSpeed > 0.05) {
      if (summary && summary.firstHitColor !== null) {
        summary.anyRailAfterContact = true;
      }
      callbacks?.onCushionCollision?.(impactSpeed, b);
    }
  }

  // 4. Ball-to-ball elastic collisions with friction throw & spin transfer
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    if (a.potted) continue;
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j];
      if (b.potted) continue;
      const dy = Math.abs(a.y - b.y);
      if (dy > BALL_DIAMETER * 0.9) continue;

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDistSq || distSq < 1e-12) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;

      // Separate overlap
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

      const impulse = ((1 + BALL_RESTITUTION) * velAlongNormal) * 0.5;
      a.vx -= impulse * nx;
      a.vz -= impulse * nz;
      b.vx += impulse * nx;
      b.vz += impulse * nz;

      // Tangent throw from relative velocity & side spin
      const tx = -nz;
      const tz = nx;
      const velAlongTangent = rvx * tx + rvz * tz;
      const throwImpulse = velAlongTangent * BALL_FRICTION_THROW + ((a.wy - b.wy) * BALL_RADIUS * 0.045);
      a.vx -= throwImpulse * tx;
      a.vz -= throwImpulse * tz;
      b.vx += throwImpulse * tx;
      b.vz += throwImpulse * tz;

      // Transfer slight opposite side English on collision
      const avgWy = (a.wy + b.wy) * 0.14;
      a.wy -= avgWy;
      b.wy -= avgWy;

      callbacks?.onBallCollision?.(velAlongNormal, a, b);
    }
  }

  return anyMoving;
}

/**
 * Predicts the REAL curved trajectory of the cue ball including spin & massé elevation,
 * plus the ghost-ball impact point, object-ball path, and post-impact cue deflection.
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

  // Use a realistic preview power floor so the guideline stays visible even on gentle shots
  const previewShot: ShotInput = {
    ...shot,
    power: Math.max(0.28, shot.power),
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

  const maxSteps = 520;
  for (let s = 0; s < maxSteps; s++) {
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
      if (s % 3 === 0) {
        cuePath.push({ x: cue.x, y: cue.y + BALL_RADIUS, z: cue.z });
      }
      if (cue.potted) break;
    } else {
      postSteps++;
      if (postSteps % 3 === 0) {
        if (!cue.potted) {
          postCuePath.push({ x: cue.x, y: cue.y + BALL_RADIUS, z: cue.z });
        }
        const hitBallRef = hitBallIndex >= 0 ? simBalls[hitBallIndex] : null;
        if (hitBallRef && !hitBallRef.potted) {
          objectPath.push({ x: hitBallRef.x, y: hitBallRef.y + BALL_RADIUS, z: hitBallRef.z });
        }
      }
      if (postSteps > 110) break;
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
