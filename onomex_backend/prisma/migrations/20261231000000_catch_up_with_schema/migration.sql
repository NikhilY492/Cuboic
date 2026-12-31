-- Brings the migration history up to date with schema.prisma.
--
-- The schema was changed several times without a migration. Prisma's generated
-- SQL would drop the old columns with their contents; this one converts them,
-- and changes nothing if any row cannot be converted.
--
-- A database that already matches schema.prisma (for example through
-- `prisma db push`) must NOT run this. Mark it as done instead:
--   npx prisma migrate resolve --applied 20260622160755_add_login_lock_fields
--   npx prisma migrate resolve --applied 20261231000000_catch_up_with_schema

BEGIN;

-- CreateEnum
CREATE TYPE "OrderType" AS ENUM ('DineIn', 'Takeaway');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('Cash', 'Card', 'UPI', 'Gateway');

-- CreateEnum
CREATE TYPE "TableSessionStatus" AS ENUM ('Active', 'Closed', 'Expired');

-- DropForeignKey
ALTER TABLE "RecipeIngredient" DROP CONSTRAINT "RecipeIngredient_recipeId_fkey";

-- DropForeignKey
ALTER TABLE "RecipeIngredient" DROP CONSTRAINT "RecipeIngredient_inventoryItemId_fkey";

-- DropIndex
DROP INDEX "Customer_phone_key";

-- DropIndex
DROP INDEX "RecipeIngredient_recipeId_inventoryItemId_key";

-- AlterTable
ALTER TABLE "Restaurant" ADD COLUMN     "countryCode" TEXT NOT NULL DEFAULT '+91';

-- AlterTable
ALTER TABLE "Table" ADD COLUMN     "outletId" TEXT;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "restaurantId" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "receiptPrinted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "receiptPrintedAt" TIMESTAMP(3),
ALTER COLUMN "customer_session_id" DROP NOT NULL,
ALTER COLUMN "orderType" DROP DEFAULT,
ALTER COLUMN "orderType" TYPE "OrderType" USING (
    CASE lower(regexp_replace("orderType", '[^A-Za-z]', '', 'g'))
        WHEN 'dinein' THEN 'DineIn'
        WHEN 'takeaway' THEN 'Takeaway'
        WHEN 'delivery' THEN 'Takeaway'
        ELSE "orderType" -- an unknown value stops the migration
    END)::"OrderType",
ALTER COLUMN "orderType" SET DEFAULT 'DineIn';

-- AlterTable
ALTER TABLE "Robot" ADD COLUMN     "outletId" TEXT,
ADD COLUMN     "speed" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Delivery" ADD COLUMN     "outletId" TEXT;

-- AlterTable
ALTER TABLE "Payment" ALTER COLUMN "method" TYPE "PaymentMethod" USING (
    CASE lower("method")
        WHEN 'cash' THEN 'Cash'
        WHEN 'card' THEN 'Card'
        WHEN 'upi' THEN 'UPI'
        WHEN 'gateway' THEN 'Gateway'
        WHEN 'online' THEN 'Gateway'
        WHEN 'stripe' THEN 'Gateway'
        WHEN 'razorpay' THEN 'Gateway'
        ELSE "method" -- an unknown value stops the migration
    END)::"PaymentMethod",
ALTER COLUMN "method" SET DEFAULT 'Cash';

-- AlterTable
ALTER TABLE "PlatformFee" ADD COLUMN     "isVoided" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "outletId" TEXT;

-- AlterTable
ALTER TABLE "RobotTelemetry" ADD COLUMN     "speed" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "Outlet" ADD COLUMN     "geofenceEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "geofenceRadius" DOUBLE PRECISION NOT NULL DEFAULT 25,
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION,
ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata';

-- AlterTable
ALTER TABLE "InventoryItem" ADD COLUMN     "ingredientId" TEXT,
ADD COLUMN     "leadTimeDays" DOUBLE PRECISION NOT NULL DEFAULT 2;

-- AlterTable
ALTER TABLE "RecipeIngredient" ADD COLUMN     "ingredientId" TEXT;

-- AlterTable
ALTER TABLE "TableSession" ADD COLUMN     "outletId" TEXT,
ALTER COLUMN "status" DROP DEFAULT,
ALTER COLUMN "status" TYPE "TableSessionStatus" USING (initcap("status")::"TableSessionStatus"),
ALTER COLUMN "status" SET DEFAULT 'Active';

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "outletId" TEXT;

-- AlterTable
ALTER TABLE "Printer" ADD COLUMN     "outletId" TEXT;

-- AlterTable
ALTER TABLE "PrintLog" ADD COLUMN     "outletId" TEXT;

-- CreateTable
CREATE TABLE "OutletMenuItem" (
    "id" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "price" DOUBLE PRECISION,
    "isAvailable" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutletMenuItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "quantity" INTEGER NOT NULL,
    "isDelivered" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ingredient" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'General',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ingredient_pkey" PRIMARY KEY ("id")
);

