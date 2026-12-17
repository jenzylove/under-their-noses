# Security

Under Their Noses is a static browser game. The build in `dist/` is plain HTML, JavaScript, models, images and sound. It makes no calls to fal or ElevenLabs while you play and ships no keys.

## Keys

The bake scripts in `scripts/` read `FAL_KEY` and `ELEVENLABS_API_KEY` from a `.env` file at the repo root. That file is git ignored; `.env.example` shows the names with no values. The scripts only run on a developer's machine, once, to make the files in `public/`.

## What the game talks to

Only the OpenGame page around it, through `@opengamehq/sdk`: pause, mute, the takings board and achievements. Progress is saved in the browser's local storage under one key and never leaves the device.

## Reporting

Open a private security advisory on this repository (Security tab, "Report a vulnerability"). Please do not open a public issue for a security problem.
