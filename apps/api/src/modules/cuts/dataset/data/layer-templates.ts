import type { TemplateLayer } from '@roomwise/calc-engine';
import {
  PublicationStatus,
  SurfaceKind,
} from '../../../../generated/prisma/enums';
import { categoryIds } from '../../../catalog/dataset/data/categories';
import { materialTypeIds } from '../../../catalog/dataset/data/material-types';
import { optionIds } from '../../../catalog/dataset/data/options';
import { ruleIds } from '../../../pricing/dataset/data/rules';
import type { SeedLayerTemplate } from '../cuts-dataset.schema';

export const layerTemplateIds = {
  laminateFloor: 'c9203a70-d970-4638-bae9-ba3e2afa8dec',
  parquetFloor: '748c3102-480f-4d85-8e03-44a998902835',
  vinylFloor: '26c992e3-25f9-48ce-a6a4-24046229c92f',
  carpetFloor: 'ee5374a5-a1b0-46ac-addc-28b9165bbe37',
  tileFloor: 'd52f9a32-5d5b-488d-8598-686d2f57a428',
} as const;

type LayerSpec = Omit<TemplateLayer, 'existingFrom' | 'role'> &
  Partial<Pick<TemplateLayer, 'existingFrom' | 'role'>>;

function layer(spec: LayerSpec): TemplateLayer {
  return { existingFrom: [], role: 'LAYER', ...spec };
}

function finishLayer(hatch: TemplateLayer['hatch']): TemplateLayer {
  return layer({
    key: 'covering',
    name: { en: 'Covering', uk: 'Покриття' },
    hatch,
    binding: { kind: 'FINISH' },
  });
}

const floorBase: TemplateLayer[] = [
  layer({
    key: 'heating_cable',
    name: { en: 'Heating cable', uk: 'Нагрівальний кабель' },
    hatch: 'cable',
    thicknessMm: 3,
    binding: { kind: 'OPTION', optionId: optionIds.heatedFloor },
    when: { heatedFloor: true },
    role: 'INSERT',
  }),
  layer({
    key: 'primer',
    name: { en: 'Primer', uk: 'Ґрунтовка' },
    hatch: 'glue',
    thicknessMm: 1,
    binding: { kind: 'PREP' },
  }),
  layer({
    key: 'screed',
    name: { en: 'Screed', uk: 'Стяжка' },
    hatch: 'screed',
    thicknessMm: 50,
    binding: { kind: 'BASE', ruleId: ruleIds.baseScreed },
  }),
  layer({
    key: 'slab',
    name: { en: 'Floor slab', uk: 'Плита перекриття' },
    hatch: 'concrete',
    thicknessMm: 150,
    binding: { kind: 'NONE' },
    existingFrom: ['ROUGH', 'PRE_FINISH', 'LIVED_IN'],
  }),
];

function floorTemplate(
  id: string,
  name: SeedLayerTemplate['name'],
  target: Pick<SeedLayerTemplate, 'categoryId' | 'materialTypeId'>,
  layers: TemplateLayer[],
): SeedLayerTemplate {
  return {
    id,
    surface: SurfaceKind.FLOOR,
    name,
    ...target,
    layers: [...layers, ...floorBase],
    status: PublicationStatus.PUBLISHED,
  };
}

export const layerTemplates: SeedLayerTemplate[] = [
  floorTemplate(
    layerTemplateIds.laminateFloor,
    { en: 'Laminate floor', uk: 'Підлога з ламінату' },
    { categoryId: null, materialTypeId: materialTypeIds.laminate },
    [
      finishLayer('wood'),
      layer({
        key: 'underlay',
        name: { en: 'Underlay', uk: 'Підкладка' },
        hatch: 'membrane',
        thicknessMm: 3,
        binding: { kind: 'ACCESSORY', coefficientKey: 'laminate_underlay' },
      }),
    ],
  ),
  floorTemplate(
    layerTemplateIds.parquetFloor,
    { en: 'Parquet floor', uk: 'Паркетна підлога' },
    { categoryId: null, materialTypeId: materialTypeIds.parquet },
    [
      finishLayer('wood'),
      layer({
        key: 'adhesive',
        name: { en: 'Adhesive', uk: 'Клей' },
        hatch: 'glue',
        thicknessMm: 2,
        binding: { kind: 'NONE' },
      }),
    ],
  ),
  floorTemplate(
    layerTemplateIds.vinylFloor,
    { en: 'Vinyl floor', uk: 'Вінілова підлога' },
    { categoryId: null, materialTypeId: materialTypeIds.vinyl },
    [finishLayer('membrane')],
  ),
  floorTemplate(
    layerTemplateIds.carpetFloor,
    { en: 'Carpet floor', uk: 'Підлога з ковроліну' },
    { categoryId: null, materialTypeId: materialTypeIds.carpet },
    [
      finishLayer('insulation'),
      layer({
        key: 'padding',
        name: { en: 'Padding', uk: 'Підкладка' },
        hatch: 'insulation',
        thicknessMm: 5,
        binding: { kind: 'NONE' },
      }),
    ],
  ),
  floorTemplate(
    layerTemplateIds.tileFloor,
    { en: 'Tile floor', uk: 'Підлога з плитки' },
    { categoryId: categoryIds.floorTile, materialTypeId: null },
    [
      finishLayer('tile'),
      layer({
        key: 'glue',
        name: { en: 'Tile glue', uk: 'Клей для плитки' },
        hatch: 'glue',
        thicknessMm: 3,
        binding: { kind: 'ACCESSORY', coefficientKey: 'tile_glue' },
        when: { heatedFloor: false },
      }),
      layer({
        key: 'glue_heated',
        name: {
          en: 'Tile glue (heated floor)',
          uk: 'Клей для плитки (тепла підлога)',
        },
        hatch: 'glue',
        thicknessMm: 5,
        binding: { kind: 'ACCESSORY', coefficientKey: 'tile_glue_heated' },
        when: { heatedFloor: true },
      }),
    ],
  ),
];
