// i18n: catalog
import { Injectable, computed, inject, signal } from '@angular/core';
import { isGithubPlace, isVersion, packageOfPlace } from '../../../../shared/agent-plugins';
import { isTooLong, parseSkill } from '../../../../shared/skills';
import type { AgentPluginLook, AgentPluginPick, AgentPluginView } from '../../../../shared/ipc/agent-plugins';
import type { SkillView } from '../../../../shared/ipc/skills';
import { visibleLine } from '../../../../shared/visible-text';
import { I18nService } from '../../i18n';
import { SkillListService } from '../../skill-list';
import { changesOf } from '../plugin-folders/folder-content';
import { PluginFolders } from '../plugin-folders/plugin-folders.service';

/** What the list says of a skill that is no file of his own. */
export interface SourceRow {
  readonly version: string;
  /** That something newer lies there, or why nobody knows. */
  readonly news: string;
  /** The news are about this skill: he can look at them. */
  readonly changed: boolean;
}

/** The skills of the list that came from GitHub or with a plugin of Drey's own: adding, reading, switching them (ADR-0235). */
@Injectable({ providedIn: 'root' })
export class SkillSources {
  private readonly folders = inject(PluginFolders);
  private readonly list = inject(SkillListService);
  private readonly i18n = inject(I18nService);

  /** The field for the address is open. */
  readonly asking = signal(false);
  readonly address = signal('');
  readonly reading = signal(false);
  /** Why the last press came to nothing. */
  readonly fault = signal('');
  private readonly views = computed(() => new Map(this.folders.views().map((view) => [view.agreed.name, view])));

  /** He opens the list: that is when GitHub is asked for newer versions, and nothing else does. */
  async load(): Promise<void> {
    await this.folders.load();
    await window.dreyApi?.askForSkillNews?.().catch(() => undefined);
  }

  ask(): void {
    this.fault.set('');
    this.address.set('');
    this.asking.update((open) => !open);
  }

  /** Null: a skill of his own, or of a folder he connected. */
  rowOf(skill: SkillView): SourceRow | null {
    const name = packageOfPlace(skill.vaultId);
    const view = name === null ? undefined : this.views().get(name);
    if (view === undefined) {
      return name === null || skill.state !== 'draft' ? null : { version: visibleLine(skill.from ?? ''), news: '', changed: false };
    }
    const { agreed, now } = view;
    if (agreed.origin === undefined) {
      return null;
    }
    const version = visibleLine([agreed.title, agreed.version ?? ''].join(' ').trim());
    if (now.kind === 'unread') {
      return { version, news: agreed.origin.kind === 'github' ? this.folders.reasonOf(now.finding) : '', changed: false };
    }
    const changed = now.kind === 'changed' && isAbout(view, now.look, skill.path);
    return { version, news: changed ? this.newsOf(now.look) : '', changed };
  }

  /** Reads what lies at the address he typed, and shows it before anything of it counts. */
  async show(address: string, from: EventTarget | null): Promise<void> {
    await this.looking(address, (look) => {
      const view = this.views().get(look.folder);
      if (view === undefined) {
        this.asking.set(false);
        return this.folders.open({ kind: 'add', look }, from);
      }
      const { title, skills } = changesOf(view.agreed, look.content);
      if (title === null && skills.length === 0) {
        return this.fault.set(this.i18n.t('settings.skills.github.there', { name: visibleLine(view.agreed.title) }));
      }
      this.asking.set(false);
      this.folders.open({ kind: 'changes', agreed: view.agreed, look }, from);
    });
  }

  /** The text in force, or of a plugin's skill that Pia was not given the one the plugin has. */
  async open(skill: SkillView, from: EventTarget | null): Promise<void> {
    const name = packageOfPlace(skill.vaultId)!;
    const agreed = this.views().get(name)?.agreed;
    if (agreed !== undefined) {
      return this.folders.open({ kind: 'skill', content: agreed, path: skill.path, ...(isGithubPlace(name) ? { source: name } : {}) }, from);
    }
    await this.looking(name, ({ content }) => this.folders.open({ kind: 'skill', content, path: skill.path }, from));
  }

  showChanges(skill: SkillView, from: EventTarget | null): void {
    const view = this.views().get(packageOfPlace(skill.vaultId)!);
    if (view?.now.kind === 'changed') {
      this.folders.open({ kind: 'changes', agreed: view.agreed, look: view.now.look }, from);
    }
  }

  /** A plugin's skill is shown before the switch goes on for the first time. */
  async switch(skill: SkillView, on: boolean, from: EventTarget | null): Promise<void> {
    const name = packageOfPlace(skill.vaultId);
    if (name === null || skill.state !== 'draft') {
      return this.list.setByItself(skill, on);
    }
    await this.looking(name, (look) => this.folders.open(isTooLong(parseSkill(skill.path, look.content.skills[0]!.text).body) ? { kind: 'skill', content: look.content, path: skill.path } : { kind: 'add', look }, from));
  }

  private newsOf({ content }: AgentPluginLook): string {
    const named = content.origin?.kind === 'github' && isVersion(content.origin.ref);
    return named ? this.i18n.t('settings.skills.version.out', { version: visibleLine(content.version ?? '') }) : this.i18n.t('settings.skills.version.news');
  }

  private async looking(at: string, then: (look: AgentPluginLook) => void): Promise<void> {
    this.fault.set('');
    this.reading.set(true);
    try {
      const read: AgentPluginPick | undefined = await window.dreyApi?.lookAtSkills?.(at);
      if (read?.kind === 'look') {
        then(read.look);
      } else if (read?.kind === 'refused') {
        this.fault.set(this.i18n.t('settings.folders.refused', { at: visibleLine(read.finding.at), reason: this.folders.reasonOf(read.finding) }));
      }
    } catch (error) {
      this.fault.set(this.i18n.t('settings.folders.failed', { reason: error instanceof Error ? error.message : String(error) }));
    } finally {
      this.reading.set(false);
    }
  }
}

/** News stand at the skills they are about; where none he has differs, at all of the source. */
function isAbout({ agreed }: AgentPluginView, look: AgentPluginLook, path: string): boolean {
  const changed = new Set(changesOf(agreed, look.content).skills.map((skill) => skill.path));
  return changed.has(path) || !agreed.skills.some((skill) => changed.has(skill.path));
}
