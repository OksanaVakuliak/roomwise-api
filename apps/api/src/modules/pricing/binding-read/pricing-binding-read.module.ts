import { Module } from '@nestjs/common';
import { PricingBindingReadService } from './pricing-binding-read.service';

@Module({
  providers: [PricingBindingReadService],
  exports: [PricingBindingReadService],
})
export class PricingBindingReadModule {}
