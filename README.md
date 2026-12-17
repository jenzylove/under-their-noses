<p align="center"><img src="docs/media/brand/mark.svg" width="96" alt="Under Their Noses"></p>

<h1 align="center">Under Their Noses</h1>

<p align="center"><b>A stage magic game where you can see every gaze in the room.</b><br>
Every face in the house glows with what it watches. Your show hand pulls their eyes. Your other hand does the trick in the dark between them.</p>

<p align="center">
<a href="https://opengame.io/g/ek6ngdimza"><img src="https://img.shields.io/badge/play-on%20OpenGame-e2be78?style=flat-square" alt="Play on OpenGame"></a>
<a href="https://opengame.io/g/ek6ngdimza"><img src="https://img.shields.io/badge/trailer-55%20s-8e1420?style=flat-square" alt="Trailer"></a>
<img src="https://img.shields.io/badge/built%20for-OpenGame%20Game%20Jam%20%231-140709?style=flat-square" alt="Built for OpenGame Game Jam #1">
<img src="https://img.shields.io/badge/made%20with-fal%20%2B%20ElevenLabs-f4ead6?style=flat-square" alt="Made with fal and ElevenLabs">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-555?style=flat-square" alt="MIT license"></a>
<a href="https://x.com/dollar782"><img src="https://img.shields.io/badge/X-%40dollar782-111?style=flat-square" alt="X @dollar782"></a>
</p>

![The Starfall Room in Las Vegas: 194 people, the torn paper restored, red glows where eyes land on the secret hand](docs/media/hero.jpg)

## Start here

| | |
| --- | --- |
| Play it | [opengame.io/g/ek6ngdimza](https://opengame.io/g/ek6ngdimza), in the browser, mouse or trackpad |
| Trailer | On the game page, 55 seconds, every voice from the game itself |
| How fal and ElevenLabs make it | [Made with fal and ElevenLabs](#made-with-fal-and-elevenlabs) |
| Run it yourself | [Run it](#run-it) |
| How it was built, day by day | [docs/BUILD_LOG.md](docs/BUILD_LOG.md) |

## The game

You are the magician. Tonight the house came to catch you. Every person in the room is watching something, and you can see it: gold when their eyes are on your hands, blue on your face, red on your secret hand.

Move and they follow your show hand. Talk and every eye jumps to your face. Flash, reveal, and in the moment nobody is looking, your other hand palms the coin, loads the cup, ditches the card. Finish the trick unseen and they gasp, and the tips come in. Three people catch the secret move and someone stands up and shouts it: the trick is dead.

| | |
| --- | --- |
| ![The magician, You are the magician](docs/media/magician.jpg) | ![Heckled: three people saw the secret hand](docs/media/caught.jpg) |
| ![They gasp: 28 of 30 amazed at the cups and balls](docs/media/gasp.jpg) | Seven rooms, from the Palace matinee and a street corner to a bar, a kids' party, a cruise lounge, the Grand theatre and the Starfall Room in Las Vegas, where a camera crew puts your hands on a big screen. Thirteen tricks, from the vanishing coin to the bullet catch. Watch any trick again from any seat in the house and save the clip. |

### The opening

The game opens in the real room. You see the full house, then the magician in his top hat, then the faces of people daring him ("I can catch him. Just watch me."). Each line is voiced and pinned over the head that said it. Press Play and the magician walks you through five cards, and you try each control on the spot while a live window shows the house reacting. Then the show starts.

### Controls

Mouse or trackpad, no right click needed.

- **Move:** the show hand. Eyes follow what moves.
- **Space:** patter. Every eye goes to your face for a moment. It wears thin if you lean on it.
- **Click or F:** flash or flourish. **R or right click:** present, open, reveal.
- **A:** take (palm) with the secret hand. **S:** load. **D:** ditch. One tap starts the move; tap it again to pull back.
- **Q / E:** the gimmicks you bought: flash paper, a snap banger, a dove, the follow spot, an assistant.

A label on your secret hand counts who would see a move right now and turns green when nobody would. Each person catches you once their suspicion fills; three catches and the trick is heckled. A trick lands when most of the house saw both the set up and the reveal. Three dead tricks in one night and the booker drops you.

### The career

The Palace matinee teaches you. After it, the green room: money from fees and tips, the booker's next room, and the trunk of gimmicks. Progress saves in the browser.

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

To bake again, copy `.env.example` to `.env` at the repo root (git ignored), fill in `FAL_KEY` and `ELEVENLABS_API_KEY`, then:

```
npm run bake:art -- --list     # every prompt; --only=faces|wallpaper|fabric, --force
npm run bake:props -- --list   # the prop prompts; --only=cup,lemon, --force
npm run bake:audio -- --list   # every line
npm run bake:sfx               # the house sounds
npm run bake:people            # the 14 people (then scripts/blender/prep.py on each)
```

The prop script keeps each source photo in `scripts/.props-src/` (git ignored) so a bad one can be checked by eye. The game fits each model to its hand-built prop, turns the cup mouth down and gives the metal props their shine back.

## Run it

```
npm install
npm run dev        # http://localhost:5173
npm run build      # static files in dist/, index.html at the root
npm run preview    # serve dist/
```

The build is plain static files, about 22 MB, needs no network and carries no keys.

Switches for testing:

- `?fps` shows the frame rate and quality level.
- `?q=high|medium|low` pins the quality. Without it the game steps down on its own if the frame rate drops below about 50.
- `?skip&venue=vegas` jumps straight into a room (palace, street, bar, party, cruise, theatre, vegas).
- `?skip&gimmicks=dove,assistant` puts two gimmicks in Q and E.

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

## License

MIT. See [LICENSE](LICENSE).
