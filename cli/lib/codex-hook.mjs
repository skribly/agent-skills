/*
 * The command of a Codex project hook. Codex names no project folder variable and runs a hook in the folder the session
 * was started in, so a path relative to it is not found from a subfolder and a guard would not run there.
 *
 * FIND looks for the project with the file system alone: it goes up from the session's folder to the nearest one with a
 * `.git` entry, and of the folders on that way takes the outermost that holds the hook file and a `.codex/hooks.json`
 * naming it. Without a `.git` above only the session's folder counts. Anything else is not found, so a file planted
 * above the project, or in a folder below a wired one, never runs. It returns the exit code of the hook, and 3 when the
 * hook was not found or did not end by itself.
 *
 * A guard that did not run must not let the command through: anything but 0 and 2, also a node that does not start,
 * becomes exit code 2 with a message. A hook that only records (`guard: false`) always ends with 0.
 *
 * FIND is written without spaces, double quotes and the signs that sh, cmd.exe or PowerShell read (`$`, `%`, `|`, `&`,
 * `<`, `>`, `^`, a backquote). Codex runs `commandWindows` with cmd.exe unless the person chose another shell, and
 * `cmd /c "…"` means the same in both. There the current folder is first taken out of the search for programs, so a
 * `node.exe` lying in it is not started.
 */

const FIND = [
  "f=process.argv[1];p=require('path');s=require('fs');c=require('child_process');",
  "git=function(d){return(s.existsSync(p.join(d,'.git')))};",
  "names=function(d){try{return(s.readFileSync(p.join(d,'.codex','hooks.json'),'utf8').includes(f))}catch{return(false)}};",
  'has=function(d){return(s.existsSync(p.join(d,f))?names(d):false)};',
  'here=s.realpathSync.native(process.cwd());way=[here];',
  'while(git(way[0])?false:p.dirname(way[0])!==way[0]){way.unshift(p.dirname(way[0]))}',
  'if(git(way[0])===false){way=[here]}',
  'top=way.find(has);',
  "run=top?c.spawnSync(process.execPath,[p.join(top,f),'--agent','codex'],{stdio:'inherit'}):{};",
  'process.exitCode=run.status===0?0:run.status===2?2:3'
].join('')

const messageOf = (file) =>
  `agent-skills: ${file} was not found or did not run, so this command is blocked. Start Codex inside the project, run agent-skills hooks install again or ask the person.`

export function codexHook(file, { guard = true } = {}) {
  const say = messageOf(file)
  const [end, endWindows] = guard
    ? [
        `[ $s = 0 ] || [ $s = 2 ] && exit $s; echo "${say}" >&2; exit 2`,
        `((if errorlevel 2 if not errorlevel 3 exit 2) & echo ${say} 1>&2 & exit 2)`
      ]
    : ['exit 0', 'exit 0']
  return {
    command: `sh -c 'node -e "$1" "$2"; s=$?; ${end}' sh "${FIND}" ${file}`,
    commandWindows: `cmd /d /s /c "set NoDefaultCurrentDirectoryInExePath=1&& node -e ${FIND} ${file} || ${endWindows}"`
  }
}
