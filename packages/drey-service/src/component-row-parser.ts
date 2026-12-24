import type { ServiceComponentRow, ServiceComponentRowState } from '../../../shared/plugin-api/service-part';
import { CheckedReader, given } from './checked-reader';

const STATES: readonly ServiceComponentRowState[] = ['starting', 'running', 'sleeping', 'stopped', 'failed', 'external'];
const MAX_TEXT = 500;
const MAX_PORT = 65_535;

export interface CheckedRow {
  readonly row: ServiceComponentRow;
  readonly problems: readonly string[];
}

/** A component's row as the lock can hold it; a state nobody knows counts as failed. */
export function checkedRow(raw: unknown): CheckedRow {
  const reader = new CheckedReader();
  const row = reader.record(raw, 'a row') ?? {};
  const whole = (key: string, min: number, max: number): number | undefined => (row[key] === undefined ? undefined : reader.whole(row[key], key, min, max));
  return {
    row: {
      state: STATES.find((state) => state === row['state']) ?? reader.bad('state') ?? 'failed',
      detail: reader.optionalText(row['detail'], 'detail', MAX_TEXT) ?? null,
      ...given('port', whole('port', 1, MAX_PORT)),
      ...given('token', reader.optionalText(row['token'], 'token', MAX_TEXT)),
      ...given('pid', whole('pid', 1, Number.MAX_SAFE_INTEGER)),
      ...given('build', reader.optionalText(row['build'], 'build', MAX_TEXT)),
      ...given('count', whole('count', 0, Number.MAX_SAFE_INTEGER)),
    },
    problems: reader.problems,
  };
}
