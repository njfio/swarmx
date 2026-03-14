/**
 * Ninja Dungeon RL - Input Type Definitions
 * 
 * Types related to keyboard, gamepad, and touch input handling.
 */

// ============================================
// Input Source Types
// ============================================

/** Input source type */
export enum InputSource {
  KEYBOARD = 'KEYBOARD',
  GAMEPAD = 'GAMEPAD',
  TOUCH = 'TOUCH',
  AI = 'AI'
}

/** Input device state */
export interface InputDeviceState {
  connected: boolean;
  id: string;
  index: number;
  type: InputSource;
  lastActive: number;
}

// ============================================
// Keyboard Types
// ============================================

/** Keyboard key codes used in the game */
export type GameKeyCode = 
  | 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
  | 'KeyA' | 'KeyD' | 'KeyW' | 'KeyS'
  | 'Space' | 'Enter' | 'Escape'
  | 'KeyJ' | 'KeyK' | 'KeyL'
  | 'KeyZ' | 'KeyX' | 'KeyC'
  | 'KeyI' | 'KeyP' | 'KeyM';

/** Keyboard state for game actions */
export interface KeyboardState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jump: boolean;
  attack: boolean;
  special: boolean;
  useItem: boolean;
  pause: boolean;
  minimap: boolean;
}

/** Default keyboard state */
export const EMPTY_KEYBOARD_STATE: KeyboardState = {
  left: false,
  right: false,
  up: false,
  down: false,
  jump: false,
  attack: false,
  special: false,
  useItem: false,
  pause: false,
  minimap: false
};

// ============================================
// Gamepad Types
// ============================================

/** Standard gamepad button mapping */
export enum GamepadButton {
  A = 0,           // Bottom face button (Xbox A, PS Cross)
  B = 1,           // Right face button (Xbox B, PS Circle)
  X = 2,           // Left face button (Xbox X, PS Square)
  Y = 3,           // Top face button (Xbox Y, PS Triangle)
  LB = 4,          // Left bumper
  RB = 5,          // Right bumper
  LT = 6,          // Left trigger
  RT = 7,          // Right trigger
  SELECT = 8,      // Back/Select
  START = 9,       // Start/Options
  LEFT_STICK = 10, // Left stick click
  RIGHT_STICK = 11,// Right stick click
  DPAD_UP = 12,
  DPAD_DOWN = 13,
  DPAD_LEFT = 14,
  DPAD_RIGHT = 15,
  HOME = 16        // Xbox/PS button
}

/** Gamepad axis indices */
export enum GamepadAxis {
  LEFT_X = 0,
  LEFT_Y = 1,
  RIGHT_X = 2,
  RIGHT_Y = 3
}

/** Gamepad state */
export interface GamepadState {
  connected: boolean;
  id: string;
  index: number;
  buttons: boolean[];
  axes: number[];
  deadzone: number;
  timestamp: number;
}

/** Default gamepad state */
export const DEFAULT_GAMEPAD_STATE: GamepadState = {
  connected: false,
  id: '',
  index: -1,
  buttons: new Array(17).fill(false),
  axes: [0, 0, 0, 0],
  deadzone: 0.2,
  timestamp: 0
};

// ============================================
// Touch Input Types
// ============================================

/** Touch zone definitions for virtual buttons */
export enum TouchZone {
  LEFT = 'LEFT',
  RIGHT = 'RIGHT',
  JUMP = 'JUMP',
  ATTACK = 'ATTACK',
  SPECIAL = 'SPECIAL',
  PAUSE = 'PAUSE'
}

/** Touch button state */
export interface TouchButton {
  zone: TouchZone;
  pressed: boolean;
  identifier: number | null;
  x: number;
  y: number;
}

/** Touch control layout */
export interface TouchLayout {
  leftButton: { x: number; y: number; radius: number };
  rightButton: { x: number; y: number; radius: number };
  jumpButton: { x: number; y: number; radius: number };
  attackButton: { x: number; y: number; radius: number };
  specialButton: { x: number; y: number; radius: number };
  deadzone: number;
}

/** Default touch layout for mobile */
export const DEFAULT_TOUCH_LAYOUT: TouchLayout = {
  leftButton: { x: 80, y: 400, radius: 40 },
  rightButton: { x: 180, y: 400, radius: 40 },
  jumpButton: { x: 560, y: 400, radius: 50 },
  attackButton: { x: 480, y: 420, radius: 40 },
  specialButton: { x: 560, y: 320, radius: 40 },
  deadzone: 10
};

