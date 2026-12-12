#!/usr/bin/env node
/**
 * Bakes sculpted props with Meshy's text-to-3D, once, offline. The game ships
 * hand-built props and never calls Meshy or carries a key: it only loads the
 * .glb files in public/props/ listed in manifest.json, fitted to the size of the
 * hand-built prop. Delete a file (or the manifest) to go back to the built one.
 *
 *   MESHY_API_KEY=... node scripts/bake-props.mjs            bake what is missing
 *   node scripts/bake-props.mjs --list                       print the prompts
 *   node scripts/bake-props.mjs --force                      bake everything again
 *   node scripts/bake-props.mjs --only=lemon,cup              bake some of them
 *
 * The key can also sit in a .env file at the repo root (it is git-ignored).
 * Each prop is a preview (shape) then a refine (textures); a refine costs Meshy
 * credits, so check your plan first. The jam build must stay under 50 MB: the
 * script prints the total size of public/props at the end.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public/props');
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
  cup: 'a single antique magician\'s cup for the cups and balls trick, spun copper with a beaded rim and a rolled foot, polished, warm patina, upright, empty, no ball',
  lemon: 'a single fresh whole lemon, waxy bright yellow skin with pores, small green stem nub, realistic',
  wand: 'a classic stage magician\'s wand, straight polished black ebony rod with short ivory white tips at both ends',
  knife: 'a small silver fruit knife with a slim blade and a mother of pearl handle, lying flat',
  bullet: 'a single brass pistol cartridge with a rounded lead tip, slightly worn, standing upright',
};

if (has('--list')) {
  for (const [k, p] of Object.entries(PROPS)) console.log(`${k.padEnd(8)} ${p}`);
  process.exit(0);
}

const key = process.env.MESHY_API_KEY;
if (!key) {
  console.error('No MESHY_API_KEY. Put it in .env at the repo root or the environment. The game runs fine with its built props.');
  process.exit(1);
}

const API = 'https://api.meshy.ai/openapi/v2/text-to-3d';
const H = { authorization: `Bearer ${key}`, 'content-type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function create(body) {
  const res = await fetch(API, { method: 'POST', headers: H, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
  const j = await res.json();
  return j.result ?? j.id;
}

async function wait(id, label) {
  for (let i = 0; i < 240; i++) {
    const res = await fetch(`${API}/${id}`, { headers: H });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
    const t = await res.json();
    if (t.status === 'SUCCEEDED') return t;
    if (t.status === 'FAILED' || t.status === 'CANCELED' || t.status === 'EXPIRED') throw new Error(`${label} ${t.status}: ${t.task_error?.message ?? ''}`);
    process.stdout.write(`\r  ${label} ${t.status} ${t.progress ?? 0}%   `);
    await sleep(5000);
  }
  throw new Error(`${label} timed out`);
}

fs.mkdirSync(outDir, { recursive: true });
const manifestFile = path.join(outDir, 'manifest.json');
for (const [kind, prompt] of Object.entries(PROPS)) {
  if (only.length && !only.includes(kind)) continue;
  const file = path.join(outDir, kind + '.glb');
  if (fs.existsSync(file) && !has('--force')) continue;
  try {
    console.log(`${kind}: ${prompt}`);
    const pre = await create({ mode: 'preview', prompt, art_style: 'realistic', should_remesh: true, topology: 'triangle', target_polycount: 6000 });
    await wait(pre, `${kind} shape`);
    const ref = await create({ mode: 'refine', preview_task_id: pre, enable_pbr: true });
    const done = await wait(ref, `${kind} textures`);
    const url = done.model_urls?.glb;
    if (!url) throw new Error('no glb in the result');
    const glb = await fetch(url);
    if (!glb.ok) throw new Error(`download ${glb.status}`);
    fs.writeFileSync(file, Buffer.from(await glb.arrayBuffer()));
    console.log(`\r  ${kind}.glb ${(fs.statSync(file).size / 1e6).toFixed(1)} MB          `);
  } catch (e) {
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
