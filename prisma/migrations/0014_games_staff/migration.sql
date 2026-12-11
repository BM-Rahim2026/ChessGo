-- AlterTable
ALTER TABLE "Game" ADD COLUMN     "blackUserId" TEXT,
ADD COLUMN     "whiteUserId" TEXT;

-- CreateIndex
CREATE INDEX "Game_whiteUserId_status_idx" ON "Game"("whiteUserId", "status");

-- CreateIndex
CREATE INDEX "Game_blackUserId_status_idx" ON "Game"("blackUserId", "status");

-- AddForeignKey
ALTER TABLE "Game" ADD CONSTRAINT "Game_whiteUserId_fkey" FOREIGN KEY ("whiteUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Game" ADD CONSTRAINT "Game_blackUserId_fkey" FOREIGN KEY ("blackUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

