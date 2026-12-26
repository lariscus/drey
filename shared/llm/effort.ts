/** How much a model thinks and writes for one answer. Only the levels that every model with such a setting takes. */
export const EFFORT_LEVELS = ['low', 'medium', 'high'] as const;

export type EffortLevel = (typeof EFFORT_LEVELS)[number];

export const isEffortLevel = (value: unknown): value is EffortLevel => EFFORT_LEVELS.some((level) => level === value);

/**
 * How the active connection takes a level: `default`, the caller may name one on every call; `picked`, only one the
 * owner chose, since nobody knows what the server makes of it.
 */
export type EffortUse = 'default' | 'picked';
