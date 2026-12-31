#!/usr/bin/env node
/*
 * The arithmetic of a service level objective, so nobody does it by hand: the error budget of a target over a window
 * in minutes and in failed requests, how much of it is spent, when it runs out at the present rate, and the thresholds
 * of a multi-window burn-rate alert. A burn rate of 1 spends the whole budget in exactly the window; an alert that
 * must fire after a share s of the budget is gone in h hours of a window of w hours needs a rate of s x w / h. The
 * shares are the usual ones: 2 percent in 1 hour and 5 percent in 6 hours page a person, 10 percent in 3 days opens a
 * ticket; the short window of each is a twelfth of the long one, so that the alert stops soon after the trouble does.
 * Requests and failures are those of the whole window, or with --elapsed of the days of it that have passed; the traffic
 * is then assumed to go on as it did.
 * Usage: node slo.mjs <target percent> [--days 30] [--requests <n>] [--failed <n>] [--elapsed <days>] [--json]
 *        exit 0 inside the budget, 1 the budget is spent, 2 usage
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ALERTS = [{ share: 0.02, hours: 1, act: 'page' }, { share: 0.05, hours: 6, act: 'page' }, { share: 0.1, hours: 72, act: 'ticket' }];
const round = (n, digits = 2) => Number(n.toFixed(digits));

export function slo({ target, days = 30, requests, failed, elapsed }) {
  const allowed = 1 - target / 100;
  const out = { target, days, allowed: round(allowed * 100, 6), minutes: round(allowed * days * 1440, 1), alerts: ALERTS.filter((a) => a.hours < days * 24).map((a) => {
    const rate = (a.share * days * 24) / a.hours;
    return { act: a.act, rate: round(rate, 1), long: a.hours, short: round(a.hours / 12, 2), errorRate: round(Math.min(100, rate * allowed * 100), 4), possible: rate * allowed <= 1 };
  }) };
  if (requests !== undefined) {
    const share = Math.min(1, (elapsed ?? days) / days);
    out.requests = requests;
    out.budget = Math.floor(round((requests / share) * allowed, 6));
    if (failed !== undefined) {
      const spent = ((failed / requests) / allowed) * share;
      out.failed = failed;
      out.spent = round(spent * 100, 1);
      out.reached = round((1 - failed / requests) * 100, 4);
      if (elapsed !== undefined) {
        const burn = (failed / requests) / allowed;
        out.elapsed = elapsed;
        out.burn = round(burn, 2);
        out.lastsDays = burn > 0 ? round(days / burn, 1) : null;
      }
    }
  }
  return out;
}

export function format(r) {
  const lines = [`target ${r.target}% over ${r.days} days: ${r.allowed}% may fail, ${r.minutes} minutes of full outage`];
  if (r.requests !== undefined) lines.push(`${r.requests} requests${r.elapsed ? ` in ${r.elapsed} of ${r.days} days` : ''}: ${r.budget} may fail in the window${r.failed === undefined ? '' : `, ${r.failed} did: ${r.reached}% reached, ${r.spent}% of the budget spent${r.spent > 100 ? ' (over)' : ''}`}`);
  if (r.burn !== undefined) lines.push(r.lastsDays === null ? 'burn rate 0: nothing is being spent' : `burn rate ${r.burn} after ${r.elapsed} day(s): at this rate the budget lasts ${r.lastsDays} days, the window has ${r.days}`);
  lines.push('alerts (both windows above the rate):');
  for (const a of r.alerts) lines.push(`  ${a.act.padEnd(6)} burn rate ${a.rate} over ${a.long} h and ${a.short >= 1 ? `${a.short} h` : `${round(a.short * 60, 0)} min`}${a.possible ? `  = ${a.errorRate}% of requests failing` : '  cannot happen with this target: use a longer window or a stricter target'}`);
  return lines.join('\n');
}

function main(argv) {
  const opts = {};
  let target;
  for (let i = 0; i < argv.length; i++) {
    if (['--days', '--requests', '--failed', '--elapsed'].includes(argv[i])) opts[argv[i].slice(2)] = Number(argv[++i]);
    else if (argv[i] === '--json') opts.json = true;
    else target = Number(argv[i].replace(/%$/, ''));
  }
  const numbers = ['days', 'requests', 'failed', 'elapsed'].filter((k) => k in opts).map((k) => [k, opts[k]]);
  const wrong = !(target > 0 && target < 100) || numbers.some(([k, v]) => !Number.isFinite(v) || v < 0 || (k !== 'failed' && v === 0)) || (opts.failed !== undefined && !(opts.failed <= opts.requests));
  if (wrong) { console.error('usage: slo.mjs <target percent, such as 99.9> [--days 30] [--requests <n>] [--failed <n>, with --requests] [--elapsed <days>] [--json]'); return 2; }
  const result = slo({ target, ...opts });
  console.log(opts.json ? JSON.stringify(result, null, 2) : format(result));
  return result.spent > 100 ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
