import { Router, Request, Response, NextFunction } from 'express';
import { AwarenessCategory, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, authorizeRoles, requireActiveAccount } from '../../middlewares/auth';
import { getClientContext } from '../../middlewares/security';
import { logAuditEvent } from '../audit/audit.service';
import { isSafePublicUrl } from '../showcase/showcase.schema';

const router = Router();

const createAwarenessSchema = z.object({
  title: z.string().min(5).max(200),
  description: z.string().min(15).max(10000),
  category: z.enum([
    'SCHOLARSHIP',
    'FREE_COURSE',
    'JOB_INTERNSHIP',
    'TECHNICAL_TRAINING',
    'STUDENT_RESEARCH',
    'JOB_SCAM_AWARENESS',
  ]),
  officialUrl: z.string().url().refine(isSafePublicUrl, 'অবৈধ বা অনিরাপদ URL').optional(),
  deadline: z.string().datetime().optional(),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
    const category = req.query.category as AwarenessCategory | undefined;
    const search = ((req.query.search as string) || '').trim();

    const where: Prisma.AwarenessPostWhereInput = {
      moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] },
      author: { status: 'ACTIVE', deletedAt: null },
      ...(category ? { category } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.awarenessPost.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ isVerified: 'desc' }, { upvoteCount: 'desc' }, { createdAt: 'desc' }],
        include: { author: { select: { id: true, profile: { select: { displayName: true } } } } },
      }),
      prisma.awarenessPost.count({ where }),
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
    const data = createAwarenessSchema.parse(req.body);
    const item = await prisma.awarenessPost.create({
      data: {
        authorId: req.user!.userId,
        title: data.title,
        description: data.description,
        category: data.category,
        officialUrl: data.officialUrl,
        deadline: data.deadline ? new Date(data.deadline) : null,
      },
    });

    const meta = getClientContext(req);
    await logAuditEvent({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'AWARENESS_POST_CREATED',
      targetType: 'AWARENESS_POST',
      targetId: item.id,
      details: { category: data.category },
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    });

    res.status(201).json({ success: true, data: item });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/:id/verify',
  authenticate,
  authorizeRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { isVerified } = z.object({ isVerified: z.boolean() }).parse(req.body);
      await prisma.awarenessPost.update({
        where: { id: req.params.id },
        data: { isVerified },
      });
      res.json({ success: true, message: 'যাচাই অবস্থা হালনাগাদ হয়েছে।' });
    } catch (err) {
      next(err);
    }
  }
);

export default router;