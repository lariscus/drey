/**
 * Several status rounds can run at once: each takes a list of the vaults, then asks git for a while. This says what
 * a round may still keep when it is done, so an older one never brings back a picture that is no longer true.
 */
export class StatusRounds {
  private begun = 0;
  private forgotten = 0;
  private readonly keptBy = new Map<string, number>();

  /** A new round; the later one has the higher number. */
  begin(): number {
    this.begun += 1;
    return this.begun;
  }

  /** Where the vaults sit and what was found below them has been thrown away: what is being looked up now is old. */
  forget(): void {
    this.forgotten += 1;
  }

  /** Taken before a look-up starts, asked when it ends: may its result be kept for the rounds that follow? */
  lookUp(): () => boolean {
    const at = this.forgotten;
    return () => at === this.forgotten;
  }

  /** The round is done with this vault. False when a later round has already said how it stands. */
  keeps(round: number, vaultId: string): boolean {
    if ((this.keptBy.get(vaultId) ?? 0) > round) {
      return false;
    }
    this.keptBy.set(vaultId, round);
    return true;
  }
}
