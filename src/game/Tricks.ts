import * as THREE from 'three';
import type { World } from './World';
import type { Performance } from './Performance';

export type SecretKey = 'A' | 'S' | 'D';

export interface Beat {
  /** what to do, in one line */
  prompt: string;
  /** key chips shown beside it */
  keys?: string[];
  done(p: Performance): boolean;
  /** optional whisper from the stage manager when the beat starts */
  whisper?: string;
}

export interface TrickDef {
  id: string;
  name: string;
  /** what the audience should believe happened */
  effect: string;
  /** one-line method, shown in the magician's cut */
  method: string;
  /** what a heckler shouts when they've seen too much */
  heckle: string;
  /** where the trick's set-up object starts and what else is on the table */
  setup(w: World): void;
  /** the object whose display counts as "they saw the set-up" */
  setupObj: string;
  /** default target for S (load) */
  loadInto?: string;
  ditchTo?: 'pocket' | 'servante';
  reveal: { kind: 'present' } | { kind: 'open'; obj: string };
  /** is the world in the state the effect needs at the reveal? */
  success(w: World): boolean;
  /** what a fumbled reveal shows (for the toast) */
  fumble: string;
  /** step-by-step guidance; tricks without it show the goal line only */
  beats?: Beat[];
  goal: string;
  pay: number;
  /** tweak the crowd for this trick (tutorial sceptic, etc.) */
  crowd?(w: World): void;
}

const inHolder = (w: World, id: string, type: string, ref?: string) => {
  const o = w.objects.get(id);
  return !!o && o.holder.type === type && (ref === undefined || o.holder.ref === ref);
};
const gone = (w: World, id: string) => {
  const o = w.objects.get(id);
  return !!o && (o.holder.type === 'secret' || o.holder.type === 'pocket' || o.holder.type === 'hidden' || o.holder.type === 'inside');
};

export const TRICKS: Record<string, TrickDef> = {
  'coin-vanish': {
    id: 'coin-vanish',
    name: 'The Vanishing Coin',
    effect: 'A coin vanishes from your bare hand.',
    method: 'While they watched your face, the other hand took the coin. You showed an empty hand, then lost the coin in your pocket.',
    heckle: "It's in his OTHER hand! I saw it!",
    setup(w) {
      w.addObject('coin', 'coin', { type: 'show' });
    },
    setupObj: 'coin',
    reveal: { kind: 'present' },
    success: (w) => gone(w, 'coin'),
    fumble: 'The coin is still in your hand.',
    goal: 'Show the coin. Steal it unseen. Open your hand.',
    crowd(w) {
      // the sceptic waits for the second trick
      for (const p of w.sim.people) if (p.type === 'sceptic') p.type = 'casual';
    },
    pay: 40,
    beats: [
      {
        prompt: 'Move the mouse. They watch what moves.',
        whisper: "You're on.",
        done: (p) => p.moved > 1.1 && p.t > 2.5,
      },
      {
        prompt: 'Click to flash the coin. Let everyone see it.',
        keys: ['Click'],
        done: (p) => p.flashes >= 1 && p.setupShare() >= 0.6,
      },
      {
        prompt: 'Tap Space to talk. Eyes go to your face.',
        keys: ['Space'],
        done: (p) => p.talks >= 1,
      },
      {
        prompt: 'While their eyes are up, keep your hand low and hold A. Your other hand takes the coin.',
        keys: ['Hold A'],
        done: (p) => inHolder(p.w, 'coin', 'secret'),
      },
      {
        prompt: 'Right-click to open your hand. Show them it is empty.',
        keys: ['Right-click'],
        done: (p) => p.revealed,
      },
    ],
  },

  'coin-vanish-sceptic': {
    id: 'coin-vanish-sceptic',
    name: 'The Coin, Again',
    effect: 'The coin vanishes, with a sceptic in the front row.',
    method: 'You waited until the red beam left your hands, then stole the coin.',
    heckle: 'Check his left hand! It never moved because it was hiding the coin!',
    setup(w) {
      w.addObject('coin', 'coin', { type: 'show' });
    },
    setupObj: 'coin',
    reveal: { kind: 'present' },
    success: (w) => gone(w, 'coin'),
    fumble: 'The coin is still in your hand.',
    goal: 'Same coin. Steal when the red beam leaves your hands.',
    pay: 60,
    beats: [
      {
        prompt: 'The red beam is a sceptic. He watches the hand that keeps still, and talking won\'t move him.',
        whisper: 'Front row, red tie. He does this every night.',
        done: (p) => p.t > 4,
      },
      {
        prompt: 'Every few seconds he checks your face. Talk, wait for the red beam to rise, then steal.',
        keys: ['Click', 'Space', 'Hold A'],
        done: (p) => inHolder(p.w, 'coin', 'secret'),
      },
      {
        prompt: 'Hold D to ditch the coin in your pocket, then right-click to show both hands.',
        keys: ['Hold D', 'Right-click'],
        done: (p) => p.revealed,
      },
    ],
  },

  'card-to-wallet': {
    id: 'card-to-wallet',
    name: 'Card to Wallet',
    effect: 'A card leaves your hand and turns up inside your wallet.',
    method: 'You palmed the card with your other hand, then slid it into the wallet while they watched your flourish.',
    heckle: 'He put it in the wallet himself! Right there, when he waved!',
    setup(w) {
      w.addObject('card', 'card', { type: 'show' }, { rank: 'Q', suit: '♥' });
      w.addObject('wallet', 'wallet', { type: 'spot', ref: 'right' });
    },
    setupObj: 'card',
    loadInto: 'wallet',
    reveal: { kind: 'open', obj: 'wallet' },
    success: (w) => inHolder(w, 'card', 'inside', 'wallet'),
    fumble: 'The wallet is empty.',
    goal: 'Show the card. Steal it (A), load it into the wallet (S), then open the wallet.',
    pay: 90,
    beats: [
      {
        prompt: 'Flash the queen. Then steal it with A while they look away.',
        keys: ['Click', 'Space', 'Hold A'],
        done: (p) => inHolder(p.w, 'card', 'secret'),
      },
      {
        prompt: 'Hold S to slip it into the wallet. Wave big with your other hand to cover it.',
        keys: ['Hold S'],
        done: (p) => inHolder(p.w, 'card', 'inside', 'wallet'),
      },
      {
        prompt: 'Move your hand to the wallet and right-click to open it.',
        keys: ['Right-click'],
        done: (p) => p.revealed,
      },
    ],
  },
};

export const _v = new THREE.Vector3();
