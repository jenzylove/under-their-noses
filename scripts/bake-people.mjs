#!/usr/bin/env node
/**
 * Bakes the audience with fal, once, offline: a waist up portrait of each person
 * (a fal image model), then a textured 3D bust (a fal image to 3D model). The game
 * ships the busts in public/people/ and never calls fal.
 *
 *   node scripts/bake-people.mjs --photos --only=a,b     portraits only, to judge by eye
 *   node scripts/bake-people.mjs --models --only=a,b     busts from the kept portraits
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'scripts/.people-src');
const outDir = path.join(root, 'scripts/.people-raw');
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const only = (args.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean);
const envFile = path.join(root, '.env');
for (const raw of fs.readFileSync(envFile, 'utf8').split('\n')) {
  const m = raw.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}

export const PEOPLE = {
  tweed: 'a portly man in his sixties with a grey walrus moustache and thinning grey hair, brown herringbone tweed jacket, waistcoat, white shirt and a dark knitted tie',
  emerald: 'a young woman in her twenties with dark finger waved bob hair, an emerald green velvet evening dress with a high round neckline and long sleeves, a pearl necklace',
  dowager: 'an elderly white woman in her seventies with silver hair in a tidy bun, a black lace dress with a high collar, a cameo brooch at her throat, small round spectacles',
  navy: 'a slim young Black man in his twenties with short neat hair and a side part, navy double breasted suit, white shirt, burgundy tie and a white pocket square',
  cloche: 'a Black woman in her forties wearing a small plum felt cloche hat, a plum wool coat with a fur collar buttoned up, pearl earrings',
  boy: 'a ten year old boy with freckles and messy hair under a grey flat cap, a knitted sweater vest over a white shirt, a small child body',
  linen: 'a South Asian man in his forties with a neatly trimmed black beard, a cream linen suit, white shirt and a maroon tie',
  mustard: 'an East Asian woman in her thirties with a short black bob and a fringe, a mustard yellow cardigan buttoned over a high neck cream blouse, small gold earrings',
  sceptic: 'a heavyset bald white man in his fifties with thick black rimmed glasses and a stern frown, grey pinstripe three piece suit, dark tie',
  redhead: 'a young white woman with curly red hair and freckles, a powder blue dress with a white Peter Pan collar buttoned to the neck',
  elder: 'an elderly Black man in his seventies with a short white beard, a tweed flat cap, a brown knitted cardigan over a checked shirt',
  flower: 'a Latina woman in her forties with dark hair pinned up and a red flower in it, a black dress with a high neckline and long sleeves, gold hoop earrings',
  student: 'a lanky young man in his twenties with round wire glasses and wavy brown hair, a mustard turtleneck sweater under a brown corduroy jacket',
  girl: 'an eight year old girl with two pigtails tied with red ribbons, a red pinafore dress over a white blouse, a small child body',
};
const LOOK =
  'waist up portrait of one theatre audience member, modestly dressed, sitting upright on a plain stool with no back and no armrests, facing the camera straight on, head level, looking straight ahead with a calm curious face, ' +
  'both hands resting together on the lap and fully visible, arms relaxed at the sides, 1930s evening at the theatre. ' +
  'Premium stylized 3D game character, realistic proportions, clean sculpted forms, hand painted textures, rich fabric detail, ' +
  'plain flat light grey background, soft even studio light, no chair visible, no props, no text, the whole head, torso and hands in frame, centred';

// the magician stands, arms held out from the body so the game can take them off and drive its own
const STAND =
  'full body of one stage magician standing straight on a plain floor, A pose with both arms held straight out and down at 45 degrees away from the body, empty open hands, facing the camera straight on, head level, ' +
  'Premium stylized 3D game character, realistic proportions, clean sculpted forms, hand painted textures, rich fabric detail, ' +
  'plain flat light grey background, soft even studio light, no props, no text, the whole figure from hat to shoes in frame, centred';
export const MAGI = {
  magician: 'a charming stage magician in his forties with a waxed black handlebar moustache, warm brown skin, a tall black silk top hat with a deep red band, a black tailcoat with satin lapels, a white wing collar shirt, white waistcoat, black bow tie, black trousers with a satin stripe, polished black shoes, white gloves',
};
if (has('--magician')) { for (const k of Object.keys(PEOPLE)) delete PEOPLE[k]; Object.assign(PEOPLE, MAGI); }
const SEED = Number((args.find((a) => a.startsWith('--seed=')) ?? '--seed=77').slice(7));

const key = process.env.FAL_KEY;
const H = { authorization: `Key ${key}`, 'content-type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function run(model, input, label) {
  const res = await fetch(`https://queue.fal.run/${model}`, { method: 'POST', headers: H, body: JSON.stringify(input) });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
  const job = await res.json();
  for (let i = 0; i < 400; i++) {
    const s = await (await fetch(job.status_url, { headers: H })).json();
    if (s.status === 'COMPLETED') break;
    process.stdout.write(`\r  ${label} ${s.status}      `);
    await sleep(3000);
  }
  const out = await fetch(job.response_url, { headers: H });
  if (!out.ok) throw new Error(`result ${out.status} ${(await out.text()).slice(0, 400)}`);
  return out.json();
}
async function download(url, file) {
  const r = await fetch(url);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}
const IMG = process.env.FAL_IMAGE_MODEL || 'fal-ai/flux/dev';
const M3D = process.env.FAL_3D_MODEL || 'fal-ai/hunyuan3d-v3/image-to-3d';
await Promise.all(Object.entries(PEOPLE).map(async ([id, who]) => {
  if (only.length && !only.includes(id)) return;
  try {
    if (has('--photos')) {
      const r = await run(IMG, { prompt: `${who}. ${has('--magician') ? STAND : LOOK}`, image_size: { width: 1024, height: 1024 }, num_images: 1, output_format: 'png', seed: SEED }, id);
      await download(r.images[0].url, path.join(srcDir, id + (has('--magician') && SEED !== 77 ? '-' + SEED : '') + '.png'));
      console.log(`\r  ${id}.png`);
    }
    if (has('--models')) {
      const png = fs.readFileSync(path.join(srcDir, id + '.png'));
      const uri = 'data:image/png;base64,' + png.toString('base64');
      const r = await run(M3D, { input_image_url: uri, image_url: uri }, id + ' 3d');
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, id + '.json'), JSON.stringify(r, null, 1));
      const url = r.model_glb?.url ?? r.model_mesh?.url ?? r.glb?.url ?? r.model_urls?.glb?.url;
      if (!url) throw new Error('no glb: ' + JSON.stringify(r).slice(0, 300));
      await download(url, path.join(outDir, id + '.glb'));
      console.log(`\r  ${id}.glb ${(fs.statSync(path.join(outDir, id + '.glb')).size / 1e6).toFixed(1)} MB`);
    }
  } catch (e) {
    console.error(`\n  ${id} failed: ${e.message}`);
  }
}));
