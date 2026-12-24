import type {
  ActionReply,
  ComponentAction,
  LogLine,
  RunAction,
  ServiceSnapshot,
  ServiceWindowApi,
  ServiceWindowEvent,
  ServiceWindowTab,
  SessionRun,
  StreamEvent,
} from '../../../../../shared/service-window/contract';
import { DEMO_INSTRUCTION, DEMO_SESSION, demoLog, demoRuns, demoSnapshot, demoStream } from './demo-data';

const OK: ActionReply = { ok: true };

/** The bridge stand-in for a plain browser and for specs: the sample data, actions that succeed. */
export class DemoServiceWindowApi implements ServiceWindowApi {
  readonly calls: string[] = [];

  snapshot(): Promise<ServiceSnapshot> {
    return Promise.resolve(demoSnapshot());
  }

  runs(): Promise<readonly SessionRun[]> {
    return Promise.resolve(demoRuns());
  }

  stream(key: string): Promise<readonly StreamEvent[]> {
    return Promise.resolve(key === DEMO_SESSION ? demoStream() : []);
  }

  instruction(key: string): Promise<string | null> {
    return Promise.resolve(key === DEMO_SESSION ? DEMO_INSTRUCTION : null);
  }

  logTail(): Promise<readonly LogLine[]> {
    return Promise.resolve(demoLog());
  }

  component(id: string, action: ComponentAction): Promise<ActionReply> {
    this.calls.push(`component:${id}:${action}`);
    return Promise.resolve(OK);
  }

  run(key: string, action: RunAction, text?: string): Promise<ActionReply> {
    this.calls.push(`run:${key}:${action}${text === undefined ? '' : `:${text}`}`);
    return Promise.resolve(OK);
  }

  copyAttachCommand(key: string): Promise<ActionReply> {
    this.calls.push(`copy:${key}`);
    return Promise.resolve(OK);
  }

  openWorktree(key: string): Promise<ActionReply> {
    this.calls.push(`worktree:${key}`);
    return Promise.resolve(OK);
  }

  openDrey(): Promise<void> {
    this.calls.push('openDrey');
    return Promise.resolve();
  }

  quitService(): Promise<ActionReply> {
    this.calls.push('quit');
    return Promise.resolve(OK);
  }

  windowControl(action: 'minimize' | 'maximize' | 'close'): void {
    this.calls.push(`window:${action}`);
  }

  onEvent(_listener: (event: ServiceWindowEvent) => void): () => void {
    return () => undefined;
  }

  onShowTab(_listener: (tab: ServiceWindowTab) => void): () => void {
    return () => undefined;
  }
}
