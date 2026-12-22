-- AlterTable
ALTER TABLE "FormSubmission" ADD COLUMN "emailConfirmedAt" TIMESTAMP(3),
ADD COLUMN "userId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN "approved" BOOLEAN NOT NULL DEFAULT true;
