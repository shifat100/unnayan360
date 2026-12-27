import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../../config/prisma';

const router = Router();

router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const activeAuthorFilter = { status: 'ACTIVE' as const, deletedAt: null };

    const [
      recentResearch,
      activePolls,
      recentMapIssues,
      featuredProjects,
      recentScams,
      recentAwareness,
      stats,
    ] = await Promise.all([
      prisma.post.findMany({
        where: { status: { in: ['PUBLISHED', 'REPUBLISHED'] }, author: activeAuthorFilter },
        orderBy: { createdAt: 'desc' },
        take: 4,
        select: {
          id: true,
          title: true,
          category: true,
          createdAt: true,
          author: { select: { profile: { select: { displayName: true } } } },
        },
      }),
      prisma.poll.findMany({
        where: {
          status: { in: ['PUBLISHED', 'REPUBLISHED'] },
          creator: activeAuthorFilter,
          OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }],
        },
        orderBy: { createdAt: 'desc' },
        take: 4,
        select: {
          id: true,
          title: true,
          shareCode: true,
          pollType: true,
          _count: { select: { votes: true } },
        },
      }),
      prisma.mapIssue.findMany({
        where: { moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] }, author: activeAuthorFilter },
        orderBy: { createdAt: 'desc' },
        take: 4,
        select: {
          id: true,
          title: true,
          district: true,
          upazila: true,
          progressStatus: true,
        },
      }),
      prisma.digitalProject.findMany({
        where: { moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] }, creator: activeAuthorFilter },
        orderBy: { clickCount: 'desc' },
        take: 4,
        select: {
          id: true,
          name: true,
          category: true,
          linkStatus: true,
          clickCount: true,
        },
      }),
      prisma.scamReport.findMany({
        where: { moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] }, author: activeAuthorFilter },
        orderBy: { createdAt: 'desc' },
        take: 4,
        select: { id: true, title: true, category: true, district: true },
      }),
      prisma.awarenessPost.findMany({
        where: { moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] }, author: activeAuthorFilter },
        orderBy: { createdAt: 'desc' },
        take: 4,
        select: { id: true, title: true, category: true, deadline: true },
      }),
      Promise.all([
        prisma.user.count({ where: { status: 'ACTIVE', deletedAt: null } }),
        prisma.post.count({ where: { status: { in: ['PUBLISHED', 'REPUBLISHED'] }, author: activeAuthorFilter } }),
        prisma.mapIssue.count({ where: { progressStatus: 'RESOLVED', author: activeAuthorFilter } }),
      ]),
    ]);

    res.json({
      success: true,
      data: {
        recentResearch,
        activePolls,
        recentMapIssues,
        featuredProjects,
        recentScams,
        recentAwareness,
        stats: {
          activeContributors: stats[0],
          publishedResearch: stats[1],
          resolvedMapIssues: stats[2],
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/about', (_req: Request, res: Response) => {
  res.json({
    success: true,
    data: {
      mission:
        'বাংলাদেশের জনসংখ্যাকে মানবসম্পদে রূপান্তর করে জ্ঞান, গবেষণা, উদ্ভাবন, প্রতারণা প্রতিরোধ, শিক্ষা-কর্মসংস্থানের সুযোগ এবং নাগরিক সমস্যার বাস্তব সমাধান একত্রিত করা।',
      financialStatus:
        'প্ল্যাটফর্মটি সম্পূর্ণ উন্মুক্ত, অলাভজনক ও বিনামূল্যের নাগরিক উদ্যোগ হিসেবে পরিচালিত হচ্ছে। এখানে কোনো পরিকল্পনা ক্রয়-বিক্রয় করা হয় না।',
    },
  });
});

export default router;