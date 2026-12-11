-- CreateTable
CREATE TABLE "Game" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "whiteId" TEXT,
    "blackId" TEXT,
    "aiLevel" INTEGER,
    "createdById" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "moves" TEXT NOT NULL DEFAULT '',
    "fen" TEXT NOT NULL DEFAULT 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    "result" TEXT,
    "reason" TEXT,
    "drawOfferBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "Game_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Game_clubId_status_idx" ON "Game"("clubId", "status");

-- CreateIndex
CREATE INDEX "Game_whiteId_status_idx" ON "Game"("whiteId", "status");

-- CreateIndex
CREATE INDEX "Game_blackId_status_idx" ON "Game"("blackId", "status");

-- AddForeignKey
ALTER TABLE "Game" ADD CONSTRAINT "Game_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Game" ADD CONSTRAINT "Game_whiteId_fkey" FOREIGN KEY ("whiteId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Game" ADD CONSTRAINT "Game_blackId_fkey" FOREIGN KEY ("blackId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

