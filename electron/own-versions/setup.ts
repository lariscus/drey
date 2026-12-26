import type { VersionReceipt } from '../../shared/own-versions';

/** One plugin of a setup. */
export interface SetupPlugin {
  readonly name: string;
  readonly version: string;
  /** The hash over the files of its kept package; null while none is kept. */
  readonly hash: string | null;
}

/** What runs together: one Drey with the plugins that come as own versions. */
export interface Setup {
  /** The name of the folder with its settings; every installation has its own. */
  readonly id: string;
  readonly drey: string;
  /** The kept installer of that Drey; null while none is kept. */
  readonly installer: { readonly file: string; readonly sha256: string } | null;
  readonly plugins: Readonly<Record<string, SetupPlugin>>;
  /** The receipt it came with; null for one that was there before. */
  readonly receipt: string | null;
  /** The version as it is called: of Drey, or of the plugin when Drey stayed the same. */
  readonly label: string;
  readonly title: string;
  readonly ticket: string | null;
  /** ISO times: since when it runs, and until when it ran. */
  readonly since: string | null;
  readonly until: string | null;
}

/** A change from one setup to another. It lies in `change.json` until everything of it is done. */
export interface VersionChange {
  readonly id: string;
  readonly kind: 'install' | 'back';
  readonly at: string;
  readonly from: Setup;
  readonly to: Setup;
}

/** What Drey remembers of its versions. */
export interface VersionState {
  readonly running: Setup;
  /** The last one the owner accepted. */
  readonly worked: Setup;
  /** Receipts he went back from: they are not offered at a start any more. */
  readonly left: readonly string[];
  /** Why the last change was not finished; null when it was. */
  readonly problem: string | null;
  /** Whether a part of that change came about. */
  readonly partly?: boolean;
  /** The change whose helper still waits to hear that Drey is up. */
  readonly unreported: string | null;
}

/** One that no receipt describes: it was installed another way. */
export function plainSetup(drey: string, plugins: Setup['plugins'], at: Date): Setup {
  return { id: `drey-${drey}-${at.getTime()}`, drey, installer: null, plugins, receipt: null, label: `Drey ${drey}`, title: '', ticket: null, since: null, until: null };
}

/** Neither the owner's own versions nor an unfinished change of them brought it: it is a Drey that was installed the usual way. */
export const cameAnotherWay = ({ receipt, since }: Setup): boolean => receipt === null && since === null;

export const sameSetup = (one: Pick<Setup, 'id'>, other: Pick<Setup, 'id'>): boolean => one.id === other.id;

/** `now` with the parts of the receipt in it. */
export function withReceipt(now: Setup, receipt: VersionReceipt, at: Date): Setup {
  const program = receipt.parts.find(({ kind }) => kind === 'program');
  const coming = receipt.parts.filter(({ kind }) => kind === 'plugin').map(({ id, name, version }) => [id, { name, version, hash: null }] as const);
  return {
    id: `${receipt.name}-${at.getTime()}`,
    drey: program?.version ?? now.drey,
    installer: program === undefined ? now.installer : { file: program.file, sha256: program.sha256 },
    plugins: { ...now.plugins, ...Object.fromEntries(coming) },
    receipt: receipt.name,
    label: labelOf(receipt),
    title: receipt.title,
    ticket: receipt.ticket,
    since: null,
    until: null,
  };
}

export interface PartsToChange {
  readonly installer: boolean;
  /** Ids. */
  readonly plugins: readonly string[];
}

/** What has to be exchanged to come from one setup to the other. */
export function partsBetween(from: Setup, to: Setup): PartsToChange {
  return {
    installer: from.drey !== to.drey,
    plugins: Object.keys(to.plugins).filter((id) => from.plugins[id]?.version !== to.plugins[id]!.version),
  };
}

export function labelOf({ parts }: Pick<VersionReceipt, 'parts'>): string {
  return `${parts[0]!.name} ${parts[0]!.version}`;
}

/** The plugins of a setup as they are called, without the one its label names already. */
export function pluginLabels({ plugins, label }: Pick<Setup, 'plugins' | 'label'>): readonly string[] {
  return Object.values(plugins)
    .map(({ name, version }) => `${name} ${version}`)
    .filter((one) => one !== label);
}
