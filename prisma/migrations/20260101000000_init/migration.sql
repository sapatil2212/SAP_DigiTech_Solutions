-- CreateTable
CREATE TABLE `jobs` (
    `id` CHAR(36) NOT NULL,
    `slug` VARCHAR(80) NOT NULL,
    `title` VARCHAR(150) NOT NULL,
    `department` VARCHAR(80) NOT NULL,
    `location` VARCHAR(120) NOT NULL,
    `jobType` VARCHAR(20) NOT NULL,
    `workMode` VARCHAR(20) NOT NULL,
    `experience` VARCHAR(60) NOT NULL,
    `salaryRange` VARCHAR(80) NULL,
    `summary` VARCHAR(500) NOT NULL,
    `description` MEDIUMTEXT NOT NULL,
    `responsibilities` JSON NOT NULL,
    `requirements` JSON NOT NULL,
    `skills` JSON NOT NULL,
    `benefits` JSON NOT NULL,
    `openings` INTEGER NOT NULL DEFAULT 1,
    `deadline` DATE NULL,
    `status` VARCHAR(12) NOT NULL DEFAULT 'draft',
    `publishedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `jobs_slug_key`(`slug`),
    INDEX `jobs_status_publishedAt_idx`(`status`, `publishedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `applications` (
    `id` CHAR(36) NOT NULL,
    `jobId` CHAR(36) NULL,
    `jobTitle` VARCHAR(150) NOT NULL,
    `fullName` VARCHAR(100) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `phone` VARCHAR(30) NOT NULL,
    `currentLocation` VARCHAR(100) NOT NULL,
    `totalExperience` VARCHAR(40) NOT NULL,
    `currentCompanyRole` VARCHAR(150) NOT NULL,
    `noticePeriod` VARCHAR(40) NOT NULL,
    `expectedCtc` VARCHAR(40) NOT NULL,
    `currentCtc` VARCHAR(40) NULL,
    `linkedin` VARCHAR(300) NULL,
    `coverNote` TEXT NULL,
    `cvStoredName` VARCHAR(80) NOT NULL,
    `cvOriginalName` VARCHAR(120) NOT NULL,
    `cvMime` VARCHAR(100) NOT NULL,
    `cvSize` INTEGER NOT NULL,
    `status` VARCHAR(12) NOT NULL DEFAULT 'new',
    `ip` VARCHAR(64) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `applications_jobId_createdAt_idx`(`jobId`, `createdAt`),
    INDEX `applications_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `applications_jobId_email_createdAt_idx`(`jobId`, `email`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `code_packages` (
    `token` VARCHAR(64) NOT NULL,
    `productId` VARCHAR(100) NOT NULL,
    `productName` VARCHAR(150) NOT NULL,
    `version` VARCHAR(30) NOT NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `storageFileName` VARCHAR(300) NOT NULL,
    `fileSizeBytes` BIGINT NOT NULL,
    `downloadCount` INTEGER NOT NULL DEFAULT 0,
    `uploadedAt` DATETIME(3) NOT NULL,

    INDEX `code_packages_productId_uploadedAt_idx`(`productId`, `uploadedAt`),
    PRIMARY KEY (`token`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `download_sessions` (
    `sessionToken` VARCHAR(64) NOT NULL,
    `packageToken` VARCHAR(64) NOT NULL,
    `productId` VARCHAR(100) NOT NULL,
    `productName` VARCHAR(150) NOT NULL,
    `version` VARCHAR(30) NOT NULL,
    `customerName` VARCHAR(150) NOT NULL,
    `customerEmail` VARCHAR(254) NOT NULL,
    `customerPhone` VARCHAR(30) NULL,
    `customerAddress` TEXT NULL,
    `paymentId` VARCHAR(100) NULL,
    `amount` INTEGER NULL,
    `downloadCount` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,

    INDEX `download_sessions_customerEmail_idx`(`customerEmail`),
    INDEX `download_sessions_paymentId_idx`(`paymentId`),
    INDEX `download_sessions_packageToken_idx`(`packageToken`),
    INDEX `download_sessions_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`sessionToken`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_links` (
    `id` VARCHAR(100) NOT NULL,
    `productId` VARCHAR(100) NOT NULL,
    `productName` VARCHAR(150) NOT NULL,
    `amount` INTEGER NOT NULL,
    `originalPrice` INTEGER NOT NULL,
    `clientName` VARCHAR(150) NULL,
    `clientEmail` VARCHAR(254) NULL,
    `clientPhone` VARCHAR(30) NULL,
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `expiresAt` DATETIME(3) NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `totalPaidCount` INTEGER NOT NULL DEFAULT 0,
    `url` VARCHAR(255) NOT NULL,
    `isCustom` BOOLEAN NOT NULL DEFAULT false,

    INDEX `payment_links_productId_idx`(`productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `custom_products` (
    `id` VARCHAR(100) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `tagline` VARCHAR(300) NOT NULL,
    `url` VARCHAR(300) NOT NULL,
    `localImg` VARCHAR(300) NOT NULL,
    `badge` VARCHAR(60) NOT NULL,
    `categoryName` VARCHAR(100) NOT NULL,
    `categoryGroup` VARCHAR(40) NOT NULL,
    `heroDesc` TEXT NOT NULL,
    `detailedDesc` MEDIUMTEXT NOT NULL,
    `techStack` JSON NOT NULL,
    `features` JSON NOT NULL,
    `whiteLabel` JSON NOT NULL,
    `sourceCodeOffer` JSON NOT NULL,
    `interactiveCapabilities` JSON NOT NULL,
    `faqs` JSON NOT NULL,
    `stats` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_price_overrides` (
    `productId` VARCHAR(100) NOT NULL,
    `fixedPrice` INTEGER NOT NULL,
    `originalPrice` INTEGER NOT NULL,
    `discountPercentage` DECIMAL(5, 2) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`productId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payments` (
    `razorpayPaymentId` VARCHAR(100) NOT NULL,
    `orderId` VARCHAR(100) NULL,
    `productId` VARCHAR(100) NULL,
    `linkId` VARCHAR(100) NULL,
    `amount` INTEGER NOT NULL,
    `currency` VARCHAR(8) NOT NULL DEFAULT 'INR',
    `status` VARCHAR(20) NOT NULL,
    `sessionToken` VARCHAR(64) NULL,
    `source` VARCHAR(20) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `payments_productId_idx`(`productId`),
    PRIMARY KEY (`razorpayPaymentId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `applications` ADD CONSTRAINT `applications_jobId_fkey` FOREIGN KEY (`jobId`) REFERENCES `jobs`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `download_sessions` ADD CONSTRAINT `download_sessions_packageToken_fkey` FOREIGN KEY (`packageToken`) REFERENCES `code_packages`(`token`) ON DELETE CASCADE ON UPDATE CASCADE;
