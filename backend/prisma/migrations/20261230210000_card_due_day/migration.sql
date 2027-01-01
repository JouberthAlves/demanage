-- Optional day of the month on which the card invoice is paid. Additive: existing
-- cards keep NULL and behave exactly as before (only the closing day is known).
-- Prisma cannot express the CHECK; schema.prisma documents it. The range uses
-- >= / <= because the release SQL gate (ops/cd/SQL-GATE.md) does not accept BETWEEN.
ALTER TABLE "Card" ADD COLUMN "dueDay" INTEGER;

ALTER TABLE "Card"
ADD CONSTRAINT "Card_dueDay_check" CHECK ("dueDay" IS NULL OR ("dueDay" >= 1 AND "dueDay" <= 31));
