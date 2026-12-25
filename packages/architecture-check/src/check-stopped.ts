/** What the command ends with. A program that ends in any other way than 0 refuses the change. */
export const EXIT = { agrees: 0, differs: 1, not_proven: 2, could_not_run: 3 } as const;
export type Verdict = keyof typeof EXIT;

/** There is no comparison. `not_proven`: the call was right, but the repository does not give what it takes. */
export class CheckStopped extends Error {
  constructor(
    readonly verdict: 'not_proven' | 'could_not_run',
    message: string,
  ) {
    super(message);
    this.name = 'CheckStopped';
  }
}
