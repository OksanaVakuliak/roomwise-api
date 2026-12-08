import type {
  FinishLevel,
  LayerBinding,
  LayerTemplate,
  TemplateLayer,
} from '../../src';
import { RULE } from './scope';

export const FLOOR_TILE_CATEGORY = 'cat-floor-tile';
export const LAMINATE_TYPE = 'mt-laminate';
export const PARQUET_TYPE = 'mt-parquet';
export const VINYL_TYPE = 'mt-vinyl';
export const CARPET_TYPE = 'mt-carpet';

const EVERY_LEVEL: FinishLevel[] = ['ROUGH', 'PRE_FINISH', 'LIVED_IN'];

const layer = (
  key: string,
  hatch: TemplateLayer['hatch'],
  uk: string,
  en: string,
  binding: LayerBinding,
  thicknessMm?: number,
  existingFrom: FinishLevel[] = [],
): TemplateLayer => ({
  key,
  name: { en, uk },
  hatch,
  binding,
  existingFrom,
  role: 'LAYER',
  ...(thicknessMm === undefined ? {} : { thicknessMm }),
});

const finish = (hatch: TemplateLayer['hatch']) =>
  layer('covering', hatch, 'Покриття', 'Covering', { kind: 'FINISH' });

const primer = () =>
  layer('primer', 'glue', 'Ґрунтовка', 'Primer', { kind: 'PREP' }, 1);

const screed = () =>
  layer(
    'screed',
    'screed',
    'Стяжка',
    'Screed',
    { kind: 'BASE', ruleId: RULE.baseScreed },
    50,
  );

const slab = () =>
  layer(
    'slab',
    'concrete',
    'Плита перекриття',
    'Floor slab',
    { kind: 'NONE' },
    150,
    EVERY_LEVEL,
  );

const template = (
  id: string,
  uk: string,
  en: string,
  target: Pick<LayerTemplate, 'categoryId' | 'materialTypeId'>,
  layers: TemplateLayer[],
): LayerTemplate => ({
  id,
  surface: 'FLOOR',
  name: { en, uk },
  ...target,
  layers,
});

export const laminateTemplate = template(
  'tpl-floor-laminate',
  'Ламінат',
  'Laminate',
  { categoryId: null, materialTypeId: LAMINATE_TYPE },
  [
    finish('wood'),
    layer(
      'underlay',
      'membrane',
      'Підкладка',
      'Underlay',
      { kind: 'ACCESSORY', coefficientKey: 'laminate_underlay' },
      3,
    ),
    primer(),
    screed(),
    slab(),
  ],
);

export const parquetTemplate = template(
  'tpl-floor-parquet',
  'Паркет',
  'Parquet',
  { categoryId: null, materialTypeId: PARQUET_TYPE },
  [
    finish('wood'),
    layer('adhesive', 'glue', 'Клей', 'Adhesive', { kind: 'NONE' }, 2),
    primer(),
    screed(),
    slab(),
  ],
);

export const vinylTemplate = template(
  'tpl-floor-vinyl',
  'Вініл',
  'Vinyl',
  { categoryId: null, materialTypeId: VINYL_TYPE },
  [finish('membrane'), primer(), screed(), slab()],
);

export const carpetTemplate = template(
  'tpl-floor-carpet',
  'Ковролін',
  'Carpet',
  { categoryId: null, materialTypeId: CARPET_TYPE },
  [
    finish('insulation'),
    layer('padding', 'insulation', 'Підкладка', 'Padding', { kind: 'NONE' }, 5),
    primer(),
    screed(),
    slab(),
  ],
);

export const tileTemplate = template(
  'tpl-floor-tile',
  'Плитка',
  'Tile',
  { categoryId: FLOOR_TILE_CATEGORY, materialTypeId: null },
  [
    finish('tile'),
    layer(
      'glue',
      'glue',
      'Клей для плитки',
      'Tile glue',
      { kind: 'ACCESSORY', coefficientKey: 'tile_glue' },
      3,
    ),
    primer(),
    screed(),
    slab(),
  ],
);

export const floorTemplates: LayerTemplate[] = [
  laminateTemplate,
  parquetTemplate,
  vinylTemplate,
  carpetTemplate,
  tileTemplate,
];
