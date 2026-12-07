-- CreateEnum
CREATE TYPE "CompatibilitySeverity" AS ENUM ('PROBLEM', 'HINT');

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "compat_attributes" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "thickness_mm" DECIMAL(6,1);

-- CreateTable
CREATE TABLE "layer_templates" (
    "id" UUID NOT NULL,
    "surface" "SurfaceKind" NOT NULL,
    "category_id" UUID,
    "material_type_id" UUID,
    "name" JSONB NOT NULL,
    "layers" JSONB NOT NULL,
    "status" "PublicationStatus" NOT NULL DEFAULT 'DRAFT',
    "revision" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" UUID,

    CONSTRAINT "layer_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compatibility_rules" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "severity" "CompatibilitySeverity" NOT NULL,
    "subject" JSONB NOT NULL,
    "context" JSONB NOT NULL,
    "requires" JSONB NOT NULL,
    "message" JSONB NOT NULL,
    "tag" JSONB NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL,
    "revision" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" UUID,

    CONSTRAINT "compatibility_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "layer_templates_surface_status_idx" ON "layer_templates"("surface", "status");

-- CreateIndex
CREATE UNIQUE INDEX "compatibility_rules_key_key" ON "compatibility_rules"("key");

-- CreateIndex
CREATE INDEX "compatibility_rules_enabled_sort_order_idx" ON "compatibility_rules"("enabled", "sort_order");

-- AddForeignKey
ALTER TABLE "layer_templates" ADD CONSTRAINT "layer_templates_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "layer_templates" ADD CONSTRAINT "layer_templates_material_type_id_fkey" FOREIGN KEY ("material_type_id") REFERENCES "material_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "layer_templates" ADD CONSTRAINT "layer_templates_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compatibility_rules" ADD CONSTRAINT "compatibility_rules_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CheckConstraint
ALTER TABLE "products" ADD CONSTRAINT "products_thickness_mm_check" CHECK ("thickness_mm" IS NULL OR "thickness_mm" BETWEEN 0.1 AND 200);
ALTER TABLE "layer_templates" ADD CONSTRAINT "layer_templates_surface_check" CHECK ("surface" <> 'NONE');
ALTER TABLE "layer_templates" ADD CONSTRAINT "layer_templates_target_check" CHECK ("category_id" IS NULL OR "material_type_id" IS NULL);