-- MoveData: a customer known to one restaurant only now belongs to it
UPDATE "Customer" c SET "restaurantId" = o."restaurantId"
FROM (
    SELECT "customerId", min("restaurantId") AS "restaurantId"
    FROM "Order" WHERE "customerId" IS NOT NULL
    GROUP BY "customerId" HAVING count(DISTINCT "restaurantId") = 1
) o
WHERE o."customerId" = c."id";

-- MoveData: order items from the JSON column to their own table
INSERT INTO "OrderItem" ("id", "orderId", "menuItemId", "name", "unitPrice", "quantity", "isDelivered", "createdAt", "updatedAt")
SELECT
    gen_random_uuid()::text,
    o."id",
    coalesce(i.item->>'itemId', i.item->>'item_id', i.item->>'menuItemId'),
    coalesce(i.item->>'name', m."name"),
    coalesce(i.item->>'unitPrice', i.item->>'unit_price', i.item->>'price')::double precision,
    (i.item->>'quantity')::integer,
    coalesce(i.item->>'isDelivered', i.item->>'is_delivered', 'false')::boolean,
    o."createdAt",
    o."updatedAt"
FROM "Order" o
-- some rows hold the list as a JSON string
CROSS JOIN LATERAL jsonb_array_elements(
    CASE jsonb_typeof(o."items") WHEN 'string' THEN (o."items" #>> '{}')::jsonb ELSE o."items" END
) AS i(item)
JOIN "MenuItem" m ON m."id" = coalesce(i.item->>'itemId', i.item->>'item_id', i.item->>'menuItemId');

DO $$
DECLARE missing integer;
BEGIN
    SELECT coalesce(sum(jsonb_array_length(
        CASE jsonb_typeof("items") WHEN 'string' THEN ("items" #>> '{}')::jsonb ELSE "items" END
    )), 0) - (SELECT count(*) FROM "OrderItem") INTO missing FROM "Order";
    IF missing <> 0 THEN
        RAISE EXCEPTION '% order item(s) refer to a dish that no longer exists. Nothing was changed; restore those dishes and run the migration again.', missing;
    END IF;
END $$;

ALTER TABLE "Order" DROP COLUMN "items";

-- MoveData: one restaurant-wide ingredient per stock item name
INSERT INTO "Ingredient" ("id", "restaurantId", "name", "unit", "category", "updatedAt")
SELECT DISTINCT ON (o."restaurantId", i."name")
    gen_random_uuid()::text, o."restaurantId", i."name", i."unit", i."category", CURRENT_TIMESTAMP
FROM "InventoryItem" i JOIN "Outlet" o ON o."id" = i."outletId"
ORDER BY o."restaurantId", i."name", i."createdAt";

UPDATE "InventoryItem" i SET "ingredientId" = g."id"
FROM "Outlet" o, "Ingredient" g
WHERE o."id" = i."outletId" AND g."restaurantId" = o."restaurantId" AND g."name" = i."name";

UPDATE "RecipeIngredient" r SET "ingredientId" = i."ingredientId"
FROM "InventoryItem" i WHERE i."id" = r."inventoryItemId";

-- A recipe listed the same ingredient once per outlet; keep one row of each
DELETE FROM "RecipeIngredient" a USING "RecipeIngredient" b
WHERE a."recipeId" = b."recipeId" AND a."ingredientId" = b."ingredientId" AND a."id" > b."id";

ALTER TABLE "RecipeIngredient" DROP COLUMN "inventoryItemId",
ALTER COLUMN "ingredientId" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "OutletMenuItem_outletId_menuItemId_key" ON "OutletMenuItem"("outletId", "menuItemId");

-- CreateIndex
CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");

-- CreateIndex
CREATE INDEX "OrderItem_menuItemId_idx" ON "OrderItem"("menuItemId");

-- CreateIndex
CREATE UNIQUE INDEX "Ingredient_restaurantId_name_key" ON "Ingredient"("restaurantId", "name");

-- CreateIndex
CREATE INDEX "Customer_phone_idx" ON "Customer"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_restaurantId_phone_key" ON "Customer"("restaurantId", "phone");

-- CreateIndex
CREATE INDEX "InventoryItem_outletId_ingredientId_idx" ON "InventoryItem"("outletId", "ingredientId");

-- CreateIndex
CREATE UNIQUE INDEX "RecipeIngredient_recipeId_ingredientId_key" ON "RecipeIngredient"("recipeId", "ingredientId");

-- CreateIndex
CREATE INDEX "TableSession_outletId_idx" ON "TableSession"("outletId");

-- AddForeignKey
ALTER TABLE "Table" ADD CONSTRAINT "Table_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutletMenuItem" ADD CONSTRAINT "OutletMenuItem_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutletMenuItem" ADD CONSTRAINT "OutletMenuItem_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Robot" ADD CONSTRAINT "Robot_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_robotId_fkey" FOREIGN KEY ("robotId") REFERENCES "Robot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformFee" ADD CONSTRAINT "PlatformFee_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ingredient" ADD CONSTRAINT "Ingredient_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TableSession" ADD CONSTRAINT "TableSession_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Printer" ADD CONSTRAINT "Printer_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrintLog" ADD CONSTRAINT "PrintLog_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
