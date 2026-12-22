-- AlterTable
ALTER TABLE "Puzzle" ADD COLUMN "theme" TEXT;

-- CreateIndex
CREATE INDEX "Puzzle_clubId_theme_idx" ON "Puzzle"("clubId", "theme");
