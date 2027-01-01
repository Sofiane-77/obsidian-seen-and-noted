// What was read from JSON, before its shape is known

export type Json = Record<string, unknown>;

export const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

export const toObjects = (value: unknown): Json[] => Array.isArray(value) ? value.filter(isObject) : [];
