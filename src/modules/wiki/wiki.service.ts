import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middlewares/errorHandler';
import { generateSecureToken } from '../../utils/crypto';
import { logAuditEvent } from '../audit/audit.service';
import { createNotification } from '../engagement/notify';
import {
  isGithubStorageEnabled,
  loadMarkdownFromGithub,
  saveMarkdownToGithub,
} from '../github/githubStorage.service';

interface ClientMeta {
  ip: string;
  userAgent: string;
}

function makeWikiSlug(title: string): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return ascii ? `${ascii}-${generateSecureToken(3)}` : `wiki-${generateSecureToken(4)}`;
}

export async function listWikiArticles(filters: {
  category?: string;
  search?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(50, Math.max(1, filters.limit || 12));
  const skip = (page - 1) * limit;
  const search = filters.search?.trim();

  const where: Prisma.WikiArticleWhereInput = {
    isVerified: true,
    ...(filters.category ? { category: filters.category } : {}),
    ...(search ? { title: { contains: search, mode: 'insensitive' } } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.wikiArticle.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ upvoteCount: 'desc' }, { updatedAt: 'desc' }],
      select: {
        id: true,
        slug: true,
        title: true,
        category: true,
        githubPath: true,
        upvoteCount: true,
        isVerified: true,
        updatedAt: true,
      },
    }),
    prisma.wikiArticle.count({ where }),
  ]);

  return { items, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

export async function listPendingWikiRevisions() {
  return prisma.wikiRevision.findMany({
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    take: 50,
    include: {
      article: { select: { id: true, slug: true, title: true } },
      author: { select: { id: true, email: true } },
    },
  });
}

export async function getWikiArticle(slug: string) {
  const article = await prisma.wikiArticle.findUnique({ where: { slug } });
  if (!article || !article.isVerified) {
    throw new AppError('উইকি নিবন্ধটি পাওয়া যায়নি।', 404);
  }

  if (article.githubPath && isGithubStorageEnabled()) {
    try {
      const markdown = await loadMarkdownFromGithub(article.githubPath);
      return { ...article, content: markdown };
    } catch {
      if (article.content) return article;
      throw new AppError('উইকি নিবন্ধটি পাওয়া যায়নি।', 404);
    }
  }

  return article;
}

export async function proposeWikiRevision(
  authorId: string,
  role: string,
  data: {
    articleId?: string;
    title: string;
    category: string;
    content: string;
    sources?: Prisma.InputJsonValue;
    editNote?: string;
  },
  meta: ClientMeta
) {
  const revision = await prisma.$transaction(async (tx) => {
    let targetArticleId = data.articleId;

    if (!targetArticleId) {
      const draftArticle = await tx.wikiArticle.create({
        data: {
          slug: makeWikiSlug(data.title),
          title: data.title,
          category: data.category,
          content: '',
          sources: data.sources ?? [],
          isVerified: false,
        },
      });
      targetArticleId = draftArticle.id;
    } else {
      const existing = await tx.wikiArticle.findUnique({ where: { id: targetArticleId } });
      if (!existing) throw new AppError('মূল উইকি নিবন্ধটি পাওয়া যায়নি।', 404);
    }

    return tx.wikiRevision.create({
      data: {
        articleId: targetArticleId,
        authorId,
        proposedTitle: data.title,
        proposedBody: data.content,
        sources: data.sources ?? [],
        editNote: data.editNote ?? 'নতুন তথ্য প্রস্তাব',
        status: 'PENDING',
      },
    });
  });

  await logAuditEvent({
    actorId: authorId,
    actorRole: role,
    action: 'WIKI_REVISION_PROPOSED',
    targetType: 'WIKI_REVISION',
    targetId: revision.id,
    details: { articleId: revision.articleId, title: data.title },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return {
    revision,
    message: 'আপনার তথ্য প্রস্তাবটি গৃহীত হয়েছে। যাচাইয়ের পর প্রকাশিত হবে।',
  };
}

export async function verifyWikiRevision(
  revisionId: string,
  verifierId: string,
  verifierRole: string,
  decision: 'APPROVED' | 'REJECTED',
  meta: ClientMeta
) {
  const revision = await prisma.wikiRevision.findUnique({
    where: { id: revisionId },
    include: { article: true },
  });
  if (!revision || revision.status !== 'PENDING') {
    throw new AppError('অপেক্ষমাণ উইকি প্রস্তাব পাওয়া যায়নি।', 404);
  }

  const useGithub = isGithubStorageEnabled();
  let githubPath: string | null = revision.article.githubPath;

  if (decision === 'APPROVED' && useGithub) {
    githubPath = await saveMarkdownToGithub(
      'wiki',
      revision.article.slug,
      revision.proposedBody,
      `wiki: ${revision.editNote || revision.proposedTitle}`
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.wikiRevision.update({
      where: { id: revisionId },
      data: {
        status: decision,
        verifiedById: verifierId,
        ...(useGithub ? { proposedBody: '' } : {}),
      },
    });

    if (decision === 'APPROVED') {
      await tx.wikiArticle.update({
        where: { id: revision.articleId },
        data: {
          title: revision.proposedTitle,
          githubPath,
          content: useGithub ? '' : revision.proposedBody,
          sources: revision.sources ?? [],
          isVerified: true,
        },
      });
    }
  });

  await createNotification({
    userId: revision.authorId,
    title: 'বাংলাউইকি প্রস্তাবের ফলাফল',
    message: `"${revision.proposedTitle}" প্রস্তাবটি ${decision === 'APPROVED' ? 'অনুমোদিত ও প্রকাশিত হয়েছে' : 'প্রত্যাখ্যাত হয়েছে'}।`,
    link: '/wiki',
  });

  await logAuditEvent({
    actorId: verifierId,
    actorRole: verifierRole,
    action: `WIKI_REVISION_${decision}`,
    targetType: 'WIKI_ARTICLE',
    targetId: revision.articleId,
    details: { revisionId, githubPath },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return { message: `উইকি প্রস্তাবটি ${decision === 'APPROVED' ? 'অনুমোদিত ও প্রকাশিত' : 'প্রত্যাখ্যাত'} হয়েছে।` };
}