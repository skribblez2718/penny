#!/usr/bin/env bash
# Run bwrap as the normal user, preserving the actual account home. On common
# Linux installs only this UID is mapped in the child: the *host* root-owned
# /home appears owned by the overflow UID. Do not teach the KB reader to trust
# overflow UIDs or make an unavailable dense pack look absent. Verify the host
# parent first, then construct a read-only private /home parent with just the
# original home mounted at its original name. All ownership/pack checks below
# that parent still run against the actual inodes. No chmod/chown or host mount.
set -euo pipefail
fail() { printf 'native-view: %s\n' "$1" >&2; exit 2; }
[[ $EUID != 0 ]] || fail 'run as the usual account, not root'
case ${1:-} in
  ro) base=--ro-bind; homebind=--ro-bind ;;
  rw) base=--dev-bind; homebind=--bind ;;
  *) fail 'expected ro or rw' ;;
esac
shift
view=("$base" / /)
if [[ ${HOME:-} =~ ^/home/[a-zA-Z0-9_.-]+$ ]]; then
  home=$(getent passwd "$EUID" | cut -d: -f6)
  [[ $home == "$HOME" ]] || fail 'HOME differs from account database'
  [[ $(realpath -e -- "$home") == "$home" && -d $home && -O $home ]] || fail 'noncanonical or unowned home'
  [[ $(stat -c '%u' /home) == 0 && $(stat -c '%a' /home) == 755 ]] || fail 'cannot verify host /home ownership and permissions'
  view+=(--perms 0755 --tmpfs /home "$homebind" "$home" "$home" --remount-ro /home)
fi
exec bwrap "${view[@]}" "$@"