// ============================================
// Input Mapping Types
// ============================================

/** Action definition */
export enum GameAction {
  MOVE_LEFT = 'MOVE_LEFT',
  MOVE_RIGHT = 'MOVE_RIGHT',
  JUMP = 'JUMP',
  ATTACK = 'ATTACK',
  SPECIAL = 'SPECIAL',
  USE_ITEM = 'USE_ITEM',
  PAUSE = 'PAUSE',
  TOGGLE_MAP = 'TOGGLE_MAP'
}

/** Key binding for an action */
export interface KeyBinding {
  action: GameAction;
  keys: string[];
  gamepadButton?: number;
  touchZone?: TouchZone;
}

/** Complete input mapping */
export interface InputMapping {
  bindings: KeyBinding[];
  version: number;
}

/** Default input mapping */
export const DEFAULT_INPUT_MAPPING: InputMapping = {
  bindings: [
    { action: GameAction.MOVE_LEFT, keys: ['ArrowLeft', 'KeyA'], gamepadButton: GamepadButton.DPAD_LEFT },
    { action: GameAction.MOVE_RIGHT, keys: ['ArrowRight', 'KeyD'], gamepadButton: GamepadButton.DPAD_RIGHT },
    { action: GameAction.JUMP, keys: ['ArrowUp', 'KeyW', 'Space'], gamepadButton: GamepadButton.A },
    { action: GameAction.ATTACK, keys: ['KeyJ', 'KeyZ'], gamepadButton: GamepadButton.X },
    { action: GameAction.SPECIAL, keys: ['KeyK', 'KeyX'], gamepadButton: GamepadButton.Y },
    { action: GameAction.USE_ITEM, keys: ['KeyI', 'KeyC'], gamepadButton: GamepadButton.B },
    { action: GameAction.PAUSE, keys: ['Escape', 'KeyP'], gamepadButton: GamepadButton.START },
    { action: GameAction.TOGGLE_MAP, keys: ['KeyM', 'Tab'], gamepadButton: GamepadButton.SELECT }
  ],
  version: 1
};

// ============================================
// Input Event Types
// ============================================

/** Input event types */
export enum InputEventType {
  KEY_DOWN = 'KEY_DOWN',
  KEY_UP = 'KEY_UP',
  BUTTON_DOWN = 'BUTTON_DOWN',
  BUTTON_UP = 'BUTTON_UP',
  AXIS_CHANGE = 'AXIS_CHANGE',
  TOUCH_START = 'TOUCH_START',
  TOUCH_END = 'TOUCH_END'
}

/** Input event payload */
export interface InputEvent {
  type: InputEventType;
  source: InputSource;
  action?: GameAction;
  key?: string;
  button?: number;
  axis?: { index: number; value: number };
  timestamp: number;
}

// ============================================
// Combo Input Types
// ============================================

/** Combo sequence definition */
export interface ComboSequence {
  name: string;
  inputs: GameAction[];
  timeWindow: number;  // ms to complete combo
  action: string;      // Resulting special move
}

/** Combo state tracking */
export interface ComboState {
  currentCombo: GameAction[];
  lastInputTime: number;
  activeCombo: ComboSequence | null;
  comboTimer: number;
}

/** Predefined combos */
export const COMBO_SEQUENCES: ComboSequence[] = [
  {
    name: 'Dash Attack',
    inputs: [GameAction.MOVE_RIGHT, GameAction.MOVE_RIGHT, GameAction.ATTACK],
    timeWindow: 500,
    action: 'dash_attack'
  },
  {
    name: 'Uppercut',
    inputs: [GameAction.MOVE_LEFT, GameAction.ATTACK],
    timeWindow: 300,
    action: 'uppercut'
  },
  {
    name: 'Spin Attack',
    inputs: [GameAction.ATTACK, GameAction.SPECIAL],
    timeWindow: 400,
    action: 'spin_attack'
  }
];

// ============================================
// Input Buffer Types
// ============================================

/** Input buffer for precise timing */
export interface InputBuffer {
  size: number;
  inputs: BufferedInput[];
  pointer: number;
}

/** Buffered input entry */
export interface BufferedInput {
  action: GameAction;
  timestamp: number;
  consumed: boolean;
}

/** Input buffer configuration */
export interface InputBufferConfig {
  size: number;
  bufferWindow: number;  // ms inputs stay buffered
}

/** Default input buffer config */
export const DEFAULT_BUFFER_CONFIG: InputBufferConfig = {
  size: 10,
  bufferWindow: 150  // 150ms buffer window
};
