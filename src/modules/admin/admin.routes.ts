import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, authorizeRoles } from '../../middlewares/auth';
import { AppError } from '../../middlewares/errorHandler';
import { getClientContext } from '../../middlewares/security';
import { logAuditEvent, verifyAuditChainIntegrity } from '../audit/audit.service';

const router = Router();

router.use(authenticate, authorizeRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'));

router.get('/overview', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [
      totalUsers,
      totalPosts,
      totalPolls,
      openReports,
      pendingMapIssues,
      pendingWikiRevisions,
      pendingAppeals,
    ] = await Promise.all([
      prisma.user.count({ where: { deletedAt: null } }),
      prisma.post.count(),
      prisma.poll.count(),
      prisma.report.count({ where: { status: { in: ['OPEN', 'AUTO_HIDDEN_PENDING_REVIEW'] } } }),
      prisma.mapIssue.count({ where: { moderationStatus: 'UNDER_ADMIN_REVIEW' } }),
      prisma.wikiRevision.count({ where: { status: 'PENDING' } }),
      prisma.moderationAppeal.count({ where: { status: 'PENDING' } }),
    ]);

    res.json({
      success: true,
      data: {
        totalUsers,
        totalPosts,
        totalPolls,
        openReports,
        pendingMapIssues,
        pendingWikiRevisions,
        pendingAppeals,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Deleted ও Suspended ইউজারসহ সকল ব্যবহারকারী তালিকা (নিরাপত্তার জন্য)
router.get(
  '/users',
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const search = ((req.query.search as string) || '').trim();
      const users = await prisma.user.findMany({
        where: search
          ? {
              OR: [
                { email: { contains: search, mode: 'insensitive' } },
                { profile: { displayName: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {},
        orderBy: { createdAt: 'desc' },
        take: 40,
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          deletedAt: true,
          createdAt: true,
          profile: { select: { displayName: true, district: true } },
        },
      });
      res.json({ success: true, data: users });
    } catch (err) {
      next(err);
    }
  }
);

// অ্যাডমিন সিকিউরিটি ইন্সপেক্টর: Suspended বা Deleted অ্যাকাউন্টসহ যেকোনো ইউজারের সব পোস্ট ও অ্যাক্টিভিটি দেখা
router.get(
  '/users/:userId/activity',
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const targetUser = await prisma.user.findUnique({
        where: { id: req.params.userId },
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          deletedAt: true,
          lastLoginAt: true,
          lastLoginIp: true,
          createdAt: true,
          profile: true,
          posts: { orderBy: { createdAt: 'desc' }, take: 30 },
          comments: { orderBy: { createdAt: 'desc' }, take: 30 },
          polls: { orderBy: { createdAt: 'desc' }, take: 30 },
          mapIssues: { orderBy: { createdAt: 'desc' }, take: 30 },
          scamReports: { orderBy: { createdAt: 'desc' }, take: 30 },
          awarenessPosts: { orderBy: { createdAt: 'desc' }, take: 30 },
          digitalProjects: { orderBy: { createdAt: 'desc' }, take: 30 },
          auditLogs: { orderBy: { sequenceNumber: 'desc' }, take: 40 },
        },
      });

      if (!targetUser) throw new AppError('ব্যবহারকারী পাওয়া যায়নি।', 404);

      const meta = getClientContext(req);
      await logAuditEvent({
        actorId: req.user!.userId,
        actorRole: req.user!.role,
        action: 'ADMIN_INSPECTED_USER_ACTIVITY',
        targetType: 'USER',
        targetId: targetUser.id,
        ipAddress: meta.ip,
        userAgent: meta.userAgent,
      });

      res.json({ success: true, data: targetUser });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/appeals',
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const appeals = await prisma.moderationAppeal.findMany({
        where: { status: 'PENDING' },
        orderBy: { createdAt: 'asc' },
        include: {
          appellant: { select: { id: true, email: true } },
          report: { select: { id: true, targetType: true, reason: true } },
        },
      });
      res.json({ success: true, data: appeals });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/map-issues', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const issues = await prisma.mapIssue.findMany({
      where: { moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] } },
      orderBy: { updatedAt: 'desc' },
      take: 30,
      select: { id: true, title: true, district: true, progressStatus: true },
    });
    res.json({ success: true, data: issues });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/audit-logs',
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = 25;
      const logs = await prisma.auditLog.findMany({
        orderBy: { sequenceNumber: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: { actor: { select: { id: true, email: true, role: true } } },
      });
      res.json({ success: true, data: logs });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/audit-logs/verify-chain',
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await verifyAuditChainIntegrity();
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
);

const updateUserStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: z.string().min(5).max(500),
});

router.patch(
  '/users/:userId/status',
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { status, reason } = updateUserStatusSchema.parse(req.body);
      const targetUser = await prisma.user.findUnique({ where: { id: req.params.userId } });

      if (!targetUser) throw new AppError('ব্যবহারকারী পাওয়া যায়নি।', 404);
      if (targetUser.role === 'SUPER_ADMIN') {
        throw new AppError('সুপার অ্যাডমিনের স্ট্যাটাস পরিবর্তন করা যাবে না।', 403);
      }

      await prisma.user.update({
        where: { id: targetUser.id },
        data: { status },
      });

      const meta = getClientContext(req);
      await logAuditEvent({
        actorId: req.user!.userId,
        actorRole: req.user!.role,
        action: `USER_STATUS_CHANGED_TO_${status}`,
        targetType: 'USER',
        targetId: targetUser.id,
        details: { previousStatus: targetUser.status, reason },
        ipAddress: meta.ip,
        userAgent: meta.userAgent,
      });

      res.json({ success: true, message: 'ব্যবহারকারীর অ্যাকাউন্ট স্ট্যাটাস হালনাগাদ হয়েছে।' });
    } catch (err) {
      next(err);
    }
  }
);

export default router;