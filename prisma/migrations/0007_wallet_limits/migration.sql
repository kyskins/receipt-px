-- Only upgrade the exact legacy default combination. Retain all other game settings.
UPDATE "SiteSetting"
SET "valueJson" = "valueJson" || '{"USER":20,"PRO":25,"VIP":30}'::jsonb,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'game'
  AND "valueJson" @> '{"USER":5,"PRO":10,"VIP":15}'::jsonb;
