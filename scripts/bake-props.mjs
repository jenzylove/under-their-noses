#!/usr/bin/env node
/**
 * Bakes sculpted props with fal, once, offline. Each prop is a studio photo made
 * by a fal image model, then turned into a textured 3D model by a fal image to 3D
 * model (TRELLIS by default). The game ships hand-built props and never calls fal
 * or carries a key: it only loads the .glb files in public/props/ listed in
 * manifest.json, fitted to the size of the hand-built prop. Delete a file (or the
 * manifest) to go back to the built one.
 *
 *   FAL_KEY=... node scripts/bake-props.mjs                  bake what is missing
 *   node scripts/bake-props.mjs --list                       print the prompts
 *   node scripts/bake-props.mjs --force                      bake everything again
 *   node scripts/bake-props.mjs --only=lemon,cup             bake some of them
 *
 * The key can also sit in a .env file at the repo root (it is git-ignored).
 * Models can be swapped with FAL_IMAGE_MODEL and FAL_3D_MODEL. The source photos
 * are kept in scripts/.props-src/ (git-ignored) so a prop can be checked by eye.
 * The jam build must stay under 50 MB: the script prints the size of public/props.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public/props');
const srcDir = path.join(root, 'scripts/.props-src');
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const only = (args.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean);

const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const raw of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = raw.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

// one rigid prop each; these kinds are the ones the game will swap (src/render/PropModels.ts)
const PROPS = {
  cup: 'a single cups and balls magician\'s cup with no stem and no foot: a plain stackable tumbler with straight tapered sides, about as wide as it is tall, spun copper with a beaded rim and a small rolled lip at the base, polished, warm patina, standing upright with the open mouth at the top',
  lemon: 'a single fresh whole lemon lying on its side, seen from the side: a smooth oval with a small pointed tip at each end, waxy bright yellow skin with fine pores, realistic, not segmented, not a pepper',
  wand: 'a classic stage magician\'s wand, straight polished black ebony rod with short ivory white tips at both ends',
  knife: 'a small silver fruit knife with a slim blade and a mother of pearl handle, lying flat',
  bullet: 'a single short stubby pistol cartridge, brass case with a round nosed grey lead bullet, the whole round only three times as tall as it is wide, slightly worn, standing upright',
};

const PHOTO =
  'studio product photo of exactly one object, the whole object in frame and centred, three quarter view from slightly above, ' +
  'plain pure white background, soft even light, no shadow on the background, no other objects, no hands, no text';

if (has('--list')) {
  for (const [k, p] of Object.entries(PROPS)) console.log(`${k.padEnd(8)} ${p}. ${PHOTO}`);
  process.exit(0);
}

const key = process.env.FAL_KEY;
if (!key) {
  console.error('No FAL_KEY. Put it in .env at the repo root or the environment. The game runs fine with its built props.');
  process.exit(1);
}
const IMAGE_MODEL = process.env.FAL_IMAGE_MODEL || 'fal-ai/flux/dev';
const MODEL_3D = process.env.FAL_3D_MODEL || 'fal-ai/trellis';
const H = { authorization: `Key ${key}`, 'content-type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** one call through fal's queue: submit, wait, fetch the result */
async function run(model, input, label) {
  const res = await fetch(`https://queue.fal.run/${model}`, { method: 'POST', headers: H, body: JSON.stringify(input) });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
  const job = await res.json();
  for (let i = 0; i < 300; i++) {
    const s = await fetch(job.status_url, { headers: H });
    if (!s.ok) throw new Error(`status ${s.status} ${(await s.text()).slice(0, 300)}`);
    const st = await s.json();
    if (st.status === 'COMPLETED') break;
    process.stdout.write(`\r  ${label} ${st.status}        `);
    await sleep(3000);
  }
  const out = await fetch(job.response_url, { headers: H });
  if (!out.ok) throw new Error(`result ${out.status} ${(await out.text()).slice(0, 300)}`);
  return out.json();
}

async function download(url, file) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`download ${r.status}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}

fs.mkdirSync(outDir, { recursive: true });
const manifestFile = path.join(outDir, 'manifest.json');
let failed = 0;
for (const [kind, prompt] of Object.entries(PROPS)) {
  if (only.length && !only.includes(kind)) continue;
  const file = path.join(outDir, kind + '.glb');
  if (fs.existsSync(file) && !has('--force')) continue;
  try {
    console.log(`${kind}: ${prompt}`);
    const shot = await run(
      IMAGE_MODEL,
      { prompt: `${prompt}. ${PHOTO}`, image_size: { width: 1024, height: 1024 }, num_images: 1, output_format: 'png', seed: 500 },
      `${kind} photo`,
    );
    const photo = shot.images?.[0]?.url;
    if (!photo) throw new Error('no photo in the result');
    await download(photo, path.join(srcDir, kind + '.png'));
    const done = await run(MODEL_3D, { image_url: photo, texture_size: 1024, mesh_simplify: 0.95 }, `${kind} model`);
    const url = done.model_mesh?.url ?? done.model_glb?.url ?? done.glb?.url;
    if (!url) throw new Error(`no glb in the result: ${JSON.stringify(done).slice(0, 200)}`);
    await download(url, file);
    console.log(`\r  ${kind}.glb ${(fs.statSync(file).size / 1e6).toFixed(1)} MB          `);
  } catch (e) {
    failed++;
    console.error(`\n  ${kind} failed: ${e.message}`);
  }
}

const manifest = Object.keys(PROPS)
  .filter((k) => fs.existsSync(path.join(outDir, k + '.glb')))
  .map((k) => ({ kind: k, file: k + '.glb' }));
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
const total = fs.readdirSync(outDir).reduce((s, f) => s + fs.statSync(path.join(outDir, f)).size, 0);
console.log(`\n${manifest.length} sculpted props, ${(total / 1e6).toFixed(1)} MB in public/props.`);
if (total > 20e6) console.log('That is a lot of the 50 MB budget. Consider dropping the largest one.');
if (failed) process.exitCode = 1;
