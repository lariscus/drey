import { Injectable, computed, inject, signal } from '@angular/core';
import { I18nService } from '../i18n';
import type { WorkspaceStateReport, WorkspaceStateReports } from '../../../shared/plugin-api/workspace-states';

/** The mark a workspace carries: what waits for the owner stands before what runs. */
export type WorkspaceMarkKind = 'waiting' | 'running';

/** What the plugins report of one workspace, put together: a list of details per mark, null = no such mark. */
export interface WorkspaceMarks {
  readonly waiting: readonly string[] | null;
  readonly running: readonly string[] | null;
}

const QUIET: WorkspaceMarks = { waiting: null, running: null };

/** The one mark that is drawn of them; null draws nothing. */
export function markOf(marks: WorkspaceMarks): WorkspaceMarkKind | null {
  return marks.waiting !== null ? 'waiting' : marks.running !== null ? 'running' : null;
}

/** The details of one mark, over every plugin; null when none reports it. */
function details(reports: readonly WorkspaceStateReport[], kind: WorkspaceMarkKind): readonly string[] | null {
  const said = reports.map((report) => report[kind]).filter((text): text is string => typeof text === 'string');
  return said.length === 0 ? null : said.map((text) => text.trim()).filter((text) => text !== '');
}

/**
 * Where something runs or waits, per workspace, as the plugins report it (`ui.reportWorkspaceStates`, SDK 1.223,
 * ADR-0149). The base does not know what it is about. A plugin's report stands until its next one or its end.
 */
@Injectable({ providedIn: 'root' })
export class WorkspaceStatesService {
  private readonly i18n = inject(I18nService);
  private readonly reports = signal<ReadonlyMap<string, WorkspaceStateReports>>(new Map());
  private readonly byWorkspace = computed(() => {
    const reports = [...this.reports().values()];
    const ids = new Set(reports.flatMap((states) => Object.keys(states)));
    return new Map([...ids].map((id) => {
      const own = reports.flatMap((states) => (states[id] === undefined ? [] : [states[id]]));
      return [id, { waiting: details(own, 'waiting'), running: details(own, 'running') }] as const;
    }));
  });

  report(pluginId: string, states: WorkspaceStateReports): void {
    // A copy: what the plugin does with its own object afterwards is no report.
    this.reports.update((all) => new Map(all).set(pluginId, { ...states }));
  }

  clear(pluginId: string): void {
    if (this.reports().has(pluginId)) {
      this.reports.update((all) => new Map([...all].filter(([id]) => id !== pluginId)));
    }
  }

  of(workspaceId: string): WorkspaceMarks {
    return this.byWorkspace().get(workspaceId) ?? QUIET;
  }

  /** One mark in words, `Waiting for you: 1 question`; null when the workspace does not carry it. */
  line(workspaceId: string, kind: WorkspaceMarkKind): string | null {
    const said = this.of(workspaceId)[kind];
    if (said === null) {
      return null;
    }
    const state = this.i18n.t(kind === 'waiting' ? 'workspace.state.waiting' : 'workspace.state.running');
    return said.length === 0 ? state : this.i18n.t('workspace.state.detail', { state, detail: said.join(', ') });
  }
}
