import { Module } from '@nestjs/common';
import { CutsPricingReadService } from './pricing-read/cuts-pricing-read.service';

@Module({
  providers: [CutsPricingReadService],
  exports: [CutsPricingReadService],
})
export class CutsModule {}
