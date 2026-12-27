import { Router, Request, Response, NextFunction } from 'express';
import { Prisma, ScamCategory } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, authorizeRoles, requireActiveAccount } from '../../middlewares/auth';
import { AppError } from '../../middlewares/errorHandler';
import { getClientContext } from '../../middlewares/security';
import { logAuditEvent } from '../audit/audit.service';
import { createNotification } from '../engagement/notify';

const router = Router();

const createScamSchema = z.object({
  title: z.string().min(5).max(200),
  description: z.string().min(20).max(5000),
  category: z.enum(['MOBILE_BANKING', 'JOB_SCAM', 'ONLINE_SCAM', 'CASH_EXTORTION']),
  scammerIdentifier: z.string().max(150).optional(),
  district: z.string().max(50).optional(),
  evidenceUrl: z
    .string()
    .url()
    .refine((u) => u.startsWith('https://') || u.startsWith('http://'))
    .optional(),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const category = req.query.category as ScamCategory | undefined;
    const search = ((req.query.search as string) || '').trim();

    const where: Prisma.ScamReportWhereInput = {
      moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] },
      author: { status: 'ACTIVE', deletedAt: null },
      ...(category ? { category } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
              { scammerIdentifier: { contains: search, mode: 'insensitive' } },
              { district: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.scamReport.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ upvoteCount: 'desc' }, { createdAt: 'desc' }],
        include: { author: { select: { id: true, profile: { select: { displayName: true } } } } },
      }),
      prisma.scamReport.count({ where }),
    ]);

    res.json({
      success: true,
      data: { items, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, requireActiveAccount, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createScamSchema.parse(req.body);
    const report = await prisma.scamReport.create({
      data: {
        authorId: req.user!.userId,
        ...data,
        moderationStatus: 'UNDER_ADMIN_REVIEW',
      },
    });

    const meta = getClientContext(req);
    await logAuditEvent({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'SCAM_REPORT_SUBMITTED',
      targetType: 'SCAM_REPORT',
      targetId: report.id,
      details: { category: data.category },
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    });

    res.status(201).json({
      success: true,
      data: report,
      message: 'আপনার অভিজ্ঞতা জমা হয়েছে। ব্যক্তিগত তথ্যের সুরক্ষা যাচাইয়ের পর এটি প্রকাশিত হবে।',
    });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/pending',
  authenticate,
  authorizeRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const items = await prisma.scamReport.findMany({
        where: { moderationStatus: 'UNDER_ADMIN_REVIEW' },
        orderBy: { createdAt: 'asc' },
        include: { author: { select: { id: true, email: true, status: true, profile: { select: { displayName: true } } } } },
      });
      res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id/verify',
  authenticate,
  authorizeRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { decision } = z.object({ decision: z.enum(['APPROVED', 'REJECTED']) }).parse(req.body);
      const item = await prisma.scamReport.findUnique({ where: { id: req.params.id } });
      if (!item) throw new AppError('রিপোর্টটি পাওয়া যায়নি।', 404);

      await prisma.scamReport.update({
        where: { id: item.id },
        data: { moderationStatus: decision === 'APPROVED' ? 'PUBLISHED' : 'PERMANENTLY_REMOVED' },
      });

      await createNotification({
        userId: item.authorId,
        title: 'প্রতারণার অভিজ্ঞতা যাচাইয়ের ফলাফল',
        message: `"${item.title}" ${decision === 'APPROVED' ? 'অনুমোদিত ও প্রকাশিত হয়েছে' : 'নীতিমালা অনুযায়ী বাতিল হয়েছে'}।`,
        link: '/scam-reports',
      });

      const meta = getClientContext(req);
      await logAuditEvent({
        actorId: req.user!.userId,
        actorRole: req.user!.role,
        action: `SCAM_REPORT_${decision}`,
        targetType: 'SCAM_REPORT',
        targetId: item.id,
        ipAddress: meta.ip,
        userAgent: meta.userAgent,
      });

      res.json({ success: true, message: 'সিদ্ধান্ত সংরক্ষিত হয়েছে।' });
    } catch (err) {
      next(err);
    }
  }
);

export default router;