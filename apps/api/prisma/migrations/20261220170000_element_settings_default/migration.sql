-- InsertDefaultSettings
INSERT INTO "element_settings" ("id", "wall_thickness_mm", "revision", "updated_at")
VALUES (1, 120, gen_random_uuid(), CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
