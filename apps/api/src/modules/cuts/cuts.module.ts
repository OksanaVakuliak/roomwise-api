import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { PricingBindingReadModule } from '../pricing/binding-read/pricing-binding-read.module';
import { CompatibilityRulesController } from './compatibility-rules/compatibility-rules.controller';
import { CompatibilityRulesService } from './compatibility-rules/compatibility-rules.service';
import { CutsDatasetService } from './dataset/cuts-dataset.service';
import { LayerTemplatesController } from './layer-templates/layer-templates.controller';
import { LayerTemplatesService } from './layer-templates/layer-templates.service';
import { CutsPricingReadService } from './pricing-read/cuts-pricing-read.service';

@Module({
  imports: [CatalogModule, PricingBindingReadModule],
  controllers: [LayerTemplatesController, CompatibilityRulesController],
  providers: [
    CutsPricingReadService,
    CutsDatasetService,
    LayerTemplatesService,
    CompatibilityRulesService,
  ],
  exports: [CutsPricingReadService, CutsDatasetService],
})
export class CutsModule {}
