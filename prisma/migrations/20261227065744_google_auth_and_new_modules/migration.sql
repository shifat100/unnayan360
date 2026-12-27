/*
  Warnings:

  - You are about to drop the `EmailVerificationToken` table. If the table is not empty, all the data it contains will be lost.
  - A unique constraint covering the columns `[googleSub]` on the table `User` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "ScamCategory" AS ENUM ('MOBILE_BANKING', 'JOB_SCAM', 'ONLINE_SCAM', 'CASH_EXTORTION');

-- CreateEnum
CREATE TYPE "AwarenessCategory" AS ENUM ('SCHOLARSHIP', 'FREE_COURSE', 'JOB_INTERNSHIP', 'TECHNICAL_TRAINING', 'STUDENT_RESEARCH', 'JOB_SCAM_AWARENESS');

-- CreateEnum
CREATE TYPE "DevRequestCategory" AS ENUM ('FEATURE_REQUEST', 'BUG_REPORT', 'IMPROVEMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "DevRequestStatus" AS ENUM ('RECEIVED', 'PLANNED', 'IN_PROGRESS', 'COMPLETED');

-- DropForeignKey
ALTER TABLE "EmailVerificationToken" DROP CONSTRAINT "EmailVerificationToken_userId_fkey";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "googleSub" TEXT,
ALTER COLUMN "passwordHash" DROP NOT NULL,
ALTER COLUMN "status" SET DEFAULT 'PENDING_PROFILE';

-- DropTable
DROP TABLE "EmailVerificationToken";

-- DropEnum
DROP TYPE "TokenType";

-- CreateTable
CREATE TABLE "ScamReport" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" "ScamCategory" NOT NULL,
    "scammerIdentifier" TEXT,
    "district" TEXT,
    "evidenceUrl" TEXT,
    "upvoteCount" INTEGER NOT NULL DEFAULT 0,
    "moderationStatus" "ContentStatus" NOT NULL DEFAULT 'UNDER_ADMIN_REVIEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScamReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AwarenessPost" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" "AwarenessCategory" NOT NULL,
    "officialUrl" TEXT,
    "deadline" TIMESTAMP(3),
    "upvoteCount" INTEGER NOT NULL DEFAULT 0,
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "moderationStatus" "ContentStatus" NOT NULL DEFAULT 'PUBLISHED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AwarenessPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DevelopmentRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "category" "DevRequestCategory" NOT NULL DEFAULT 'IMPROVEMENT',
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "DevRequestStatus" NOT NULL DEFAULT 'RECEIVED',
    "adminNote" TEXT,
    "upvoteCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DevelopmentRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ScamReport_category_moderationStatus_idx" ON "ScamReport"("category", "moderationStatus");

-- CreateIndex
CREATE INDEX "AwarenessPost_category_moderationStatus_idx" ON "AwarenessPost"("category", "moderationStatus");

-- CreateIndex
CREATE INDEX "DevelopmentRequest_status_idx" ON "DevelopmentRequest"("status");

-- CreateIndex
CREATE UNIQUE INDEX "User_googleSub_key" ON "User"("googleSub");

-- CreateIndex
CREATE INDEX "User_googleSub_idx" ON "User"("googleSub");

-- AddForeignKey
ALTER TABLE "ScamReport" ADD CONSTRAINT "ScamReport_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AwarenessPost" ADD CONSTRAINT "AwarenessPost_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentRequest" ADD CONSTRAINT "DevelopmentRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
