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
  /** lesson only: the house stays on your face until this beat is done */
  holdFace?: boolean;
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
  /** what counts as "they saw the set-up": object ids, or 'show' for the bare hand */
  setupObj: string | string[];
  /** default target for S (load); 'mouth' loads between your teeth */
  loadInto?: string;
  /** S with an empty secret hand fetches this from the servante */
  loadFrom?: string;
  ditchTo?: 'pocket' | 'servante';
  /**
   * present: open an empty hand (the reveal may look at another target)
   * open: lift or open a container
   * display: show what the show hand now holds
   * float: the hooked object rises on a thread
   * face: a bang, then something between your teeth
   * slap: slam the show hand down, the secret hand rises from below the table
   */
  reveal: { kind: 'present'; target?: string } | { kind: 'open'; obj: string } | { kind: 'display'; obj: string } | { kind: 'float'; obj: string } | { kind: 'face' } | { kind: 'slap' };
  /** clicking with this object held tears it; after count tears it becomes `into` */
  tear?: { obj: string; into: string; count: number };
  /** A hooks an invisible thread to this object instead of taking it */
  hook?: string;
  /** objects the show hand may not pick up */
  fixed?: string[];
  /** is the world in the state the effect needs at the reveal? */
  success(w: World, p: Performance): boolean;
  onReveal?(w: World, p: Performance): void;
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
        prompt: 'Rest your hand low on the table, keep it still, and tap Space to talk. Every line jumps to your face.',
        keys: ['Space'],
        done: (p) => p.talks >= 1,
      },
      {
        prompt: 'Their eyes are on your face. Hold A without moving: your secret hand takes the coin.',
        keys: ['Hold A'],
        holdFace: true,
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

  'cups-and-balls': {
    id: 'cups-and-balls',
    name: 'Cups and Balls',
    effect: 'The red ball leaves your hand and appears under the far cup.',
    method: 'You stole the ball as you pointed at the cups, then loaded it under the right cup while they watched your hand tap the left one.',
    heckle: "He slipped it under the cup on the right! I watched him do it!",
    setup(w) {
      w.addObject('ball', 'ball', { type: 'show' });
      w.addObject('cupL', 'cup', { type: 'spot', ref: 'left' });
      w.addObject('cupM', 'cup', { type: 'spot', ref: 'mid' });
      w.addObject('cupR', 'cup', { type: 'spot', ref: 'right' });
    },
    setupObj: 'ball',
    loadInto: 'cupR',
    reveal: { kind: 'open', obj: 'cupR' },
    success: (w) => inHolder(w, 'ball', 'inside', 'cupR'),
    fumble: 'The cup is empty. The ball is still with you.',
    goal: 'Show the ball. Steal it (A), load it under the right cup (S), lift that cup.',
    pay: 80,
    beats: [
      {
        prompt: 'Three cups, one ball. Flash the ball so the whole street sees it.',
        keys: ['Click'],
        done: (p) => p.flashes > 0 && p.setupShare() > 0.4,
      },
      {
        prompt: 'Steal the ball with A while their eyes are elsewhere.',
        keys: ['Space', 'Hold A'],
        done: (p) => inHolder(p.w, 'ball', 'secret'),
      },
      {
        prompt: 'Wave your show hand over the left cup, then hold S to load the right one.',
        keys: ['Hold S'],
        done: (p) => inHolder(p.w, 'ball', 'inside', 'cupR'),
      },
      {
        prompt: 'Move to the right cup and right-click to lift it.',
        keys: ['Right-click'],
        done: (p) => p.revealed,
      },
    ],
  },

  'card-in-lemon': {
    id: 'card-in-lemon',
    name: 'The Card in the Lemon',
    effect: 'The seven of clubs vanishes and is found inside a lemon.',
    method: 'The lemon sat by your quiet hand the whole time. You stole the card and pushed it into the lemon while the phones were pointed at your face.',
    heckle: "Play it back! I've got him pushing the card into the lemon!",
    setup(w) {
      w.addObject('card', 'card', { type: 'show' }, { rank: '7', suit: '♣' });
      w.addObject('lemon', 'lemon', { type: 'spot', ref: 'left' });
    },
    crowd(w) {
      // two more phones come out for the lemon
      let n = 0;
      for (const p of w.sim.people) if (p.type === 'casual' && n < 2 && p.seat.row >= 1 && p.seat.row <= 2) {
        p.type = 'filmer';
        n++;
      }
    },
    setupObj: 'card',
    loadInto: 'lemon',
    reveal: { kind: 'open', obj: 'lemon' },
    success: (w) => inHolder(w, 'card', 'inside', 'lemon'),
    fumble: 'The lemon is just a lemon.',
    goal: 'Show the card, lay it down, take it off the mat (A), load it into the lemon (S), cut the lemon open.',
    pay: 110,
    beats: [
      {
        prompt: 'Phones are out. A phone trails its owner\'s eyes by a second, so it can catch a move after they look away.',
        whisper: 'Purple beams are filming. Wait a beat after they look away.',
        done: (p) => p.t > 4,
      },
      {
        prompt: 'Flash the card, then move over the mat and right-click to lay it down.',
        keys: ['Click', 'Right-click'],
        done: (p) => inHolder(p.w, 'card', 'spot'),
      },
      {
        prompt: 'Lead their eyes away with a big move of your show hand. Wait a beat, then hold A to take the card off the mat.',
        keys: ['Move', 'Hold A'],
        done: (p) => inHolder(p.w, 'card', 'secret'),
      },
      {
        prompt: 'Hold S to push the card into the lemon. Keep your show hand busy and high.',
        keys: ['Hold S'],
        done: (p) => inHolder(p.w, 'card', 'inside', 'lemon'),
      },
      {
        prompt: 'Move to the lemon and right-click to cut it open.',
        keys: ['Right-click'],
        done: (p) => p.revealed,
      },
    ],
  },

  'coin-through-table': {
    id: 'coin-through-table',
    name: 'Coin Through the Table',
    effect: 'You slam a coin onto the table and it passes straight through the wood.',
    method: 'The coin was already in your other hand, under the table. The slam was empty.',
    heckle: 'His other hand had it the whole time! Look under the table!',
    setup(w) {
      w.addObject('coin', 'coin', { type: 'show' });
    },
    setupObj: 'coin',
    reveal: { kind: 'slap' },
    success: (w) => inHolder(w, 'coin', 'secret'),
    fumble: 'The coin is still in your hand.',
    goal: 'Show the coin. Steal it (A). Slam the empty hand down (right-click over the table).',
    pay: 70,
    beats: [
      {
        prompt: 'Flash the coin. The louder the set-up, the bigger the slam.',
        keys: ['Click'],
        done: (p) => p.flashes > 0 && p.setupShare() > 0.4,
      },
      {
        prompt: 'Steal it with A. Your other hand drops below the table with it.',
        keys: ['Space', 'Hold A'],
        done: (p) => inHolder(p.w, 'coin', 'secret'),
      },
      {
        prompt: 'Bring your empty hand down to the table and right-click to slam it.',
        keys: ['Right-click'],
        done: (p) => p.revealed,
      },
    ],
  },

  'linking-rings': {
    id: 'linking-rings',
    name: 'The Linking Rings',
    effect: 'A solid steel ring passes through another and they hang linked.',
    method: 'A linked pair waited on the shelf behind the table. Your hands met and swapped the single ring for the pair.',
    heckle: "Those were already linked! He swapped them!",
    setup(w) {
      w.addObject('ring', 'ring', { type: 'show' });
      w.addObject('linked', 'ringKey', { type: 'hidden' });
    },
    setupObj: 'ring',
    loadFrom: 'linked',
    ditchTo: 'servante',
    reveal: { kind: 'display', obj: 'linked' },
    success: (w) => inHolder(w, 'linked', 'show') && gone(w, 'ring'),
    fumble: 'You are holding one ring.',
    goal: 'Show the ring. Fetch the linked pair (S). Switch them (A). Ditch the single (D). Right-click to show.',
    pay: 120,
    beats: [
      {
        prompt: 'Flash the ring so the back rows see the steel.',
        keys: ['Click'],
        done: (p) => p.flashes > 0 && p.setupShare() > 0.4,
      },
      {
        prompt: 'Hold S to take the linked pair from the shelf behind the table.',
        keys: ['Hold S'],
        whisper: 'The shelf is behind the table. Nobody out front can see it.',
        done: (p) => inHolder(p.w, 'linked', 'secret'),
      },
      {
        prompt: 'Bring your hands together and hold A to switch the rings. Do it while they look at your face.',
        keys: ['Space', 'Hold A'],
        done: (p) => inHolder(p.w, 'linked', 'show'),
      },
      {
        prompt: 'Hold D to lose the single ring on the shelf.',
        keys: ['Hold D'],
        done: (p) => gone(p.w, 'ring') && !inHolder(p.w, 'ring', 'secret'),
      },
      {
        prompt: 'Right-click to show them linked.',
        keys: ['Right-click'],
        done: (p) => p.revealed,
      },
    ],
  },

  newspaper: {
    id: 'newspaper',
    name: 'The Torn and Restored Paper',
    effect: 'You tear a page of the paper to pieces and it comes back whole.',
    method: 'A folded, whole page waited behind the table. The tearing was so loud that nobody watched your other hand.',
    heckle: "It's a second paper! He swapped the pieces!",
    setup(w) {
      w.addObject('paper', 'paper', { type: 'show' }, { heldRot: new THREE.Euler(0, 0, 0) });
      w.addObject('torn', 'paperBall', { type: 'hidden' });
      w.addObject('whole', 'paper', { type: 'hidden' });
    },
    setupObj: ['paper', 'torn'],
    tear: { obj: 'paper', into: 'torn', count: 3 },
    loadFrom: 'whole',
    ditchTo: 'servante',
    reveal: { kind: 'display', obj: 'whole' },
    success: (w) => inHolder(w, 'whole', 'show') && gone(w, 'torn'),
    fumble: 'You are holding a ball of torn paper.',
    goal: 'Tear the paper (click three times). Fetch the whole page (S), switch (A), ditch the pieces (D), show it.',
    pay: 130,
    beats: [
      {
        prompt: 'Click three times to tear the page. Every rip pulls every eye.',
        keys: ['Click ×3'],
        done: (p) => p.tears >= 3,
      },
      {
        prompt: 'While they stare at the pieces, hold S to fetch the whole page from behind the table.',
        keys: ['Hold S'],
        done: (p) => inHolder(p.w, 'whole', 'secret'),
      },
      {
        prompt: 'Hold A to switch the pieces for the whole page.',
        keys: ['Space', 'Hold A'],
        done: (p) => inHolder(p.w, 'whole', 'show'),
      },
      {
        prompt: 'Hold D to lose the pieces, then right-click to open the page.',
        keys: ['Hold D', 'Right-click'],
        done: (p) => p.revealed,
      },
    ],
  },

  'zombie-ball': {
    id: 'zombie-ball',
    name: 'The Silver Ball',
    effect: 'A silver ball appears from nowhere in your empty hand.',
    method: 'The ball waited behind the table. Your other hand fetched it and passed it up while your empty hand drew every eye.',
    heckle: 'It came from his other hand! From behind the table!',
    setup(w) {
      w.addObject('zombie', 'zombie', { type: 'hidden' });
    },
    setupObj: 'show',
    loadFrom: 'zombie',
    reveal: { kind: 'display', obj: 'zombie' },
    success: (w) => inHolder(w, 'zombie', 'show'),
    fumble: 'Your hand is empty.',
    goal: 'Show your empty hand. Fetch the ball (S). Pass it up (A). Right-click to show it.',
    pay: 100,
    beats: [
      {
        prompt: 'Your hand is empty. Make them watch it: move it slowly, flourish with a click.',
        keys: ['Click'],
        done: (p) => p.setupShare() > 0.55,
      },
      {
        prompt: 'Hold S. Your other hand fetches the silver ball from behind the table.',
        keys: ['Hold S'],
        done: (p) => inHolder(p.w, 'zombie', 'secret'),
      },
      {
        prompt: 'Bring the hands close and hold A to pass the ball up. Talk first.',
        keys: ['Space', 'Hold A'],
        done: (p) => inHolder(p.w, 'zombie', 'show'),
      },
      {
        prompt: 'Right-click to open your hand.',
        keys: ['Right-click'],
        done: (p) => p.revealed,
      },
    ],
  },

  'silk-change': {
    id: 'silk-change',
    name: 'The Colour-Changing Silk',
    effect: 'A red silk turns blue in your hand.',
    method: 'A blue silk waited behind the table. The hands met for a moment and the red one went the other way.',
    heckle: 'There were two hankies! The red one went in his other hand!',
    setup(w) {
      w.addObject('red', 'silk', { type: 'show' }, { color: 0xb0102a });
      w.addObject('blue', 'silk', { type: 'hidden' }, { color: 0x1c3fbf });
    },
    setupObj: 'red',
    loadFrom: 'blue',
    ditchTo: 'servante',
    reveal: { kind: 'display', obj: 'blue' },
    success: (w) => inHolder(w, 'blue', 'show') && gone(w, 'red'),
    fumble: 'The silk is still red.',
    goal: 'Show the red silk. Fetch the blue one (S), switch (A), ditch the red (D), show it.',
    pay: 90,
    beats: [
      {
        prompt: 'Kids catch everything. Flash the red silk and keep it moving.',
        keys: ['Click'],
        whisper: 'Small faces, sharp eyes. They watch hands, not faces.',
        done: (p) => p.flashes > 0 && p.setupShare() > 0.4,
      },
      {
        prompt: 'Hold S to fetch the blue silk from behind the table.',
        keys: ['Hold S'],
        done: (p) => inHolder(p.w, 'blue', 'secret'),
      },
      {
        prompt: 'Hold A to switch the silks. A big flourish first helps.',
        keys: ['Click', 'Hold A'],
        done: (p) => inHolder(p.w, 'blue', 'show'),
      },
      {
        prompt: 'Hold D to lose the red silk, then right-click to show the blue.',
        keys: ['Hold D', 'Right-click'],
        done: (p) => p.revealed,
      },
    ],
  },

  levitation: {
    id: 'levitation',
    name: 'The Floating Card',
    effect: 'A card rises off the table and floats under your hand.',
    method: 'Your other hand hooked a thread to the card. While it floated, that hand stayed perfectly still.',
    heckle: "There's a thread! I saw his other hand pull it!",
    setup(w) {
      w.addObject('card', 'card', { type: 'spot', ref: 'mid' }, { rank: 'A', suit: '♠' });
    },
    fixed: ['card'],
    setupObj: 'card',
    hook: 'card',
    reveal: { kind: 'float', obj: 'card' },
    success: (w, p) => p.hooked && !p.threadBroken,
    fumble: 'The card lies flat. It never rose.',
    goal: 'Make them watch the card. Hook the thread (A). Right-click over the card and keep your other hand still.',
    pay: 160,
    beats: [
      {
        prompt: 'The ace of spades lies on the mat. Point at it with your show hand so they look.',
        done: (p) => p.setupShare() > 0.5,
      },
      {
        prompt: 'Hold A. Your other hand reaches over and hooks an invisible thread to the card.',
        keys: ['Space', 'Hold A'],
        done: (p) => p.hooked,
      },
      {
        prompt: 'Hold your hand over the card and right-click to raise it. Do not move the other hand.',
        keys: ['Right-click'],
        done: (p) => p.revealed,
      },
    ],
  },

  'bullet-catch': {
    id: 'bullet-catch',
    name: 'The Bullet Catch',
    effect: 'A marked bullet is fired at you and you catch it in your teeth.',
    method: 'The marked bullet never went in the gun. You stole it and slipped it into your mouth while they looked anywhere but your face.',
    heckle: 'He put it in his mouth before the shot! I saw him!',
    setup(w) {
      w.addObject('bullet', 'bullet', { type: 'show' });
    },
    setupObj: 'bullet',
    loadInto: 'mouth',
    reveal: { kind: 'face' },
    success: (w) => inHolder(w, 'bullet', 'inside', 'mouth'),
    fumble: 'Your mouth is empty. The audience is not impressed.',
    goal: 'Show the marked bullet. Lay it down, take it off the mat (A), get it into your mouth (S) unseen, right-click for the shot.',
    pay: 300,
    beats: [
      {
        prompt: 'Flash the marked bullet. Every seat must see the mark.',
        keys: ['Click'],
        whisper: 'Two hundred people and the cameras. Do not talk before the load.',
        done: (p) => p.flashes > 0 && p.setupShare() > 0.5,
      },
      {
        prompt: 'The big screen shows your show hand. Lay the bullet on the mat (right-click) and lead the camera away.',
        keys: ['Right-click', 'Move'],
        done: (p) => inHolder(p.w, 'bullet', 'spot'),
      },
      {
        prompt: 'When the camera and the beams have left the mat, hold A to take the bullet.',
        keys: ['Hold A'],
        done: (p) => inHolder(p.w, 'bullet', 'secret'),
      },
      {
        prompt: 'Hold S to slip it into your mouth. Talking would bring every eye to your face, so throw a big flourish low and wide instead.',
        keys: ['Click', 'Hold S'],
        done: (p) => inHolder(p.w, 'bullet', 'inside', 'mouth'),
      },
      {
        prompt: 'Right-click. The shot.',
        keys: ['Right-click'],
        done: (p) => p.revealed,
      },
    ],
  },
};

export const _v = new THREE.Vector3();
