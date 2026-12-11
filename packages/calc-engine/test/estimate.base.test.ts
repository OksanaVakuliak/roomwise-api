import { describe, expect, it } from 'vitest';
import { estimate, type PricingData } from '../src';
import {
  CATEGORY,
  fullConfiguration,
  PRODUCT,
  partialConfiguration,
  RULE,
  room,
  scopeData,
  select,
} from './fixtures/scope';

const baseRule = scopeData.rules.find((rule) => rule.id === RULE.baseScreed);
const objectRule = scopeData.rules.find((rule) => rule.id === RULE.balconyTile);

if (baseRule === undefined || objectRule === undefined) {
  throw new Error('fixture rules missing');
}

const withRules = (rules: PricingData['rules']): PricingData => ({
  ...scopeData,
  rules,
});

const sectionOf = (result: ReturnType<typeof estimate>, section: string) =>
  result.lines.filter((line) => line.section === section);

describe('estimate BASE section', () => {
  it('omits a BASE line with zero sum and OK status', () => {
    const result = estimate(
      fullConfiguration(),
      withRules([{ ...baseRule, costFormula: '0' }]),
    );
    expect(sectionOf(result, 'BASE')).toEqual([]);
  });

  it('keeps a priced BASE line', () => {
    const result = estimate(
      fullConfiguration(),
      withRules([{ ...baseRule, costFormula: 'totalArea * 2' }]),
    );
    const [line] = sectionOf(result, 'BASE');
    expect(line?.id).toBe(`BASE:${baseRule.id}`);
    expect(line?.amountCents).toBe(12000);
  });

  it('keeps a BASE line that failed', () => {
    const result = estimate(
      fullConfiguration(),
      withRules([{ ...baseRule, costFormula: 'unknownVariable' }]),
    );
    const [line] = sectionOf(result, 'BASE');
    expect(line?.status).toBe('ERROR');
    expect(result.incomplete).toBe(true);
  });

  it('has no BASE lines in a partial renovation', () => {
    const result = estimate(
      partialConfiguration(),
      withRules([{ ...baseRule, costFormula: '100' }]),
    );
    expect(sectionOf(result, 'BASE')).toEqual([]);
    expect(sectionOf(result, 'OBJECT')).toEqual([]);
  });

  it('keeps a non-base OBJECT rule in the OBJECT section', () => {
    const result = estimate(
      partialConfiguration({ balconyAreaSqm: 5, balconyTiles: true }),
      withRules([{ ...objectRule, costFormula: '50' }]),
    );
    const [line] = sectionOf(result, 'OBJECT');
    expect(line?.id).toBe(`OBJECT:${objectRule.id}`);
    expect(sectionOf(result, 'BASE')).toEqual([]);
  });

  it('puts BASE lines before OBJECT lines', () => {
    const result = estimate(
      fullConfiguration({ balconyAreaSqm: 5, balconyTiles: true }),
      withRules([
        { ...objectRule, costFormula: '50' },
        { ...baseRule, costFormula: '100' },
      ]),
    );
    expect(
      result.lines
        .map((line) => line.section)
        .filter((section) => section === 'BASE' || section === 'OBJECT'),
    ).toEqual(['BASE', 'OBJECT']);
  });
});

describe('estimate BASE section surface preparation', () => {
  const withCeilingPrep = (
    surfacePrep: 'FULL' | 'PUTTY' | 'NONE',
  ): PricingData => ({
    ...scopeData,
    rules: [
      { ...baseRule, costFormula: 'roomsPlasterCeilingArea * 10' },
      {
        ...baseRule,
        id: '00000000-0000-4000-8000-0000000000a1',
        costFormula: 'roomsPuttyCeilingArea * 10',
      },
    ],
    materialTypes: [
      ...scopeData.materialTypes,
      { id: 'mt-ceiling', code: 'CEILING', surfacePrep },
    ],
    products: scopeData.products.map((item) =>
      item.id === PRODUCT.ceiling
        ? { ...item, materialTypeId: 'mt-ceiling' }
        : item,
    ),
  });
  const configuration = fullConfiguration({
    rooms: [
      room('bedroom', {
        selections: [select(CATEGORY.ceiling, PRODUCT.ceiling)],
      }),
    ],
  });
  const amounts = (surfacePrep: 'FULL' | 'PUTTY' | 'NONE') =>
    sectionOf(
      estimate(configuration, withCeilingPrep(surfacePrep)),
      'BASE',
    ).map((line) => line.amountCents);

  it('charges both ceiling lines for a full preparation', () => {
    expect(amounts('FULL')).toEqual([12000, 12000]);
  });

  it('charges only putty for a putty preparation', () => {
    expect(amounts('PUTTY')).toEqual([12000]);
  });

  it('charges nothing for a ceiling without preparation', () => {
    expect(amounts('NONE')).toEqual([]);
  });
});
