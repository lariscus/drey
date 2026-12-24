/**
 * req-1012: the installed git, read-only, on the repository the builds come from — the offer (the newest
 * gated head of the configured branch ahead of the current build, with the titles of the merges between) and the work
 * of a rejected build (its tickets and titles). No fetch, no write.
 */
import { execFile } from 'node:child_process';
import { firstCandidate, GATE_LOG_FORMAT, gatedHeads, mergeTitles, pickOffer, TICKET_LOG_FORMAT, ticketsOfLog } from './live-offer.mjs';

const GATE_GREP = '^chore(gate): green on ';

export function gitRun(repo) {
  return (args) =>
    new Promise((resolve, reject) => {
      execFile('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    });
}

export class LiveGit {
  constructor(repo, run = gitRun(repo)) {
    this.repo = repo;
    this.git = run;
  }

  async isAncestor(older, newer) {
    try {
      await this.git(['merge-base', '--is-ancestor', older, newer]);
      return true;
    } catch {
      return false;
    }
  }

  async titlesBetween(older, newer) {
    const range = older === null ? newer : `${older}..${newer}`;
    return mergeTitles(await this.git(['log', range, '--merges', '--first-parent', '--format=%s', '-n', '100']).catch(() => ''));
  }

  /** The offer for a state: `{ head, note, milestones, titles }`, or null. */
  async offer(state) {
    return (await this.offerOrDiverged(state)).offer;
  }

  /**
   * The offer, and when there is none because the newest gated head does not contain the current build (the build
   * he runs was made off another line), that head as `diverged` — the app says so instead of offering nothing.
   */
  async offerOrDiverged(state) {
    const log = await this.git(['log', state.source.branch, `--grep=${GATE_GREP}`, `--format=${GATE_LOG_FORMAT}`, '-n', '200']);
    const rejected = state.rejected.map((entry) => entry.build);
    const head = firstCandidate(gatedHeads(log), { current: state.current, rejected });
    if (head === null) {
      return { offer: null, diverged: null };
    }
    const ahead = state.current === null || (await this.isAncestor(state.current, head.head));
    const offer = pickOffer([head], { current: state.current, rejected, isAhead: () => ahead });
    if (offer !== null) {
      return { offer: { ...offer, titles: await this.titlesBetween(state.current, offer.head) }, diverged: null };
    }
    return { offer: null, diverged: (await this.isAncestor(head.head, state.current)) ? null : head.head };
  }

  /** The short sha of a revision (`9` characters, as the gate notes write them). */
  async shortSha(rev) {
    return (await this.git(['rev-parse', '--short=9', `${rev}^{commit}`])).trim();
  }

  /** What a build carries over `current`: the tickets of its commits and the merge titles. */
  async workOf(current, build) {
    const log = await this.git(['log', `${current}..${build}`, `--format=${TICKET_LOG_FORMAT}`]);
    return { tickets: ticketsOfLog(log), titles: await this.titlesBetween(current, build) };
  }
}
