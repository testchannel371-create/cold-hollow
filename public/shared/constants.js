// Shared between the Node server and the browser client.

export const PLAY_HALF = 112;        // players are clamped inside [-PLAY_HALF, PLAY_HALF]
export const GROUND_HALF = 150;      // rendered ground extends this far
export const MAX_PLAYERS = 6;
export const TICK_RATE = 20;

export const EYE_HEIGHT = 1.62;
export const PLAYER_RADIUS = 0.35;
export const WALK_SPEED = 3.3;
export const SPRINT_SPEED = 5.9;

export const PART_TYPES = ['keys', 'gas', 'battery', 'plugs'];
export const PART_NAMES = {
  keys: 'Car Keys',
  gas: 'Gas Can',
  battery: 'Car Battery',
  plugs: 'Spark Plugs',
  cells: 'Flashlight Batteries',
};

export const PICKUP_RANGE = 2.4;
export const CAR_RANGE = 4.6;
export const ESCAPE_RANGE = 8;
export const ENGINE_TIME = 7;        // seconds the engine needs to turn over

export const FIRE_DURATION = 540;    // seconds until the cabin's fireplace dies
export const SAFE_MIN = 0.6;         // safe margin around the cabin when the fire is nearly out
export const SAFE_MAX = 7;           // safe margin around the cabin at full fire

export const GRACE_PERIOD = 35;      // seconds before the creature shows up
export const KILL_RANGE = 1.45;
export const SEE_RANGE = 46;         // generous: past this, fog hides everything

export const PLAYER_COLORS = ['#d9573f', '#4f9fe0', '#e0b84f', '#5fc979', '#b47ae0', '#e08a4f'];

// How far outside the cabin walls the creature is kept back. -1 once the fire is out.
export function safeMargin(life) {
  return life > 0 ? SAFE_MIN + (SAFE_MAX - SAFE_MIN) * life : -1;
}
