# Under Their Noses

A stage magic game where you can see every gaze in the room. Each person in the house is a beam of light. Your show hand pulls the beams. Your other hand works in the dark between them.

Made for OpenGame Game Jam #1 (Simulation) and the Chroma Awards (Experimental & Open Format).

## Play

```
npm install
npm run dev        # http://localhost:5173
npm run build      # static files in dist/, index.html at the root
npm run preview    # serve dist/
```

The build is plain static files, about 1.3 MB, needs no network and carries no keys.

### Controls

- **Mouse:** move the show hand. Eyes follow what moves.
- **Left click:** flash or flourish. **Right click:** present, open, reveal.
- **Hold A:** take (palm) with the secret hand. **Hold S:** load. **Hold D:** ditch.
- **Space:** patter. Every eye goes to your face for a moment. It wears thin if you lean on it.
- **Q / E:** the gimmicks you bought: flash paper, a snap banger, a dove, the follow spot, an assistant.

Each person catches you once their suspicion fills. Three catches and someone stands up and shouts the method, and the trick dies. A trick lands when most of the house saw both the set-up and the reveal. Three dead tricks in one night and the booker drops you.

### The career

The palace matinee teaches you. After it, the green room: money from fees and tips, the booker's next room, and the trunk of gimmicks. Rooms: The Palace, a street corner, a bar, a kids' party, a cruise lounge, the Grand theatre, and the Starfall Room in Las Vegas, where a camera crew puts your hands on a big screen. Progress saves in the browser.

After every trick you can watch it again from any seat in the house, or from the magician's side, and save a clip.

### Handy URL switches

- `?fps` shows the frame rate and quality level.
- `?q=high|medium|low` pins the quality. Without it the game steps down on its own if the frame rate drops below about 50.
- `?skip&venue=vegas` jumps straight into a room (palace, street, bar, party, cruise, theatre, vegas).
- `?skip&gimmicks=dove,assistant` puts two gimmicks in Q and E for testing.

## Optional baked assets

The game is complete without these. Out of the box everything you see is drawn by the game itself: the painted faces, the outfits, the damask walls, the props, and the sound is synthesised. The three scripts below run once on your own machine, write files into `public/`, and the next build swaps them in where they exist. The game never calls any of these services and the build carries no key.

Put the keys in a `.env` file at the repo root (it is git-ignored):

```
FAL_KEY=...
ELEVENLABS_API_KEY=...
MESHY_API_KEY=...
```

### Faces, wallpaper and cloth (fal)

```
npm run bake:art -- --list          # every prompt
npm run bake:art                    # bakes what is missing into public/art/
npm run bake:art -- --only=faces    # or wallpaper, or fabric
```

- **Faces:** 8 people times 4 moods (calm, smile, gasp, frown) into `public/art/faces/`. Each calm face comes from a text-to-image model (`fal-ai/flux/dev`) and the other moods are edits of that same picture (`fal-ai/flux-pro/kontext`), so a person keeps one face when they gasp. The game keeps every audience member's own skin tone and takes only the features from the pictures. All 32 must be there, or the game keeps its painted faces.
- **Wallpaper:** one for the theatres and one for the cruise ship, into `public/art/set/`, in place of the drawn damask.
- **Cloth:** a grey wool weave laid over every outfit, into `public/art/set/fabric.jpg`.

That is about 36 paid calls. Swap models with `FAL_IMAGE_MODEL` and `FAL_EDIT_MODEL`. Look at the faces before you build: re-bake one that has hair across it or eyes far off centre. Expect 3 to 6 MB.

### Voices (ElevenLabs)

```
npm run bake:audio -- --list   # the 41 lines it will record
npm run bake:audio             # records what is missing into public/audio/voice/
```

The stage manager, the magician's patter, the hecklers and the drunks each get a voice. Override any of them with `VOICE_STAGE`, `VOICE_MAGICIAN`, `VOICE_HECKLER` or `VOICE_CROWD` (ElevenLabs voice ids) in `.env`. Lines without a recording stay as subtitles. Expect about 1 to 2 MB in all.

### Sculpted props (Meshy)

```
npm run bake:props -- --list   # the prompts
npm run bake:props             # cup, lemon, wand, knife, bullet into public/props/
npm run bake:props -- --only=lemon
```

Each prop is a Meshy text-to-3D preview then a textured refine, which uses Meshy credits. The game fits each model to the size of its hand-built prop. The script prints the total size at the end; the jam limit is 50 MB, so drop the largest prop if it gets heavy. Delete a `.glb` to go back to the hand-built version.

## Publishing

Run `npm run build` and publish the `dist/` folder with the OpenGame CLI (`@opengamehq/cli`) under your own account.
