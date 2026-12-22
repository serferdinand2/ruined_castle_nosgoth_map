# source this: Wine for the Unreal editor, in its own folder (never the game's).
# It borrows the game's Wine program, which it only reads.
UDK_HOME="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)/install"      # drive/drive.cs looks for the editor's log there too
export WINEPREFIX="$UDK_HOME/prefix"
export PATH="$HOME/Games/Nosgoth/wine-stable/Wine Stable.app/Contents/Resources/wine/bin:$UDK_HOME/tools:$PATH"
export WINEDEBUG="${WINEDEBUG:--all}" LC_ALL=C
export W_CACHE="$UDK_HOME/cache" WINETRICKS_LATEST_VERSION_CHECK=disabled
# the real DirectX and Visual C++ files that came with the editor, not Wine's own
export WINEDLLOVERRIDES="d3dcompiler_43,d3dx9_43,d3dx11_43,x3daudio1_7,xapofx1_5,xinput1_3,msvcp100,msvcr100=n,b;winemenubuilder.exe=d"
UDK="$UDK_HOME/udk"

# udk <commandlet> [arguments]: run one of the editor's commands without its window.
# Each line is passed on at once: Wine's helpers keep the pipe open after the command has ended.
udk() {
  (cd "$UDK/Binaries/Win32" && wine UDK.com "$@" 2>&1 | sed -l $'s/\r$//' | grep --line-buffered -v -E '^\s*VK_|mvk-info|^\s+(model|type|vendorID|deviceID|pipelineCacheUUID|GPU|Metal|supports|Read-Write)\b')
}

# editor [arguments]: the editor with its window. Wine's own DirectX 9 -> OpenGL locks up there, so it
# draws like the game does (see the game's play.sh): DXVK and KosmicKrisp, read from the game's folder.
editor() {
  cmp -s "$HOME/Games/Nosgoth/dxvk/d3d9.dll" "$UDK/Binaries/Win32/d3d9.dll" || cp "$HOME/Games/Nosgoth/dxvk/d3d9.dll" "$UDK/Binaries/Win32/d3d9.dll"
  (cd "$UDK/Binaries/Win32" && WINEDLLOVERRIDES="d3d9=n,b;$WINEDLLOVERRIDES" DYLD_LIBRARY_PATH="$HOME/Games/Nosgoth/kosmickrisp" DXVK_LOG_PATH=none \
    exec wine UDK.exe editor -nosplash -forcelogflush "$@")
}
