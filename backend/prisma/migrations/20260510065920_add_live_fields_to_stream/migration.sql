/*
  Warnings:

  - A unique constraint covering the columns `[streamKey]` on the table `Stream` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE `stream` ADD COLUMN `endedAt` DATETIME(3) NULL,
    ADD COLUMN `isLive` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `startedAt` DATETIME(3) NULL,
    ADD COLUMN `streamKey` VARCHAR(191) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `Stream_streamKey_key` ON `Stream`(`streamKey`);
