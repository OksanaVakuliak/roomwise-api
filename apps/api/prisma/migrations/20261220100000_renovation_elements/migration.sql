-- CreateEnum
CREATE TYPE "ElementKind" AS ENUM ('DOOR_INTERIOR', 'DOOR_ENTRANCE', 'DOOR_SLIDING', 'WINDOW', 'BALCONY_BLOCK', 'ARCH', 'SKIRTING_FLOOR', 'SKIRTING_CEILING', 'CASING', 'WINDOW_SILL');

-- CreateTable
CREATE TABLE "element_types" (
    "id" UUID NOT NULL,
    "kind" "ElementKind" NOT NULL,
    "name" JSONB NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "width_mm" JSONB NOT NULL,
    "height_mm" JSONB NOT NULL,
    "depth_mm" INTEGER NOT NULL,
    "bottom_mm" INTEGER NOT NULL,
    "constraints" JSONB,
    "sort_order" INTEGER NOT NULL,
    "revision" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" UUID,

    CONSTRAINT "element_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "element_default_sets" (
    "room_type_id" UUID NOT NULL,
    "items" JSONB NOT NULL,
    "revision" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" UUID,

    CONSTRAINT "element_default_sets_pkey" PRIMARY KEY ("room_type_id")
);

-- CreateTable
CREATE TABLE "element_settings" (
    "id" INTEGER NOT NULL,
    "wall_thickness_mm" INTEGER NOT NULL,
    "revision" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" UUID,

    CONSTRAINT "element_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "element_types_kind_key" ON "element_types"("kind");

-- AddForeignKey
ALTER TABLE "element_types" ADD CONSTRAINT "element_types_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "element_default_sets" ADD CONSTRAINT "element_default_sets_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "element_default_sets" ADD CONSTRAINT "element_default_sets_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "element_settings" ADD CONSTRAINT "element_settings_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;
