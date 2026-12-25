import type { Ability, DeclarationKind, ImportGap } from './facts';

/** What differs between two trees, in facts and without a judgement. Parts and regions carry names of `PartMap`. */

/** A border that code crosses now and did not before. */
export interface EdgeChange {
  /** The part `from` belongs to: itself, when the border runs between parts. */
  readonly part: string;
  readonly from: string;
  readonly to: string;
  /** False = in types only. */
  readonly runtime: boolean;
  /** One use: `<file> > <file> [<names>]`. */
  readonly at: string;
  /** Every import that crosses it, `<file> > <file>`; absent = not kept. */
  readonly uses?: readonly string[];
  /** How many others already used the target before. */
  readonly others: number;
}

export interface MemberChange {
  readonly name: string;
  readonly before: string;
  readonly after: string;
  /** Whoever used it may go on as before: it only took on more (`shape-growth.ts`). */
  readonly compatible: boolean;
}

/** An exported name that offers something else than before. */
export interface ShapeChange {
  readonly file: string;
  readonly name: string;
  readonly kind: DeclarationKind;
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly changed: readonly MemberChange[];
  /** The other parts and regions that use it or did. */
  readonly parts: readonly string[];
  readonly regions: readonly string[];
  /** It only held values, and now something in it may be called. */
  readonly opened?: true;
}

export interface NewDeclaration {
  readonly file: string;
  readonly name: string;
  readonly kind: DeclarationKind;
  /** The other parts that use it; absent = not looked up. */
  readonly parts?: readonly string[];
  /** An interface or a type that only holds values: nothing in it can be called. What is not known for certain counts as something that can. */
  readonly isData?: true;
}

export interface GoneDeclaration extends NewDeclaration {
  /** The other parts that used it. */
  readonly parts: readonly string[];
}

export interface NewAbility {
  readonly file: string;
  readonly ability: Ability;
  /** Nothing in its region could do this before. */
  readonly first: boolean;
}

export interface NewPackage {
  readonly name: string;
  readonly version: string;
  readonly dev: boolean;
  readonly in: string;
}

/** A package no manifest names any more, as it stood last. */
export type GonePackage = NewPackage;

export interface FormatChange {
  readonly file: string;
  readonly keysNew: readonly string[];
  readonly keysGone: readonly string[];
  readonly placesNew: readonly string[];
}

export interface DecisionChange {
  readonly file: string;
  /** `text`: the decision itself reads differently, its status stands. */
  readonly what: 'new' | 'status' | 'text';
  readonly before: string;
  readonly after: string;
}

export interface TreeChange {
  readonly newParts: readonly string[];
  readonly goneParts: readonly string[];
  readonly newRegions: readonly { readonly part: string; readonly region: string }[];
  readonly partEdges: readonly EdgeChange[];
  /** Borders between regions of one part, or of two parts that already knew each other. */
  readonly regionEdges: readonly EdgeChange[];
  readonly shapes: readonly ShapeChange[];
  readonly added: readonly NewDeclaration[];
  readonly gone: readonly GoneDeclaration[];
  readonly abilities: readonly NewAbility[];
  readonly packages: readonly NewPackage[];
  readonly packagesGone: readonly GonePackage[];
  readonly formats: readonly FormatChange[];
  readonly decisions: readonly DecisionChange[];
  readonly invariants: boolean;
  /** By how much the list of allowed import cycles grew; 0 = it did not. */
  readonly cycles: number;
  readonly ruleFiles: readonly string[];
  /** `docs/architecture/parts-of-code.yaml` reads differently. */
  readonly partsFile: boolean;
  /** It does, but only follows the code: names are other ones, and parts are new or finer. No border between files is gone, no part has the name of another one, and every guard, format and SDK it named is still named. */
  readonly partsFollow?: true;
  /** The file with the owner's rules over the levels, when it reads differently; else null. `compareTrees` does not know where it lies: whoever does fills it in. */
  readonly levelsFile: string | null;
  /** Product files that are new, gone or changed. */
  readonly files: readonly string[];
  readonly unread: Unread;
}

/** What nobody looked at: with any of it, nothing here says that nothing changed. */
export interface Unread {
  /** Connections that lead to no file read and that the same file did not have before. */
  readonly imports: readonly ImportGap[];
  /**
   * Those the same file had before, with the same text: of files that changed, and computed ones a changed file uses. They are told and decide nothing: that such
   * an import leads somewhere is no news. What changed behind it, such as the value a name is made of, nobody sees.
   */
  readonly known: readonly ImportGap[];
  /** Changed files with code that were not read, or not whole. */
  readonly files: readonly string[];
  /** Exported names whose shape could not be read or compared. */
  readonly names: readonly string[];
}

/** Where a file belongs, and what the project says of it. */
export interface FilePlace {
  readonly part: string;
  readonly region: string;
  /** It decides who may do what. */
  readonly guard?: true;
  /** Code of others builds on it, so one user already counts. */
  readonly sdk?: true;
}

/** What the program that compares prints. */
export interface ComparedTrees {
  readonly change: TreeChange;
  /** Every code file the change names. */
  readonly places: Readonly<Record<string, FilePlace>>;
  /** By the name of a part here: what the project calls it after the change, where that is another name. Also a part that keeps its name and could be taken for a region of one of those. */
  readonly called?: Readonly<Record<string, string>>;
  /** With `partsFollow`: the names of parts and regions, before the change and after it, where they differ. */
  readonly renamed?: readonly (readonly [before: string, after: string])[];
}
