-- CreateIndex
CREATE UNIQUE INDEX "layer_templates_surface_category_id_key" ON "layer_templates"("surface", "category_id") WHERE (status = 'PUBLISHED' AND category_id IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "layer_templates_surface_material_type_id_key" ON "layer_templates"("surface", "material_type_id") WHERE (status = 'PUBLISHED' AND material_type_id IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "layer_templates_surface_key" ON "layer_templates"("surface") WHERE (status = 'PUBLISHED' AND category_id IS NULL AND material_type_id IS NULL);
