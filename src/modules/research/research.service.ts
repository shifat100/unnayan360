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

function makeSlug(title: string): string {
  const asciiPart = title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);

  const uniqueSuffix = generateSecureToken(4);
  return asciiPart ? `${asciiPart}-${uniqueSuffix}` : `plan-${uniqueSuffix}`;
}

export async function createPost(
  authorId: string,
  role: string,
  data: {
    title: string;
    content: string;
    category: string;
    attachments?: Prisma.InputJsonValue;
  },
  meta: ClientMeta
) {
  const slug = makeSlug(data.title);
  const useGithub = isGithubStorageEnabled();

  const post = await prisma.$transaction(async (tx) => {
    const created = await tx.post.create({
      data: {
        authorId,
        title: data.title,
        slug,
        content: data.content,
        category: data.category,
        attachments: data.attachments,
        status: useGithub ? 'UNDER_ADMIN_REVIEW' : 'PUBLISHED',
        currentVersion: 1,
      },
    });

    await tx.postVersion.create({
      data: {
        postId: created.id,
        versionNumber: 1,
        title: data.title,
        content: data.content,
        editedById: authorId,
        changeSummary: 'প্রাথমিক প্রকাশনা',
      },
    });

    return created;
  });

  await logAuditEvent({
    actorId: authorId,
    actorRole: role,
    action: 'POST_CREATED',
    targetType: 'POST',
    targetId: post.id,
    details: { category: data.category, title: data.title, pendingReview: useGithub },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return {
    post,
    message: useGithub
      ? 'আপনার তথ্য প্রস্তাবটি গৃহীত হয়েছে। যাচাইয়ের পর প্রকাশিত হবে।'
      : 'আপনার প্রস্তাব সফলভাবে প্রকাশিত হয়েছে।',
  };
}

export async function listPendingPosts() {
  return prisma.post.findMany({
    where: { status: 'UNDER_ADMIN_REVIEW' },
    orderBy: { createdAt: 'asc' },
    take: 50,
    select: {
      id: true,
      title: true,
      category: true,
      content: true,
      attachments: true,
      createdAt: true,
      author: { select: { id: true, email: true, status: true, profile: { select: { displayName: true } } } },
    },
  });
}

export async function verifyResearchPost(
  postId: string,
  adminId: string,
  adminRole: string,
  decision: 'APPROVED' | 'REJECTED',
  meta: ClientMeta
) {
  const post = await prisma.post.findUnique({ where: { id: postId } });
  if (!post) throw new AppError('পোস্টটি পাওয়া যায়নি।', 404);

  const useGithub = isGithubStorageEnabled();
  let githubPath = post.githubPath;

  if (decision === 'APPROVED' && useGithub && post.content) {
    githubPath = await saveMarkdownToGithub(
      'plans',
      post.slug,
      post.content,
      `plan: publish ${post.slug}`
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.post.update({
      where: { id: postId },
      data: {
        status: decision === 'APPROVED' ? 'PUBLISHED' : 'PERMANENTLY_REMOVED',
        githubPath,
        ...(useGithub ? { content: '' } : {}),
      },
    });

    if (useGithub) {
      await tx.postVersion.updateMany({
        where: { postId },
        data: { content: '[ARCHIVED]' },
      });
    }
  });

  await createNotification({
    userId: post.authorId,
    title: 'গবেষণা ও প্রস্তাব অনুমোদনের ফলাফল',
    message: `"${post.title}" ${decision === 'APPROVED' ? 'অনুমোদিত ও প্রকাশিত হয়েছে' : 'প্রত্যাখ্যাত হয়েছে'}।`,
    link: decision === 'APPROVED' ? `/research/${post.id}` : '/research',
  });

  await logAuditEvent({
    actorId: adminId,
    actorRole: adminRole,
    action: `RESEARCH_${decision}`,
    targetType: 'POST',
    targetId: postId,
    details: { githubPath },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return { message: `প্রস্তাবটি ${decision === 'APPROVED' ? 'অনুমোদিত ও প্রকাশিত' : 'বাতিল'} হয়েছে।` };
}

export async function listPosts(filters: {
  category?: string;
  search?: string;
  sort?: 'latest' | 'top';
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(50, Math.max(1, filters.limit || 10));
  const skip = (page - 1) * limit;
  const search = filters.search?.trim();

  const where: Prisma.PostWhereInput = {
    status: { in: ['PUBLISHED', 'REPUBLISHED', 'REPORTED'] },
    author: { status: 'ACTIVE', deletedAt: null },
    ...(filters.category ? { category: filters.category } : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: 'insensitive' } },
            { content: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const orderBy: Prisma.PostOrderByWithRelationInput[] =
    filters.sort === 'top'
      ? [{ upvoteCount: 'desc' }, { createdAt: 'desc' }]
      : [{ createdAt: 'desc' }];

  const [items, total] = await Promise.all([
    prisma.post.findMany({
      where,
      skip,
      take: limit,
      orderBy,
      select: {
        id: true,
        title: true,
        slug: true,
        category: true,
        githubPath: true,
        status: true,
        upvoteCount: true,
        currentVersion: true,
        createdAt: true,
        updatedAt: true,
        author: {
          select: {
            id: true,
            profile: { select: { displayName: true, profession: true, district: true } },
          },
        },
        _count: {
          select: {
            comments: { where: { status: { in: ['PUBLISHED', 'REPUBLISHED'] }, author: { status: 'ACTIVE', deletedAt: null } } },
          },
        },
      },
    }),
    prisma.post.count({ where }),
  ]);

  return { items, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

export async function getPostById(postId: string) {
  const post = await prisma.post.findUnique({
    where: { id: postId },
    include: {
      author: {
        select: {
          id: true,
          status: true,
          deletedAt: true,
          profile: { select: { displayName: true, profession: true, division: true, district: true } },
        },
      },
      comments: {
        where: {
          status: { in: ['PUBLISHED', 'REPUBLISHED'] },
          author: { status: 'ACTIVE', deletedAt: null },
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          parentId: true,
          content: true,
          createdAt: true,
          author: {
            select: { id: true, profile: { select: { displayName: true } } },
          },
        },
      },
    },
  });

  if (
    !post ||
    post.author.deletedAt ||
    post.author.status !== 'ACTIVE' ||
    post.status === 'PERMANENTLY_REMOVED' ||
    post.status === 'TEMPORARILY_HIDDEN' ||
    post.status === 'UNDER_ADMIN_REVIEW'
  ) {
    throw new AppError('তথ্যটি পাওয়া যায়নি।', 404);
  }

  if (post.githubPath && isGithubStorageEnabled()) {
    try {
      const markdown = await loadMarkdownFromGithub(post.githubPath);
      return { ...post, content: markdown };
    } catch {
      if (post.content) return post;
      throw new AppError('তথ্যটি পাওয়া যায়নি।', 404);
    }
  }

  return post;
}

export async function updatePost(
  postId: string,
  userId: string,
  role: string,
  data: { title: string; content: string; changeSummary: string },
  meta: ClientMeta
) {
  const existing = await prisma.post.findUnique({ where: { id: postId } });
  if (!existing) throw new AppError('পোস্টটি পাওয়া যায়নি।', 404);

  if (existing.authorId !== userId) {
    throw new AppError('শুধুমাত্র মূল লেখক এই পোস্ট সম্পাদনা করতে পারবেন।', 403);
  }

  if (existing.status === 'PERMANENTLY_REMOVED') {
    throw new AppError('স্থায়ীভাবে অপসারিত পোস্ট সম্পাদনা করা যাবে না।', 400);
  }

  const nextVersion = existing.currentVersion + 1;
  const useGithub = isGithubStorageEnabled();
  let githubPath = existing.githubPath;

  if (useGithub) {
    githubPath = await saveMarkdownToGithub(
      'plans',
      existing.slug,
      data.content,
      `plan(v${nextVersion}): ${data.changeSummary}`
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const post = await tx.post.update({
      where: { id: postId },
      data: {
        title: data.title,
        githubPath,
        content: useGithub ? '' : data.content,
        currentVersion: nextVersion,
      },
    });

    await tx.postVersion.create({
      data: {
        postId,
        versionNumber: nextVersion,
        title: data.title,
        content: useGithub ? '[ARCHIVED]' : data.content,
        editedById: userId,
        changeSummary: data.changeSummary,
      },
    });

    return post;
  });

  await logAuditEvent({
    actorId: userId,
    actorRole: role,
    action: 'POST_EDITED',
    targetType: 'POST',
    targetId: postId,
    details: { version: nextVersion, changeSummary: data.changeSummary, githubPath },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return updated;
}

export async function getPostVersionHistory(postId: string) {
  const post = await prisma.post.findUnique({
    where: { id: postId },
    include: { author: { select: { status: true, deletedAt: true } } },
  });

  if (!post || post.author.deletedAt || post.author.status !== 'ACTIVE') {
    throw new AppError('পোস্টের কোনো ইতিহাস পাওয়া যায়নি।', 404);
  }

  const versions = await prisma.postVersion.findMany({
    where: { postId },
    orderBy: { versionNumber: 'desc' },
    select: {
      id: true,
      versionNumber: true,
      title: true,
      content: true,
      changeSummary: true,
      createdAt: true,
      editedBy: {
        select: { id: true, profile: { select: { displayName: true } } },
      },
    },
  });

  if (versions.length === 0) {
    throw new AppError('পোস্টের কোনো ইতিহাস পাওয়া যায়নি।', 404);
  }

  return versions;
}

export async function addComment(
  postId: string,
  authorId: string,
  role: string,
  data: { content: string; parentId?: string },
  meta: ClientMeta
) {
  const post = await prisma.post.findUnique({ where: { id: postId } });
  if (!post || post.status === 'PERMANENTLY_REMOVED' || post.status === 'TEMPORARILY_HIDDEN') {
    throw new AppError('এই পোস্টে মন্তব্য করা যাবে না।', 404);
  }

  const comment = await prisma.comment.create({
    data: {
      postId,
      authorId,
      parentId: data.parentId,
      content: data.content,
    },
  });

  if (post.authorId !== authorId) {
    await createNotification({
      userId: post.authorId,
      title: 'আপনার গবেষণায় নতুন মন্তব্য',
      message: `"${post.title}" পোস্টে একটি নতুন মতামত যুক্ত হয়েছে।`,
      link: `/research/${post.id}`,
    });
  }

  await logAuditEvent({
    actorId: authorId,
    actorRole: role,
    action: 'COMMENT_CREATED',
    targetType: 'COMMENT',
    targetId: comment.id,
    details: { postId },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return comment;
}