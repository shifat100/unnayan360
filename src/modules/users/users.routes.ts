import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middlewares/errorHandler';

const router = Router();

router.get('/:id/portfolio', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        status: true,
        createdAt: true,
        profile: {
          select: {
            displayName: true,
            division: true,
            district: true,
            profession: true,
            skills: true,
            bio: true,
          },
        },
        posts: {
          where: { status: { in: ['PUBLISHED', 'REPUBLISHED'] } },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { id: true, title: true, category: true, upvoteCount: true, createdAt: true },
        },
        polls: {
          where: { status: { in: ['PUBLISHED', 'REPUBLISHED'] } },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { id: true, title: true, shareCode: true, pollType: true },
        },
        mapIssues: {
          where: { moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] } },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { id: true, title: true, district: true, progressStatus: true, upvoteCount: true },
        },
        digitalProjects: {
          where: { moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] } },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { id: true, name: true, category: true, clickCount: true, linkStatus: true },
        },
      },
    });

    if (!user || user.status === 'DELETED' || user.status === 'SUSPENDED') {
      throw new AppError('অবদানকারীর প্রোফাইল পাওয়া যায়নি।', 404);
    }

    res.json({ success: true, data: user });
  } catch (err) {
    next(err);
  }
});

export default router;