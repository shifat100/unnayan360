import { ContentStatus, Prisma, ReportReason } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middlewares/errorHandler';
import { logAuditEvent } from '../audit/audit.service';
import { deleteGithubFile } from '../github/githubStorage.service';

interface ClientMeta {
  ip: string;
  userAgent: string;
}

const REASON_WEIGHT: Record<ReportReason, number> = {
  DOXXING: 5,
  ILLEGAL_ACTIVITY: 5,
  FRAUD: 4,
  HARASSMENT: 4,
  COPYRIGHT: 3,
  MISINFORMATION: 2,
  SPAM: 2,
  OTHER: 1,
};

async function setTargetStatus(
  tx: Prisma.TransactionClient,
  targetType: string,
  targetId: string,
  status: ContentStatus
) {
  switch (targetType) {
    // case 'POST':
    //   await tx.post.update({ where: { id: targetId }, data: { status } });
    //  break;
    case 'POST': {
      const updatedPost = await tx.post.update({ where: { id: targetId }, data: { status } });
      if (status === 'PERMANENTLY_REMOVED' && updatedPost.githubPath) {
        await deleteGithubFile(updatedPost.githubPath, 'moderation_removed').catch(() => null);
      }
      break;
    }
    case 'COMMENT':
      await tx.comment.update({ where: { id: targetId }, data: { status } });
      break;
    case 'POLL':
      await tx.poll.update({ where: { id: targetId }, data: { status } });
      break;
    case 'MAP_ISSUE':
      await tx.mapIssue.update({ where: { id: targetId }, data: { moderationStatus: status } });
      break;
    case 'DIGITAL_PROJECT':
      await tx.digitalProject.update({ where: { id: targetId }, data: { moderationStatus: status } });
      break;
  }
}

