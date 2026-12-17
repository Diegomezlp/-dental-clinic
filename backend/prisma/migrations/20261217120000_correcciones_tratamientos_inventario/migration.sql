-- CreateEnum
CREATE TYPE "MovementSource" AS ENUM ('MANUAL', 'SALE', 'SALE_RETURN', 'CORRECTION');

-- CreateEnum
CREATE TYPE "TreatmentAction" AS ENUM ('UPDATE', 'ACTIVATE', 'DEACTIVATE', 'DELETE');

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "reason" TEXT,
ADD COLUMN     "reversesId" INTEGER,
ADD COLUMN     "source" "MovementSource" NOT NULL DEFAULT 'MANUAL';

-- CreateTable
CREATE TABLE "TreatmentChange" (
    "id" SERIAL NOT NULL,
    "treatmentId" INTEGER NOT NULL,
    "treatmentName" TEXT NOT NULL,
    "action" "TreatmentAction" NOT NULL,
    "reason" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "snapshot" TEXT,
    "userId" INTEGER,
    "userName" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreatmentChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TreatmentChange_treatmentId_idx" ON "TreatmentChange"("treatmentId");

-- CreateIndex
CREATE INDEX "TreatmentChange_createdAt_idx" ON "TreatmentChange"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_reversesId_key" ON "StockMovement"("reversesId");

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "StockMovement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Los movimientos anteriores creados por ventas y devoluciones se marcan como tales,
-- para que no se puedan anular a mano (se corrigen desde el presupuesto).
-- (Solo ASCII: el simbolo del medio de "Venta · Presupuesto" lo cubre el comodin %)
UPDATE "StockMovement" SET "source" = 'SALE' WHERE "notes" LIKE 'Venta %Presupuesto #%';
UPDATE "StockMovement" SET "source" = 'SALE_RETURN' WHERE "notes" LIKE 'Devoluci%Presupuesto #%';
