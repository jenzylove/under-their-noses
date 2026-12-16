#!/usr/bin/env node
/**
 * Bakes every spoken line in the show to an mp3 with ElevenLabs, once, offline.
 * The game never calls ElevenLabs and ships no key: it only plays the files in
 * public/audio/voice/, listed in manifest.json. Lines without a file stay as
 * subtitles, so the game works with no bake at all.
 *
 *   ELEVENLABS_API_KEY=... node scripts/bake-audio.mjs        record what is missing
 *   node scripts/bake-audio.mjs --list                         just print the lines
 *   node scripts/bake-audio.mjs --force                        record everything again
 *
 * The key can also sit in a .env file at the repo root (it is git-ignored).
 * Optional voice overrides: VOICE_STAGE, VOICE_MAGICIAN, VOICE_HECKLER, VOICE_CROWD
 * (ElevenLabs voice ids), ELEVENLABS_MODEL (default eleven_multilingual_v2).
 */
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public/audio/voice');
const args = new Set(process.argv.slice(2));

// a tiny .env reader, so there is no extra dependency
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const raw of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = raw.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

// default voices: ElevenLabs premade voices, each overridable
const VOICES = {
  stage: { id: process.env.VOICE_STAGE || 'XB0fDUnXU5powFXDhCwa', settings: { stability: 0.55, similarity_boost: 0.75, style: 0.15 } },
  magician: { id: process.env.VOICE_MAGICIAN || 'JBFqnCBsd6RMkjVDRZzb', settings: { stability: 0.4, similarity_boost: 0.8, style: 0.45 } },
  heckler: { id: process.env.VOICE_HECKLER || '2EiwWnXFnvU5JabPnv8n', settings: { stability: 0.25, similarity_boost: 0.7, style: 0.7 } },
  crowd: { id: process.env.VOICE_CROWD || 'IKne3meq5aSn9XLyUdCD', settings: { stability: 0.2, similarity_boost: 0.7, style: 0.8 } },
  // the rest of the house, so the whole audience is not one man
  kid: { id: 'cgSgspJ2msm6clMCkdW9', settings: { stability: 0.3, similarity_boost: 0.7, style: 0.8 } },
  sceptic: { id: 'pNInz6obpgDQGcFmaJgB', settings: { stability: 0.5, similarity_boost: 0.75, style: 0.3 } },
  rival: { id: 'N2lVS1w4EtoT3dr4eOWO', settings: { stability: 0.45, similarity_boost: 0.75, style: 0.5 } },
  camera: { id: 'onwK4e9ZLuTAKqWW03F9', settings: { stability: 0.6, similarity_boost: 0.75, style: 0.1 } },
  filmer: { id: 'FGY2WhTYpPnrIDTdsKH5', settings: { stability: 0.3, similarity_boost: 0.7, style: 0.6 } },
  woman: { id: 'pFZP5JQG7iQjIQuC4Bku', settings: { stability: 0.4, similarity_boost: 0.75, style: 0.5 } },
  elder: { id: 'pqHfZKP75CvOlQylNhV4', settings: { stability: 0.45, similarity_boost: 0.75, style: 0.4 } },
};
const MODEL = process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2';

// load the game's own data modules, so the script records exactly what the game says
const vite = await createServer({ root, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
let lines;
try {
  const V = await vite.ssrLoadModule('/src/audio/voiceLines.ts');
  const { TRICKS } = await vite.ssrLoadModule('/src/game/Tricks.ts');
  const { makeVenues } = await vite.ssrLoadModule('/src/game/venues.ts');
  const all = [];
  const add = (who, line) => line && all.push({ who, line, id: V.voiceId(who, line), role: V.voiceRole(who, line) });
  for (const l of V.PATTER) add('You', l);
  for (const l of Object.values(V.SM)) add('Stage manager', l);
  for (const l of V.SHOUTS) add('Someone in the crowd', l);
  for (const d of V.HOUSE_DARES) add(d.who, d.line);
  for (const l of Object.values(V.BRIEF)) add('You', l);
  for (const [type, ls] of Object.entries(V.WHISPERS))
    for (const l of ls) {
      add(V.whisperer(type, false), l);
      if (type === 'casual' || type === 'drunk') add(V.whisperer(type, true), l);
    }
  for (const t of Object.values(TRICKS)) {
    add('Heckler', t.heckle);
    add('A heckler', t.heckle);
    for (const b of t.beats ?? []) add('Stage manager', b.whisper);
  }
  for (const v of makeVenues()) add(v.name, v.blurb);
  const seen = new Set();
  lines = all.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)));
} finally {
  await vite.close();
}

if (args.has('--list')) {
  for (const l of lines) console.log(`${l.id.padEnd(18)} ${l.role.padEnd(9)} ${l.line}`);
  console.log(`\n${lines.length} lines`);
  process.exit(0);
}

const key = process.env.ELEVENLABS_API_KEY;
if (!key) {
  console.error('No ELEVENLABS_API_KEY. Put it in .env at the repo root or the environment. The game runs fine without voices.');
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
let made = 0;
let failed = 0;
for (const l of lines) {
  const file = path.join(outDir, l.id + '.mp3');
  if (fs.existsSync(file) && !args.has('--force')) continue;
  const v = VOICES[l.role];
  // shouted lines read better with the shout written into the text
  const text = ['heckler', 'crowd', 'kid'].includes(l.role) ? l.line.replace(/([^!?.])$/, '$1!') : l.line;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${v.id}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: MODEL, voice_settings: v.settings }),
  });
  if (!res.ok) {
    failed++;
    console.error(`  ${l.id}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    if (res.status === 401) break;
    continue;
  }
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  made++;
  console.log(`  ${l.id}  ${l.line}`);
}

// the manifest lists every file that exists for a current line
const manifest = lines.filter((l) => fs.existsSync(path.join(outDir, l.id + '.mp3'))).map((l) => ({ id: l.id, file: l.id + '.mp3', role: l.role, line: l.line }));
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`\nRecorded ${made}, ${failed} failed, ${manifest.length} of ${lines.length} lines have voices.`);
