/*
 * The command of a Codex project hook. Codex names no project folder variable and runs a hook in the folder the session
 * was started in, so a path relative to it is not found from a subfolder and a guard would not run there. The command
 * looks for the hook file from that folder upwards. It is one `sh` call, so it does not depend on the person's own shell.
 * Windows has no `sh` by default and Codex documents no shell for it, so it gets the plain relative path.
 */

const SEARCH =
  'd=$PWD; until [ -f "$d/$1" ] || [ "$d" = / ]; do d=$(dirname "$d"); done; exec node "$d/$1" --agent codex'

export const codexHook = (file) => ({
  command: `sh -c '${SEARCH}' sh ${file}`,
  commandWindows: `node ${file} --agent codex`
})
