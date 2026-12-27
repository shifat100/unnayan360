import { LinkHealthStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middlewares/errorHandler';
import { logAuditEvent } from '../audit/audit.service';
import { isSafePublicUrl } from './showcase.schema';

interface ClientMeta {
  ip: string;
  userAgent: string;
}

function extractMetaImage(html: string, baseUrl: string): string | null {
  const patterns = [
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
    /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i,
    /<link[^>]+rel=["'](?:shortcut )?icon["'][^>]+href=["']([^"']+)["']/i,
  ];

  for (const regex of patterns) {
    const match = html.match(regex);
    if (match?.[1]) {
      try {
        const resolved = new URL(match[1].trim(), baseUrl).toString();
        if (isSafePublicUrl(resolved)) {
          return resolved;
        }
      } catch {
        continue;
      }
    }
  }
  return null;
}

// SSRF-সুরক্ষিত লিংক পরীক্ষা ও থাম্বনেইল সংগ্রহ
async function probeUrlAndThumbnail(targetUrl: string): Promise<{
  linkStatus: LinkHealthStatus;
  thumbnailUrl: string | null;
}> {
  if (!isSafePublicUrl(targetUrl)) {
    return { linkStatus: 'DOWN', thumbnailUrl: null };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      signal: controller.signal,
      redirect: 'manual',
      headers: {
        'User-Agent': 'Unnayan360-LinkVerifier/1.0',
        Accept: 'text/html,application/xhtml+xml',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (loc) {
        const nextUrl = new URL(loc, targetUrl).toString();
        if (isSafePublicUrl(nextUrl)) {
          return { linkStatus: 'ACTIVE', thumbnailUrl: null };
        }
      }
      return { linkStatus: 'DOWN', thumbnailUrl: null };
    }

    if (res.status >= 200 && res.status < 400) {
      const contentType = res.headers.get('content-type') || '';
      let thumbnailUrl: string | null = null;
      if (contentType.includes('text/html')) {
        const rawHtml = (await res.text()).slice(0, 150000);
        thumbnailUrl = extractMetaImage(rawHtml, targetUrl);
      }
      return { linkStatus: 'ACTIVE', thumbnailUrl };
    }

    return { linkStatus: 'DOWN', thumbnailUrl: null };
  } catch {
    return { linkStatus: 'DOWN', thumbnailUrl: null };
  } finally {
    clearTimeout(timeout);
  }
}

export async function createDigitalProject(
  creatorId: string,
  role: string,
  data: {
    name: string;
    description: string;
    category: string;
    targetUrl: string;
    thumbnailUrl?: string;
  },
  meta: ClientMeta
) {
  // প্রজেক্ট জমা দেওয়ার সময়ই স্বয়ংক্রিয়ভাবে লিংক যাচাই ও থাম্বনেইল লোড
  const probed = await probeUrlAndThumbnail(data.targetUrl);

  const project = await prisma.digitalProject.create({
    data: {
      creatorId,
      name: data.name,
      description: data.description,
      category: data.category,
      targetUrl: data.targetUrl,
      thumbnailUrl: data.thumbnailUrl || probed.thumbnailUrl,
      linkStatus: probed.linkStatus,
      lastCheckedAt: new Date(),
    },
  });

  await logAuditEvent({
    actorId: creatorId,
    actorRole: role,
    action: 'DIGITAL_PROJECT_CREATED',
    targetType: 'DIGITAL_PROJECT',
    targetId: project.id,
    details: { name: data.name, category: data.category, linkStatus: probed.linkStatus },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return project;
}

export async function listDigitalProjects(filters: {
  category?: string;
  search?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(50, Math.max(1, filters.limit || 12));
  const skip = (page - 1) * limit;
  const search = filters.search?.trim();

  const where: Prisma.DigitalProjectWhereInput = {
    moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] },
    creator: { status: 'ACTIVE', deletedAt: null },
    ...(filters.category ? { category: filters.category } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.digitalProject.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ clickCount: 'desc' }, { createdAt: 'desc' }],
      include: {
        creator: { select: { id: true, profile: { select: { displayName: true } } } },
      },
    }),
    prisma.digitalProject.count({ where }),
  ]);

  return { items, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

export async function trackAndGetRedirectUrl(projectId: string, isUniqueVisitor: boolean) {
  const project = await prisma.digitalProject.findUnique({
    where: { id: projectId },
    include: { creator: { select: { status: true, deletedAt: true } } },
  });
  if (
    !project ||
    project.creator.deletedAt ||
    project.creator.status !== 'ACTIVE' ||
    project.moderationStatus === 'PERMANENTLY_REMOVED' ||
    project.moderationStatus === 'TEMPORARILY_HIDDEN'
  ) {
    throw new AppError('প্রজেক্টটি পাওয়া যায়নি।', 404);
  }

  if (!isSafePublicUrl(project.targetUrl)) {
    throw new AppError('লিংকটি নিরাপদ নয়।', 400);
  }

  await prisma.digitalProject.update({
    where: { id: projectId },
    data: {
      clickCount: { increment: 1 },
      ...(isUniqueVisitor ? { uniqueVisitorCount: { increment: 1 } } : {}),
      lastVisitedAt: new Date(),
    },
  });

  return project.targetUrl;
}

export async function checkProjectLinkHealth(
  projectId: string,
  requesterId?: string,
  requesterRole?: string
) {
  const project = await prisma.digitalProject.findUnique({ where: { id: projectId } });
  if (!project) throw new AppError('প্রজেক্টটি পাওয়া যায়নি।', 404);

  if (requesterId && requesterRole) {
    const isStaff = ['MODERATOR', 'ADMIN', 'SUPER_ADMIN'].includes(requesterRole);
    if (project.creatorId !== requesterId && !isStaff) {
      throw new AppError('এই প্রজেক্টের লিংক পরীক্ষা করার অনুমতি নেই।', 403);
    }
  }

  if (!isSafePublicUrl(project.targetUrl)) {
    throw new AppError('অবৈধ বা অনিরাপদ URL।', 400);
  }

  const probed = await probeUrlAndThumbnail(project.targetUrl);

  const updated = await prisma.digitalProject.update({
    where: { id: projectId },
    data: {
      linkStatus: probed.linkStatus,
      ...(probed.thumbnailUrl && !project.thumbnailUrl ? { thumbnailUrl: probed.thumbnailUrl } : {}),
      lastCheckedAt: new Date(),
    },
  });

  return {
    id: updated.id,
    linkStatus: updated.linkStatus,
    thumbnailUrl: updated.thumbnailUrl,
    lastCheckedAt: updated.lastCheckedAt,
  };
}