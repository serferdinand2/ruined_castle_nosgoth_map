@echo off
rem Nosgoth castle map, for Windows.
rem
rem   castle.bat            a menu: turn the castle on or off, play, host, join
rem   castle.bat on         copy the castle's .upk files into the game
rem   castle.bat off        remove them again
rem   castle.bat status     "on" or "off", and the version
rem
rem It only adds and removes its own files. Every file it installs is written down
rem in installed.txt as "<SHA-256>  <name>". A file in the game's folder that isn't
rem written down there, or that changed afterwards, is never replaced or deleted.
rem
rem Settings, as environment variables:
rem   NOSGOTH_GAME    the game's folder, if Steam can't tell
rem   NOSGOTH_STEAM   Steam's folder, if the registry can't tell
rem   CASTLE_STATE    the folder to keep installed.txt in
rem   CASTLE_TASKS    a command that lists the running programs
rem   CASTLE_CERTUTIL another program to work out a file's fingerprint with
setlocal EnableExtensions EnableDelayedExpansion
set "HERE=%~dp0"
set "MAP=castle_art_p"
set "PORT=7777"
set "MATCH=?mode=tdm?bots=5"
set "GAME="
set "DEST="
set "EMPTY=0"
if not defined CASTLE_STATE set "CASTLE_STATE=%LOCALAPPDATA%\nosgoth-castle"
set "LIST=%CASTLE_STATE%\installed.txt"
rem Windows' own tools are run by their full address. Windows would otherwise take a program of the same name
rem from the folder you are in, or from anywhere on the search path, before its own.
set "NoDefaultCurrentDirectoryInExePath=1"
set "SYS=%SystemRoot%\System32"
if not defined CASTLE_TASKS set "CASTLE_TASKS="%SYS%\tasklist.exe" /fi "imagename eq nosgoth.exe""
if not defined CASTLE_CERTUTIL set "CASTLE_CERTUTIL=%SYS%\certutil.exe"
set "VERSION=unknown"
if exist "%HERE%version.txt" set /p VERSION=<"%HERE%version.txt"

if /i "%~1"=="on" goto do_on
if /i "%~1"=="off" goto do_off
if /i "%~1"=="status" goto do_status
if "%~1"=="" goto menu
echo usage: castle.bat [on^|off^|status]
exit /b 2

:do_on
call :turn_on
exit /b %errorlevel%

:do_off
call :turn_off
exit /b %errorlevel%

:do_status
call :status
exit /b %errorlevel%

:menu
echo.
echo   Nosgoth castle, version %VERSION%
echo.
echo   1  Turn the castle on
echo   2  Turn the castle off
echo   3  Play alone against bots
echo   4  Host a match for friends
echo   5  Join a friend's match
echo   6  Show the version
echo   0  Quit
echo.
set "CHOICE="
set /p "CHOICE=Type a number and press Enter: "
if not defined CHOICE set /a EMPTY+=1
if defined CHOICE set "EMPTY=0"
if !EMPTY! geq 3 exit /b 0
if "!CHOICE!"=="1" call :turn_on
if "!CHOICE!"=="2" call :turn_off
if "!CHOICE!"=="3" call :play_alone
if "!CHOICE!"=="4" call :host
if "!CHOICE!"=="5" call :join
if "!CHOICE!"=="6" call :status
if "!CHOICE!"=="0" exit /b 0
goto menu

rem ---------------------------------------------------------------- on, off, status

:turn_on
call :find_game || exit /b 1
call :game_closed || exit /b 1
set "FOUND="
rem The files are looked for from inside their folder: not every command shell finds them by a pattern with a path in quotes.
pushd "%HERE%"
for %%F in (castle_*.upk) do set "FOUND=1"
if not defined FOUND (
  popd
  echo Nothing to install: there are no castle files next to castle.bat.
  echo Unpack the whole zip into a folder first, then start castle.bat from there.
  exit /b 1
)
rem Check everything before changing anything.
set "STOP="
for %%F in (castle_*.upk) do if not defined STOP call :check_one "%%~nxF"
if defined STOP (
  popd
  exit /b 1
)
if not exist "%CASTLE_STATE%\" mkdir "%CASTLE_STATE%"
for %%F in (castle_*.upk) do if not defined STOP call :install_one "%%~fF" "%%~nxF"
popd
if defined STOP exit /b 1
echo The castle is on. Version: %VERSION%
exit /b 0

:check_one
if exist "!DEST!\%~1.new" (
  echo Found a leftover file in the game's folder: %~1.new
  echo Nothing was changed. Delete it yourself and try again.
  set "STOP=1"
  exit /b 1
)
if not exist "!DEST!\%~1" exit /b 0
call :is_ours "%~1" && exit /b 0
echo %~1 is already in the game's folder, and it isn't a file the castle put there.
echo Nothing was changed. If you don't need that file, delete it yourself and try again.
set "STOP=1"
exit /b 1

