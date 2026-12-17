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

The build is plain static files, about 22 MB, needs no network and carries no keys.

### The opening

The game opens in the real room. You see the full house, then the magician in his top hat, then the faces of people daring him ("I can catch him. Just watch me."). Each line is voiced and pinned over the head that said it. Press Play and the magician stands on the left and walks you through five cards. You try each control on the spot while a live window shows the house reacting: move, talk, the secret hand, flash and reveal, and how you win. Then Start the show.

### Controls

Mouse or trackpad, no right click needed.

- **Move:** the show hand. Eyes follow what moves.
- **Click or F:** flash or flourish. **R or right click:** present, open, reveal.
- **A:** take (palm) with the secret hand. **S:** load. **D:** ditch. One tap starts the move; tap it again to pull back.

Every face in the house glows with what it watches: gold on your hands, blue on your face, red when it is on your secret. A label on your secret hand counts who would see a move right now and turns green when nobody would.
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

## Made with fal and ElevenLabs

Every baked file is made once, offline, by a script in `scripts/`, and ships as a plain static file. The game never calls fal or ElevenLabs while you play and carries no key. Delete any file and the game falls back to the version it draws itself.

| What | Made with | Where you see it |
| --- | --- | --- |
| 14 sculpted audience members, from a schoolboy to a dowager | fal: `fal-ai/flux/dev` paints each person, `fal-ai/hunyuan3d-v3/image-to-3d` turns the painting into a textured 3D model. Blender (`scripts/blender/prep.py`) welds the seams, splits head from body, cuts the hips and makes a near and a far copy of each | Every seat in every room. Each person's head turns to follow what they watch |
| A portrait of each of the 14 | Blender (`scripts/blender/portrait.py`) renders a head and shoulders shot of the same model under stage light | Beside every subtitle: the face of whoever is talking |
| House sounds: applause warm and big, gasps, laughter, a groan, the murmur, the hush, a whoosh and a coin | ElevenLabs sound generation (`scripts/bake-sfx.mjs`) | The room reacting to every move |
| 72 spoken lines | ElevenLabs `eleven_multilingual_v2`, eleven voices, each matched to who is speaking (a child, a woman, an old man, the sceptic, the rival, the crew) | The stage manager, the magician's patter, the dares in the opening, heckles and the whispers from people who nearly saw it |
| Theatre and cruise wallpaper | fal: `fal-ai/flux/dev` | The walls of the Palace, the Grand and the Starfall Room, the cruise lounge |
| Cup, lemon, wand, knife and bullet | fal: `fal-ai/flux/dev` draws a studio photo, `fal-ai/trellis` turns it into a textured 3D model | On the table in every trick that uses them |
| 8 drawn faces in 4 moods | fal: `fal-ai/flux/dev` and `fal-ai/flux-pro/kontext` | A fallback for the subtitles if the portraits are missing |

Baked files come to about 21 MB in all (people 9 MB, props 6.4 MB, sound and voices 4.1 MB, art 1.1 MB).

To bake again, put `FAL_KEY` and `ELEVENLABS_API_KEY` in a `.env` at the repo root (git ignored), then:

```
npm run bake:art -- --list     # every prompt; --only=faces|wallpaper|fabric, --force
npm run bake:props -- --list   # the prop prompts; --only=cup,lemon, --force
npm run bake:audio -- --list   # every line
npm run bake:sfx               # the house sounds
npm run bake:people            # the 14 people (then scripts/blender/prep.py on each)
```

The prop script keeps each source photo in `scripts/.props-src/` (git ignored) so a bad one can be checked by eye. The game fits each model to its hand-built prop, turns the cup mouth down and gives the metal props their shine back.

## Performance

Measured in desktop Chrome on an Intel Iris Xe laptop (Windows, about 1260 x 550 drawn pixels). The game starts on high and steps down on its own if a show drops below about 50 fps; these are the numbers after it settles on low.

| Room | People | fps |
| --- | --- | --- |
| The Palace | 60 | 53 to 54 |
| Street corner | small | 46 |
| Bar, party | small | 44 |
| Cruise | mid | 48 |
| The Grand | 140 | 38 to 42 |
| Las Vegas | 194 | 29 to 35 |

How: two full screen post passes on 8 bit buffers, a pixel budget per quality level so a big window costs the same as a small one, shadows refreshed rarely on low, far rows drawn with a lighter copy of each person, and the crowd moved at half the frame rate. On Windows every crowd upload to the graphics card can stall it, so only the people actually drawn are sent, and the far rows every other time. Moving the crowd at half rate took The Grand from 23 to 40 fps.

## OpenGame

The OpenGame SDK starts before the game and never holds it up. Pause stops the show and its sound, mute silences it. Each finished show posts its takings to the `night_takings` board, and five achievements unlock in play (`public/opengame.json`).

## Publishing

Run `npm run build` and publish the `dist/` folder with the OpenGame CLI (`@opengamehq/cli`) under your own account.
