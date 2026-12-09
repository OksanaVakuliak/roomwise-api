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
  paintWall: '442014ca-592c-4f05-970f-ca0b0d697a4f',
  wallpaperWall: '1874df3d-7a22-438c-8d2f-5f1cd89174d4',
  decorativePlasterWall: 'c924acab-b12d-491e-9338-773df93cf8cc',
  tileWall: 'a638cf2c-dad6-493c-a069-a4bc79ca9fcf',
  gypsumBoardWall: '24c94f61-55ae-4e24-926c-48737238fb9f',
  paintCeiling: '6cbabe36-afd2-4c0f-990e-df63c3e41893',
  stretchCeiling: 'e3516038-2a89-480b-9fc1-62bda59a9faf',
  gypsumBoardCeiling: 'b09c3470-286f-42fb-9b07-a8434aeeaa92',
  panelCeiling: 'd91fb37b-3376-4920-91ad-0e9e8dec962a',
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

const wiringChase = layer({
  key: 'wiring_chase',
  name: { en: 'Wiring chase', uk: 'Штроба під електропроводку' },
  hatch: 'cable',
  thicknessMm: 20,
  binding: { kind: 'OPTION', optionId: optionIds.replaceElectrics },
  role: 'INSERT',
});

const PIPE_THICKNESS_MM = 20;

const pipeInserts = (prefix: string): TemplateLayer[] => [
  layer({
    key: `${prefix}water_supply`,
    name: { en: 'Water supply pipes', uk: 'Труби водопостачання' },
    hatch: 'pipe',
    thicknessMm: PIPE_THICKNESS_MM,
    binding: { kind: 'OPTION', optionId: optionIds.replacePipes },
    role: 'INSERT',
  }),
  layer({
    key: `${prefix}sewer`,
    name: { en: 'Sewer pipes', uk: 'Каналізаційні труби' },
    hatch: 'pipe',
    thicknessMm: PIPE_THICKNESS_MM,
    binding: { kind: 'OPTION', optionId: optionIds.replacePipes },
    role: 'INSERT',
  }),
  layer({
    key: `${prefix}heating`,
    name: { en: 'Heating pipes', uk: 'Труби опалення' },
    hatch: 'pipe',
    thicknessMm: PIPE_THICKNESS_MM,
    binding: { kind: 'OPTION', optionId: optionIds.replacePipes },
    role: 'INSERT',
  }),
];

const wallPipes = pipeInserts('wall_');

const floorPipes = pipeInserts('floor_');

const ventilationDuct = layer({
  key: 'ventilation_duct',
  name: { en: 'Ventilation duct', uk: 'Вентиляційний канал' },
  hatch: 'air',
  thicknessMm: 50,
  binding: { kind: 'OPTION', optionId: optionIds.ventilation },
  role: 'INSERT',
});

const lightEmbeds = layer({
  key: 'light_embeds',
  name: { en: 'Light fixture embeds', uk: 'Закладні під світильники' },
  hatch: 'cable',
  thicknessMm: 40,
  binding: { kind: 'OPTION', optionId: optionIds.lightEmbeds },
  role: 'INSERT',
});

const wiringInCavity = layer({
  key: 'wiring_cavity',
  name: { en: 'Wiring in the frame', uk: 'Електропроводка в каркасі' },
  hatch: 'cable',
  thicknessMm: 10,
  binding: { kind: 'OPTION', optionId: optionIds.replaceElectrics },
  role: 'INSERT',
});

const wallInserts = [wiringChase, ...wallPipes];

const ceilingInserts = [ventilationDuct, lightEmbeds];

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
  ...floorPipes,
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

const allLevels: TemplateLayer['existingFrom'] = [
  'ROUGH',
  'PRE_FINISH',
  'LIVED_IN',
];

const putty = (thicknessMm: number, ruleId: string) =>
  layer({
    key: 'putty',
    name: { en: 'Putty', uk: 'Шпаклівка' },
    hatch: 'putty',
    thicknessMm,
    binding: { kind: 'PREP', ruleId },
  });

