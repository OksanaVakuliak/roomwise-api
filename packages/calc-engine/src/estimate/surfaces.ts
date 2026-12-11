import type {
  EstimateLine,
  EstimateMessage,
  LineComponent,
  PricingData,
  PricingRule,
  RoomConfiguration,
} from '../schemas';
import type { ObjectVariables } from '../variables';
import { prepSharesOn, roomVariables, surfaceAreaOf } from '../variables';
import { componentCents, failedLine, MAX_LINE_CENTS, outOfRange } from './line';
import { type FormulaOutcome, runNumericFormula } from './run-formula';

type Surface = 'FLOOR' | 'WALLS' | 'CEILING';

function surfaceRuleOf(
  data: PricingData,
  surface: Surface,
): PricingRule | undefined {
  return data.rules
    .filter((rule) => rule.level === 'SURFACE' && rule.surface === surface)
    .sort((a, b) => a.sortOrder - b.sortOrder)[0];
}

function failedWith(line: EstimateLine, error: EstimateMessage): EstimateLine {
  return failedLine(
    {
      id: line.id,
      section: line.section,
      roomClientId: line.roomClientId,
      categoryId: line.categoryId,
      productId: line.productId,
      ruleId: line.ruleId,
      warnings: line.warnings,
    },
    'ERROR',
    error,
  );
}

function withComponents(
  line: EstimateLine,
  added: readonly LineComponent[],
): EstimateLine {
  const components = [...(line.components ?? []), ...added];
  const amountCents = components.reduce(
    (sum, item) => sum + item.amountCents,
    0,
  );
  if (amountCents > MAX_LINE_CENTS) {
    return failedWith(line, outOfRange());
  }
  return { ...line, components, amountCents };
}

const SPLIT_TOLERANCE = 1e-9;

function prepComponents(
  ruleId: string,
  totalCents: number,
  total: number,
  plaster: FormulaOutcome,
  putty: FormulaOutcome,
): LineComponent[] {
  const whole: LineComponent[] = [
    { kind: 'PREP', ruleId, amountCents: totalCents },
  ];
  if (!plaster.ok || !putty.ok || total <= 0) {
    return whole;
  }
  const separable =
    plaster.value >= 0 &&
    putty.value >= 0 &&
    Math.abs(plaster.value + putty.value - total) <=
      SPLIT_TOLERANCE * Math.max(1, total);
  const plasterCents = separable ? componentCents(plaster.value) : null;
  if (plasterCents === null || plasterCents > totalCents) {
    return whole;
  }
  return [
    { kind: 'PREP', ruleId, amountCents: plasterCents, prepPart: 'PLASTER' },
    {
      kind: 'PREP',
      ruleId,
      amountCents: totalCents - plasterCents,
      prepPart: 'PUTTY',
    },
  ];
}

export function applySurfacePrep(
  data: PricingData,
  room: RoomConfiguration,
  lines: readonly EstimateLine[],
  objectScope: ObjectVariables,
): EstimateLine[] {
  const result = [...lines];
  const variables = {
    ...roomVariables(room),
    ...objectScope,
  };
  const surfaces = new Map<Surface, number[]>();
  lines.forEach((line, index) => {
    const category = data.categories.find(
      (item) => item.id === line.categoryId,
    );
    if (
      line.status === 'OK' &&
      category !== undefined &&
      category.surface !== 'NONE'
    ) {
      const surface = category.surface;
      surfaces.set(surface, [...(surfaces.get(surface) ?? []), index]);
    }
  });
  for (const [surface, indexes] of surfaces) {
    const rule = surfaceRuleOf(data, surface);
    if (rule === undefined) {
      continue;
    }
    const surfaceArea = surfaceAreaOf(variables, surface);
    const shares = prepSharesOn(data, room, surface);
    const scope = {
      ...variables,
      surfaceArea,
      puttyRequired: shares.putty > 0,
      puttyArea: surfaceArea * shares.putty,
      plasterArea: surfaceArea * shares.plaster,
    };
    const run = (overrides: Partial<typeof scope>) =>
      runNumericFormula(rule.costFormula, {
        variables: { ...scope, ...overrides },
        coefficients: data.coefficients,
      });
    const outcome = run({});
    const cents = outcome.ok ? componentCents(outcome.value) : null;
    const carrierCategoryId = lines[indexes[0] as number]?.categoryId ?? null;
    indexes.forEach((index, position) => {
      const line = lines[index] as EstimateLine;
      if (!outcome.ok || cents === null) {
        result[index] = failedWith(
          line,
          outcome.ok ? outOfRange() : outcome.error,
        );
        return;
      }
      result[index] = withComponents(
        line,
        position === 0
          ? prepComponents(
              rule.id,
              cents,
              outcome.value,
              run({ puttyRequired: false, puttyArea: 0 }),
              run({ plasterArea: 0 }),
            )
          : [
              {
                kind: 'PREP',
                ruleId: rule.id,
                amountCents: 0,
                sharedWithCategoryId: carrierCategoryId ?? undefined,
              },
            ],
      );
    });
  }
  return result;
}
