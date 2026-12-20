import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { ElementsDatasetService } from './dataset/elements-dataset.service';
import { DefaultSetsController } from './default-sets/default-sets.controller';
import { DefaultSetsService } from './default-sets/default-sets.service';
import { PublicElementsController } from './public/public-elements.controller';
import { PublicElementsService } from './public/public-elements.service';
import { ElementSettingsController } from './settings/element-settings.controller';
import { ElementSettingsService } from './settings/element-settings.service';
import { ElementsSnapshotReadService } from './snapshot-read/elements-snapshot-read.service';
import { ElementTypesController } from './types/element-types.controller';
import { ElementTypesService } from './types/element-types.service';

@Module({
  imports: [CatalogModule],
  controllers: [
    PublicElementsController,
    ElementTypesController,
    DefaultSetsController,
    ElementSettingsController,
  ],
  providers: [
    PublicElementsService,
    ElementsDatasetService,
    ElementsSnapshotReadService,
    ElementTypesService,
    DefaultSetsService,
    ElementSettingsService,
  ],
  exports: [ElementsDatasetService, ElementsSnapshotReadService],
})
export class ElementsModule {}