const wallPlaster = layer({
  key: 'plaster',
  name: { en: 'Plaster', uk: 'Штукатурка' },
  hatch: 'plaster',
  thicknessMm: 15,
  binding: { kind: 'BASE', ruleId: ruleIds.baseWallPlaster },
});

const ceilingPlaster = layer({
  key: 'plaster',
  name: { en: 'Plaster', uk: 'Штукатурка' },
  hatch: 'plaster',
  thicknessMm: 10,
  binding: { kind: 'BASE', ruleId: ruleIds.baseCeilingPlaster },
});

const wallBase = layer({
  key: 'wall_base',
  name: { en: 'Wall base', uk: 'Основа стіни' },
  hatch: 'brick',
  thicknessMm: 120,
  binding: { kind: 'NONE' },
  existingFrom: allLevels,
});

const ceilingSlab = layer({
  key: 'slab',
  name: { en: 'Floor slab', uk: 'Плита перекриття' },
  hatch: 'concrete',
  thicknessMm: 150,
  binding: { kind: 'NONE' },
  existingFrom: allLevels,
});

const suspensionFrame = layer({
  key: 'suspension_frame',
  name: { en: 'Suspension frame', uk: 'Підвісний каркас' },
  hatch: 'air',
  thicknessMm: 60,
  binding: { kind: 'NONE' },
});

function surfaceTemplate(
  surface: SeedLayerTemplate['surface'],
  id: string,
  name: SeedLayerTemplate['name'],
  target: Pick<SeedLayerTemplate, 'categoryId' | 'materialTypeId'>,
  layers: TemplateLayer[],
): SeedLayerTemplate {
  return {
    id,
    surface,
    name,
    ...target,
    layers,
    status: PublicationStatus.PUBLISHED,
  };
}

