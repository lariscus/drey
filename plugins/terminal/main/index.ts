import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { webContents } from 'electron';
import type { MainPluginContext, MainPluginModule, PickFileOptions } from '../../../shared/plugin-api';
import {
  isSpawnFailure,
  parseAck,
  parseAdopt,
  parseClosing,
  parseLayout,
  parseLocate,
  parseResize,
  parseSession,
  parseSpawn,
  parseWrite,
  type TerminalEventMap,
  type TerminalEventName,
} from '../shared/protocol';
import { parseCheckTyped } from '../shared/typed-command';
import { nodeDetectionHost } from './profiles/detection-host';
import { ProfileCatalog, readProfileSettings } from './profiles/profile-catalog';
import { SHELLS_END_MS } from './pty-host/host-core';
import { PtyHostClient } from './pty-host-client';
import { SessionEnd } from './session-end';
import { SessionRegistry } from './session-registry';
import { shellRecorderFrom } from './shell-record';
import { InstanceShellRecord } from './instance-record';
import { LostShells } from './lost-shells';
import { locateFile } from './locate-file';
import { familyOf, nodeAppSweepPorts, nodeLostShellPorts, processAlive } from './process-list';
import { machineIdentity, sweepEarlierDreys } from './start-sweep';
import { shellEnvironment } from './shell-environment';
import { TERMINAL_SETTINGS } from '../shared/settings-keys';
import { QuitWork, registerQuit } from './quit-work';
import { putBack } from './found-terminals';
import { ServiceTerminals } from './service-host/service-terminals';
import { CommandRuns, endBeforeQuit } from './command-runs';
import { endJobsNow, RunJobs } from './run-job/run-job';
import { RunLeftovers } from './run-job/run-leftovers';
import { KeptTerminals } from './kept-terminals';
import { LeavingPage, NO_WINDOW } from './leaving-page';
import { RunningPrograms } from './running-programs';
import { runShellOf } from './run-shell';
import { endsByItself, killProcessTree, killProcessTreeNow } from './tree-kill';
import { TerminalService } from './terminal-service';
import { UtilityHostLauncher } from './utility-host-launcher';
import { WindowWatch } from './window-watch';
import { windowsBuild } from './windows-build';

/**
 * The terminal plugin's main entry (ADR-0122): the session registry, the profiles and the folder check here; node-pty
 * in a PTY host started with the first terminal. That is the one of Drey Service, which outlives Drey, or, where the
 * service cannot give one, a `utilityProcess` of this Drey.
 */

/** How long a quit waits for its shells to end, those of a crashed host included. */
const QUIT_WAIT_MS = 5_000;

let endShells: () => void = () => undefined;

/** How long after the main window appears the start sweep waits, so it never competes with the start (D-334). */
const START_SWEEP_DELAY_MS = 3_000;

/**
 * D-334 (option B): on Windows every Drey keeps a record of the shells it runs; the next start ends what one that was
 * killed hard left behind, once the window is up and in the background (`start-sweep.ts`).
 */
function startShellRecords(ctx: MainPluginContext): InstanceShellRecord | null {
  if (process.platform !== 'win32') {
    return null;
  }
  const dir = path.join(ctx.app.userRoot, ctx.pluginId, 'shells');
  let swept = false;
  ctx.app.onMainWindowCreated(() => {
    if (swept) {
      return;
    }
    swept = true;
    const sweep = (): void =>
      void sweepEarlierDreys({ dir, ownPid: process.pid, platform: process.platform, ports: nodeAppSweepPorts, ...machineIdentity(), log: (line) => ctx.log(line, 'info') }).catch(() => undefined);
    setTimeout(sweep, START_SWEEP_DELAY_MS).unref();
  });
  const identity = machineIdentity();
  return new InstanceShellRecord({ dir, ownerPid: process.pid, instanceId: randomUUID(), ...identity, alive: (pid) => processAlive(pid), log: (message) => ctx.log(message, 'warn') });
}

async function familiesLogged(shells: readonly number[], log: (line: string) => void): ReturnType<typeof familyOf> {
  const found = await familyOf(shells);
  if (found === null) {
    log('terminal: could not list what the shells started; the question before their end is asked anyway');
  }
  return found;
}