// ১. রিপোর্ট জমা দেওয়া ও স্বয়ংক্রিয় ঝুঁকি মূল্যায়ন (Section 4)
export async function submitReport(
  reporterId: string,
  reporterRole: string,
  data: { targetType: string; targetId: string; reason: ReportReason; description: string },
  meta: ClientMeta
) {
  const user = await prisma.user.findUnique({ where: { id: reporterId } });
  if (!user) throw new AppError('ব্যবহারকারী পাওয়া যায়নি।', 404);

  // অ্যাকাউন্টের বয়স ৭ দিনের বেশি হলে বিশ্বাসযোগ্যতা +১
  const accountAgeDays = (Date.now() - user.createdAt.getTime()) / (1000 * 60 * 60 * 24);
  const trustBonus = accountAgeDays >= 7 ? 1 : 0;
  const riskScore = REASON_WEIGHT[data.reason] + trustBonus;

  let report;
  try {
    report = await prisma.report.create({
      data: {
        reporterId,
        targetType: data.targetType,
        targetId: data.targetId,
        reason: data.reason,
        description: data.description,
        riskScore,
        status: 'OPEN',
      },
    });
  } catch (err: unknown) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError('আপনি ইতোমধ্যে এই কনটেন্টের বিরুদ্ধে রিপোর্ট করেছেন।', 409);
    }
    throw err;
  }

  // একই কনটেন্টের মোট ঝুঁকি স্কোর হিসাব করা
  const aggregate = await prisma.report.aggregate({
    where: {
      targetType: data.targetType,
      targetId: data.targetId,
      status: { in: ['OPEN', 'UNDER_REVIEW', 'AUTO_HIDDEN_PENDING_REVIEW'] },
    },
    _sum: { riskScore: true },
    _count: { id: true },
  });

  const totalScore = aggregate._sum.riskScore || 0;
  const totalCount = aggregate._count.id || 0;

  // গুরুতর বা একাধিক বিশ্বাসযোগ্য রিপোর্ট হলে সাময়িকভাবে হাইড করে অ্যাডমিন রিভিউতে পাঠানো
  const shouldAutoHide = (riskScore >= 6 && accountAgeDays >= 7) || totalScore >= 9 || totalCount >= 3;

  await prisma.$transaction(async (tx) => {
    if (shouldAutoHide) {
      await setTargetStatus(tx, data.targetType, data.targetId, 'TEMPORARILY_HIDDEN');
      await tx.report.updateMany({
        where: { targetType: data.targetType, targetId: data.targetId, status: 'OPEN' },
        data: { status: 'AUTO_HIDDEN_PENDING_REVIEW' },
      });
    } else {
      await setTargetStatus(tx, data.targetType, data.targetId, 'REPORTED');
    }
  });

  await logAuditEvent({
    actorId: reporterId,
    actorRole: reporterRole,
    action: shouldAutoHide ? 'CONTENT_REPORTED_AND_AUTO_HIDDEN' : 'CONTENT_REPORTED',
    targetType: data.targetType,
    targetId: data.targetId,
    details: { reportId: report.id, reason: data.reason, riskScore, totalScore },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return {
    reportId: report.id,
    autoHidden: shouldAutoHide,
    message: shouldAutoHide
      ? 'উচ্চ ঝুঁকির কারণে কনটেন্টটি সাময়িকভাবে লুকানো হয়েছে এবং অ্যাডমিন পর্যালোচনায় পাঠানো হয়েছে।'
      : 'আপনার রিপোর্টটি গৃহীত হয়েছে এবং প্রাথমিক যাচাইয়ের জন্য পাঠানো হয়েছে।',
  };
}

// ২. মডারেটর/অ্যাডমিন কিউ দেখা
export async function getModerationQueue(status?: string) {
  return prisma.report.findMany({
    where: status ? { status: status as never } : { status: { in: ['OPEN', 'AUTO_HIDDEN_PENDING_REVIEW', 'UNDER_REVIEW'] } },
    orderBy: [{ riskScore: 'desc' }, { createdAt: 'asc' }],
    take: 50,
    include: {
      reporter: { select: { id: true, email: true } },
    },
  });
}

// ৩. অ্যাডমিন কর্তৃক রিপোর্ট পর্যালোচনা ও সিদ্ধান্ত
export async function reviewReport(
  reportId: string,
  adminId: string,
  adminRole: string,
  data: { decision: 'REMOVE' | 'DISMISS'; reviewNote: string },
  meta: ClientMeta
) {
  const report = await prisma.report.findUnique({ where: { id: reportId } });
  if (!report) throw new AppError('রিপোর্ট পাওয়া যায়নি।', 404);

  const newReportStatus = data.decision === 'REMOVE' ? 'RESOLVED_REMOVED' : 'RESOLVED_DISMISSED';
  const newContentStatus: ContentStatus =
    data.decision === 'REMOVE' ? 'PERMANENTLY_REMOVED' : 'REPUBLISHED';

  await prisma.$transaction(async (tx) => {
    await tx.report.updateMany({
      where: {
        targetType: report.targetType,
        targetId: report.targetId,
        status: { in: ['OPEN', 'AUTO_HIDDEN_PENDING_REVIEW', 'UNDER_REVIEW'] },
      },
      data: {
        status: newReportStatus,
        reviewedById: adminId,
        reviewNote: data.reviewNote,
        resolvedAt: new Date(),
      },
    });

    await setTargetStatus(tx, report.targetType, report.targetId, newContentStatus);
  });

  await logAuditEvent({
    actorId: adminId,
    actorRole: adminRole,
    action: `MODERATION_${data.decision}`,
    targetType: report.targetType,
    targetId: report.targetId,
    details: { reportId, reviewNote: data.reviewNote, newContentStatus },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return { message: 'মডারেশন সিদ্ধান্ত সফলভাবে কার্যকর এবং অডিট লগে সংরক্ষিত হয়েছে।' };
}

// ৪. অ্যাডমিনের সিদ্ধান্তের বিরুদ্ধে আপিল করা
export async function submitAppeal(
  userId: string,
  role: string,
  data: { reportId: string; reason: string },
  meta: ClientMeta
) {
  const report = await prisma.report.findUnique({ where: { id: data.reportId } });
  if (!report || report.status !== 'RESOLVED_REMOVED') {
    throw new AppError('শুধুমাত্র অপসারিত সিদ্ধান্তের বিরুদ্ধে আপিল করা যাবে।', 400);
  }

  const appeal = await prisma.moderationAppeal.create({
    data: {
      reportId: data.reportId,
      appellantId: userId,
      reason: data.reason,
    },
  });

  await logAuditEvent({
    actorId: userId,
    actorRole: role,
    action: 'MODERATION_APPEAL_SUBMITTED',
    targetType: 'REPORT',
    targetId: data.reportId,
    details: { appealId: appeal.id },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return appeal;
}

// ৫. আপিল পর্যালোচনা (স্বার্থের সংঘাত এড়াতে ভিন্ন অ্যাডমিন বাধ্যতামূলক)
export async function reviewAppeal(
  appealId: string,
  adminId: string,
  adminRole: string,
  data: { decision: 'APPROVED' | 'REJECTED'; decisionNote: string },
  meta: ClientMeta
) {
  const appeal = await prisma.moderationAppeal.findUnique({
    where: { id: appealId },
    include: { report: true },
  });
  if (!appeal || appeal.status !== 'PENDING') {
    throw new AppError('সক্রিয় আপিল পাওয়া যায়নি।', 404);
  }

  if (appeal.report.reviewedById === adminId && adminRole !== 'SUPER_ADMIN') {
    throw new AppError('স্বচ্ছতার স্বার্থে পূর্বের সিদ্ধান্তদানকারী অ্যাডমিন নিজেই আপিল পর্যালোচনা করতে পারবেন না।', 403);
  }

  await prisma.$transaction(async (tx) => {
    await tx.moderationAppeal.update({
      where: { id: appealId },
      data: {
        status: data.decision,
        reviewedById: adminId,
        decisionNote: data.decisionNote,
        resolvedAt: new Date(),
      },
    });

    if (data.decision === 'APPROVED') {
      await setTargetStatus(tx, appeal.report.targetType, appeal.report.targetId, 'REPUBLISHED');
    }
  });

  await logAuditEvent({
    actorId: adminId,
    actorRole: adminRole,
    action: `APPEAL_${data.decision}`,
    targetType: appeal.report.targetType,
    targetId: appeal.report.targetId,
    details: { appealId, decisionNote: data.decisionNote },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return { message: 'আপিলের সিদ্ধান্ত সম্পন্ন হয়েছে।' };
}