function floorTemplate(
  id: string,
  name: SeedLayerTemplate['name'],
  target: Pick<SeedLayerTemplate, 'categoryId' | 'materialTypeId'>,
  layers: TemplateLayer[],
): SeedLayerTemplate {
  return surfaceTemplate(SurfaceKind.FLOOR, id, name, target, [
    ...layers,
    ...floorBase,
  ]);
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
  surfaceTemplate(
    SurfaceKind.WALLS,
    layerTemplateIds.paintWall,
    { en: 'Painted wall', uk: 'Пофарбована стіна' },
    { categoryId: categoryIds.wallPaint, materialTypeId: null },
    [
      finishLayer('paint'),
      putty(2, ruleIds.baseWallPutty),
      ...wallInserts,
      wallPlaster,
      wallBase,
    ],
  ),
  surfaceTemplate(
    SurfaceKind.WALLS,
    layerTemplateIds.wallpaperWall,
    { en: 'Wall with wallpaper', uk: 'Стіна зі шпалерами' },
    { categoryId: categoryIds.wallpaper, materialTypeId: null },
    [
      finishLayer('membrane'),
      layer({
        key: 'adhesive',
        name: { en: 'Wallpaper adhesive', uk: 'Клей для шпалер' },
        hatch: 'glue',
        thicknessMm: 0.3,
        binding: { kind: 'NONE' },
      }),
      putty(2, ruleIds.baseWallPutty),
      ...wallInserts,
      wallPlaster,
      wallBase,
    ],
  ),
  surfaceTemplate(
    SurfaceKind.WALLS,
    layerTemplateIds.decorativePlasterWall,
    { en: 'Decorative plaster wall', uk: 'Стіна з декоративною штукатуркою' },
    {
      categoryId: null,
      materialTypeId: materialTypeIds.decorativePlaster,
    },
    [
      finishLayer('plaster'),
      putty(2, ruleIds.baseWallPutty),
      ...wallInserts,
      wallPlaster,
      wallBase,
    ],
  ),
  surfaceTemplate(
    SurfaceKind.WALLS,
    layerTemplateIds.tileWall,
    { en: 'Tiled wall', uk: 'Стіна з плиткою' },
    { categoryId: categoryIds.wallTile, materialTypeId: null },
    [
      finishLayer('tile'),
      layer({
        key: 'glue',
        name: { en: 'Tile glue', uk: 'Клей для плитки' },
        hatch: 'glue',
        thicknessMm: 3,
        binding: { kind: 'ACCESSORY', coefficientKey: 'tile_glue' },
      }),
      layer({
        key: 'primer',
        name: { en: 'Primer', uk: 'Ґрунтовка' },
        hatch: 'glue',
        thicknessMm: 1,
        binding: { kind: 'PREP' },
      }),
      ...wallInserts,
      wallPlaster,
      wallBase,
    ],
  ),
  surfaceTemplate(
    SurfaceKind.WALLS,
    layerTemplateIds.gypsumBoardWall,
    { en: 'Gypsum board wall', uk: 'Стіна з гіпсокартону' },
    { categoryId: null, materialTypeId: materialTypeIds.gypsumBoard },
    [
      putty(2, ruleIds.baseWallPutty),
      layer({
        key: 'gypsum_board',
        name: { en: 'Gypsum board', uk: 'Гіпсокартон' },
        hatch: 'gypsum',
        binding: { kind: 'FINISH' },
      }),
      wiringInCavity,
      ...wallPipes,
      layer({
        key: 'wall_frame',
        name: { en: 'Profile frame', uk: 'Каркас із профілю' },
        hatch: 'air',
        thicknessMm: 50,
        binding: { kind: 'NONE' },
      }),
      wallBase,
    ],
  ),
  surfaceTemplate(
    SurfaceKind.CEILING,
    layerTemplateIds.paintCeiling,
    { en: 'Painted ceiling', uk: 'Пофарбована стеля' },
    { categoryId: null, materialTypeId: materialTypeIds.paint },
    [
      finishLayer('paint'),
      putty(2, ruleIds.baseCeilingPutty),
      lightEmbeds,
      ceilingPlaster,
      ceilingSlab,
    ],
  ),
  surfaceTemplate(
    SurfaceKind.CEILING,
    layerTemplateIds.stretchCeiling,
    { en: 'Stretch ceiling', uk: 'Натяжна стеля' },
    { categoryId: null, materialTypeId: materialTypeIds.stretchCeiling },
    [
      layer({
        key: 'canvas',
        name: { en: 'Stretch canvas', uk: 'Натяжне полотно' },
        hatch: 'membrane',
        binding: { kind: 'FINISH' },
      }),
      ...ceilingInserts,
      layer({
        key: 'gap',
        name: { en: 'Air gap', uk: 'Повітряний проміжок' },
        hatch: 'air',
        thicknessMm: 60,
        binding: { kind: 'NONE' },
      }),
      ceilingSlab,
    ],
  ),
  surfaceTemplate(
    SurfaceKind.CEILING,
    layerTemplateIds.gypsumBoardCeiling,
    { en: 'Gypsum board ceiling', uk: 'Стеля з гіпсокартону' },
    { categoryId: null, materialTypeId: materialTypeIds.gypsumBoard },
    [
      putty(2, ruleIds.baseCeilingPutty),
      layer({
        key: 'gypsum_board',
        name: { en: 'Gypsum board', uk: 'Гіпсокартон' },
        hatch: 'gypsum',
        binding: { kind: 'FINISH' },
      }),
      ...ceilingInserts,
      suspensionFrame,
      ceilingSlab,
    ],
  ),
  surfaceTemplate(
    SurfaceKind.CEILING,
    layerTemplateIds.panelCeiling,
    { en: 'Panel ceiling', uk: 'Стеля з панелей' },
    { categoryId: null, materialTypeId: materialTypeIds.mdf },
    [finishLayer('wood'), ...ceilingInserts, suspensionFrame, ceilingSlab],
  ),
];
