import type { SecretSetting, ServicePart } from '../../../shared/plugin-api/service-part';
import { partPrefixOf } from './part-settings';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A secret is a non-empty string; a cleared one (`null`, `''`) is none. */
const isFilled = (value: unknown): boolean => typeof value === 'string' && value.trim() !== '';

/** What the parts keep secret, by the keys the shared file would hold them under. */
export function secretsOf(parts: readonly Pick<ServicePart, 'id' | 'ownsHome' | 'secrets'>[]): readonly SecretSetting[] {
  return parts.flatMap((part) => (part.secrets ?? []).map((secret) => ({ ...secret, key: partPrefixOf(part) + secret.key })));
}

/**
 * The settings that live in the service's memory only (D-248, option A, owner 2026-12-17). The parts name them, the
 * store applies them on every read and every write, so no writer can put one on disk. Drey hands them over again
 * whenever it connects.
 */
export class SecretSettings {
  constructor(private readonly secrets: readonly SecretSetting[]) {}

  /** Whether `key` carries a secret, as its whole value or in a field. */
  carries(key: string): boolean {
    return this.secrets.some((secret) => secret.key === key);
  }

  /** Whether the data holds one (left by an older version). */
  heldBy(data: Readonly<Record<string, unknown>>): boolean {
    return this.secrets.some(({ key, field }) => {
      const value = data[key];
      return field === undefined ? isFilled(value) : isRecord(value) && isFilled(value[field]);
    });
  }

  /** The data as the file may hold it, a copy. */
  without(data: Readonly<Record<string, unknown>>): Record<string, unknown> {
    const out: Record<string, unknown> = { ...data };
    for (const { key, field } of this.secrets) {
      const value = out[key];
      if (field === undefined) {
        delete out[key];
      } else if (isRecord(value)) {
        const { [field]: _secret, ...rest } = value;
        out[key] = rest;
      }
    }
    return out;
  }
}
