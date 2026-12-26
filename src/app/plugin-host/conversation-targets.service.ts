import { Injectable } from '@angular/core';
import type {
  ConversationTarget,
  ConversationTargetProvider,
  Unsubscribe,
} from '../../../shared/plugin-api/renderer';

interface Registration {
  readonly pluginId: string;
  readonly provider: ConversationTargetProvider;
  readonly unsubscribe: Unsubscribe;
}

/**
 * The registry behind `conversations.*` (SDK 1.41): plugins offer
 * conversation targets, the Assistant lists them. The base attaches no
 * meaning to a target -- it only collects the providers, fans out their
 * change notices and hands an owner's `select` to the Assistant (SDK 1.67).
 */
@Injectable({ providedIn: 'root' })
export class ConversationTargetsService {
  private readonly registrations: Registration[] = [];
  private readonly targetListeners = new Set<() => void>();
  private readonly selectListeners = new Set<(targetId: string, topic?: string, chat?: string | null) => void>();
  /** A `select` nobody heard yet (the Assistant is not up): the first listener gets it. */
  private pendingSelect: { readonly targetId: string; readonly topic?: string; readonly chat?: string | null } | null = null;
  /** Target ids outside their plugin's namespace, logged once each (review of req-943). */
  private readonly refused = new Set<string>();

  register(pluginId: string, provider: ConversationTargetProvider): Unsubscribe {
    const unsubscribe = provider.onChange(() => this.fire(this.targetListeners));
    const registration: Registration = { pluginId, provider, unsubscribe };
    this.registrations.push(registration);
    this.fire(this.targetListeners);
    return () => {
      const at = this.registrations.indexOf(registration);
      if (at < 0) {
        return;
      }
      this.registrations.splice(at, 1);
      registration.unsubscribe();
      this.fire(this.targetListeners);
    };
  }

  /**
   * A registration's targets in its plugin's namespace (`<plugin id>.<name>`, review of req-943), as card renderers are:
   * a target id outside it is refused and logged, so no plugin can stand in for another's target — a renderer bound to
   * that target would draw its cards and act through it.
   */
  private ownTargets(registration: Registration): readonly ConversationTarget[] {
    return registration.provider.targets().filter((target) => {
      if (target.id.startsWith(`${registration.pluginId}.`) && target.id.length > registration.pluginId.length + 1) {
        return true;
      }
      if (!this.refused.has(target.id)) {
        this.refused.add(target.id);
        console.warn(`conversation target "${target.id}" of plugin "${registration.pluginId}" refused: its id must start with "${registration.pluginId}."`);
      }
      return false;
    });
  }

  /** Every target, in registration order; the first registration of an id wins. For the base alone: a target's conversation is read and driven by its owner and the panel. */
  targets(): readonly ConversationTarget[] {
    const seen = new Set<string>();
    const out: ConversationTarget[] = [];
    for (const registration of this.registrations) {
      for (const target of this.ownTargets(registration)) {
        if (!seen.has(target.id)) {
          seen.add(target.id);
          out.push(target);
        }
      }
    }
    return out;
  }

  /** The plugin that registered target `targetId` (the first registration of an id wins); null = none does. */
  ownerOf(targetId: string): string | null {
    for (const registration of this.registrations) {
      if (this.ownTargets(registration).some((target) => target.id === targetId)) {
        return registration.pluginId;
      }
    }
    return null;
  }

  /** What a target says of itself changed without its provider (the assistant's name): whoever lists targets reads them again. */
  refresh(): void {
    this.fire(this.targetListeners);
  }

  onTargetsChange(listener: () => void): Unsubscribe {
    this.targetListeners.add(listener);
    return () => this.targetListeners.delete(listener);
  }

  /** `conversations.select` (SDK 1.67): the owner's choice of a target, handed to whoever listens; `chat` (SDK 1.174): one of its chats, null = a new one. */
  select(targetId: string, topic?: string, chat?: string | null): void {
    if (this.selectListeners.size === 0) {
      this.pendingSelect = { targetId, ...(topic === undefined ? {} : { topic }), ...(chat === undefined ? {} : { chat }) };
      return;
    }
    for (const listener of [...this.selectListeners]) {
      try {
        listener(targetId, topic, chat);
      } catch {
        // A listener's failure never stops the others.
      }
    }
  }

  onSelect(listener: (targetId: string, topic?: string, chat?: string | null) => void): Unsubscribe {
    this.selectListeners.add(listener);
    const kept = this.pendingSelect;
    this.pendingSelect = null;
    if (kept !== null) {
      listener(kept.targetId, kept.topic, kept.chat);
    }
    return () => this.selectListeners.delete(listener);
  }

  private fire(listeners: Set<() => void>): void {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // A listener's failure never stops the others.
      }
    }
  }
}
