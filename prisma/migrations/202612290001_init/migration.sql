-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Buyer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "inn" TEXT NOT NULL,
    "kpp" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "email" TEXT NOT NULL,

    CONSTRAINT "Buyer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "number" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "privateNote" TEXT NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("number")
);

-- CreateTable
CREATE TABLE "Line" (
    "orderNo" TEXT NOT NULL,
    "id" INTEGER NOT NULL,
    "clientName" TEXT NOT NULL,
    "supplierName" TEXT,
    "supplierSku" TEXT,
    "quantity" INTEGER NOT NULL,
    "unit" TEXT NOT NULL,
    "unitPriceKopecks" INTEGER,
    "lineTotalKopecks" INTEGER,
    "shippingEta" TEXT,
    "status" TEXT NOT NULL,
    "procurementCost" INTEGER,

    CONSTRAINT "Line_pkey" PRIMARY KEY ("orderNo","id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "orderNo" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "paymentStatus" TEXT NOT NULL,
    "pdf" BYTEA NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("orderNo")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "orderNo" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "run" INTEGER NOT NULL DEFAULT 0,
    "expires" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Event" (
    "id" SERIAL NOT NULL,
    "sessionId" TEXT NOT NULL,
    "run" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "text" TEXT NOT NULL,
    "lineId" INTEGER,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Order_number_buyerId_key" ON "Order"("number", "buyerId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_number_key" ON "Invoice"("number");

-- CreateIndex
CREATE INDEX "Session_expires_idx" ON "Session"("expires");

-- CreateIndex
CREATE INDEX "Event_sessionId_run_at_idx" ON "Event"("sessionId", "run", "at");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "Buyer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Line" ADD CONSTRAINT "Line_orderNo_fkey" FOREIGN KEY ("orderNo") REFERENCES "Order"("number") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_orderNo_fkey" FOREIGN KEY ("orderNo") REFERENCES "Order"("number") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "Buyer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_orderNo_buyerId_fkey" FOREIGN KEY ("orderNo", "buyerId") REFERENCES "Order"("number", "buyerId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Цены в копейках. Неоценённая строка не равна бесплатной.
ALTER TABLE "Line" ADD CONSTRAINT "line_consistent" CHECK (
  quantity > 0 AND (
    (status = 'pending' AND "unitPriceKopecks" IS NULL AND "lineTotalKopecks" IS NULL)
    OR (status = 'matched' AND "supplierName" IS NOT NULL AND "unitPriceKopecks" IS NOT NULL
      AND "lineTotalKopecks" IS NOT NULL AND "unitPriceKopecks" >= 0
      AND quantity::bigint * "unitPriceKopecks" = "lineTotalKopecks")
  )
);
ALTER TABLE "Session" ADD CONSTRAINT "session_stage" CHECK (stage IN ('received','matching','review','waiting','confirmed','shipping'));
ALTER TABLE "Invoice" ADD CONSTRAINT "payment_state" CHECK ("paymentStatus" IN ('paid','unpaid'));
