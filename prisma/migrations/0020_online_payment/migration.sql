-- CreateTable
CREATE TABLE "OnlinePayment" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "feeId" TEXT,
    "orderId" TEXT,
    "amountCts" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'started',
    "remoteId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlinePayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OnlinePayment_feeId_idx" ON "OnlinePayment"("feeId");

-- CreateIndex
CREATE INDEX "OnlinePayment_orderId_idx" ON "OnlinePayment"("orderId");
