import { Router, Request, Response, NextFunction } from 'express';
import { DevRequestStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, authorizeRoles, optionalAuthenticate } from '../../middlewares/auth';
import { authRateLimiter, getClientContext } from '../../middlewares/security';
import { logAuditEvent } from '../audit/audit.service';
import { createNotification } from '../engagement/notify';

const router = Router();

const createRequestSchema = z.object({
  category: z.enum(['FEATURE_REQUEST', 'BUG_REPORT', 'IMPROVEMENT', 'OTHER']).default('IMPROVEMENT'),
  title: z.string().min(4).max(200),
  description: z.string().min(10).max(3000),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const status = req.query.status as DevRequestStatus | undefined;
    const where: Prisma.DevelopmentRequestWhereInput = {
      ...(status ? { status } : {}),
      OR: [{ userId: null }, { user: { status: 'ACTIVE', deletedAt: null } }],
    };

    const items = await prisma.developmentRequest.findMany({
      where,
      orderBy: [{ upvoteCount: 'desc' }, { createdAt: 'desc' }],
      take: 50,
      include: { user: { select: { id: true, profile: { select: { displayName: true } } } } },
    });
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
});

router.post('/', authRateLimiter, optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createRequestSchema.parse(req.body);
    const created = await prisma.developmentRequest.create({
      data: {
        userId: req.user?.userId ?? null,
        ...data,
      },
    });
    res.status(201).json({
      success: true,
      data: created,
      message: 'আপনার পরামর্শ/অনুরোধটি ডেভেলপমেন্ট টিমের কাছে পাঠানো হয়েছে। ধন্যবাদ!',
    });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/:id/status',
  authenticate,
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { status, adminNote } = z
        .object({
          status: z.enum(['RECEIVED', 'PLANNED', 'IN_PROGRESS', 'COMPLETED']),
          adminNote: z.string().max(500).optional(),
        })
        .parse(req.body);

      const updated = await prisma.developmentRequest.update({
        where: { id: req.params.id },
        data: { status, adminNote },
      });

      if (updated.userId) {
        await createNotification({
          userId: updated.userId,
          title: 'আপনার ডেভেলপমেন্ট অনুরোধের আপডেট',
          message: `"${updated.title}" অনুরোধটির বর্তমান অবস্থা: ${status}`,
          link: '/dev-feedback',
        });
      }

      const meta = getClientContext(req);
      await logAuditEvent({
        actorId: req.user!.userId,
        actorRole: req.user!.role,
        action: 'DEV_REQUEST_UPDATED',
        targetType: 'DEV_REQUEST',
        targetId: updated.id,
        details: { status, adminNote },
        ipAddress: meta.ip,
        userAgent: meta.userAgent,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;