-- CreateEnum
CREATE TYPE "SurfacePrep" AS ENUM ('FULL', 'PUTTY', 'NONE');

-- AlterTable
ALTER TABLE "material_types" ADD COLUMN     "surface_prep" "SurfacePrep" NOT NULL DEFAULT 'FULL';
