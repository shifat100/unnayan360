import { IssueProgressStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middlewares/errorHandler';
import { logAuditEvent } from '../audit/audit.service';
import { createNotification } from '../engagement/notify';

interface ClientMeta {
  ip: string;
  userAgent: string;
}

export async function createMapIssue(
  authorId: string,
  role: string,
  data: {
    title: string;
    description: string;
    category: string;
    division: string;
    district: string;
    upazila: string;
    latitude: number;
    longitude: number;
    panorama360Url: string;
    extraMediaUrls?: string[];
    severity: number;
  },
  meta: ClientMeta
) {
  const initialTimeline = [
    {
      status: 'PENDING',
      note: 'নাগরিকের পক্ষ থেকে সমস্যাটি জমা দেওয়া হয়েছে',
      actorRole: role,
      timestamp: new Date().toISOString(),
    },
  ];

  const issue = await prisma.mapIssue.create({
    data: {
      authorId,
      title: data.title,
      description: data.description,
      category: data.category,
      division: data.division,
      district: data.district,
      upazila: data.upazila,
      latitude: data.latitude,
      longitude: data.longitude,
      panorama360Url: data.panorama360Url,
      extraMediaUrls: data.extraMediaUrls ?? [],
      timelineJson: initialTimeline as Prisma.InputJsonValue,
      severity: data.severity,
      progressStatus: 'PENDING',
      moderationStatus: 'UNDER_ADMIN_REVIEW',
    },
  });

  await logAuditEvent({
    actorId: authorId,
    actorRole: role,
    action: 'MAP_ISSUE_SUBMITTED',
    targetType: 'MAP_ISSUE',
    targetId: issue.id,
    details: { district: data.district, upazila: data.upazila, category: data.category },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return {
    issue,
    message: 'সমস্যাটি জমা হয়েছে। লোকেশন ও ৩৬০° ছবি যাচাইয়ের পর মানচিত্রে প্রকাশিত হবে।',
  };
}

export async function listMapIssues(filters: {
  division?: string;
  district?: string;
  upazila?: string;
  progressStatus?: IssueProgressStatus;
  category?: string;
  search?: string;
  sort?: 'top' | 'latest';
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(50, Math.max(1, filters.limit || 12));
  const skip = (page - 1) * limit;
  const search = filters.search?.trim();

  const where: Prisma.MapIssueWhereInput = {
    moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] },
    author: { status: 'ACTIVE', deletedAt: null },
    ...(filters.division ? { division: filters.division } : {}),
    ...(filters.district ? { district: { contains: filters.district, mode: 'insensitive' } } : {}),
    ...(filters.upazila ? { upazila: { contains: filters.upazila, mode: 'insensitive' } } : {}),
    ...(filters.progressStatus ? { progressStatus: filters.progressStatus } : {}),
    ...(filters.category ? { category: filters.category } : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
            { district: { contains: search, mode: 'insensitive' } },
            { upazila: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const orderBy: Prisma.MapIssueOrderByWithRelationInput[] =
    filters.sort === 'top'
      ? [{ upvoteCount: 'desc' }, { severity: 'desc' }]
      : [{ createdAt: 'desc' }];

  const [items, total] = await Promise.all([
    prisma.mapIssue.findMany({
      where,
      skip,
      take: limit,
      orderBy,
      include: {
        author: { select: { id: true, profile: { select: { displayName: true } } } },
      },
    }),
    prisma.mapIssue.count({ where }),
  ]);

  return { items, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

export async function listPendingMapIssues() {
  return prisma.mapIssue.findMany({
    where: { moderationStatus: 'UNDER_ADMIN_REVIEW' },
    orderBy: { createdAt: 'asc' },
    take: 50,
    include: { author: { select: { id: true, email: true, status: true } } },
  });
}

export async function verifyAndUpdateIssue(
  issueId: string,
  adminId: string,
  adminRole: string,
  data: {
    progressStatus: IssueProgressStatus;
    approveForMap?: boolean;
    afterPhotoUrl?: string;
    note: string;
  },
  meta: ClientMeta
) {
  const issue = await prisma.mapIssue.findUnique({ where: { id: issueId } });
  if (!issue) throw new AppError('রিপোর্টকৃত সমস্যাটি পাওয়া যায়নি।', 404);

  const prevTimeline = Array.isArray(issue.timelineJson) ? issue.timelineJson : [];
  const nextTimeline = [
    ...prevTimeline,
    {
      status: data.progressStatus,
      note: data.note,
      actorRole: adminRole,
      timestamp: new Date().toISOString(),
    },
  ];

  const updated = await prisma.mapIssue.update({
    where: { id: issueId },
    data: {
      progressStatus: data.progressStatus,
      timelineJson: nextTimeline as Prisma.InputJsonValue,
      ...(data.afterPhotoUrl ? { afterPhotoUrl: data.afterPhotoUrl } : {}),
      ...(data.approveForMap === true ? { moderationStatus: 'PUBLISHED' } : {}),
      ...(data.approveForMap === false ? { moderationStatus: 'PERMANENTLY_REMOVED' } : {}),
    },
  });

  await createNotification({
    userId: issue.authorId,
    title: 'মানচিত্রের সমস্যার অবস্থা হালনাগাদ',
    message: `আপনার রিপোর্ট "${issue.title}"-এর বর্তমান অবস্থা: ${data.progressStatus} (${data.note})`,
    link: '/map',
  });

  await logAuditEvent({
    actorId: adminId,
    actorRole: adminRole,
    action: 'MAP_ISSUE_VERIFIED_UPDATED',
    targetType: 'MAP_ISSUE',
    targetId: issueId,
    details: {
      previousProgress: issue.progressStatus,
      newProgress: data.progressStatus,
      approveForMap: data.approveForMap,
      note: data.note,
    },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return updated;
}