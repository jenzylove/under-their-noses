#!/usr/bin/env node
/**
 * Paints the house's art with fal, once, offline. The game draws every face,
 * wallpaper and cloth itself and never calls fal or carries a key: it only swaps
 * in the pictures this script leaves in public/art/ (see src/render/art.ts).
 * Delete a file to go back to the drawn version.
 *
 *   FAL_KEY=... node scripts/bake-art.mjs              bake what is missing
 *   node scripts/bake-art.mjs --list                   print every prompt
 *   node scripts/bake-art.mjs --only=faces             faces, wallpaper or fabric
 *   node scripts/bake-art.mjs --force                  bake everything again
 *
 * What it makes:
 *   public/art/faces/f{look}-{mood}.jpg   8 people x 4 moods (calm, smile, gasp, frown).
 *       Each calm face comes from a text-to-image model; the other three moods are
 *       edits of that same picture, so a person keeps one face when they gasp.
 *       All 32 must be there or the game keeps its painted faces.
 *       The game keeps each audience member's own skin tone and takes only the
 *       features (eyes, brows, lips, lines, beards) from these pictures.
 *   public/art/set/wallpaper-theatre.jpg  the auditorium walls in the theatres
 *   public/art/set/wallpaper-cruise.jpg   the walls on the cruise ship
 *   public/art/set/fabric.jpg             a grey wool weave laid over every outfit
 *
 * The key can also sit in a .env file at the repo root (it is git-ignored).
 * Models can be swapped with FAL_IMAGE_MODEL and FAL_EDIT_MODEL. Each picture is
 * one paid call (36 to 40 in all); check your fal balance first.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public/art');
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const only = (args.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean);
const want = (part) => !only.length || only.includes(part);

const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const raw of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = raw.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const IMAGE_MODEL = process.env.FAL_IMAGE_MODEL || 'fal-ai/flux/dev';
const EDIT_MODEL = process.env.FAL_EDIT_MODEL || 'fal-ai/flux-pro/kontext';

// one look per row of the face atlas, matching src/render/Faces.ts (who wears which face is chosen there)
const LOOKS = [
  'a young woman with long dark lashes and soft rosy lips',
  'a man in his thirties with a neat dark moustache and thick dark eyebrows',
  'a young woman with freckles across her nose and light brown eyebrows',
  'a man in his forties with a full dark beard and heavy eyebrows',
  'a person in their seventies with laugh lines, crow\'s feet and soft grey eyebrows, clean shaven',
  'a woman in her thirties with bold red lipstick and arched eyebrows',
  'an elderly man with a short grey beard, wrinkles and bushy grey eyebrows',
  'a young man with freckles and light stubble',
];
const STYLE =
  'stylised 3D animated feature film character, head-on front view, extreme close-up so the face fills the whole square from forehead to chin, ' +
  'eyes level and just above the centre of the picture, mouth below the centre, hair pulled back out of view, ' +
  'pale neutral beige clay skin, soft even warm theatre light from the front, no harsh shadows, plain flat background, ' +
  'clean painterly shading, premium, expressive, no text, no hands';
const CALM = 'calm attentive neutral expression, mouth closed';
// the moods in atlas order: 0 calm, 1 smile, 2 gasp, 3 frown
const MOODS = [
  null,
  'a warm delighted smile showing a little of the teeth, cheeks lifted',
  'an amazed gasp: mouth open in a round O, eyebrows raised high, eyes wide',
  'a suspicious frown: eyebrows pulled down and together, lips pressed thin, eyes narrowed',
];
const editPrompt = (mood) =>
  `Change only the facial expression to ${mood}. Keep the same person, the same face shape, skin colour, framing, lighting and background.`;

const WALLS = {
  'wallpaper-theatre':
    'seamless tileable theatre wallpaper, deep oxblood red silk with a raised antique gold damask flock pattern, flat front view, even lighting, no shadows, no perspective, high detail',
  'wallpaper-cruise':
    'seamless tileable 1930s ocean liner wallpaper, deep navy blue silk with a fine silver art deco fan pattern, flat front view, even lighting, no shadows, no perspective, high detail',
  fabric:
    'seamless tileable macro photo of mid grey wool suiting cloth, fine twill weave with subtle texture, completely flat and evenly lit, no colour, no folds, no shadows',
};

if (has('--list')) {
  console.log(`faces (${IMAGE_MODEL}, then ${EDIT_MODEL} for each mood):`);
  LOOKS.forEach((l, i) => console.log(`  f${i}-0  ${l}, ${CALM}. ${STYLE}`));
  MOODS.forEach((m, i) => m && console.log(`  f*-${i}  ${editPrompt(m)}`));
  console.log(`set (${IMAGE_MODEL}):`);
  for (const [k, p] of Object.entries(WALLS)) console.log(`  ${k.padEnd(18)} ${p}`);
  process.exit(0);
}

const key = process.env.FAL_KEY;
if (!key) {
  console.error('No FAL_KEY. Put it in .env at the repo root or the environment. The game runs fine with its drawn art.');
  process.exit(1);
}
const H = { authorization: `Key ${key}`, 'content-type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** one call through fal's queue: submit, wait, fetch the result */
async function run(model, input, label) {
  const res = await fetch(`https://queue.fal.run/${model}`, { method: 'POST', headers: H, body: JSON.stringify(input) });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
  const job = await res.json();
  for (let i = 0; i < 180; i++) {
    const s = await fetch(job.status_url, { headers: H });
    if (!s.ok) throw new Error(`status ${s.status} ${(await s.text()).slice(0, 300)}`);
    const st = await s.json();
    if (st.status === 'COMPLETED') break;
    process.stdout.write(`\r  ${label} ${st.status}        `);
    await sleep(2000);
  }
  const out = await fetch(job.response_url, { headers: H });
  if (!out.ok) throw new Error(`result ${out.status} ${(await out.text()).slice(0, 300)}`);
  const j = await out.json();
  const url = j.images?.[0]?.url;
  if (!url) throw new Error(`no image in the result: ${JSON.stringify(j).slice(0, 200)}`);
  return url;
}

