import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requireActiveAccount } from '../../middlewares/auth';

const router = Router();

const upvoteSchema = z.object({
  targetType: z.enum([
    'POST',
    'MAP_ISSUE',
    'WIKI_ARTICLE',
    'DIGITAL_PROJECT',
    'SCAM_REPORT',
    'AWARENESS_POST',
    'DEV_REQUEST',
  ]),
  targetId: z.string().uuid(),
});

const bookmarkSchema = z.object({
  targetType: z.enum([
    'POST',
    'POLL',
    'MAP_ISSUE',
    'WIKI_ARTICLE',
    'DIGITAL_PROJECT',
    'SCAM_REPORT',
    'AWARENESS_POST',
  ]),
  targetId: z.string().uuid(),
  title: z.string().min(1).max(200),
  link: z.string().min(1).max(250).refine((l) => l.startsWith('/'), 'সঠিক অভ্যন্তরীণ লিংক দিন'),
});

router.post(
  '/upvote',
  authenticate,
  requireActiveAccount,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { targetType, targetId } = upvoteSchema.parse(req.body);
      const userId = req.user!.userId;

      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.upvote.findUnique({
          where: { userId_targetType_targetId: { userId, targetType, targetId } },
        });

        const delta = existing ? -1 : 1;
        if (existing) {
          await tx.upvote.delete({ where: { id: existing.id } });
        } else {
          await tx.upvote.create({ data: { userId, targetType, targetId } });
        }

        if (targetType === 'POST') {
          await tx.post.update({ where: { id: targetId }, data: { upvoteCount: { increment: delta } } });
        } else if (targetType === 'MAP_ISSUE') {
          await tx.mapIssue.update({ where: { id: targetId }, data: { upvoteCount: { increment: delta } } });
        } else if (targetType === 'WIKI_ARTICLE') {
          await tx.wikiArticle.update({ where: { id: targetId }, data: { upvoteCount: { increment: delta } } });
        } else if (targetType === 'DIGITAL_PROJECT') {
          await tx.digitalProject.update({ where: { id: targetId }, data: { upvoteCount: { increment: delta } } });
        } else if (targetType === 'SCAM_REPORT') {
          await tx.scamReport.update({ where: { id: targetId }, data: { upvoteCount: { increment: delta } } });
        } else if (targetType === 'AWARENESS_POST') {
          await tx.awarenessPost.update({ where: { id: targetId }, data: { upvoteCount: { increment: delta } } });
        } else if (targetType === 'DEV_REQUEST') {
          await tx.developmentRequest.update({ where: { id: targetId }, data: { upvoteCount: { increment: delta } } });
        }

        return { upvoted: !existing };
      });

      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/bookmarks', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const items = await prisma.bookmark.findMany({
      where: { userId: req.user!.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/bookmarks',
  authenticate,
  requireActiveAccount,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = bookmarkSchema.parse(req.body);
      const userId = req.user!.userId;

      const existing = await prisma.bookmark.findUnique({
        where: {
          userId_targetType_targetId: {
            userId,
            targetType: data.targetType,
            targetId: data.targetId,
          },
        },
      });

      if (existing) {
        await prisma.bookmark.delete({ where: { id: existing.id } });
        res.json({ success: true, bookmarked: false });
        return;
      }

      await prisma.bookmark.create({ data: { userId, ...data } });
      res.json({ success: true, bookmarked: true });
    } catch (err) {
      next(err);
    }
  }
);

// শুধুমাত্র ব্যবহারকারীর জয়েনিং তারিখের (createdAt) পরের নোটিফিকেশন দেখাবে
router.get('/notifications', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { createdAt: true },
    });

    const joinedAt = user?.createdAt ?? new Date(0);

    const [items, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: {
          userId: req.user!.userId,
          createdAt: { gte: joinedAt },
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      prisma.notification.count({
        where: {
          userId: req.user!.userId,
          isRead: false,
          createdAt: { gte: joinedAt },
        },
      }),
    ]);

    res.json({ success: true, data: { items, unreadCount, joinedAt } });
  } catch (err) {
    next(err);
  }
});

router.patch('/notifications/read-all', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.user!.userId, isRead: false },
      data: { isRead: true },
    });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;