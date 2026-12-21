# Ruined Castle: a fan-made map for Nosgoth

> **Alpha version.** This is an early test version. It loads and plays against bots, but some things don't work yet.
> Read [Known issues and limits](#known-issues-and-limits) before you play.

![The castle on its cliff at dusk](images/castle-on-the-cliff.jpg)

A ruined gothic castle on an impassable cliff, at dusk. Vampires invade from outside the walls and from the catacombs
underneath. Humans defend the castle. Team Deathmatch.

- A courtyard, a chapel, a great hall, a throne room, a library and a tower you can climb into
- Catacombs under the castle, where the vampires also start
- Three start points for each team
- Fallen walls and broken floors, and three walls that a charging Tyrant breaks open


## What you need

- Windows
- Nosgoth on Steam, with the Nosgoth community mod you already play with


## Install

1. Download `nosgoth-castle-6ee53a90.zip` from the [latest release](https://github.com/serferdinand2/ruined_castle_nosgoth_map/releases).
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


## Turn it off

Close Nosgoth, start `castle.bat`, type `2` and press Enter. It removes exactly the two files it added.
Turn the castle off before you update Nosgoth or the community mod, and turn it on again afterwards.
If you copied the files by hand, delete those two files instead.


## Known issues and limits

This is an alpha version. Known issues and limits:

- **A Tyrant can't climb out of the catacombs.** He is too tall for the four stairs that lead up out of them, so a
  Tyrant who starts down there, or walks down, gets stuck. The stairs inside the tower probably stop him too. All
  humans and the other vampires fit. A fix is ready and comes with the next version
  ([issue #1](https://github.com/serferdinand2/ruined_castle_nosgoth_map/issues/1)). Until then, if your Tyrant is
  stuck, use `switchteam` (the plain `suicide` command does nothing in Nosgoth):
  1. Press `~`, type `switchteam` and press Enter. Your Tyrant dies and you move to the human team.
  2. While the class picker is still on screen, type `switchteam` again and press Enter. You're back with the
     vampires.
  3. Pick your class. If you start in the catacombs again, pick another vampire, or do steps 1 and 2 once more.
- **The healing and ammo stations don't work yet.** They stand in the map, but holding E at them does nothing. This
  is a known bug.
- **The castle isn't in the game's map menu.** The Play and Private Match screens can't list it. Start it from
  the console, as shown above.
- **Playing with friends hasn't been tested.** `castle.bat` has options to host (`4`) and join (`5`), but nobody has
  played a match over the internet on this map yet. Everyone in a match needs the same version: `castle.bat`
  shows yours with option `6`.
- **`castle.bat` hasn't run on a real Windows PC yet**, only in a Windows emulator. If it fails, use the
  install by hand above.
- **Bots** don't go through walls after a Tyrant breaks them. Once, a bot got stuck on a stair railing.
- **Speed** was measured on one computer only: 32 to 44 frames a second with bots.
- The download is 50 MB. In the game's folder, the map takes 110 MB.


## Pictures

| | |
|---|---|
| ![The façade](images/facade.jpg) | ![The courtyard](images/courtyard.jpg) |
| ![The chapel](images/chapel.jpg) | ![The great hall](images/great-hall.jpg) |
| ![The throne room and its broken floor](images/throne-room.jpg) | ![The catacombs](images/catacombs.jpg) |


## Version

`6ee53a90`. `castle.bat` shows yours with option `6`.


## Credits

Stone, wood and furniture: scans from [Poly Haven](https://polyhaven.com), free for any use (CC0).
The map copies nothing from the game or its original maps. The healing stations and some fire effects are the
game's own, used by name only.

This is an independent fan project, free to share and not for sale. It isn't made by or affiliated with
Square Enix or the Nosgoth community mod team.
