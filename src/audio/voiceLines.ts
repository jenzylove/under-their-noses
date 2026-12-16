/**
 * Every spoken line in the show, and how a line maps to a baked voice file.
 * scripts/bake-audio.mjs reads this module (plus the tricks and venues) to
 * know what to record. A line with no baked file is just a subtitle.
 */

/** the magician's patter: Space draws every eye to your face */
export const PATTER = [
  'Now, I need you to keep your eyes right here on me.',
  'Has anyone here ever lost a coin? Down the back of a sofa?',
  'My grandmother taught me this. She cheated at cards.',
  'Watch closely. Closer than that.',
  'You, sir, you look like you trust nobody. Good.',
  "I promise there's nothing up my sleeve. There's barely an arm.",
  'Everyone comfortable? Wonderful. You will not be for long.',
  "I'll go slowly, for the people in the back.",
];

/** the stage manager in your ear */
export const SM = {
  fullHouse: 'Full house tonight. Breathe.',
  youreOn: "You're on.",
  rival: "Velvet jacket, sixth row. He's a magician. He'll watch your other hand all night.",
};

/** drunks in the house */
export const SHOUTS = ['Do one with cards!', "I've seen this one!", 'Show us your sleeves!', 'Woooo!', 'Is it in your pocket?', 'My uncle does that!'];

/** someone is about to catch you: said under the breath, before the catch lands */
export const WHISPERS: Record<string, string[]> = {
  casual: ['Wait. Did his other hand just move?', 'Hang on, look at his left hand.'],
  kid: ['Mum! His other hand!', "It's in his other hand!"],
  sceptic: ['Watch the other hand.', 'There. The left hand.'],
  drunk: ['Oi. The other one. The OTHER one.'],
  filmer: ['Hold on, I got the left hand on video.'],
  rival: ['Sloppy. Very sloppy.'],
  camera: ['Camera two, stay on the left hand.'],
};

export type VoiceRole = 'stage' | 'magician' | 'heckler' | 'crowd' | 'kid' | 'sceptic' | 'rival' | 'camera' | 'filmer' | 'woman' | 'elder';

/** the house has many voices: a line from the crowd is read by whoever would say it */
const CROWD_VOICE: Record<string, VoiceRole> = {
  'I know where the coin goes.': 'woman',
  'Nobody fools me twice.': 'elder',
};

/** the label over a line from the house, and the voice that reads it */
export const SPEAKERS: Record<string, VoiceRole> = {
  'A woman in the crowd': 'woman',
  'A heckler': 'woman',
  'A child': 'kid',
  'The sceptic': 'sceptic',
  'A rival magician': 'rival',
  'Camera crew': 'camera',
  'Someone filming': 'filmer',
};

/** who says a whisper: by the kind of seat, and whether a woman sits in it */
export function whisperer(type: string, woman: boolean) {
  if (type === 'kid') return 'A child';
  if (type === 'sceptic') return 'The sceptic';
  if (type === 'rival') return 'A rival magician';
  if (type === 'camera') return 'Camera crew';
  if (type === 'filmer') return 'Someone filming';
  return woman ? 'A woman in the crowd' : 'Someone in the crowd';
}

/** who speaks a subtitle; venue intros are read by the stage manager */
export function voiceRole(who: string, line = ''): VoiceRole {
  if (who === 'You') return 'magician';
  if (who === 'Heckler') return 'heckler';
  if (who === 'Someone in the crowd') return CROWD_VOICE[line.trim()] ?? 'crowd';
  if (SPEAKERS[who]) return SPEAKERS[who];
  return 'stage';
}

/** a stable file id for a line: role plus a short hash of the words */
export function voiceId(who: string, line: string) {
  let h = 0x811c9dc5;
  const s = line.trim();
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${voiceRole(who, line)}_${h.toString(36)}`;
}

/** the opening: the house tells you what you are in for, one voice at a time */
export const HOUSE_DARES: { who: 'Someone in the crowd' | 'Heckler'; line: string }[] = [
  { who: 'Heckler', line: 'I can catch him. Just watch me.' },
  { who: 'Someone in the crowd', line: 'I know where the coin goes.' },
  { who: 'Heckler', line: 'Forget that hand. Watch the other one.' },
  { who: 'Someone in the crowd', line: 'Nobody fools me twice.' },
];

/** the magician, before the curtain: he shows you how it is done */
export const BRIEF = {
  hello: 'Good evening. Let me show you how we fool them.',
  done: 'Right under their noses. After you.',
};
