-- CreateTable
CREATE TABLE `payment_orders` (
    `razorpayOrderId` VARCHAR(100) NOT NULL,
    `linkId` VARCHAR(100) NOT NULL,
    `productId` VARCHAR(100) NOT NULL,
    `amountPaise` INTEGER NOT NULL,
    `currency` VARCHAR(8) NOT NULL DEFAULT 'INR',
    `status` VARCHAR(12) NOT NULL DEFAULT 'created',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `paidAt` DATETIME(3) NULL,
    `razorpayPaymentId` VARCHAR(100) NULL,

    UNIQUE INDEX `payment_orders_razorpayPaymentId_key`(`razorpayPaymentId`),
    INDEX `payment_orders_status_createdAt_idx`(`status`, `createdAt`),
    PRIMARY KEY (`razorpayOrderId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

