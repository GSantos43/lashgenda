ALTER TABLE "StudioConfig" ALTER COLUMN "professionalName" SET DEFAULT '';

-- Replace only the original example values; preserve customized names and messages.
UPDATE "StudioConfig"
SET "professionalName" = ''
WHERE "professionalName" = 'Camila Andrade';

UPDATE "StudioConfig"
SET "whatsappMessageTemplate" = 'Olá! Vim pelo seu link da bio e gostaria de tirar uma dúvida sobre os procedimentos de cílios ✨'
WHERE "whatsappMessageTemplate" = 'Olá Camila! Vim pelo seu link da bio e gostaria de tirar uma dúvida sobre os procedimentos de cílios ✨';
