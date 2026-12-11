-- CreateEnum
CREATE TYPE "Channel" AS ENUM ('WEBSITE', 'SHOPEE', 'LAZADA');

-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('DAILY_PACK', 'DATA_PACK');

-- CreateEnum
CREATE TYPE "EsimStatus" AS ENUM ('PENDING', 'ORDERED', 'ISSUED', 'DELIVERED', 'FAILED', 'REFUNDED');

-- CreateTable
CREATE TABLE "ProviderProduct" (
    "id" SERIAL NOT NULL,
    "productCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ProductType" NOT NULL,
    "countryCodes" TEXT[],
    "netPriceUsd" DECIMAL(28,2) NOT NULL,
    "usageDays" INTEGER NOT NULL,
    "validityDays" INTEGER NOT NULL,
    "dataTotalGb" INTEGER,
    "dailyHighSpeed" TEXT,
    "ruleDesc" TEXT NOT NULL,
    "activeType" TEXT NOT NULL,
    "onSale" BOOLEAN NOT NULL DEFAULT true,
    "syncedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProviderProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingSetting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "markup" DECIMAL(10,4) NOT NULL,
    "usdToMyr" DECIMAL(10,4) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PricingSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Listing" (
    "id" SERIAL NOT NULL,
    "channel" "Channel" NOT NULL,
    "externalId" TEXT,
    "title" TEXT NOT NULL,
    "countryCodes" TEXT[],
    "productType" "ProductType" NOT NULL,
    "tier1Name" TEXT NOT NULL,
    "tier2Name" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Listing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Variation" (
    "id" SERIAL NOT NULL,
    "listingId" INTEGER NOT NULL,
    "channel" "Channel" NOT NULL,
    "providerProductId" INTEGER NOT NULL,
    "tier1Value" TEXT NOT NULL,
    "tier2Value" TEXT,
    "priceOverrideMyr" DECIMAL(12,2),
    "syncedPriceMyr" DECIMAL(12,2),
    "externalSkuId" TEXT,

    CONSTRAINT "Variation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" SERIAL NOT NULL,
    "channel" "Channel" NOT NULL,
    "externalOrderId" TEXT NOT NULL,
    "buyerEmail" TEXT,
    "paidMyr" DECIMAL(12,2) NOT NULL,
    "payoutMyr" DECIMAL(12,2),
    "payoutSource" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "variationId" INTEGER,
    "providerProductId" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceMyr" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Esim" (
    "id" SERIAL NOT NULL,
    "orderItemId" INTEGER NOT NULL,
    "unitIndex" INTEGER NOT NULL,
    "channelOrderNo" TEXT NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "providerOrderNo" TEXT,
    "status" "EsimStatus" NOT NULL DEFAULT 'PENDING',
    "costUsd" DECIMAL(28,2) NOT NULL,
    "usdToMyr" DECIMAL(10,4) NOT NULL,
    "iccid" TEXT,
    "qrCode" TEXT,
    "providerStatus" TEXT,
    "failureCode" TEXT,
    "issuedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Esim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Refund" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "externalRefundId" TEXT,
    "reason" TEXT,
    "buyerRefundMyr" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefundItem" (
    "id" SERIAL NOT NULL,
    "refundId" INTEGER NOT NULL,
    "esimId" INTEGER NOT NULL,
    "providerCreditUsd" DECIMAL(28,2),
    "providerCreditedAt" TIMESTAMP(3),

    CONSTRAINT "RefundItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderWebhookEvent" (
    "id" SERIAL NOT NULL,
    "eventType" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "error" TEXT,

    CONSTRAINT "ProviderWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProviderProduct_productCode_key" ON "ProviderProduct"("productCode");

-- CreateIndex
CREATE UNIQUE INDEX "Listing_channel_externalId_key" ON "Listing"("channel", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "Variation_channel_providerProductId_key" ON "Variation"("channel", "providerProductId");

-- CreateIndex
CREATE UNIQUE INDEX "Variation_channel_externalSkuId_key" ON "Variation"("channel", "externalSkuId");

-- CreateIndex
CREATE UNIQUE INDEX "Variation_listingId_tier1Value_tier2Value_key" ON "Variation"("listingId", "tier1Value", "tier2Value");

-- CreateIndex
CREATE UNIQUE INDEX "Order_channel_externalOrderId_key" ON "Order"("channel", "externalOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "Esim_channelOrderNo_key" ON "Esim"("channelOrderNo");

-- CreateIndex
CREATE UNIQUE INDEX "Esim_idempotencyKey_key" ON "Esim"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Esim_providerOrderNo_key" ON "Esim"("providerOrderNo");

-- CreateIndex
CREATE UNIQUE INDEX "Esim_iccid_key" ON "Esim"("iccid");

-- CreateIndex
CREATE UNIQUE INDEX "Esim_orderItemId_unitIndex_key" ON "Esim"("orderItemId", "unitIndex");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_orderId_externalRefundId_key" ON "Refund"("orderId", "externalRefundId");

-- CreateIndex
CREATE UNIQUE INDEX "RefundItem_esimId_key" ON "RefundItem"("esimId");

-- CreateIndex
CREATE UNIQUE INDEX "ProviderWebhookEvent_payloadHash_key" ON "ProviderWebhookEvent"("payloadHash");

-- AddForeignKey
ALTER TABLE "Variation" ADD CONSTRAINT "Variation_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Variation" ADD CONSTRAINT "Variation_providerProductId_fkey" FOREIGN KEY ("providerProductId") REFERENCES "ProviderProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_variationId_fkey" FOREIGN KEY ("variationId") REFERENCES "Variation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_providerProductId_fkey" FOREIGN KEY ("providerProductId") REFERENCES "ProviderProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Esim" ADD CONSTRAINT "Esim_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundItem" ADD CONSTRAINT "RefundItem_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundItem" ADD CONSTRAINT "RefundItem_esimId_fkey" FOREIGN KEY ("esimId") REFERENCES "Esim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
