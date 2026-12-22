# Ruined Castle: a fan-made map for Nosgoth

> **Alpha version.** This is an early test version. It loads and plays against bots, but some things don't work yet.
> Read [Known issues and limits](#known-issues-and-limits) before you play.

![The castle on its cliff at dusk](images/castle-on-the-cliff.jpg)

A ruined gothic castle on an impassable cliff, at dusk. Vampires invade from outside the walls and from the catacombs
underneath. Humans defend the castle. Team Deathmatch.

- A courtyard, a chapel, a great hall, a throne room, a library and a tower you can climb into
- Catacombs under the castle, where the vampires also start
- Three start points for each team
- Fallen walls and broken floors, and seven walls that a charging Tyrant breaks open
- Ten stations that refill health and ammo

**In this repository**

| | |
|---|---|
| [Releases](https://github.com/serferdinand2/ruined_castle_nosgoth_map/releases) | The map, ready to install |
| This page | How to install and play it, and what doesn't work yet |
| [How to make a map for Nosgoth](mapmaking/README.md) | A step-by-step guide, with the tools that built the castle |


## What you need

- Windows
- Nosgoth on Steam, with the Nosgoth community mod you already play with


## Install

1. Download `nosgoth-castle-4a460db4.zip` from the [latest release](https://github.com/serferdinand2/ruined_castle_nosgoth_map/releases).
2. Unpack the whole zip into a folder of its own. Don't start anything from inside the zip.
3. Close Nosgoth if it's open.
4. Double-click `castle.bat`. If Windows warns you about it, choose **More info**, then **Run anyway**.
5. Type `1` and press Enter. It says **The castle is on.**

This copies two files into the game. Nothing else in the game changes.

### If castle.bat doesn't work

Copy `castle_art_p.upk` and `castle_art_c.upk` from the zip into the game's `BCMPGame\CookedPCConsole` folder.
To find the game's folder: in Steam, right-click Nosgoth, then choose **Manage** > **Browse local files**.
It is usually `C:\Program Files (x86)\Steam\steamapps\common\Nosgoth`.


## Play against bots

1. Start Nosgoth the way you always do, and wait for the main menu.
2. Press the `~` key, left of the `1` key. A typing line appears at the bottom of the screen.
3. Type this line and press Enter:

   ```
   open castle_art_p?mode=tdm?bots=5
   ```

   Pasting doesn't work in the game, so type it. `castle.bat` shows the same line with option `3`.
4. Choose your class. A round lasts 10 minutes, then the sides swap.

Don't use the game's own **Play** or **Private Match** buttons for the castle. They only know the game's own maps.


## Play with friends

> **Not tested yet.** Nobody has joined a match on this map so far. If you try it, please
> [say how it went](https://github.com/serferdinand2/ruined_castle_nosgoth_map/issues).

1. Everyone installs the same version of the castle. `castle.bat` shows yours with option `6`.
2. One player hosts. In the main menu, press `~`, type this line and press Enter:

   ```
   open castle_art_p?mode=tdm?bots=5?listen
   ```

3. The others type the host's address in their own main menu. This one is only an example:

   ```
   open 203.0.113.5:7777
   ```

- **On the same network:** use the local address of the host's computer. On Windows, open a Command Prompt and type `ipconfig`.
  It's the **IPv4 Address**.
- **Over the internet:** use the host's public address. To see it, the host searches the web for "what is my ip". The host's
  router has to pass port 7777 (UDP) on to their computer: look for "port forwarding" in its settings.
- Give your address only to people you trust.


## Turn it off

Close Nosgoth, start `castle.bat`, type `2` and press Enter. It removes exactly the two files it added.
Turn the castle off before you update Nosgoth or the community mod, and turn it on again afterwards.
If you copied the files by hand, delete those two files instead.


## Known issues and limits

This is an alpha version. Known issues and limits:

- **The castle isn't in the game's map menu.** The Play and Private Match screens can't list it. Start it from
  the console, as shown above.
- **Playing with friends hasn't been tested.** The steps are [above](#play-with-friends), but nobody has joined a match on
  this map yet. The game may refuse players who join this way.
- **`castle.bat` hasn't run on a real Windows PC yet**, only in a Windows emulator. If it fails, use the
  install by hand above.
- **Bots** don't go through walls after a Tyrant breaks them. Once, a bot got stuck on a stair railing.
- **Speed** was measured on one computer only: about 30 to 50 frames a second with bots.
- The download is 50 MB. In the game's folder, the map takes 110 MB.


## Pictures

| | |
|---|---|
| ![The façade](images/facade.jpg) | ![The courtyard](images/courtyard.jpg) |
| ![The chapel](images/chapel.jpg) | ![The great hall](images/great-hall.jpg) |
| ![The throne room and its broken floor](images/throne-room.jpg) | ![The catacombs](images/catacombs.jpg) |


## Make your own map

[How to make a map for Nosgoth](mapmaking/README.md) goes from an empty PC to a map that your friends can download. The
tools that built the castle are in the same folder, with two small example maps to start from.

![The guide's example house, in the game](mapmaking/docs/guide-images/first-map-in-the-game.jpg)

The guide and the tools are free to use and change ([MIT license](mapmaking/LICENSE)). They are written for Windows, but so far
they have only run on a Mac. If something doesn't work on your PC, please
[open an issue](https://github.com/serferdinand2/ruined_castle_nosgoth_map/issues).


## Version

`4a460db4` (0.2 alpha). `castle.bat` shows yours with option `6`.

To update from 0.1: close Nosgoth, unpack the new zip into a folder of its own, start its `castle.bat`, type `1` and
press Enter. It replaces the old map.

**New in 0.2**

- A Tyrant gets out of the catacombs and up the tower. All staircases were too low for him there
  ([issue #1](https://github.com/serferdinand2/ruined_castle_nosgoth_map/issues/1)).
- The healing and ammo stations work: stand in front of one and hold E.
- Four more walls a charging Tyrant breaks: from the graveyard into the tower, from the gallows yard into the
  scriptorium, from the north field into the torture chamber, and from the long gallery into the red chamber.
- A Tyrant fits through the door between the refectory and the inner court.
- A guide and the tools to [make your own map](mapmaking/README.md).


## Credits

Stone, wood and furniture: scans from [Poly Haven](https://polyhaven.com), free for any use (CC0).
The map copies nothing from the game or its original maps. The healing stations and some fire effects are the
game's own, used by name only.
The guide and the tools in `mapmaking` are under the MIT license.

This is an independent fan project, free to share and not for sale. It isn't made by or affiliated with
Square Enix or the Nosgoth community mod team.