const plugin: MainPluginModule = {
  activate(ctx: MainPluginContext) {
    const registry = new SessionRegistry();
    const shellRecord = startShellRecords(ctx);
    /** The terminal ends anyway; what its programs left behind is worth a line. */
    const logged = (failed: string | null): void => {
      if (failed !== null) {
        ctx.log(`terminal: could not end every program of a terminal: ${failed}`, 'warn');
      }
    };
    const lostShells = new LostShells({ platform: process.platform, endTree: (pid) => void killProcessTree(pid).then(logged), ports: nodeLostShellPorts });
    let quitDeadline = Infinity;
    const recordForSuite = shellRecorderFrom(process.env);
    const emit = <E extends TerminalEventName>(windowId: number, event: E, data: TerminalEventMap[E]): void => ctx.ipc.emitTo(windowId, event, data);
    const outliving: ServiceTerminals = new ServiceTerminals({
      service: ctx.service,
      entry: path.join(__dirname, '..', 'service', 'part.js'),
      owner: ctx.app.userRoot,
      work: { work: () => quit.count(), endWork: () => quit.endAll(), endIdle: () => quit.endAll(), words: { work: () => quit.words } },
      log: (message) => ctx.log(message, 'warn'),
    });
    const own = new UtilityHostLauncher((message) => ctx.log(message, 'warn'));
    const host: PtyHostClient = new PtyHostClient(
      { find: () => outliving.find(), start: async () => (await outliving.start()) ?? own.start() },
      {
        data: (sessionId, chunk) => service.hostData(sessionId, chunk),
        exit: (sessionId, exitCode, signal) => service.hostExit(sessionId, exitCode, signal),
      },
      {
        log: (message) => ctx.log(message, 'warn'),
        // D-335: at quit the host's tree ends with Drey, not after it. `taskkill` alone can take 6 s to list the processes:
        // with nothing but shells there, the host, which is told to stop already, is done long before.
        endTreeNow: (pid) => {
          if (!quit.quiet || !endsByItself(pid, SHELLS_END_MS)) {
            logged(killProcessTreeNow(pid, process.platform, Math.max(1, quitDeadline - Date.now())));
          }
        },
        onSpawned: (shell) => {
          recordForSuite?.(shell);
          shellRecord?.added(shell);
        },
        onShellExited: (sessionId) => shellRecord?.ended(sessionId),
        onShellsLost: (shells) => lostShells.lost(shells),
        onFound: (found) => {
          putBack(found, { registry, kept });
          windows.ids.forEach((id) => emit(id, 'found', null));
        },
      },
    );
    // The host's shells, then those of a host that crashed; the record closes last and keeps what was not reached.
    endShells = () => {
      quitDeadline = Date.now() + QUIT_WAIT_MS;
      host.dispose();
      lostShells.endAll(shellRecord?.list() ?? [], quitDeadline);
      shellRecord?.close();
    };
    const catalog = new ProfileCatalog({
      host: nodeDetectionHost(),
      platform: process.platform,
      homedir: os.homedir(),
      settings: () => readProfileSettings((key) => ctx.config.get(key)),
    });
    // req-988 (SDK 1.177): a command another plugin checked runs as a session of this host.
    const leftovers = new RunLeftovers((line) => ctx.log(line, 'warn'));
    const jobs = new RunJobs({ log: (line) => ctx.log(line, 'warn') });
    const runs = new CommandRuns({
      host,
      registry,
      shell: async (command) => runShellOf(command, await catalog.list(), process.platform, process.env['SHELL']),
      environment: () => shellEnvironment(process.env),
      newSessionId: () => randomUUID(),
      killTree: async (pid) => logged(await killProcessTree(pid)),
      killTreeNow: (pid) => logged(killProcessTreeNow(pid)),
      openJob: (sessionId) => jobs.open(sessionId),
      endJobsNow,
      log: (line) => ctx.log(line, 'warn'),
      leftovers,
      watchWindow: (windowId) => watch(windowId),
      isDirectory: (path) => stat(path).then((entry) => entry.isDirectory(), () => false),
      conptyBuild: () => windowsBuild(process.platform, os.release()),
    });
    const sessionEnd = new SessionEnd({ host, registry, runs, endTree: async (pid) => logged(await killProcessTree(pid)) });
    const kept = new KeptTerminals({ registry, host, runs, conptyBuild: () => windowsBuild(process.platform, os.release()) });
    const service = new TerminalService({
      host,
      registry,
      profiles: () => catalog.list(),
      refreshProfiles: () => catalog.refresh(),
      roots: async () => [...(await ctx.vault.listVaults()).map((vault) => vault.path), os.homedir()],
      environment: () => shellEnvironment(process.env),
      emit,
      newSessionId: () => randomUUID(),
      conptyBuild: () => windowsBuild(process.platform, os.release()),
      runs,
      kept,
      end: (sessionId) => sessionEnd.end(sessionId),
    });

    const inFront = async (): Promise<string | null> => (await ctx.vault.listWorkspaces()).find(({ active }) => active)?.id ?? null;
    const page = new LeavingPage({
      registry,
      end: sessionEnd,
      kept,
      unseen: (id) => registry.pidOf(id) === null && !runs.isHeld(id),
      workspace: inFront,
      outlives: () => host.outlives,
      remember: (layouts) => host.remember(layouts),
    });
    const back = host.takeBack().catch((error: unknown) => ctx.log(`terminal: could not take back the terminals that ran on: ${String(error)}`, 'warn'));
    const windows = new WindowWatch((windowId, closed) => void page.left(windowId, closed));
    const watch = (windowId: number): boolean => {
      const window = webContents.fromId(windowId);
      if (window === undefined) {
        return false;
      }
      windows.add(window);
      return true;
    };
    const programs = new RunningPrograms({ host, registry, runs, family: (shells) => familiesLogged(shells, (line) => ctx.log(line, 'warn')) });

    const quit: QuitWork = new QuitWork({ host, registry, programs, leftovers, runs, end: (id) => sessionEnd.end(id), asks: async () => (await ctx.config.get<boolean>(TERMINAL_SETTINGS.confirmClose)) !== false, t: ctx.i18n.t });

    // The run belongs to the window that asked for it, and what becomes of that one's terminals becomes of it.
    ctx.terminal.registerCommandRunner(runs);

    ctx.ipc.handle('profiles', () => service.profiles());
    ctx.ipc.handle('refresh', () => service.refresh());
    const pick = async (options: PickFileOptions): Promise<{ path: string | null }> => ({ path: (await ctx.app.pickFile(options))[0] ?? null });
    ctx.ipc.handle('pickProgram', (_payload, windowId) => pick({ windowId, ...(process.platform === 'win32' ? { filters: [{ name: ctx.i18n.t('terminal.settings.programs'), extensions: ['exe', 'cmd', 'bat', 'com'] }] } : {}) }));
    ctx.ipc.handle('pickFolder', (_payload, windowId) => pick({ windowId, kind: 'folder' }));
    ctx.ipc.handle('spawn', async (payload, windowId) => {
      const request = parseSpawn(payload);
      watch(windowId);
      const answer = await service.spawn(request, windowId);
      if (isSpawnFailure(answer)) {
        ctx.log(`terminal: could not start a shell (${answer.failed}): ${answer.detail}`, 'warn');
      }
      return answer;
    });
    ctx.ipc.handle('checkTyped', (payload) => service.checkTyped(parseCheckTyped(payload)));
    ctx.ipc.handle('typed', (payload, windowId) => service.typed(parseSession(payload, 'typed'), windowId));
    ctx.ipc.handle('locate', async (payload) => locateFile(parseLocate(payload), (await ctx.vault.listVaults()).filter((vault) => vault.exists)));
    ctx.ipc.handle('write', (payload, windowId) => service.write(parseWrite(payload), windowId));
    ctx.ipc.handle('resize', (payload, windowId) => service.resize(parseResize(payload), windowId));
    ctx.ipc.handle('ack', (payload, windowId) => service.ack(parseAck(payload), windowId));
    ctx.ipc.handle('kill', (payload, windowId) => service.kill(parseSession(payload, 'kill'), windowId));
    ctx.ipc.handle('busy', (payload, windowId) => service.busy(parseSession(payload, 'busy'), windowId));
    // Asked before panes close.
    ctx.ipc.handle('closing', (payload, windowId) => {
      const { sessionIds } = parseClosing(payload);
      return programs.count(registry.ownedBy(windowId).filter((id) => sessionIds.includes(id)));
    });
    ctx.ipc.handle('layout', (payload, windowId) => {
      watch(windowId);
      return page.tell(windowId, parseLayout(payload));
    });
    ctx.ipc.handle('kept', async (_payload, windowId) => {
      await Promise.all([page.settled, back]);
      registry.moveTo(NO_WINDOW, windowId);
      kept.moveTo(NO_WINDOW, windowId);
      watch(windowId);
      const workspaces = await ctx.vault.listWorkspaces();
      return kept.of(windowId, workspaces.find(({ active }) => active)?.id ?? null, workspaces.filter(({ notes }) => notes !== 'only').map(({ id }) => id));
    });
    ctx.ipc.handle('endKept', async (_payload, windowId) => {
      await Promise.all(kept.forgetWindow(windowId).filter((id) => registry.has(id)).map((id) => sessionEnd.end(id)));
    });
    ctx.ipc.handle('adopt', (payload, windowId) => {
      const request = parseAdopt(payload);
      watch(windowId);
      return kept.adopt(request, windowId);
    });

    registerQuit(ctx, quit);
    ctx.app.onWillQuit(() => {
      if (host.outlives) {
        endShells(); // only lets go: Drey Service ends them, or keeps them
      } else {
        // A run's tree first (a window a build opened is no console process), then every shell with the host.
        endBeforeQuit(runs, quit.agreed, endShells);
      }
    });
  },

  deactivate() {
    endShells();
    endShells = () => undefined;
  },
};

export default plugin;
