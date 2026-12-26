import type { BallColorName } from './types';

// Regulation 12ft x 6ft British Snooker table playing area (meters)
export const TABLE_LENGTH = 3.569;
export const TABLE_WIDTH = 1.778;
export const TABLE_HALF_LEN = TABLE_LENGTH / 2; // 1.7845
export const TABLE_HALF_WID = TABLE_WIDTH / 2;  // 0.889

// Cushion & frame dimensions
export const CUSHION_HEIGHT = 0.037;
export const CUSHION_WIDTH = 0.055;
export const FRAME_WIDTH = 0.14;
export const FRAME_HEIGHT = 0.052;

// Ball dimensions (official 52.5mm diameter)
export const BALL_RADIUS = 0.02625;
export const BALL_DIAMETER = BALL_RADIUS * 2;
export const BALL_MASS = 0.142;

// Baulk line & D-zone
export const BAULK_X = -TABLE_HALF_LEN + 0.737; // -1.0475
export const D_RADIUS = 0.292;

// Pocket geometry
export const CORNER_POCKET_RADIUS = 0.064;
export const MIDDLE_POCKET_RADIUS = 0.062;
export const CORNER_MOUTH_HALF = 0.066;
export const MIDDLE_MOUTH_HALF = 0.063;

export interface PocketDef {
  id: string;
  x: number;
  z: number;
  captureRadius: number;
  isMiddle: boolean;
}

export const POCKETS: PocketDef[] = [
  { id: 'bl', x: -TABLE_HALF_LEN - 0.015, z: -TABLE_HALF_WID - 0.015, captureRadius: CORNER_POCKET_RADIUS, isMiddle: false },
  { id: 'br', x: -TABLE_HALF_LEN - 0.015, z: TABLE_HALF_WID + 0.015, captureRadius: CORNER_POCKET_RADIUS, isMiddle: false },
  { id: 'ml', x: 0, z: -TABLE_HALF_WID - 0.022, captureRadius: MIDDLE_POCKET_RADIUS, isMiddle: true },
  { id: 'mr', x: 0, z: TABLE_HALF_WID + 0.022, captureRadius: MIDDLE_POCKET_RADIUS, isMiddle: true },
  { id: 'tl', x: TABLE_HALF_LEN + 0.015, z: -TABLE_HALF_WID - 0.015, captureRadius: CORNER_POCKET_RADIUS, isMiddle: false },
  { id: 'tr', x: TABLE_HALF_LEN + 0.015, z: TABLE_HALF_WID + 0.015, captureRadius: CORNER_POCKET_RADIUS, isMiddle: false },
];

// Official color spots
export const SPOTS: Record<Exclude<BallColorName, 'cue' | 'red'>, { x: number; z: number }> = {
  yellow: { x: BAULK_X, z: D_RADIUS },
  green:  { x: BAULK_X, z: -D_RADIUS },
  brown:  { x: BAULK_X, z: 0 },
  blue:   { x: 0, z: 0 },
  pink:   { x: TABLE_HALF_LEN * 0.5, z: 0 }, // 0.89225
  black:  { x: TABLE_HALF_LEN - 0.324, z: 0 }, // 1.4605
};

export const COLOR_ORDER: Array<Exclude<BallColorName, 'cue' | 'red'>> = [
  'yellow',
  'green',
  'brown',
  'blue',
  'pink',
  'black',
];

export const BALL_VALUES: Record<BallColorName, number> = {
  cue: 0,
  red: 1,
  yellow: 2,
  green: 3,
  brown: 4,
  blue: 5,
  pink: 6,
  black: 7,
};

export const BALL_HEX: Record<BallColorName, string> = {
  cue: '#f6f3ea',
  red: '#b91c1c',
  yellow: '#eab308',
  green: '#15803d',
  brown: '#7c4324',
  blue: '#1d4ed8',
  pink: '#ec4899',
  black: '#161618',
};

export const BALL_LABELS: Record<BallColorName, string> = {
  cue: 'Cue',
  red: 'Red',
  yellow: 'Yellow',
  green: 'Green',
  brown: 'Brown',
  blue: 'Blue',
  pink: 'Pink',
  black: 'Black',
};

// Physics tuning (sub-stepped at 240Hz)
export const PHYSICS_DT = 1 / 240;
export const GRAVITY = 9.81;
export const MAX_SHOT_SPEED = 5.4; // m/s (strong break speed)
export const MIN_SHOT_SPEED = 0.25;
export const MU_SLIDE = 0.21;      // cloth sliding friction
export const MU_ROLL = 0.0115;     // cloth rolling deceleration
export const MU_SPIN_DECAY = 1.45; // vertical-axis side spin decay
export const BALL_RESTITUTION = 0.945;
export const CUSHION_RESTITUTION = 0.79;
export const BALL_FRICTION_THROW = 0.055;
export const SIDE_SPIN_CUSHION_FACTOR = 0.34;
export const MASSE_CURVE_GAIN = 0.26; // turns tilted spin into lateral curve acceleration
export const SLEEP_SPEED = 0.012;
export const SLEEP_SPIN = 0.25;
export const MISS_CAP = 3;