:install_one
call :hash_of "%~1"
if errorlevel 1 (
  set "STOP=1"
  exit /b 1
)
rem Written down before the copy: if we're interrupted, the file in the game's folder is still known to be ours.
echo !HASH!  %~2>>"%LIST%"
copy /y /b "%~1" "!DEST!\%~2.new" >nul
if errorlevel 1 (
  echo Could not copy %~2 into the game's folder.
  set "STOP=1"
  exit /b 1
)
move /y "!DEST!\%~2.new" "!DEST!\%~2" >nul
if errorlevel 1 (
  echo Could not put %~2 in its place.
  set "STOP=1"
  exit /b 1
)
exit /b 0

:turn_off
call :find_game || exit /b 1
call :game_closed || exit /b 1
if not exist "%LIST%" (
  echo The castle is off.
  exit /b 0
)
set "KEPT="
for /f "usebackq tokens=1,2" %%A in ("%LIST%") do call :remove_one "%%B"
if defined KEPT (
  echo The castle is only partly off.
  exit /b 1
)
del /q "%LIST%"
echo The castle is off.
exit /b 0

:remove_one
rem Only ever a castle_ package, straight inside the game's package folder.
set "NAME=%~1"
if /i not "!NAME:~0,7!"=="castle_" exit /b 0
if /i not "!NAME:~-4!"==".upk" exit /b 0
if not "!NAME:\=!"=="!NAME!" exit /b 0
if not "!NAME:/=!"=="!NAME!" exit /b 0
if not exist "!DEST!\%~1" exit /b 0
call :is_ours "%~1"
if errorlevel 1 (
  echo Kept %~1: it was changed after the castle installed it.
  echo If you don't need it, delete it from the game's folder yourself, then turn the castle off again.
  set "KEPT=1"
  exit /b 0
)
del /f /q "!DEST!\%~1"
exit /b 0

:status
call :find_game || exit /b 1
rem A bare "echo on" or "echo off" would switch the showing of commands instead of printing the word.
if not exist "!DEST!\%MAP%.upk" (
  <nul set /p "=off"
  echo.
  echo version: %VERSION%
  exit /b 0
)
call :is_current
if "!SAME!"=="2" exit /b 1
<nul set /p "=on"
echo.
if "!SAME!"=="0" (
  echo version: %VERSION%
) else (
  echo version: another version than this folder's, which is %VERSION%. To update, turn the castle on again.
)
exit /b 0

:is_current
rem Are the files in the game's folder the ones beside this script, every one of them? 0 = yes, 1 = no, 2 = can't tell.
set "SAME="
pushd "%HERE%"
for %%F in (castle_*.upk) do call :compare_one "%%~fF" "%%~nxF"
popd
if not defined SAME set "SAME=1"
exit /b !SAME!

:compare_one
if defined SAME if not "!SAME!"=="0" exit /b 0
set "SAME=1"
if not exist "!DEST!\%~2" exit /b 0
call :hash_of "%~1"
if not defined HASH set "SAME=2"
set "OURS_NOW=!HASH!"
call :hash_of "!DEST!\%~2"
if not defined HASH set "SAME=2"
if "!SAME!"=="2" exit /b 0
if /i "!HASH!"=="!OURS_NOW!" set "SAME=0"
exit /b 0

rem ---------------------------------------------------------------- playing

:play_alone
call :make_sure_on || exit /b 1
call :how_to "open %MAP%%MATCH%"
exit /b 0

:host
call :make_sure_on || exit /b 1
call :how_to "open %MAP%%MATCH%?listen"
echo Your friends join with your public address. They need the same version: %VERSION%
echo Your router may have to pass port %PORT%, UDP, on to this computer.
exit /b 0

:join
call :make_sure_on || exit /b 1
echo.
echo Ask the host for their address. Port %PORT% is used unless you add another, like 203.0.113.5:7000
set "ADDR="
set /p "ADDR=The host's address: "
if not defined ADDR exit /b 1
rem Only letters, digits, dots, hyphens and a colon: the address is typed into the game.
set "BAD=!ADDR!"
for %%C in (a b c d e f g h i j k l m n o p q r s t u v w x y z 0 1 2 3 4 5 6 7 8 9 . - :) do if defined BAD set "BAD=!BAD:%%C=!"
if defined BAD (
  echo That doesn't look like an address. Use letters, digits, dots and hyphens.
  exit /b 1
)
if "!ADDR::=!"=="!ADDR!" set "ADDR=!ADDR!:%PORT%"
call :how_to "open !ADDR!"
echo You and the host need the same version. Yours: %VERSION%
exit /b 0

:make_sure_on
call :find_game || exit /b 1
call :is_current && exit /b 0
call :turn_on
exit /b %errorlevel%

:how_to
echo.
echo Start Nosgoth the way you always do. When the main menu is up and you're signed in:
echo   1. Press the ~ key, left of the 1 key. A typing line appears at the bottom.
echo   2. Type this line and press Enter. Pasting doesn't work in the game.
echo.
echo        %~1
echo.
exit /b 0

