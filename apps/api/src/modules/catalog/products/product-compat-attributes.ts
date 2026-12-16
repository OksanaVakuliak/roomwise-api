import type { Prisma } from '../../../generated/prisma/client';

export interface ProductCompatValues {
  moistureResistant: boolean | null;
  maxWeightKgSqm: number | null;
}

export type ProductCompatPatch = {
  [K in keyof ProductCompatValues]?: ProductCompatValues[K] | undefined;
};

export function parseCompatAttributes(value: unknown): ProductCompatValues {
  const source =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const { moistureResistant, maxWeightKgSqm } = source;

  return {
    moistureResistant:
      typeof moistureResistant === 'boolean' ? moistureResistant : null,
    maxWeightKgSqm:
      typeof maxWeightKgSqm === 'number' &&
      Number.isFinite(maxWeightKgSqm) &&
      maxWeightKgSqm > 0
        ? maxWeightKgSqm
        : null,
  };
}

export function hasCompatPatch(patch: ProductCompatPatch): boolean {
  return (
    patch.moistureResistant !== undefined || patch.maxWeightKgSqm !== undefined
  );
}

export function mergeCompatAttributes(
  existing: unknown,
  patch: ProductCompatPatch,
): Prisma.InputJsonObject {
  const current = parseCompatAttributes(existing);
  const moistureResistant =
    patch.moistureResistant !== undefined
      ? patch.moistureResistant
      : current.moistureResistant;
  const maxWeightKgSqm =
    patch.maxWeightKgSqm !== undefined
      ? patch.maxWeightKgSqm
      : current.maxWeightKgSqm;

  return {
    ...(moistureResistant !== null ? { moistureResistant } : {}),
    ...(maxWeightKgSqm !== null ? { maxWeightKgSqm } : {}),
  };
}
