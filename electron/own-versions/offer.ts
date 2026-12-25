import { isNewerVersion } from '../../shared/updates';
import type { HeldBack, VersionPart, VersionReceipt } from '../../shared/own-versions';
import type { PluginManifest } from '../../shared/plugin-api';
import { pluginsStoppedBy, unmetRequirement, type HostVersions } from '../plugin-host';
import type { SdkVersion } from '../updater/release-lookup';
import { labelOf, type Setup } from './setup';

export interface OfferQuestion {
  readonly receipts: readonly VersionReceipt[];
  /** Whether the file of a part lies in the folder of versions. */
  readonly isThere: (part: VersionPart) => Promise<boolean>;
  readonly running: Setup;
  readonly host: HostVersions;
  /** The plugins on the disk, with the versions they have there. */
  readonly manifests: readonly PluginManifest[];
}

export interface Offer {
  readonly receipt: VersionReceipt | null;
  /** The newest version, when it is not offered because these plugins would not run with it. */
  readonly heldBack: HeldBack | null;
}

/** The newest version that may be offered: every part is newer than what runs or the same, and no plugin stops with it. */
export async function findOffer(question: OfferQuestion): Promise<Offer> {
  const newestFirst = question.receipts.filter((receipt) => isStepAhead(receipt, question)).sort((a, b) => Date.parse(b.madeAt) - Date.parse(a.madeAt));
  let heldBack: Offer['heldBack'] = null;
  for (const receipt of newestFirst) {
    if (!(await Promise.all(receipt.parts.map(question.isThere))).every(Boolean)) {
      continue;
    }
    const plugins = stoppedBy(receipt, question);
    if (plugins.length === 0) {
      return { receipt, heldBack };
    }
    heldBack ??= { label: labelOf(receipt), plugins, needsDrey: receipt.parts.every(({ kind }) => kind === 'plugin') };
  }
  return { receipt: null, heldBack };
}

function isStepAhead({ parts }: VersionReceipt, { running, manifests }: OfferQuestion): boolean {
  const steps = parts.map(({ id, kind, version }) => {
    const now = kind === 'program' ? running.drey : (manifests.find((manifest) => manifest.id === id)?.version ?? null);
    return now === null || isNewerVersion(now, version) ? 'newer' : now === version ? 'same' : 'older';
  });
  return steps.includes('newer') && !steps.includes('older');
}

function stoppedBy({ parts }: VersionReceipt, { host, manifests }: OfferQuestion): readonly string[] {
  const program = parts.find(({ kind }) => kind === 'program');
  const next: HostVersions = program === undefined ? host : { sdk: sdkOf(program), drey: program.version };
  const coming = parts.filter(({ kind }) => kind === 'plugin');
  const staying = manifests.filter(({ id }) => !coming.some((part) => part.id === id));
  const unfit = coming.filter((part) => unmetRequirement(manifestOf(part), next) !== null);
  return [...pluginsStoppedBy(staying, host, next), ...unfit.map(({ name }) => name)];
}

function sdkOf({ sdk }: VersionPart): SdkVersion {
  const [major, minor] = sdk.split('.').map(Number);
  return { major: major!, minor: minor! };
}

function manifestOf(part: VersionPart): PluginManifest {
  const { id, name, version, sdk, drey } = part;
  return { id, name, version, apiVersion: sdkOf(part).major, requires: { sdk, ...(drey === undefined ? {} : { drey }) } } as PluginManifest;
}
