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

The build is plain static files, about 12 MB, needs no network and carries no keys.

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
| 8 faces in 4 moods (calm, smile, gasp, frown) | fal: `fal-ai/flux/dev` for each calm face, `fal-ai/flux-pro/kontext` to edit the same face into each mood | Beside every whisper and heckle: the person who nearly caught you frowns, the heckler grins |
| Theatre and cruise wallpaper | fal: `fal-ai/flux/dev` | The walls of the Palace, the Grand and the Starfall Room, the cruise lounge |
| Cup, lemon, wand, knife and bullet | fal: `fal-ai/flux/dev` draws a studio photo, `fal-ai/trellis` turns it into a textured 3D model | On the table in every trick that uses them |
| 51 spoken lines | ElevenLabs `eleven_multilingual_v2`, four voices | The stage manager, the magician's patter, hecklers, drunks and the whispers from people who nearly saw it |

Baked files come to about 10 MB in all (props 6.4 MB, voices 2.3 MB, art 1.2 MB).

To bake again, put `FAL_KEY` and `ELEVENLABS_API_KEY` in a `.env` at the repo root (git ignored), then:

```
npm run bake:art -- --list     # every prompt; --only=faces|wallpaper|fabric, --force
npm run bake:props -- --list   # the prop prompts; --only=cup,lemon, --force
npm run bake:audio -- --list   # every line
```

The prop script keeps each source photo in `scripts/.props-src/` (git ignored) so a bad one can be checked by eye. The game fits each model to its hand-built prop, turns the cup mouth down and gives the metal props their shine back.

## Performance

Measured at 1920 x 1080 on an Intel Iris Xe laptop GPU in Chromium. The game starts on high and steps down on its own if a show drops below about 50 fps.

| Quality | Frame time across the seven rooms |
| --- | --- |
| Low | 10 to 19 ms (53 to 100 fps) |
| Medium | 18 to 29 ms (34 to 57 fps) |

How: two full screen post passes on 8 bit buffers, a pixel budget per quality level so a big window costs the same as a small one, shadows refreshed every other frame, and fewer facets per person in the big houses.

## OpenGame

The OpenGame SDK starts before the game and never holds it up. Pause stops the show and its sound, mute silences it. Each finished show posts its takings to the `night_takings` board, and five achievements unlock in play (`public/opengame.json`).

## Publishing

Run `npm run build` and publish the `dist/` folder with the OpenGame CLI (`@opengamehq/cli`) under your own account.
