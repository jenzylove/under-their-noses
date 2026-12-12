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

export type VoiceRole = 'stage' | 'magician' | 'heckler' | 'crowd';

/** who speaks a subtitle; venue intros are read by the stage manager */
export function voiceRole(who: string): VoiceRole {
  if (who === 'You') return 'magician';
  if (who === 'Heckler') return 'heckler';
  if (who === 'Someone in the crowd') return 'crowd';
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
  return `${voiceRole(who)}_${h.toString(36)}`;
}
