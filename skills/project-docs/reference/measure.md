# Measure the rules: with and without

Read when the user asks whether the AGENTS.md rules (or a code graph) make agents cheaper, faster or more correct.

The question is answered by runs, not by reading. Nothing here starts a model on its own: each run is started by a
person, who knows what it costs.

1. `node scripts/measure.mjs tasks` lists the fixed tasks of `evals/measure.json` (six tasks on the `node-api`,
   `laravel-app` and `python-data` fixtures of the agent-skills repository, `test/fixtures/projects/`), each with its
   prompt, the line that decides whether it passed, and the rule kind it tests.
2. For each task and variant, copy the fixture into a fresh folder:
   - `without`: the fixture as it is;
   - `with`: add AGENTS.md with the rules `node scripts/rules.mjs` drafts for that folder, kept by the rules of
     [rules.md](rules.md);
   - `graph` (optional): `with` plus a code graph, only under the conditions of the record that keeps such a tool out
     until it is measured.
3. Start one fresh session per run with the same agent, model and settings, give it the prompt and nothing else, and
   record `{ "task", "variant", "tokens", "seconds", "pass" }`: tokens and seconds from the agent's own session report,
   `pass` from the task's pass line, judged by a person or by the check the line names.
4. `node scripts/measure.mjs score results.json` prints per variant the runs, the passes and the median tokens and
   seconds, each variant against `without` in percent, and the task and variant pairs still missing. `--json` for a
   page or a report.
5. Publish the table with the skill's evals and the date, agent and model of the runs. A gain is a lower median of
   tokens or seconds with no fewer passes; anything else is no gain, and the rules or the tool stay as they are.
