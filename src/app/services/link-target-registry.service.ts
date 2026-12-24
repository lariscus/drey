import { Injectable, inject, signal } from '@angular/core';
import type { LinkTargetClaim, LinkTargetContrib, Unsubscribe } from '../../../shared/plugin-api/renderer';
import { LogService } from './log.service';

/**
 * The link-target seam (SDK 1.200): a plugin can say what a `[[name]]` opens
 * that is no note, a ticket's id for one. Asked after the vault's notes and
 * files and before a note is created; the first plugin that claims the name
 * wins. The file counterpart is `FileOpenerRegistry`.
 */
@Injectable({ providedIn: 'root' })
export class LinkTargetRegistry {
  private readonly log = inject(LogService);
  private readonly contribs: LinkTargetContrib[] = [];
  private readonly changes = signal(0);
  /** The plugins whose failure is in the log: a claim runs for every link drawn. */
  private readonly failed = new WeakSet<LinkTargetContrib>();

  /** Moves when a plugin registers or goes: links on screen are looked up again. */
  readonly revision = this.changes.asReadonly();

  register(contrib: LinkTargetContrib): Unsubscribe {
    this.contribs.push(contrib);
    this.changes.update((n) => n + 1);
    return () => {
      const index = this.contribs.indexOf(contrib);
      if (index !== -1) {
        this.contribs.splice(index, 1);
        this.changes.update((n) => n + 1);
      }
    };
  }

  /** What a plugin opens for this name, or null when none claims it. One that throws is passed over. */
  claim(target: string): LinkTargetClaim | null {
    const name = target.trim();
    if (name === '') {
      return null;
    }
    for (const contrib of this.contribs) {
      try {
        const claim = contrib.claim(name);
        if (claim != null) {
          return claim;
        }
      } catch (error) {
        if (!this.failed.has(contrib)) {
          this.failed.add(contrib);
          this.log.record('error', `plugin link target failed for ${name}: ${String(error)}`);
        }
      }
    }
    return null;
  }
}
