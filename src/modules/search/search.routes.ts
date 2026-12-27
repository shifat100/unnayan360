import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../../config/prisma';

const router = Router();

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = ((req.query.q as string) || '').trim();
    if (q.length < 2) {
      res.json({
        success: true,
        data: {
          research: [],
          polls: [],
          mapIssues: [],
          wiki: [],
          projects: [],
          scams: [],
          awareness: [],
        },
      });
      return;
    }

    const activeAuthor = { status: 'ACTIVE' as const, deletedAt: null };

    const [research, polls, mapIssues, wiki, projects, scams, awareness] = await Promise.all([
      prisma.post.findMany({
        where: {
          status: { in: ['PUBLISHED', 'REPUBLISHED'] },
          author: activeAuthor,
          title: { contains: q, mode: 'insensitive' },
        },
        take: 4,
        select: { id: true, title: true, category: true },
      }),
      prisma.poll.findMany({
        where: {
          status: { in: ['PUBLISHED', 'REPUBLISHED'] },
          creator: activeAuthor,
          title: { contains: q, mode: 'insensitive' },
        },
        take: 4,
        select: { id: true, title: true, shareCode: true },
      }),
      prisma.mapIssue.findMany({
        where: {
          moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] },
          author: activeAuthor,
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { district: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: 4,
        select: { id: true, title: true, district: true },
      }),
      prisma.wikiArticle.findMany({
        where: { isVerified: true, title: { contains: q, mode: 'insensitive' } },
        take: 4,
        select: { id: true, slug: true, title: true },
      }),
      prisma.digitalProject.findMany({
        where: {
          moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] },
          creator: activeAuthor,
          name: { contains: q, mode: 'insensitive' },
        },
        take: 4,
        select: { id: true, name: true },
      }),
      prisma.scamReport.findMany({
        where: {
          moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] },
          author: activeAuthor,
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: 4,
        select: { id: true, title: true, category: true },
      }),
      prisma.awarenessPost.findMany({
        where: {
          moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] },
          author: activeAuthor,
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: 4,
        select: { id: true, title: true, category: true },
      }),
    ]);

    res.json({
      success: true,
      data: { research, polls, mapIssues, wiki, projects, scams, awareness },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/random', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const activeAuthor = { status: 'ACTIVE' as const, deletedAt: null };
    const [posts, polls, scams, awareness] = await Promise.all([
      prisma.post.findMany({ where: { status: { in: ['PUBLISHED', 'REPUBLISHED'] }, author: activeAuthor }, take: 15, select: { id: true, title: true } }),
      prisma.poll.findMany({ where: { status: { in: ['PUBLISHED', 'REPUBLISHED'] }, creator: activeAuthor }, take: 15, select: { shareCode: true, title: true } }),
      prisma.scamReport.findMany({ where: { moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] }, author: activeAuthor }, take: 15, select: { title: true } }),
      prisma.awarenessPost.findMany({ where: { moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] }, author: activeAuthor }, take: 15, select: { title: true } }),
    ]);

    const pool: Array<{ type: string; title: string; path: string }> = [
      ...posts.map((p) => ({ type: 'গবেষণা', title: p.title, path: `/research/${p.id}` })),
      ...polls.map((p) => ({ type: 'জনমত পোল', title: p.title, path: `/polls/${p.shareCode}` })),
      ...scams.map((s) => ({ type: 'সতর্কতা', title: s.title, path: '/scam-reports' })),
      ...awareness.map((a) => ({ type: 'সুযোগ ও সচেতনতা', title: a.title, path: '/awareness' })),
    ];

    if (pool.length === 0) {
      res.json({ success: true, data: { type: 'গবেষণা', title: 'গবেষণা পাতা', path: '/research' } });
      return;
    }

    res.json({ success: true, data: pool[Math.floor(Math.random() * pool.length)] });
  } catch (err) {
    next(err);
  }
});

export default router;