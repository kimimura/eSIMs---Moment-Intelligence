-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "productCode" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "Refund" ALTER COLUMN "externalRefundId" SET NOT NULL;

