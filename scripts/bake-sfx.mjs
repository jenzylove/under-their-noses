#!/usr/bin/env node
/**
 * Bakes the house sounds with ElevenLabs sound effects, once, offline: applause,
 * gasps, laughter, groans and the murmur of a full theatre. The game ships the
 * mp3s in public/audio/sfx/ and falls back to its synth when they are missing.
 *
 *   node scripts/bake-sfx.mjs [--only=a,b]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public/audio/sfx');
for (const raw of fs.readFileSync(path.join(root, '.env'), 'utf8').split('\n')) {
  const m = raw.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const only = (process.argv.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean);

// id: [prompt, seconds, loop]
export const SFX = {
  applause_big: ['A packed 1930s theatre audience bursting into loud enthusiastic applause with cheers and a few whistles, warm hall reverb, steady and full', 10, true],
  applause_warm: ['A theatre audience giving warm polite applause, steady clapping of about sixty people, hall reverb', 8, true],
  gasp: ['A theatre audience gasps together in astonishment, then a ripple of amazed murmurs, hall reverb', 3, false],
  gasp_big: ['A large theatre crowd gasps loudly in shock and wonder, a few voices say wow, then excited chatter, hall reverb', 4, false],
  laugh: ['A theatre audience laughing warmly together at a joke, hall reverb', 4, false],
  groan: ['A theatre audience groans in disappointment and mutters, someone tuts, hall reverb', 3, false],
  murmur: ['The quiet murmur of a full theatre audience waiting for a show, soft chatter, rustling programmes, a cough, hall reverb', 12, true],
  hush: ['A theatre audience falling silent, chatter fading to a hush, a single shush', 3, false],
  whoosh: ['A soft quick cloth whoosh of a magician sweeping his hand', 1, false],
  coin: ['A single small silver coin flicked and caught, a bright metallic ting', 1, false],
};

const key = process.env.ELEVENLABS_API_KEY;
fs.mkdirSync(out, { recursive: true });
const manifest = [];
for (const [id, [text, sec, loop]] of Object.entries(SFX)) {
  const file = path.join(out, id + '.mp3');
  if ((only.length && !only.includes(id)) || fs.existsSync(file)) {
    if (fs.existsSync(file)) manifest.push({ id, file: id + '.mp3', loop });
    continue;
  }
  const res = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ text, duration_seconds: sec, prompt_influence: 0.45, ...(loop ? { loop: true } : {}) }),
  });
  if (!res.ok) {
    console.error(id, res.status, (await res.text()).slice(0, 200));
    continue;
  }
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  manifest.push({ id, file: id + '.mp3', loop });
  console.log(id, (fs.statSync(file).size / 1e3).toFixed(0) + ' KB');
}
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest));
