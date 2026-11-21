-- CreateTable
CREATE TABLE `employees` (
    `id` CHAR(36) NOT NULL,
    `employeeCode` VARCHAR(20) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `passwordHash` VARCHAR(255) NOT NULL,
    `fullName` VARCHAR(100) NOT NULL,
    `phone` VARCHAR(30) NOT NULL,
    `department` VARCHAR(80) NOT NULL,
    `designation` VARCHAR(100) NOT NULL,
    `employmentType` VARCHAR(20) NOT NULL,
    `expectedJoiningDate` DATE NULL,
    `onboardingStatus` VARCHAR(20) NOT NULL DEFAULT 'not_started',
    `onboardingData` JSON NOT NULL,
    `policiesAcceptedAt` DATETIME(3) NULL,
    `onboardingSubmittedAt` DATETIME(3) NULL,
    `lastLoginAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employees_employeeCode_key`(`employeeCode`),
    UNIQUE INDEX `employees_email_key`(`email`),
    INDEX `employees_onboardingStatus_createdAt_idx`(`onboardingStatus`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;