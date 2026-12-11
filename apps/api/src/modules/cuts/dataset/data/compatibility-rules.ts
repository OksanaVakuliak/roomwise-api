import { categoryIds } from '../../../catalog/dataset/data/categories';
import type { SeedCompatibilityRule } from '../cuts-dataset.schema';

export const compatibilityRuleIds = {
  coveringOverHeatingCable: '42ba2df1-6202-4d07-a2aa-ae48043736ce',
  moistureResistantFloorBathroom: '8a43e55e-67db-4056-a1e4-0a9dab5659e3',
  moistureResistantWallsBathroom: '5f108102-e4bd-4561-bda7-f8415eccaa70',
  tileOnGypsumBoard: 'ccd507d5-978a-44bf-a88e-af17ee466e37',
  heavyCoveringOnSuspendedCeiling: 'f524e469-d3b4-4a17-bddd-64995b1af15d',
} as const;

export const compatibilityRules: SeedCompatibilityRule[] = [
  {
    id: compatibilityRuleIds.coveringOverHeatingCable,
    key: 'covering_over_heating_cable',
    severity: 'PROBLEM',
    subject: { surface: 'FLOOR' },
    context: { heatedFloor: true },
    requires: { attribute: 'heatedFloorCompatible', equals: true },
    message: {
      uk: {
        title: 'Покриття не розраховане на теплу підлогу',
        text: 'Під постійним нагріванням таке покриття висихає й деформується: з’являються щілини між планками, а гарантія виробника перестає діяти.',
        suggestion: 'Оберіть покриття з позначкою «можна над кабелем».',
      },
      en: {
        title: 'This covering is not rated for a heated floor',
        text: 'Under constant heat it dries out and warps: gaps open between the planks and the manufacturer’s warranty no longer applies.',
        suggestion: 'Choose a covering marked as suitable over heating cable.',
      },
    },
    tag: {
      ok: { uk: 'Можна над кабелем', en: 'Suitable over heating cable' },
      bad: { uk: 'Не над кабелем', en: 'Not over heating cable' },
    },
    enabled: true,
    sortOrder: 0,
  },
  {
    id: compatibilityRuleIds.moistureResistantFloorBathroom,
    key: 'moisture_resistant_floor_bathroom',
    severity: 'PROBLEM',
    subject: { surface: 'FLOOR' },
    context: { roomTypeCodes: ['BATHROOM'] },
    requires: { attribute: 'moistureResistant', equals: true },
    message: {
      uk: {
        title: 'Підлога не витримає вологи санвузла',
        text: 'У ванній потрібне покриття, яке не боїться води: інакше воно набрякає, спучується, а під ним з’являється цвіль.',
        suggestion:
          'Оберіть вологостійке покриття, наприклад керамограніт або водостійкий вініл.',
      },
      en: {
        title: 'The floor will not withstand bathroom moisture',
        text: 'A bathroom needs a water-resistant covering: otherwise it swells and buckles, and mould grows underneath.',
        suggestion:
          'Choose a moisture-resistant covering, such as porcelain tile or waterproof vinyl.',
      },
    },
    tag: {
      ok: { uk: 'Вологостійке', en: 'Moisture-resistant' },
      bad: { uk: 'Не для вологих приміщень', en: 'Not for wet rooms' },
    },
    enabled: true,
    sortOrder: 1,
  },
  {
    id: compatibilityRuleIds.moistureResistantWallsBathroom,
    key: 'moisture_resistant_walls_bathroom',
    severity: 'PROBLEM',
    subject: { surface: 'WALLS' },
    context: { roomTypeCodes: ['BATHROOM'] },
    requires: { attribute: 'moistureResistant', equals: true },
    message: {
      uk: {
        title: 'Оздоблення стін не розраховане на вологість',
        text: 'У санвузлі пара й бризки швидко псують звичайне оздоблення: шпалери відклеюються, фарба пухирить і темніє.',
        suggestion:
          'Оберіть вологостійке оздоблення: плитку, мийну фарбу чи вінілові шпалери.',
      },
      en: {
        title: 'The wall finish is not rated for humidity',
        text: 'Steam and splashes quickly ruin an ordinary finish in a bathroom: wallpaper peels off and paint blisters and darkens.',
        suggestion:
          'Choose a moisture-resistant finish: tile, washable paint or vinyl wallpaper.',
      },
    },
    tag: {
      ok: { uk: 'Вологостійке', en: 'Moisture-resistant' },
      bad: { uk: 'Не для вологих приміщень', en: 'Not for wet rooms' },
    },
    enabled: true,
    sortOrder: 2,
  },
  {
    id: compatibilityRuleIds.tileOnGypsumBoard,
    key: 'tile_on_gypsum_board',
    severity: 'PROBLEM',
    subject: { surface: 'WALLS', categoryId: categoryIds.wallTile },
    context: { surfaceLayerKeys: ['gypsum_board'] },
    requires: { attribute: 'maxWeightKgSqm', max: 25 },
    message: {
      uk: {
        title: 'Плитка заважка для гіпсокартону',
        text: 'Гіпсокартон тримає обмежену вагу: важка плитка на звичайному клеї з часом відходить разом із шаром картону.',
        suggestion:
          'Оберіть легшу плитку або використайте еластичний клей С2, армувальну сітку та подвійний шар гіпсокартону.',
      },
      en: {
        title: 'The tile is too heavy for drywall',
        text: 'Drywall carries only a limited load: heavy tile on ordinary adhesive eventually pulls away together with the board’s paper layer.',
        suggestion:
          'Choose a lighter tile or use elastic C2 tile adhesive, reinforcing mesh and a double layer of drywall.',
      },
    },
    tag: {
      ok: { uk: 'Можна на гіпсокартон', en: 'OK on drywall' },
      bad: { uk: 'Заважка для гіпсокартону', en: 'Too heavy for drywall' },
    },
    enabled: true,
    sortOrder: 3,
  },
  {
    id: compatibilityRuleIds.heavyCoveringOnSuspendedCeiling,
    key: 'heavy_covering_on_suspended_ceiling',
    severity: 'PROBLEM',
    subject: { surface: 'CEILING' },
    context: { layerKeys: ['suspension_frame'] },
    requires: { attribute: 'maxWeightKgSqm', max: 15 },
    message: {
      uk: {
        title: 'Оздоблення заважке для підвісної стелі',
        text: 'Каркас підвісної стелі розрахований на невелике навантаження: важке оздоблення провисає, а з часом може обвалитися.',
        suggestion:
          'Оберіть легше оздоблення, наприклад фарбування або тонкі панелі.',
      },
      en: {
        title: 'The finish is too heavy for a suspended ceiling',
        text: 'A suspended ceiling frame is designed for a light load: a heavy finish sags and may eventually come down.',
        suggestion: 'Choose a lighter finish, such as paint or thin panels.',
      },
    },
    tag: {
      ok: {
        uk: 'Можна на підвісну стелю',
        en: 'OK on a suspended ceiling',
      },
      bad: {
        uk: 'Заважке для підвісної стелі',
        en: 'Too heavy for a suspended ceiling',
      },
    },
    enabled: true,
    sortOrder: 4,
  },
];
