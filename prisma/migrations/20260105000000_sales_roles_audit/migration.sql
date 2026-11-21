-- AlterTable
ALTER TABLE `employees` ADD COLUMN `role` VARCHAR(12) NOT NULL DEFAULT 'staff',
    ADD COLUMN `isActive` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `territory` VARCHAR(80) NULL,
    ADD COLUMN `joiningDate` DATE NULL,
    ADD COLUMN `managerId` CHAR(36) NULL;

-- CreateIndex
CREATE INDEX `employees_role_isActive_idx` ON `employees`(`role`, `isActive`);
CREATE INDEX `employees_managerId_idx` ON `employees`(`managerId`);

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_managerId_fkey` FOREIGN KEY (`managerId`) REFERENCES `employees`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` CHAR(36) NOT NULL,
    `actorType` VARCHAR(12) NOT NULL,
    `actorId` VARCHAR(36) NOT NULL,
    `actorLabel` VARCHAR(254) NOT NULL,
    `action` VARCHAR(60) NOT NULL,
    `entity` VARCHAR(40) NOT NULL,
    `entityId` VARCHAR(36) NOT NULL,
    `meta` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_entity_entityId_createdAt_idx`(`entity`, `entityId`, `createdAt`),
    INDEX `audit_logs_actorId_createdAt_idx`(`actorId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
