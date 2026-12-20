import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { ElementsDatasetService } from './dataset/elements-dataset.service';
import { PublicElementsController } from './public/public-elements.controller';
import { PublicElementsService } from './public/public-elements.service';
import { ElementsSnapshotReadService } from './snapshot-read/elements-snapshot-read.service';

@Module({
  imports: [CatalogModule],
  controllers: [PublicElementsController],
  providers: [
    PublicElementsService,
    ElementsDatasetService,
    ElementsSnapshotReadService,
  ],
  exports: [ElementsDatasetService, ElementsSnapshotReadService],
})
export class ElementsModule {}
