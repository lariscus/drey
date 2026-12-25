import type ts from 'typescript';
import type { ChannelNames } from './channel-names';
import type { ChannelSides } from './channel-sides';
import type { CodeSymbols } from './code-symbols';
import type { ChannelEnd, ChannelFacts, ChannelRole, CodePlace, UnknownChannelEnd } from './facts';
import { FileImports } from './file-imports';
import type { MemberNames } from './member-names';

/** The methods of Electron's two ends that open or use a channel. */
const ROLES: Readonly<Record<string, Readonly<Record<string, ChannelRole>>>> = {
  ipcMain: { handle: 'answers', handleOnce: 'answers', on: 'answers', once: 'answers', addListener: 'answers' },
  ipcRenderer: { invoke: 'asks', send: 'asks', sendSync: 'asks', postMessage: 'asks', on: 'hears', once: 'hears', addListener: 'hears' },
};
/** Methods that end one, and those that name none. */
const NO_ROLE = /^(remove\w+|off|listenerCount|listeners|eventNames|setMaxListeners|getMaxListeners)$/;
const END = /^electron(?:\/\w+)?\.(ipcMain|ipcRenderer)(?:\.(\w+))?/;
const REQUIRED = /^require\((['"])electron\1\)/;
/** The methods that may be one of a window's page, whatever holds the page or its `ipc`. */
const OF_A_PAGE: Readonly<Record<string, ChannelRole>> = { send: 'tells', postMessage: 'tells', reply: 'tells', handle: 'answers', handleOnce: 'answers', on: 'answers', once: 'answers' };
/** What stands before `.send` when it is a window's page for certain. */
const PAGE = /(^|\.)(webContents|mainFrame|senderFrame)$|\.sender$/;
/** A window's own messaging, for that window alone. */
const PAGE_IPC = /(^|\.)webContents\.ipc$/;
const NAMES_ELECTRON = /['"]electron(\/\w+)?['"]/;

interface Likely {
  readonly call: ts.CallExpression;
  readonly does: ChannelRole;
  /** Its receiver has the name a page has in Electron. */
  readonly isPage: boolean;
  /** It sends, and its file speaks of Electron: an unknown name may be one of a channel. */
  readonly isOpen: boolean;
}

/**
 * Finds the channels of Electron's messaging by a small rule: a method of `ipcMain` or `ipcRenderer` from `electron`;
 * `send` of something called `webContents` and `handle` of its `ipc`; and any other `send` or `handle` that is not of the
 * tree's own code and names a channel a window uses. Of a name that is no constant it says that it is unknown.
 */
export class ChannelReader {
  private readonly ends: { readonly call: ts.CallExpression; readonly does: ChannelRole }[] = [];
  private readonly likely: Likely[] = [];
  private readonly open: UnknownChannelEnd[] = [];

  constructor(
    private readonly typescript: typeof ts,
    private readonly symbols: CodeSymbols,
    private readonly places: MemberNames,
    private readonly sides: ChannelSides,
  ) {}

  read(source: ts.SourceFile): void {
    const t = this.typescript;
    const namesElectron = NAMES_ELECTRON.test(source.text);
    if (!namesElectron && !/\.(send|postMessage|reply|handle|handleOnce|on|once)\(/.test(source.text)) {
      return;
    }
    const imports = new FileImports(t, source);
    const visit = (node: ts.Node): void => {
      if (t.isImportDeclaration(node) || t.isExportDeclaration(node) || t.isTypeNode(node)) {
        return;
      }
      if (t.isCallExpression(node)) {
        this.call(node, imports, namesElectron);
        this.sides.read(node, imports);
      } else if (t.isIdentifier(node) && namesElectron) {
        this.handedOn(node, imports);
      } else if (t.isPropertyAccessExpression(node) && PAGE_IPC.test(plain(node)) && !t.isPropertyAccessExpression(node.parent)) {
        this.open.push({ ...this.places.placeOf(node), does: null, written: textOf(node) });
      }
      t.forEachChild(node, visit);
    };
    visit(source);
  }

  /** Asked once, when every file was read: a name may come from a call in another file. */
  factsOf(names: ChannelNames): ChannelFacts {
    const named: [string, ChannelEnd][] = [];
    const unknown = [...this.open];
    const put = (call: ts.CallExpression, does: ChannelRole, isWanted: (name: string) => boolean, isOpenWanted: boolean): void => {
      const [written] = call.arguments;
      const found = written === undefined ? { names: [], open: [call] } : names.of(written);
      named.push(...found.names.filter(({ name }) => isWanted(name)).map(({ name, at }) => [name, this.endAt(at, call, does)] as [string, ChannelEnd]));
      unknown.push(...(isOpenWanted ? found.open : []).map((node) => ({ ...this.places.placeOf(node), does, written: textOf(node) })));
    };
    this.ends.forEach(({ call, does }) => put(call, does, () => true, true));
    const usedAs = (role: ChannelRole): Set<string> => new Set(named.filter(([, { does }]) => does === role).map(([name]) => name));
    const [heard, asked] = [usedAs('hears'), usedAs('asks')];
    this.likely.forEach(({ call, does, isPage, isOpen }) => put(call, does, (name) => isPage || (does === 'tells' ? heard : asked).has(name), isPage || isOpen));
    return { kinds: ['electron-ipc'], named: byName(named), unknown: once(unknown) };
  }

  private endAt(at: ts.Node, call: ts.CallExpression, does: ChannelRole): ChannelEnd {
    const served = does === 'asks' || does === 'hears' ? this.sides.servedBy(at) : null;
    const answered = does === 'answers' && call.arguments[0] === at ? this.sides.answeredBy(call.arguments[1]) : [];
    return { ...this.places.placeOf(at), does, ...(served === null ? {} : { servedBy: served }), ...(answered.length === 0 ? {} : { answeredBy: answered }) };
  }

  private call(call: ts.CallExpression, imports: FileImports, namesElectron: boolean): void {
    const t = this.typescript;
    const callee = this.symbols.bare(call.expression);
    if (!t.isPropertyAccessExpression(callee)) {
      return;
    }
    const [, end, method] = END.exec(this.electronName(callee, imports)) ?? [];
    if (end !== undefined && method === callee.name.text) {
      this.endOf(call, end, method);
    } else {
      this.ofAPage(call, callee, namesElectron);
    }
  }

  private ofAPage(call: ts.CallExpression, { expression, name }: ts.PropertyAccessExpression, namesElectron: boolean): void {
    const does = Object.hasOwn(OF_A_PAGE, name.text) ? OF_A_PAGE[name.text] : undefined;
    // `child.postMessage(message)` of another process has no channel.
    if (does === undefined || (name.text === 'postMessage' && call.arguments.length < 2) || this.symbols.declarationsOf(name).length > 0) {
      return;
    }
    const isPage = (does === 'tells' ? PAGE : PAGE_IPC).test(plain(expression));
    this.likely.push({ call, does, isPage, isOpen: does === 'tells' && namesElectron });
  }

  private endOf(call: ts.CallExpression, end: string, method: string): void {
    const does = ROLES[end]?.[method];
    if (does !== undefined) {
      this.ends.push({ call, does });
    } else if (!NO_ROLE.test(method)) {
      this.open.push({ ...this.places.placeOf(call), does: null, written: textOf(call.expression) });
    }
  }

  /** `electron.ipcMain.handle` for what an expression names, whatever the file calls it. */
  private electronName(node: ts.PropertyAccessExpression, imports: FileImports): string {
    const t = this.typescript;
    let root: ts.Expression = node;
    while (t.isPropertyAccessExpression(root)) {
      root = root.expression;
    }
    return t.isIdentifier(root) ? (imports.nameOf(root) ?? '') : plain(node).replace(REQUIRED, 'electron');
  }

  /** `register(ipcMain)`: whoever gets it can open channels nobody sees here. */
  private handedOn(node: ts.Identifier, imports: FileImports): void {
    const t = this.typescript;
    const isDeclared = (node.parent as ts.NamedDeclaration).name === node && !t.isShorthandPropertyAssignment(node.parent);
    const [name = '', , method] = END.exec(imports.nameOf(node) ?? '') ?? [];
    if (name === '' || method !== undefined || isDeclared || t.isBindingElement(node.parent)) {
      return;
    }
    this.open.push({ ...this.places.placeOf(node), does: null, written: textOf(node) });
  }
}

const plain = (node: ts.Node): string => node.getText().replace(/[!?\s]/g, '');
const textOf = (node: ts.Node): string => node.getText().replace(/\s+/g, ' ').slice(0, 80);
const placeKey = (one: CodePlace & { readonly does: ChannelRole | null; readonly written?: string }): string => [one.file, String(one.line).padStart(6, '0'), one.does, one.written].join('\n');

function once<T extends CodePlace & { readonly does: ChannelRole | null }>(ends: readonly T[]): T[] {
  return [...new Map(ends.map((one) => [placeKey(one), one])).entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, one]) => one);
}

function byName(ends: readonly (readonly [string, ChannelEnd])[]): Record<string, ChannelEnd[]> {
  const names = [...new Set(ends.map(([name]) => name))].sort();
  const all = new Map(names.map((name) => [name, [] as ChannelEnd[]]));
  ends.forEach(([name, end]) => all.get(name)?.push(end));
  return Object.fromEntries([...all].map(([name, list]) => [name, once(list)]));
}
