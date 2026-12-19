import type { ElementsDataset } from '../elements-dataset.schema';
import { elementsDatasetSchema } from '../elements-dataset.schema';
import { defaultSets } from './default-sets';
import { elementTypes } from './element-types';
import { elementSettings } from './settings';

export const elementsDataset: ElementsDataset = elementsDatasetSchema.parse({
  elementTypes,
  defaultSets,
  settings: elementSettings,
});