async function save(url, file) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`download ${r.status}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  console.log(`\r  ${path.relative(root, file)} ${(fs.statSync(file).size / 1e3).toFixed(0)} kB          `);
}

const square = { width: 512, height: 512 };
let failed = 0;

if (want('faces')) {
  for (let look = 0; look < LOOKS.length; look++) {
    const file = (m) => path.join(outDir, 'faces', `f${look}-${m}.jpg`);
    const todo = MOODS.map((_, m) => m).filter((m) => has('--force') || !fs.existsSync(file(m)));
    if (!todo.length) continue;
    try {
      console.log(`face ${look}: ${LOOKS[look]}`);
      // the calm face is the base for the other moods, so all four are made again whenever one is missing
      const base = await run(
        IMAGE_MODEL,
        { prompt: `${LOOKS[look]}, ${CALM}. ${STYLE}`, image_size: square, num_images: 1, output_format: 'jpeg', seed: 1000 + look },
        `f${look}-0`,
      );
      await save(base, file(0));
      for (const m of [1, 2, 3]) {
        const url = await run(EDIT_MODEL, { prompt: editPrompt(MOODS[m]), image_url: base, output_format: 'jpeg', seed: 2000 + look * 10 + m }, `f${look}-${m}`);
        await save(url, file(m));
      }
    } catch (e) {
      failed++;
      console.error(`\n  face ${look} failed: ${e.message}`);
    }
  }
}

for (const [name, prompt] of Object.entries(WALLS)) {
  const part = name === 'fabric' ? 'fabric' : 'wallpaper';
  if (!want(part)) continue;
  const file = path.join(outDir, 'set', name + '.jpg');
  if (fs.existsSync(file) && !has('--force')) continue;
  try {
    console.log(`${name}: ${prompt}`);
    await save(await run(IMAGE_MODEL, { prompt, image_size: square, num_images: 1, output_format: 'jpeg', seed: 77 }, name), file);
  } catch (e) {
    failed++;
    console.error(`\n  ${name} failed: ${e.message}`);
  }
}

const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(path.join(d, f.name)) : [path.join(d, f.name)])) : []);
const files = walk(outDir);
const faces = files.filter((f) => f.includes(`${path.sep}faces${path.sep}`)).length;
const total = files.reduce((s, f) => s + fs.statSync(f).size, 0);
console.log(`\n${faces} of 32 faces${faces < 32 ? ' (the game keeps its painted faces until all 32 are there)' : ''}, ${(total / 1e6).toFixed(1)} MB in public/art.`);
console.log('Look at them before you build: a face with hair across it, or eyes far off centre, is worth baking again with --force --only=faces.');
if (failed) process.exitCode = 1;
