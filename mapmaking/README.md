# How to make a map for Nosgoth

This guide shows how to make a new map for Nosgoth and play it with bots or friends. It is written from the making of
[Ruined Castle](https://github.com/serferdinand2/ruined_castle_nosgoth_map), and it comes with the tools that built it: *the kit*.

You start with one empty room, go on to a small house with everything a match needs, and end with a map of your own.
You don't need to know the Unreal editor. You do need to be comfortable typing commands and changing a text file.

> **What is tested, and what isn't.** The castle and both example maps were built with these tools and tried in the game, on a
> Mac that runs the editor and the game through Wine. The kit is written for Windows too, but nobody has run it on a real Windows PC yet. Where
> something is a guess, this guide says so.

**Contents**

1. [How it works](#1-how-it-works)
2. [What you need](#2-what-you-need)
3. [Set up the kit](#3-set-up-the-kit)
4. [Your first room](#4-your-first-room)
5. [Your first real map](#5-your-first-real-map)
6. [Design a map that plays well](#6-design-a-map-that-plays-well)
7. [Write the plan](#7-write-the-plan)
8. [Look at it before you build](#8-look-at-it-before-you-build)
9. [What the build does](#9-what-the-build-does)
10. [What Nosgoth needs from a map](#10-what-nosgoth-needs-from-a-map)
11. [Test it in the game](#11-test-it-in-the-game)
12. [Share it](#12-share-it)
13. [When something goes wrong](#13-when-something-goes-wrong)
14. [Work with an AI assistant](#14-work-with-an-ai-assistant)
15. [Numbers to keep at hand](#15-numbers-to-keep-at-hand)
16. [For people who write tools](#16-for-people-who-write-tools)


## 1. How it works

Nosgoth runs on Unreal Engine 3. Epic once gave away an editor for that engine, the Unreal Development Kit (UDK). One
release of it, July 2012, writes maps that Nosgoth can read.

The editor alone isn't enough. It knows nothing of the things Nosgoth added, such as walls that vampires climb. So the
kit does most of the work outside the editor, and uses the editor only for what nothing else can do.

```mermaid
flowchart LR
  A["Floor plan<br/>tools/plan_*.py"] --> B["Layout<br/>layout/*.json"]
  B --> C["Preview<br/>in the browser"]
  C -->|"change it until it is right"| A
  B --> D["Models, stone,<br/>map text"]
  D --> E["UDK editor<br/>walking map, light"]
  E --> F["Packed map"]
  F --> G["Finishing<br/>climbing, stations, rules"]
  G --> H["name_art_p.upk<br/>name_art_c.upk"]
```

A finished map is two files:

| File | What is in it |
|---|---|
| `<name>_art_p.upk` | The map: stone, light, start points, walking map |
| `<name>_art_c.upk` | Healing stations, hooks for ropes, fog, and flames. It holds only the *names* of the game's own things, never a copy |

You put both into the game's folder and open the map from the game's console. No file of the game changes.

**What you can make:** your own rooms, models, stone, light, walls to climb, healing stations, hooks, a small map in the
corner, and walls that a charging Tyrant breaks.

**What nobody has managed yet:**

- Adding a map to the game's Play or Private Match menus. The list of maps isn't in any file that can be read, so it is
  probably in the game's encrypted settings or in the community mod's own code. Players type one line instead.
- Materials with effects of their own. The game only draws effects that came with it. Your own *pictures* work fine.


## 2. What you need

| What | Notes |
|---|---|
| Nosgoth on Steam, with the community mod | The setup you already play with |
| A Windows PC | A Mac with Wine works too: see `udk/env.sh` |
| About 15 GB of free disk space and 16 GB of memory | Close the game while you build |
| UDK, release **2012-07-BETA2** | 1.9 GB. No other release will do |
| [Python](https://www.python.org) 3.12 or newer | Choose **Add Python to PATH** when you install it. Then run `pip install pillow` |
| [Node.js](https://nodejs.org) 22 or newer | Older ones lack a function that the kit uses |
| Google Chrome | The kit reads the finished scene out of the preview page |

### Get the right editor

Epic no longer offers UDK. A copy is at <https://archive.org/details/udkinstaller>. Take the file
`UDKInstall-2012-07-BETA2.exe` and check it before you run it. In a Command Prompt, type:

```bat
certutil -hashfile UDKInstall-2012-07-BETA2.exe SHA1
```

| | |
|---|---|
| Size | 1,941,086,000 bytes |
| SHA-1 | `e8c60059f7e976aa1c3e0d56613f5dd4cbfde78f` |
| MD5 | `661430d4df82c524b07a1f4f6c955f90` |

Both numbers match what Epic's own page showed in 2012. If yours differ, don't run the file.

**Why this release?** Every Unreal package carries a version number. Nosgoth takes 862 or lower. This UDK is the same
engine build as the game (10246) and writes 860. Later releases write higher numbers, and the game refuses those files.

### Rules to respect

- **UDK is free for non-commercial work.** Don't sell your map, and don't pass on UDK or its sample content.
- **Never unpack or decrypt the game's own packages.** You don't need to. Name the game's things, as the kit does.
- **Don't copy the original maps**, and don't put files of the game or the community mod into your download.
- **Use models and pictures you may pass on.** The kit uses scans from [Poly Haven](https://polyhaven.com), which are
  free for any use (CC0).


## 3. Set up the kit

1. Get the kit. On the [castle's GitHub page](https://github.com/serferdinand2/ruined_castle_nosgoth_map), select
   **Code** > **Download ZIP**, and unpack it. The kit is the folder `mapmaking`. Copy it to a place with **no spaces** in its
   path, and call it `C:\nosgoth-kit`, for example. The editor's commands break on spaces.
2. Install UDK. Its installer offers `C:\UDK\UDK-2012-07`.
3. Open a **Command Prompt** (`cmd`), not PowerShell. PowerShell saves text in a form that the tools can't read.
4. Go to the kit and tell it where the editor is:

   ```bat
   cd C:\nosgoth-kit
   mkdir udk\install
   mklink /J udk\install\udk C:\UDK\UDK-2012-07
   ```

5. Start the editor once by hand: `udk\install\udk\Binaries\Win32\UDK.exe editor`. Read and accept Epic's license, wait
   until the window is ready, and close it. The editor writes its settings file at that moment.
6. Prepare the editor:

   ```bat
   python udk\build_map.py setup
   ```

   It ends with `the editor is ready`. This teaches the editor the names of Nosgoth's own things, and the body sizes of
   Nosgoth's fighters. Both are explained in [chapter 10](#10-what-nosgoth-needs-from-a-map).
7. Give your map a name. Use lowercase letters, digits, and `_`:

   ```bat
   python tools\rename_map.py mill
   ```

   Your map is now called `mill_art_p`. The `_art_p` at the end belongs to every Nosgoth map, and the game doesn't find
   a map without it. The rest of this guide uses `mill`.

What is in the kit:

| Folder | What it holds |
|---|---|
| `tools` | The tools that turn a plan into a map. Each one explains itself at the top of the file |
| `layout` | Plans, as the tools read them: the test room, the example house, and the whole castle |
| `preview` | The walkable preview for the browser |
| `udk` | The build script, and what the editor has to know about Nosgoth |
| `assets` | Lists of models, stone, and colors |
| `dev\nav` | Checks of a finished walking map |
| `windows` | The installer that players get with your map |
| `mod` | Your finished map, once you build one for sharing |

If you'd rather not run the installer, `python -I tools\unpack_udk.py <installer> udk\install\udk` unpacks it without
running anything. The castle was made that way.


## 4. Your first room

Before you design anything, prove that your setup works. This room is 32 by 32 m, with a lamp and 8 start points.

### Build it

```bat
python udk\build_map.py layout\testroom.json out
```

The editor's window opens, works by itself, and closes again. Don't touch it. After about 3 minutes there is a file
`out\mill_art_p.upk` of about 40 KB, and the last lines say:

```
version:     860
is_map:      yes
```

### Put it into the game

1. Close Nosgoth.
2. In Steam, right-click Nosgoth, and then choose **Manage** > **Browse local files**.
3. Copy `out\mill_art_p.upk` into the folder `BCMPGame\CookedPCConsole`.

### Play it

1. Start Nosgoth the way you always do, and wait until the main menu is up and you're signed in.
2. Press the `~` key, left of the `1` key. A typing line appears at the bottom.
3. Type this line and press Enter. Pasting doesn't work in the game:

   ```
   open mill_art_p?mode=tdm?bots=5
   ```

4. Choose a class. You stand in a room with a blue and tan checkerboard on its walls, and bots fight around you. The
   checkerboard is what Unreal shows where a surface has no material yet.

![The first room in the game](docs/guide-images/first-room.jpg)

If that works, everything between the editor and the game works, and all that is left is making a better map. If it
doesn't, go to [chapter 13](#13-when-something-goes-wrong).

> **Always open the map from the main menu.** A map that is given to the game on its command line starts before you're
> signed in, and then nobody can spawn.

### The same by hand

It helps to know what happened. `build_map.py` turned the layout into a text file that describes the map, and then typed
these commands into the box at the bottom of the editor's window:

```
MAP IMPORT FILE=C:\nosgoth-kit\build\mill_art_p.t3d
MAP REBUILD ALLVISIBLE
BUILDPATHS
```

It saved the map, and packed it for the game in a Command Prompt:

```bat
udk\install\udk\Binaries\Win32\UDK.com CookPackages -platform=PCConsole mill_art_p
python tools\flatten_upk.py out\mill_art_p.upk
```

The last line matters. The editor packs maps compressed, and Nosgoth hangs on its loading screen when it reads a
compressed map. `flatten_upk.py` stores the same map plain.

You can also draw a room in the editor yourself with brushes, if you know how. Save it as `mill_art_p.udk`, and pack and
flatten it the same way. Everything in chapter 10 still applies.


## 5. Your first real map

The second example is small, but it has one of everything: a courtyard, a hall with a room on top, a terrace, stairs, a
healing station, a hook, a fallen wall to climb into, and a wall that a Tyrant breaks.

![The example house on its rock, seen from the north-east](docs/guide-images/first-map.jpg)

![The courtyard, where the humans start](docs/guide-images/first-map-courtyard.jpg)

These pictures are from the preview. The red rings mark where vampires start, and the blue ones where humans start. This is
the same house in the game:

![The front of the example house in the game](docs/guide-images/first-map-in-the-game.jpg)

### Get the models and pictures

You do this once. The files come from Poly Haven, about 220 MB, and each one is checked:

```bat
python tools\get_models.py
python tools\prep_models.py
```

### Build it

```bat
python tools\plan_first.py
python udk\build_map.py layout\first.json out
```

This took 22 minutes the first time here, and 12 of those were for packing pictures. If you only change the plan, the next build
is faster, because the pictures are kept.

### Play it

Copy **both** files, `mill_art_p.upk` and `mill_art_c.upk`, into `BCMPGame\CookedPCConsole`, and open the map as before.
The game reads a map only when it starts, so close and restart it whenever the files change.

Try these:

- As a vampire, climb the wall beside the door to the inner court, and go into the great hall through the fallen wall.
- As a Tyrant, stand in the kitchen between the tables and the walled-up door, and charge at it. Hold the right mouse
  button.
- As a human, stand in front of the healing station at the west wall of the inner court, and hold E. Be quick: vampires
  come through that yard.
- As a Scout, shoot a rope at the hook over the terrace. The game knows the hook, but nobody has tried a rope on one yet.

### Make it yours

Open `tools\plan_first.py`. It is about 60 lines, and each line is a room, a door, or a thing. Change something small,
such as the size of the courtyard, and then run both commands again.


## 6. Design a map that plays well

The first castle looked right and played wrong. In a ten-minute match with bots, all humans stood in one room, and the
vampires ran in circles on the floor below it. The round ended 5 to 5. These are the rules that came out of repairing it.

### No room that can be held forever

The bad room had a human start, a healing station, a roof, and four narrow staircases as its only ways in. Nobody inside
had a reason to leave, and nobody outside could get in.

- **Don't start anyone under a roof.** Bots stay where they start. Start humans in open yards.
- **Don't put a healing station into a room upstairs.** Put stations into yards, or into places that both teams want.
- **Give every room worth holding three kinds of ways in:** a hole in the ceiling, a gap of 5 m or more in a wall, and
  stairs 4 m wide.

### Make people move

Healing stations are the reason to move. Think of them as a ring through the map:

| Rule | Value in the kit |
|---|---|
| No station near a start | At least 30 m on foot |
| Something to walk to | 2 stations within 90 m of each human start |
| A short run from one to the next | At most 70 m |
| Contested | At least 4 above ground that both teams reach about equally fast |

A used station takes about 2 minutes to fill up again, so whoever healed has to move on.

### Height belongs to the vampires

Nosgoth's own maps are streets and roofs, with few closed rooms. Vampires come from above, and humans need open sky to
shoot at them. A closed building plays badly. If you want a building, make it a ruin: open roofs, fallen walls, holes.

- A steep roof looks good, but nobody can stand on it. A hole in one lets nobody in.
- A flat roof is a floor. Plan it as an area of its own, with a way up.

### Big enough, but not empty

Keep 100 m between the start points of the two teams. On a smaller map, vampires reach the humans before they have
chosen where to go. Give each team 3 start spots in different places, with 4 points each.

### Think of the Tyrant

The Tyrant is the biggest fighter: 2.4 m tall and 1.3 m wide. In the castle's first release, no Tyrant could leave the
catacombs, because the ceiling over the stairs was too low. The only way out was the console.

- Leave 3.5 m of space over stairs that climb through rock or inside walls. 3 m stopped every Tyrant.
- Leave 1.5 m or more beside anything that stands next to a door.
- Give him 5 m of clear floor in front of a wall that he should break. In the example's kitchen, the tables stop him if he
  starts behind them.
- Run `node tools\tyrant.js` on every plan. It walks his body through the whole map and names each trap.

### Measure it

Let bots play and look at where they are. These are 7 minutes each on two versions of the castle. In between, the stairs
were made high enough for Tyrants, four more walls could be broken, and the healing stations began to work:

| | Before | After |
|---|---|---|
| Vampires within 30 m of their own start | 73% of the time | 8% |
| Places vampires reached | 21 | 35 |
| Vampires with an enemy within 30 m | 5% of the time | 54% |

One match each is not much, and bots aren't people. It does show whether a map works at all.


## 7. Write the plan

A plan is a short Python file. Copy `tools\plan_first.py` to `tools\plan_mill.py`, and change its last lines to
`save("mill", ...)`. Running it writes `layout\mill.json`. Don't edit that JSON file by hand: the next run replaces it.

All measures are in meters: **x** is east, **y** is north, **z** is up. Every wall is 1 m thick, and the kit makes walls
by itself between two areas. So leave exactly 1 m between two rooms that should share a wall.

### Areas

```python
area("kitchen", "Kitchen", "safe", 0, 5, (13, -15, 27, 1))
#     id         name       kind  floor height (west, south, east, north)
```

| Kind | What it is |
|---|---|
| `safe` | A room with walls and a ceiling |
| `open` | A yard or terrace under the sky. Its height is the height of the wall around it |
| `outside` | Open ground outside the walls. Floor 0, height 0 |
| `crypt` | A room under the ground |
| `hall`, `alley` | A way with bends, roofed or open. Write it with `way(...)` and a list of points |

Floors sit at fixed levels: −8, 0, 6, 12, 18, 24, and 30 m. One area must have the id `courtyard`, because the checks
start walking there.

Useful extras:

- `under="open"` for every area above the ground floor
- `roof_rise=8` for a steep roof 8 m high
- `within="great_hall"` for a gallery inside a hall
- An outline of several corners in place of the four numbers. All corners must be square

**The id decides the look.** The kit gives stone and furniture to rooms it knows. Call a room `chapel`, `library`,
`kitchen`, or `great_hall`, and it gets pews, shelves, barrels, or a long table. The lists are `ROOMS` in
`tools\furnish.py` for furniture, and `PAINTED`, `BOARDS`, and `EARTH` in `tools\game_mesh.js` for stone and floors. A room with
another id gets plain stone and no furniture until you add it there.

### Everything else

| Word | Example | What it does |
|---|---|---|
| `door` | `door("kitchen", "inner_court", 16, width=3)` | A door between two areas. The number is its place along the wall |
| | `..., type="path"` | An opening without a door frame, such as from a yard into a lane |
| | `..., broken=True` | A fallen stretch of wall. Use it for gaps of 5 m and more |
| | `..., breakable=True` | A walled-up door that a charging Tyrant breaks |
| `stairs` | `stairs("hall", "great_hall", [[-9.5, -13, 0], [-9.5, -2, 6]], width=4)` | From the foot to the top. At most 35 degrees |
| `window` | `window("great_hall", -6, -15, sill=1.2)` | A real opening. People get through |
| `breach` | `breach("great_hall", 4, 1, 5, 4.5)` | Fallen wall down to the floor: width, height |
| `hole` | `hole("fallen_floor", "Fallen floor", "library", (28, 6, 32, 11))` | A hole in the ceiling, into the room above |
| `solid` | `solid("ruin", "Broken wall", (-8, 10, -3, 11), 0, 1.6)` | A block to hide behind: rectangle, floor, height |
| `pillars` | `pillars("great_hall", (-5, 5), (-8, 0))` | Pillars at every pair of x and y |
| `station` | `station("inner_court", -20, 12, 0)` | Healing and ammo, with a small roof. x, y on the wall, and where it faces |
| `grapple` | `grapple("east_terrace", (20, -15.6), (20, -13.4))` | A hook, and where it sets you down |
| `start` | `start("human", "courtyard", 90, [(-6, -38), (-2, -38)])` | Start points: team, name of the spot, direction, places |

Directions are in degrees: 0 faces east, 90 north, 180 west, 270 south.

`save(...)` also takes the things that belong to the whole map:

| | |
|---|---|
| `plateau` | The rock that everything stands on: its outline, counter-clockwise, and how deep the cliff falls. An unseen wall stands along its rim, so nobody leaves the map |
| `radar` | Which square of ground the small map shows |
| `sky`, `sun`, `fog` | The light of the hour. The values in the example are a red dusk |

### Let the checker read it

```bat
python tools\layout.py layout\mill.json
```

It prints `ok`, or one problem per line, such as these:

```
stairs_inner_court_east_terrace: runs into kitchen at z 5.25 to 9 near (22.5, 1); it must stay 1 m away or leave headroom
library: only 6 m across; a room is at least 8 m, or it is a death trap
stations: only 1; at least 8, so nobody can hold one spot all match
```

The first kind is a mistake in the plan. Fix it. The other two are the design rules of chapter 6. The example house
breaks nine of those, because it is so small. If you want other rules, they are the numbers at the top of `tools\layout.py`.

Then send the Tyrant through it:

```bat
python tools\layout.py --loaded layout\mill.json > build\loaded.json
node tools\tyrant.js build\loaded.json
```

It should say `a Tyrant gets everywhere and back`.


## 8. Look at it before you build

```bat
python tools\make_preview.py --layout layout\mill.json --force
```

Open `preview\castle.html` in Chrome. You walk through your map in the browser, with the same stone, carvings, and
furniture that the game gets. The kit reads the scene for the game out of this very page. What is wrong here is wrong in
the game.

| Key | What it does |
|---|---|
| W, A, S, D, and the mouse | Walk and look around |
| Space, Shift | Jump, run |
| V | Be a vampire: climb walls. Press it again to be human |
| E | Use the grappling hook at a hook point |
| F | Fly |
| M | Show the map. 1 to 7 pick a floor |
| C | Plain colors, to see the shapes better |
| R | Back to the courtyard |

The page loads one drawing library from the internet, so you need to be online.

**Stay in chapters 7 and 8 as long as you can.** A change here costs seconds. The same change after a build costs half
an hour. Show other people pictures of the preview before you build.

One thing differs: light. The game's lamps are far stronger. Halls that looked right in the preview were 3 to 10 times
lighter in the game. Judge light only in the game.


## 9. What the build does

`build_map.py` runs the tools and opens the editor four times. Each step is kept in `build\geo`, and runs again only when
something before it changed.

| Step | What happens | Time for the castle | Tools |
|---|---|---|---|
| Models | The plan becomes solid stone, cut into models. The preview's carvings and furniture become models too | 2 min | `game_mesh.js`, `game_scene.js`, `game_blocks.js` |
| `pictures` | Pictures and materials go into the editor | 12 min | `game_stones.py`, `game_sky.js`, `game_plan.js` |
| `raw` | Models go in and are put in place | 5 min | `make_t3d.py --place` |
| | People can stand on the models | seconds | `solid.py` |
| `paths` | Start points, unseen walls, and then the walking map for bots | 10 min | `make_t3d.py --modelled`, `walks.py` |
| `light` | Lamps go in, and the light is baked | 4 min | `make_t3d.py --light`, `lamps.py` |
| Pack | The map is packed for the game and stored plain | 3 min | `flatten_upk.py` |
| Finish | Which maps load with it, how deep people fall, climbing, breaking walls | seconds | `world.py`, `slim.py`, `climb.py`, `kismet.py` |
| Second file | Stations, hooks, fog, flames, small map | seconds | `borrow.py` |

The castle, with 77 rooms, yards, and tunnels, takes about 40 minutes from nothing. With new light only, it takes about 7.

For the build that you share, add `--light 3`. It bakes the light at its final quality. For the castle that took 6 minutes
more, and it costs no speed in the game.

**While it runs:** don't start the game, don't click in the editor's window, and don't change a tool that it uses.

**After it ran,** ask how well bots and vampires can move:

```bat
python dev\nav\floors.py
python dev\nav\seeds.py build\slim.upk layout\mill.json
python dev\nav\panels.py
python dev\nav\links.py
```

| Tool | What you want to see |
|---|---|
| `floors.py` | No floor bare, and none far below 70% covered |
| `seeds.py` | Nearly every hint grew into a walking map |
| `panels.py` | Most climbing walls start from walking map |
| `links.py` | Every staircase at least 48 wide |


## 10. What Nosgoth needs from a map

This is the heart of the guide. The kit does all of it for you. Read it when something doesn't work, or when you make a
map another way. Each of these cost hours to find out.

### The short list

| A map needs | Without it |
|---|---|
| Package version 862 or lower | The game refuses the file |
| A name that ends in `_art_p`, lowercase | The game doesn't find it |
| To be stored plain, not compressed | The game hangs on its loading screen |
| Start points, and a run of `BUILDPATHS` | Bots never spawn, and the log says `PATHS NOT DEFINED` |
| Surfaces that accept light | Everything is black |
| Baked light, or movable lamps | Everything is black |
| Models with collision switched on | People fall through floors |
| Unseen blocks in front of walls | Fighters get stuck in the air |
| A walking map on every floor | Bots run into walls, and vampires can't climb from there |
| Climb panels | Vampires can't climb at all |
| A depth where people die | Whoever falls, falls forever |
| One of the game's maps loaded beside it | No stations, no hooks |

### Size

**64 Unreal units are 1 m.** Humans are 112 to 124 units tall, and vampires 118 to 152.

In the editor, y runs the other way: north is −y. A turn of 65,536 is a full circle.

### Teams and start points

In team deathmatch, Nosgoth **ignores which team a start point belongs to**. It lets both teams use every start point, as long
as no enemy is within 4,000 units (62 m). On a map where the vampires should attack from outside, that is wrong.

The kit works around it with a trick. All real start points are in black shafts far below the map. Each shaft sorts
people with the game's own team walls (`BlockingVolume_Team_K`):

```
|start|            humans slide down a slope that vampires fall through, and
|     |______      through a gate that stops vampires, into the right half
|  \  :      |
|   \ :      |     each half ends in teleporters
| V  \|  H   |     to that team's real start spots
|_____|______|
```

It takes a moment when you spawn. `tools\sorter.py` builds it from the `start(...)` lines of your plan.

`BlockingVolume_Team_K` stops humans if you say nothing. With `TeamToBlock=1` it stops vampires.

### Stone and pictures

Unreal draws a surface with a small program, a *shader*. Nosgoth can't make new ones: it only has those it came with. A
material that you design in the editor looks fine there, but the game has no shader for it.

The way around it is a **material instance**. It takes one of the game's own materials as its parent and swaps the
pictures. This parent is always in memory:

```
EngineDebugMaterials.VertexPaint_2Tex_Color
```

| Slot | What goes in |
|---|---|
| `Diffuse`, `Diffuse2` | The color picture. Use the same one twice |
| `Normal`, `Normal2` | The bumps |
| `Spec` | Where it shines |
| `Emissive` | A picture that glows without light, for a sky or a flame |
| `SpecularMultValue`, `SpecPower`, `EmissiveMultiply` | Numbers for how much |

It has no color setting, so paint the tint into the picture itself. `tools\game_stones.py` does that from
`assets\stones.json`, where each stone is one line: which picture, which tint.

Two settings keep the pictures inside your map: `UseTextureFileCache=FALSE` and `AllowStreamingLightmaps=False` in
`UDKEngine.ini`. Otherwise the editor writes them to files with the names of the game's own files. `build_map.py` sets
both.

### Walls that don't hold people

This was the strangest fault. Fighters who ran along a wall and jumped sometimes hung in the air, and no key got them
down.

The game freezes a body that is closer to a surface than a thousandth of its own radius: 0.03 units, half a millimeter.
Running along a *model* leaves a body about that close. Running along a `BlockingVolume` leaves 0.12 units or more.

So nobody may touch a model from the side. Put a `BlockingVolume` in front of every upright face, 1 unit out. People still stand on
the models. `tools\game_blocks.js` makes these blocks: 2,300 of them for the castle.

### The walking map

Bots walk only where the editor's `BUILDPATHS` laid a *walking map*. Vampires start a climb only from there, so it
matters without bots too.

- **Cut the map into blocks of about 24 m**, with one `Pylon` each. The editor's time grows much faster than the size of
  a block.
- **Give every floor hints** (`PylonSeed`), **20 units above the floor.** At 55 units or more, half of them find no
  floor, and whole rooms stay empty. Count the line `Couldn't find ground position for seed` in
  `build\geo\paths\editor.txt`.
- **Switch on Recast** (`bUseRecast=True` on each `Pylon`). It makes large pieces. The game's route finder gives up
  after 1,024 pieces, and with the editor's usual method, bots never found the stairs.
- **Tell the editor how wide the fighters are.** Each link in the walking map stores the widest body that fits, from a list of
  sizes. The usual list is 22, 72, 100, and 140 units. Fighters are 28 to 42 wide, so a staircase 2.5 m wide was stored
  as 22, and no bot ever used it. `udk\classes\castle_editor\CastleScout.uc` adds 48. After that, the vampires' time
  near their own start fell from 58% to 7%.
- **Tops narrower than about 1.3 m get no walking map.** Nothing can be climbed from them.
- **Never use a `NavMeshObstacle`.** Nosgoth closes the moment such a map starts. A `PathBlockingVolume` works: only the
  editor's path builder sees it.

### Walls that vampires climb

A vampire doesn't climb a wall. It climbs a *climb panel*: an unseen upright sheet that says "from this floor up to this
top". Nosgoth keeps the panels in a third layer of its own kind of `Pylon`, called `Pylon_K`. UDK doesn't know that layer, so no
button in the editor makes it. `tools\game_climb.js` finds the walls, and `tools\climb.py` writes the panels into the packed
map.

What a panel needs to work:

- It faces **into** the wall, away from the climber. Panels that face the climber show up on screen and never work.
- It stands about 10 units in front of the stone.
- It reaches the top of the wall. Under an open sky it ends 1 m above the top, so the climb clears the battlements.
- The climber stands on a walking map.
- There is room to arrive: a ledge 1 m wide at the least, and 2.4 m of height for a Tyrant.
- It is 0.9 m wide or more.
- The file says that it was made for Nosgoth: *licensee version* 7 in its header. UDK writes 0, and then the game doesn't
  read the panels. `climb.py` changes it.

In the console, `show paths` draws the panels in black.

To make a wall that can't be climbed, use the game's `NoClimbStaticMeshActor_K`.

### Healing stations, hooks, and flames

These belong to the game, and its packages can't be opened. But a map can *name* things that are in memory. So the kit
does two things:

1. The map loads one of the game's own maps along with itself: `bt_docks_game`. That brings the station and the hook into
   memory. Your map stands 24,000 units up, so nobody sees the docks below.
2. A second package, `mill_art_c.upk`, loads last. It only says "put the game's station here".

| Thing | Class | Made from |
|---|---|---|
| Healing and ammo station | `AmmoHealthPickup_K` | `LevelArchetypes.SupplyRack` |
| Hook for a rope | `GrapplePoint_K` | `BCMPGame.Default__GrapplePoint_K` |
| Small map | `RadarActor_K` | `BCMPGame.Default__RadarActor_K`, with your picture |
| Flame | `Emitter` | `Ability_AlchemistFireWall.FX.VampireFire_PS`, always in memory |

**A station needs air behind it.** With its middle 15 units from the wall, the game never shows "Hold E". From 25 units
on, it works. The kit uses 34. Its goods face −x, and its torches and banner are the back.

**Flames are expensive.** With 521 moving flames, the castle ran at 22 to 28 frames a second. With none, it ran at 36 to
47. So only the 54 big fires move, and torches and candles are still.

### Walls that a Tyrant breaks

Attacks in Nosgoth hurt only fighters. A wall never notices a hit. So the wall listens for *speed*: a zone around it
measures how fast somebody moves through it. Walking is about 440 units a second, and a held charge is about 1,035. Above
700 the stone disappears, rubble appears, and the way is free until the map restarts.

Unreal calls such rules *Kismet*. The editor loses them when a map comes in as text, so `tools\kismet.py` writes them into the
packed map. It knows these rules: when the map loads, or when somebody enters a zone (faster than a limit, if you like), then
show, hide, let through, block, or switch off a thing.

Bots never use the hole, because the walking map can't change during a match. Players do.

Other fast moves might break the wall too, such as a long leap. Nobody has seen that happen yet.

### Light

- In the map text, a surface needs `Flags=3584` to accept light. With 0 it stays black, whatever lamps you add.
- Lamps add up, and light that bounces off the walls about doubles them. Above full brightness, stone loses its picture
  and turns flat orange. `tools\lamps.py` sets the lamps of each room so that its lightest spot stays at a value called `PEAK`: 0.4.
- Fire needs some green and blue in it. Pure orange light turns gray stone pink. The kit uses 255, 170, 106.
- A wall painted in one flat color looks like plastic. Make it worn: stains, streaks, bare brick.


## 11. Test it in the game

Open the console with `~`. These lines work in a match against bots:

| Line | What it does |
|---|---|
| `open mill_art_p?mode=tdm?bots=5` | Opens the map with bots |
| `switchteam` | Kills you and puts you on the other team. It also frees you when you're stuck |
| `stat fps` | Frames a second |
| `stat unit` | What takes the time: the game's own work, or drawing |
| `show paths` | Walking map and climb panels |
| `viewmode unlit` | Everything without light, to find dark corners. `viewmode lit` turns it back |
| `viewmode lightingonly` | Only the light |
| `BugItGo <x> <y> <z>` | Moves you there. **Climbing doesn't work afterwards**, so don't use it to test that |
| `getall Pawn Location` | Writes into the log where every fighter is |
| `set <pawn> Location (X=..,Y=..,Z=..)` | Moves a fighter, and climbing still works. Take the pawn's name from the line above |
| `set <pawn> Health 300` | Hurts you, to test a healing station |

The answers of `getall` are in `Documents\My Games\Nosgoth\BCMPGame\Logs\Launch.log`.

> **Your log holds personal details:** your Steam ID and name, a login ticket, and addresses. Never post it as it is.
> `python tools\check_log.py <the log>` prints a safe summary.

### The checks, in this order

1. The map loads, and bots spawn.
2. Both teams start where you planned, and can leave their start.
3. The small map shows.
4. Bots go through doors and up stairs. They don't run into walls.
5. A vampire climbs an outer wall, a windowsill, a tall wall, and up from a terrace.
6. **Every** healing station heals. Try the hooks with a Scout's rope.
7. A Tyrant gets into every room and out again.
8. Nobody hangs in the air. Run and jump along walls and over low ones.
9. Frames a second at 4 fixed places, after you've spawned. The castle has 34 to 52 on a Mac.
10. A whole match with bots. **Do the two teams meet?** If one side stands in one room all the time and the other never
    gets there, change the plan, not the bots.
11. A match with people. Bots are a poor test of fun.

### How to test well

- **Try a thing three times.** One success proves little. A gap in the castle's gatehouse was climbed on the first try, and then
  failed 4 times.
- **Test with the biggest fighter,** the Tyrant.
- **Keep one that you didn't change.** When you repair something, leave a second, unchanged one in the same match. The first
  healing station that worked had been moved away from two things at once, and the wrong one got the blame.
- **When the game's own thing works in its map and not in yours, compare them.** `getall <class> <property>` prints both,
  because the docks are loaded under your map. If everything is the same, the cause is what stands around it.
- **Rounds last 10 minutes** or 30 kills. Then the sides swap, and the class picker covers the screen.


## 12. Share it

1. Build once more with `--light 3`, into the folder `mod`:

   ```bat
   python udk\build_map.py layout\mill.json mod --light 3
   ```

2. Play that very build once.
3. Read through `windows\castle.bat` and `windows\README.txt`, and change the words about the castle to words about your map.
4. Make the download:

   ```bat
   python tools\make_zip.py
   ```

   It writes `build\zip\nosgoth-mill-<version>.zip` with both map files, an installer, and a text for players. It stops if it
   finds your user name, an email address, or a Steam ID in any file.

`castle.bat` copies the two files into the game, and it takes them out again. It never touches a file that it didn't put
there itself.

**Everyone in a match needs the same files.** The version is 8 characters worked out from all map files, and the installer
shows it. Tell people to compare it when they can't join.

### Play it with friends

> **Not tested yet.** Hosting was only tried alone, on one of the game's own maps: the game opened its port, and the host could
> play. Its log also spoke of kicking a player who isn't part of the lobby. That didn't stop the host, but it might stop a
> friend.

1. Everyone installs the same version of the map.
2. The host opens the map from the main menu, with `?listen` at the end:

   ```
   open mill_art_p?mode=tdm?bots=5?listen
   ```

3. Everyone else types the host's address in their own main menu. This one is only an example:

   ```
   open 203.0.113.5:7777
   ```

- **On the same network,** use the local address of the host's computer. On Windows, `ipconfig` shows it as **IPv4 Address**.
- **Over the internet,** use the host's public address. The host's router has to pass port 7777 (UDP) on to that computer.
  Look for "port forwarding" in its settings.
- Try it on the same network first. Then the router can't be the problem.

**On your download page, say:**

- That it is made by a fan, free, and not connected to Square Enix or the community mod team
- What doesn't work yet
- Where the models and pictures come from
- That players should turn the map off before they update the game or the mod


## 13. When something goes wrong

### In the editor

| What you see | Cause | What to do |
|---|---|---|
| It crashes half a minute after an import | A map command came while it was still packing a picture | Wait for it to be quiet. `drive.exe` waits a full second before each map command |
| `NULL StaticMesh` in the log | A model was imported in one step and used in a later one. The editor saves only what is used | Import it in the step that places it |
| The first model is missing | The first import after a start gets lost | Import the first one twice |
| It crashes when you import a map | It already has a map of that name open | Use a fresh editor for each step |
| The saved map is empty | The command `OBJ SAVEPACKAGE` can't save a map | Save it from the menu, or take the autosave |
| `the editor did not take a command` | A message stands in front of the window | Look at the window, and at `editor.txt` in the step's folder |

### In the game

| What you see | Cause | What to do |
|---|---|---|
| The loading screen never ends | The map is compressed | Run `flatten_upk.py` on it |
| The console does nothing | The name is wrong, or the file is in the wrong folder | Check for `_art_p`, and for lowercase |
| The game closes as the map comes up | Something in the map that the game can't take, such as a `NavMeshObstacle` | Take out one kind of thing at a time in a small test room. That's 3 minutes for each try |
| You never spawn | The map was opened before you signed in, or it has no start points | Open it from the main menu |
| Everything is black | Surfaces don't accept light, or no light was baked | See "Light" in chapter 10 |
| Your stone looks wrong or doesn't show at all | A material of your own, for which the game has no shader | Use a material instance |
| You fall through the floor | Models aren't solid | Run `solid.py` before the step `paths` |
| Somebody hangs in the air at a wall | The wall has no unseen block in front of it | See "Walls that don't hold people" |
| Vampires can't climb anywhere | No panels, panels that face the wrong way, or licensee version 0 | See "Walls that vampires climb" |
| Vampires can't climb from one place | No walking map there | Run `floors.py` |
| Bots stay on one floor | The stairs are stored too narrow | Run `links.py`. Use the kit's `CastleScout`, or stairs 4 m wide |
| A station doesn't offer "Hold E" | It stands too close to the wall | Leave 25 units or more behind its middle |
| Vampires start among the humans | The game ignores teams on start points | See "Teams and start points" |
| Rooms are far too bright | The lamps add up | Lower `PEAK` in `tools\lamps.py` |
| Friends can't join | Different files, or a closed port | Compare versions, then look at port 7777 |


## 14. Work with an AI assistant

The castle was made with [Claude Code](https://claude.com/claude-code). It wrote the plan and the tools, ran the builds, and later
tested the map in the game. A person said what the castle should be, played it, and said what was wrong. It took five days from the
first idea to version 0.2. Much of that went into the faults in chapter 10, which you now don't have to find again.

### Start it off

Open Claude Code in the kit's folder and give it something like this:

```
Read README.md in this folder first. It explains how to make a Nosgoth map with this kit.

I want a map called "mill": a burning windmill on a hill, a village street below it, and a flooded cellar.
Humans defend the mill, and vampires come from the river. Night, rain, orange light from the fire.

Write tools/plan_mill.py. Use the design rules in chapter 6. Run the checker and tools/tyrant.js, and show me
pictures of the preview. Don't build it until I say that I like the plan.
```

### What helped

- **Show pictures of what you mean.** One photo of a ruined church changed the castle more than ten sentences.
- **Send screenshots of what is wrong,** with one line about what you did. "I pressed W and this happened" was enough to find
  the fault with hanging in the air.
- **Say how it should play, not only how it looks.** "Vampires are invading, humans defend it, and the catacombs are easy to
  defend" gave the whole plan its shape.
- **Settle the plan in the preview.** Ask for the build only when you like what you see.
- **Play it yourself, early.** All the checks were green while the humans never left their room.
- **Ask for proof.** "Show me that it failed before and works now" catches fixes that only look right.

### What to keep in your own hands

- Signing in to Steam, passwords, and licenses. Never give those to an assistant.
- Saying yes to each download, and to everything that gets published.
- The game's console while you're playing.


## 15. Numbers to keep at hand

### Fighters

| | Units | Meters |
|---|---|---|
| Human, height | 112 to 124 | 1.8 to 1.9 |
| Human, radius | 30 to 36 | 0.5 to 0.6 |
| Vampire, height | 118 to 152 | 1.8 to 2.4 |
| Vampire, radius | 28 to 42 | 0.4 to 0.7 |
| Tyrant | 152 tall, radius 42 | 2.4 tall, 1.3 wide |
| Human, running speed | 300 a second | 4.7 |
| Vampire, running speed | 420 to 460 a second | 6.6 to 7.2 |
| Tyrant, held charge | up to 1,035 a second | 16 |
| Jump | 50 | 0.8 |
| Step they walk up | 35 | 0.5 |
| Steepest slope | 45 degrees | |

### What to build with

| | Least | Better |
|---|---|---|
| Wall | 1 m thick | 1 m |
| Room | 8 m across | 12 m or more |
| Door | 2 m wide, 3 m high | 3 to 4 m wide |
| Stairs | 2.5 m wide, 35 degrees | 4 m wide, 30 degrees |
| Headroom over stairs | 3 m | 3.5 m inside rock or walls |
| Gap that a vampire climbs into | 3.8 m high | 4.5 m |
| Walkway on a wall | 2 m wide | 3 m |
| Between enemy starts | 100 m | 100 m or more |

### Size and speed

| The castle | |
|---|---|
| Ground | 214 by 206 m |
| Rooms, yards, and tunnels | 77 |
| Models | 720, in 7,400 places |
| Triangles | 5.9 million |
| Pictures | 117, most of them 1,024 pixels wide |
| Map files | 111 MB, and 50 MB as a zip |
| Frames a second with bots, on a Mac | 34 to 52 |

The slow part there is the game's own work with 9 bots, not the drawing. Moving flames cost more than triangles.


## 16. For people who write tools

The kit's tools explain themselves at the top of each file. These are the facts that took longest to find.

### Commands for the editor

Type them into the box at the bottom of the editor's window. `udk\drive\drive.cs` does that from the command line.

```
MAP IMPORT FILE=<file.t3d>                                      a new map from a text file
MAP IMPORTADD FILE=<file.t3d>                                   adds to the open map
MAP LOAD FILE=<file.udk>
MAP REBUILD ALLVISIBLE                                          needed after an import
NEW STATICMESH FILE=<file.ase> PACKAGE=<map> NAME=<name>        a model
NEW TEXTUREFACTORY FILE=<file.tga> PACKAGE=<map> NAME=<name>    a picture
BUILDPATHS                                                      the walking map
BUILDLIGHTING                                                   the light
```

- `PACKAGE=<map>` puts a thing inside the map itself, so that nothing else has to be shipped.
- An import never says when it is done. Watch the log until it is quiet. `BUILDPATHS` ends with `Build time`, and
  `BUILDLIGHTING` ends with `Shadowmap texture memory`.
- The autosave is the only way to save a map without the mouse. Set `AutoSaveTimeMinutes=1`.
- An import as text drops Kismet, and the editor doesn't save fog that came in that way.

### The packed map

`tools\upk.py` reads a package, and `tools\mapfile.py` changes one: new names, new references, and new objects.

- **Header:** version (860) and licensee version (0), two bytes each, behind the tag. Offset 6 holds the licensee version.
- **References:** above 0 is an object of this file, below 0 is one from another package, and 0 is nothing. A reference by name to
  something in memory is all it takes to use a thing of the game.
- **An actor's body:** 26 bytes of script state, then its properties, then the name `None`. The state is its class twice as
  a reference, −1, 6 empty bytes, −1, and its number.
- **Actors must also be in the level's list,** or the game doesn't see them.
- **Big data knows its own address.** Triangles and pictures carry the offset where they are in the file. When something
  before them grows, those numbers have to change. `mapfile.places` finds them.
- **Loading other maps:** `LevelStreamingAlwaysLoaded` objects in `WorldInfo.StreamingLevels`. They load in that order,
  and your map's own start points count.
- **Climb panels:** a third navigation mesh behind the two that a `Pylon` has. Each panel is a piece with 4 corners, a center, a
  direction, and a box around it that reaches 200 units ahead and 15 behind. A panel goes into every `Pylon` whose area it
  touches. `tools\climb.py` has the exact order of the bytes.
- **Solid models:** the switches `UseSimpleLineCollision`, `UseSimpleBoxCollision`, and `UseSimpleRigidBodyCollision` must be off,
  so that the game uses the model's own triangles.
- **Smaller models:** each triangle carries 12 numbers that only tessellation reads. They are a third of a model, and
  `tools\slim.py` takes them out.

### Change the look

| To change | Look in |
|---|---|
| Stone and tints | `assets\stones.json`, `assets\materials.json` |
| Which stone a room gets | `PAINTED`, `BOARDS`, `EARTH` in `tools\game_mesh.js` |
| Furniture of a room | `ROOMS` in `tools\furnish.py` |
| Models to download | `assets\polyhaven.json`, and `assets\models.json` for how they're prepared |
| Gothic carvings, towers, and gargoyles | `preview\src\gothic.js` |
| Fallen walls and heaps of stone | `preview\src\breach.js`, `preview\src\heap.js` |
| Sky | `preview\src\look.js` and `tools\game_sky.js`. Keep the two in step |
| Lamps | `tools\lamps.py` |

If your map isn't a castle at all, these files are where most of your work goes. The rest of the kit doesn't care what the
walls look like.


## License and credits

This guide and the tools in the kit are under the [MIT license](LICENSE). Use them, change them, and share what you make.
The map you make is yours. Epic's license for UDK still applies to it: don't sell it.

Made for the Nosgoth community from the work on Ruined Castle. Models and pictures come from Poly Haven (CC0).

This is an independent fan project. It isn't made by or connected to Square Enix, Epic Games, or the Nosgoth community mod
team.
