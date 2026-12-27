import { Injectable } from '@angular/core';

/** What the service reads of the host: the vault registry of the workspace in front. */
export interface TurnVaultsPorts {
  listVaults(): Promise<readonly { readonly id: string }[]>;
}

/**
 * The vaults a conversation turn reaches (`TurnRequest.vaults`, SDK 1.185 `api.conversations.turnVaults`): every vault
 * of the workspace in front. The Vault chip that chose among them was removed (owner, 2026-12-20): a model searches the
 * vaults with its tools, and inside a workspace its access card decides what it reads. An unreadable registry opens
 * no vault — never every vault — or, `strict`, rejects so the turn says so.
 */
@Injectable({ providedIn: 'root' })
export class TurnVaultsService {
  private ports: TurnVaultsPorts = { listVaults: () => window.dreyApi.listVaults() };

  /** Specs hand the registry in; the app reads the base's. */
  usePorts(ports: TurnVaultsPorts): void {
    this.ports = ports;
  }

  async vaults(options: { readonly strict?: boolean } = {}): Promise<readonly string[]> {
    try {
      return [...new Set((await this.ports.listVaults()).map((entry) => entry.id))];
    } catch (error) {
      if (options.strict === true) {
        throw new Error(`The list of folders could not be read: ${error instanceof Error ? error.message : String(error)}`);
      }
      return [];
    }
  }
}
