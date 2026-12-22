NOSGOTH CASTLE
A new map for Nosgoth: a ruined gothic castle on a cliff.
Vampires attack from outside and from the catacombs. Humans hold the castle.

Version: @VERSION@


WHAT YOU NEED

- Nosgoth, installed through Steam
- The Nosgoth community mod, the one you already play with
- Windows


SETTING UP

1. Unpack the whole zip into a folder of its own. Don't start castle.bat from inside the zip.
2. Close Nosgoth if it's open.
3. Double-click castle.bat. Windows may ask whether you trust it: choose "More info", then "Run anyway".
4. Type 1 and press Enter. It says: The castle is on.

That copies two files into the game. Nothing else in the game is changed.


PLAYING

Choose 3, 4 or 5 in castle.bat. It shows one line to type in the game.

Then start Nosgoth the way you always do. When the main menu is up:

1. Press the ~ key, left of the 1 key. A typing line appears at the bottom.
2. Type the line and press Enter. Pasting doesn't work in the game.

Alone against bots:

    open castle_art_p?mode=tdm?bots=5

Hosting a match for friends:

    open castle_art_p?mode=tdm?bots=5?listen

Joining a friend: the host's address and port, for example

    open 203.0.113.5:7777

Don't use the game's own Play button for the castle. It only knows the game's own maps.


HOSTING

- Your friends need your public address. Search the web for "what is my ip" to see it.
- The game uses port 7777 (UDP). Your router may have to pass that port on to your computer.
  Look for "port forwarding" in your router's settings.
- Everyone has to turn the castle on before joining.


THE SAME VERSION

You and the host must have the same version of the castle. castle.bat shows yours with 6.
If they differ, the one with the older zip gets the newer zip, unpacks it and chooses 1 again.


TURNING IT OFF

Close Nosgoth. Start castle.bat, type 2 and press Enter. It says: The castle is off.
The two files are gone and the game is as it was. Turn the castle off before you
update Nosgoth or the community mod, and on again afterwards.

castle.bat only removes files it put there itself. If another file with the same name
was already in the game, it tells you and leaves that file alone.


IF SOMETHING GOES WRONG

- "I can't find Nosgoth": in Steam, right-click Nosgoth, Manage, Browse local files.
  Copy the address of the folder that opens and paste it into castle.bat.
- "Nosgoth is running": close the game first.
- The map doesn't load, or you can't join: compare versions with the host (6 in castle.bat).
- The game closes when the castle loads: turn the castle off and tell whoever sent you the zip.


WHAT IS IN THE ZIP

castle_art_p.upk    the castle
castle_art_c.upk    the healing stations and the mist, which use the game's own parts
castle.bat          turns the castle on and off
version.txt         the version
README.txt          this text

Stone, wood and furniture are scans from Poly Haven (polyhaven.com), free for any use (CC0).
The map contains nothing copied from the game or from its original maps.
It is a fan-made map, free to share, and not for sale.
