-- CreateTable
CREATE TABLE `sales_leads` (
    `id` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `company` VARCHAR(120) NOT NULL DEFAULT '',
    `phone` VARCHAR(30) NOT NULL DEFAULT '',
    `email` VARCHAR(254) NOT NULL DEFAULT '',
    `source` VARCHAR(20) NOT NULL,
    `stage` VARCHAR(12) NOT NULL DEFAULT 'New',
    `value` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `nextFollowUp` DATE NULL,
    `notes` VARCHAR(500) NOT NULL DEFAULT '',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `sales_leads_employeeId_stage_idx`(`employeeId`, `stage`),
    INDEX `sales_leads_employeeId_nextFollowUp_idx`(`employeeId`, `nextFollowUp`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sales_leads` ADD CONSTRAINT `sales_leads_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;