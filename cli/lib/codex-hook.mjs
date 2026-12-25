/*
 * The command of a Codex project hook. Codex names no project folder variable and runs a hook in the folder the session
 * was started in, so a path relative to it is not found from a subfolder and a guard would not run there.
 *
 * FIND looks for the project: the root of the repository when its `.codex/hooks.json` wires this hook, else the nearest
 * folder from the session's folder up to that root (without git: up to the first one) whose `.codex/hooks.json` does.
 * Only the hook file of that folder is run, so a file planted in a nested folder or above the project is not. It
 * returns the exit code of the hook, and 3 when the hook was not found or did not end by itself.
 *
 * A guard that did not run must not let the command through: anything but 0 and 2, also a node that does not start,
 * becomes exit code 2 with a message. A hook that only records (`guard: false`) always ends with 0.
 *
 * FIND is written without spaces, double quotes and the signs that sh, cmd.exe or PowerShell read (`$`, `%`, `|`, `&`,
 * `<`, `>`, `^`, a backquote), because Codex does not say which shell runs `commandWindows`: `cmd /c "…"` means the same
 * in both and without any.
 */

const FIND = [
  "f=process.argv[1];p=require('path');s=require('fs');c=require('child_process');",
  'real=s.realpathSync.native;',
  "wired=function(d){try{return(s.readFileSync(p.join(d,'.codex','hooks.json'),'utf8').includes(f))}catch{return(false)}};",
  "git=c.spawnSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8',windowsHide:true});",
  "top=git.status===0?real(git.stdout.trim()):'';",
  'd=real(process.cwd());',
  'if(top?wired(top):false){d=top}',
  "while(d?!wired(d):false){up=p.dirname(d);d=d===top?'':up===d?'':up}",
  "file=d?p.join(d,f):'';",
  "run=s.existsSync(file)?c.spawnSync(process.execPath,[file,'--agent','codex'],{stdio:'inherit'}):{};",
  'process.exitCode=run.status===0?0:run.status===2?2:3'
].join('')

const messageOf = (file) =>
  `agent-skills: ${file} was not found or did not run, so this command is blocked. Run agent-skills hooks install again or ask the person.`

export function codexHook(file, { guard = true } = {}) {
  const say = messageOf(file)
  const [end, endWindows] = guard
    ? [
        `[ $s = 0 ] || [ $s = 2 ] && exit $s; echo "${say}" >&2; exit 2`,
        `if errorlevel 3 (echo ${say} 1>&2 & exit 2) else exit 2`
      ]
    : ['exit 0', 'exit 0']
  return {
    command: `sh -c 'node -e "$1" "$2"; s=$?; ${end}' sh "${FIND}" ${file}`,
    commandWindows: `cmd /d /s /c "node -e ${FIND} ${file} || ${endWindows}"`
  }
}
