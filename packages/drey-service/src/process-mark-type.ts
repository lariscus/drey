/**
 * The recorded process told without a clock (Linux): the number, the computer's start (`boot_id`) and the ticks from
 * there to the process's own start. Its creation time is counted back from the clock, so a jump of the clock moves it.
 * Apart from `process-mark.ts`, which loads Node: the run's record is a type of the phone's bundle too.
 */
export interface ProcessMark {
  readonly pid: number;
  readonly boot: string;
  readonly ticks: number;
}
