-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "affectedDevice" TEXT,
ADD COLUMN     "businessImpact" TEXT,
ADD COLUMN     "stepsTried" TEXT;
