import type { CutsDataset } from '../cuts-dataset.schema';
import { cutsDatasetSchema } from '../cuts-dataset.schema';
import { compatibilityRules } from './compatibility-rules';
import { layerTemplates } from './layer-templates';

export const cutsDataset: CutsDataset = cutsDatasetSchema.parse({
  layerTemplates,
  compatibilityRules,
});
