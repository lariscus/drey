/**
 * When the owner is asked before code runs in Blender. `blender_execute` asks every time unless the owner chose
 * *Always allow*, `blender_run_script` once per script. Both hold for one connection: the address and the running
 * Blender behind it (`BlenderService.instance`), so another Blender, or the same one started again, asks again, and so
 * does a restart of Drey; there is no lasting switch. A script's subject is its vault, path and content
 * ({@link scriptSubject}), so a changed script is asked again. Pure.
 *
 * A conversation that read *Private* (ADR-0141 rule 3, `bound`) is asked every time: code in Blender can write
 * anywhere. Its answers are not kept, so *Always allow* is not offered then.
 */

export type ApprovalKind = 'execute' | 'script';
export type ApprovalAnswer = 'once' | 'always' | 'deny';

/** What an approval of a script names. `digest`: a hash of the content that will run. */
export function scriptSubject(vaultId: string, path: string, digest: string): string {
  return JSON.stringify([vaultId, path, digest]);
}

export class ApprovalPolicy {
  private connection: string | null = null;
  private executeAllowed = false;
  private readonly scripts = new Set<string>();

  /** Drops every allowance: Blender was gone, so nothing says that what comes back is the same. */
  forget(): void {
    this.connection = null;
    this.executeAllowed = false;
    this.scripts.clear();
  }

  needsAsk(connection: string, kind: ApprovalKind, subject: string, bound = false): boolean {
    if (connection !== this.connection) {
      this.forget();
      this.connection = connection;
    }
    if (bound) {
      return true;
    }
    return kind === 'execute' ? !this.executeAllowed : !this.scripts.has(subject);
  }

  /**
   * Records the owner's answer; true when the code may run on `connection`. It is not kept for a `bound` conversation,
   * nor when another connection took over while the question was open.
   */
  record(connection: string, kind: ApprovalKind, subject: string, answer: ApprovalAnswer, bound = false): boolean {
    if (answer === 'deny') {
      return false;
    }
    if (bound || connection !== this.connection) {
      return true;
    }
    if (kind === 'execute') {
      this.executeAllowed = answer === 'always' || this.executeAllowed;
    } else {
      this.scripts.add(subject);
    }
    return true;
  }
}
