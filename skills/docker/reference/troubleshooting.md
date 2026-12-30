# It does not build, start or answer

Read the last lines first: `docker compose ps`, then `docker compose logs --tail 50 <service>`.

| What you see | Usually | Check, then fix |
| --- | --- | --- |
| exit code 0 at once | the main process ended or went to the background | the CMD must stay in the foreground |
| exit code 1 | the application stopped itself | its log: a missing variable, a service that is not there |
| exit code 125, 126, 127 | wrong option for docker; file not executable; command not found | the path in CMD, the executable bit, CRLF line ends in a script |
| exit code 137 | killed: out of memory, or it ignored the stop signal for ten seconds | `docker inspect --format '{{.State.OOMKilled}}' <id>` |
| exit code 139 | a native module for another libc or processor | the same base in both stages; `--platform` |
| "exec format error" | an image for another processor | build for the server's platform |
| "connection refused" to the database | the address is `localhost`, which is the container itself | the service name as the host |
| refused only in the first seconds | the database is still starting | a health check and `condition: service_healthy`, plus a retry in the application |
| works inside, not from the host | the application listens on 127.0.0.1 | listen on 0.0.0.0 inside; publish on 127.0.0.1 outside |
| "permission denied" on a volume | the volume belongs to another user id | one fixed id for the process, set the owner once |
| the change is not there | an old layer, an old image, a volume over the folder | `docker compose up --build`; list the mounts |
| `node_modules` is empty | the mounted source folder hides the one in the image | a volume of its own for that folder |
| every build installs everything | something copied before the install changes each time | manifests first, sources later |
| "no space left on device" | old images, build cache, logs without a limit | `docker system df`, then ask before pruning: it can delete data |
| it stops slowly and loses work | the signal does not reach the program | exec form, no `npm start`, `init: true` for child processes |

## Look inside without changing it

- `docker compose exec <service> sh` for a running one; `docker run --rm -it --entrypoint sh <image>` for one that dies.
- `docker compose config` shows the file as it is read, with the variables filled in: do not paste it, it may show secrets.
- `docker history <image>` shows which layer is large, and any secret that was copied and "deleted" later.

Not solved in three tries: write the shortest Dockerfile that shows it, and use the `debug` skill.