rem ---------------------------------------------------------------- helpers

:find_game
if defined DEST exit /b 0
if defined NOSGOTH_GAME call :try_game "%NOSGOTH_GAME%"
if defined DEST exit /b 0
set "STEAM="
if defined NOSGOTH_STEAM set "STEAM=%NOSGOTH_STEAM%"
if not defined STEAM for /f "tokens=2,*" %%A in ('call "%SYS%\reg.exe" query "HKCU\Software\Valve\Steam" /v SteamPath 2^>nul ^| "%SYS%\find.exe" /i "SteamPath"') do set "STEAM=%%B"
if not defined STEAM for /f "tokens=2,*" %%A in ('call "%SYS%\reg.exe" query "HKLM\SOFTWARE\WOW6432Node\Valve\Steam" /v InstallPath 2^>nul ^| "%SYS%\find.exe" /i "InstallPath"') do set "STEAM=%%B"
if not defined STEAM for /f "tokens=2,*" %%A in ('call "%SYS%\reg.exe" query "HKLM\SOFTWARE\Valve\Steam" /v InstallPath 2^>nul ^| "%SYS%\find.exe" /i "InstallPath"') do set "STEAM=%%B"
if defined STEAM call :try_steam
if defined DEST exit /b 0
echo.
echo I can't find Nosgoth by myself.
echo In Steam: right-click Nosgoth, Manage, Browse local files. Copy the address of the folder that opens.
set "ANSWER="
set /p "ANSWER=Paste the folder here and press Enter: "
if not defined ANSWER exit /b 1
set "ANSWER=!ANSWER:"=!"
call :try_game "!ANSWER!"
if defined DEST exit /b 0
echo That folder has no BCMPGame\CookedPCConsole inside, so it isn't the game.
exit /b 1

:try_steam
set "STEAM=!STEAM:/=\!"
call :try_game "!STEAM!\steamapps\common\Nosgoth"
if defined DEST exit /b 0
if not exist "!STEAM!\steamapps\libraryfolders.vdf" exit /b 0
rem Steam's other libraries: lines like   "path"   "D:\\Games"
for /f "usebackq delims=" %%L in ("!STEAM!\steamapps\libraryfolders.vdf") do (
  set "LINE=%%L"
  call :try_line
)
exit /b 0

:try_line
rem LINE is one line of that file. It isn't handed over as an argument: its own quotes would cut it at the first space.
if defined DEST exit /b 0
if not defined LINE exit /b 0
rem Split at the quotes: they become a sign that no folder's name can hold.
set "LINE=!LINE:"=?!"
for /f "tokens=1,2,3,4 delims=?" %%A in ("!LINE!") do (
  if /i "%%A"=="path" call :try_library "%%C"
  if /i "%%B"=="path" call :try_library "%%D"
)
exit /b 0

:try_library
set "LIB=%~1"
if not defined LIB exit /b 0
set "LIB=!LIB:\\=\!"
call :try_game "!LIB!\steamapps\common\Nosgoth"
exit /b 0

:try_game
if defined DEST exit /b 0
set "TRY=%~1"
if not defined TRY exit /b 0
if "!TRY:~-1!"=="\" set "TRY=!TRY:~0,-1!"
if exist "!TRY!\BCMPGame\CookedPCConsole\" (
  set "GAME=!TRY!"
  set "DEST=!TRY!\BCMPGame\CookedPCConsole"
)
exit /b 0

:game_closed
%CASTLE_TASKS% 2>nul | "%SYS%\find.exe" /i "nosgoth.exe" >nul
if errorlevel 1 exit /b 0
echo Nosgoth is running. Close the game, then try again.
exit /b 1

:hash_of
rem Sets HASH to the SHA-256 of a file. certutil prints it on its second line.
rem "call" comes first because a command that begins with a quote loses its quotes on the way to the shell that runs it.
set "HASH="
for /f "skip=1 delims=" %%H in ('call "%CASTLE_CERTUTIL%" -hashfile "%~1" SHA256 2^>nul') do if not defined HASH set "HASH=%%H"
if defined HASH set "HASH=!HASH: =!"
if defined HASH if not "!HASH::=!"=="!HASH!" set "HASH="
if defined HASH if "!HASH:~63,1!"=="" set "HASH="
if defined HASH if not "!HASH:~64,1!"=="" set "HASH="
if defined HASH exit /b 0
echo Can't work out the fingerprint of %~nx1.
exit /b 1

:is_ours
rem Is the file of that name in the game's folder one we installed?
if not exist "%LIST%" exit /b 1
call :hash_of "!DEST!\%~1" || exit /b 1
set "OURS="
for /f "usebackq tokens=1,2" %%A in ("%LIST%") do if /i "%%A"=="!HASH!" if /i "%%B"=="%~1" set "OURS=1"
if defined OURS exit /b 0
exit /b 1
