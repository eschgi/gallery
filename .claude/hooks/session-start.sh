#!/bin/bash
# SessionStart hook: install the Linux libraries Tauri builds against, for Shoebox on Claude Code on the web.
#
# Only runs in remote (web) sessions. Idempotent: does nothing when the libraries are installed.
set -euo pipefail

# Skip on local and desktop sessions: a Windows machine builds the app with WebView2, and a Linux machine of one's own
# is set up once by its owner.
if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
	exit 0
fi

# The app crate links against WebKitGTK and its companions on Linux, the list Tauri 2 gives for Debian and Ubuntu
# (https://v2.tauri.app/start/prerequisites/). The core crate and the UI need none of them, and the Windows build runs
# in CI, so these only let a cloud session compile and test the app crate. Rust and Node come with the session's image.
PACKAGES=(
	build-essential
	curl
	file
	libayatana-appindicator3-dev
	librsvg2-dev
	libssl-dev
	libwebkit2gtk-4.1-dev
	libxdo-dev
	wget
)

missing=()
for package in "${PACKAGES[@]}"; do
	if ! dpkg-query -W -f='${Status}' "$package" 2>/dev/null | grep -q "install ok installed"; then
		missing+=("$package")
	fi
done

if [ ${#missing[@]} -eq 0 ]; then
	echo "Tauri's Linux libraries are installed."
	exit 0
fi

if [ "$(id -u)" -ne 0 ]; then
	echo "Tauri's Linux libraries are missing (${missing[*]}), and installing them needs root: skipped."
	exit 0
fi

echo "Installing Tauri's Linux libraries: ${missing[*]}"
# The package lists of a fresh container are stale. `apt-get update` can return non-zero when an unrelated third-party
# source refuses the container, which must not stop the install: the Ubuntu archive's lists are what matter.
apt-get update >/dev/null 2>&1 || true
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${missing[@]}" >/dev/null
echo "Tauri's Linux libraries installed."
