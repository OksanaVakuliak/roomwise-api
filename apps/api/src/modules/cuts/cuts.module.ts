import { Module } from '@nestjs/common';
import { CutsDatasetService } from './dataset/cuts-dataset.service';
import { CutsPricingReadService } from './pricing-read/cuts-pricing-read.service';

@Module({
  providers: [CutsPricingReadService, CutsDatasetService],
  exports: [CutsPricingReadService, CutsDatasetService],
})
export class CutsModule {}
