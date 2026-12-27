import { PollType, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middlewares/errorHandler';
import { generateSecureToken, sha256 } from '../../utils/crypto';
import { logAuditEvent } from '../audit/audit.service';

interface ClientMeta {
  ip: string;
  userAgent: string;
  acceptLanguage?: string;
}

interface SurveyQuestion {
  id: string;
  prompt: string;
  type: 'SINGLE' | 'MULTIPLE' | 'YES_NO' | 'RATING' | 'TEXT';
  options?: string[];
}

function escapeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export async function createPoll(
  creatorId: string,
  role: string,
  data: {
    title: string;
    description?: string;
    pollType: PollType;
    allowAnonymous: boolean;
    maxChoices: number;
    endsAt?: string;
    options: string[];
    surveyQuestions?: SurveyQuestion[];
  },
  meta: ClientMeta
) {
  const shareCode = generateSecureToken(6);

  let finalOptions = data.options;
  if (data.pollType === 'YES_NO') {
    finalOptions = ['হ্যাঁ', 'না'];
  } else if (data.pollType === 'RATING') {
    finalOptions = ['সামগ্রিক মূল্যায়ন'];
  } else if (data.pollType === 'SURVEY') {
    finalOptions = [];
  }

  const poll = await prisma.poll.create({
    data: {
      creatorId,
      title: data.title,
      description: data.description,
      shareCode,
      pollType: data.pollType,
      allowAnonymous: data.allowAnonymous,
      maxChoices: data.pollType === 'MULTIPLE_CHOICE' ? data.maxChoices : Math.max(1, finalOptions.length),
      surveyQuestions: data.surveyQuestions ? (data.surveyQuestions as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
      endsAt: data.endsAt ? new Date(data.endsAt) : null,
      options: finalOptions.length
        ? {
            create: finalOptions.map((label, index) => ({
              label,
              displayOrder: index + 1,
            })),
          }
        : undefined,
    },
    include: { options: { orderBy: { displayOrder: 'asc' } } },
  });

  await logAuditEvent({
    actorId: creatorId,
    actorRole: role,
    action: 'POLL_CREATED',
    targetType: 'POLL',
    targetId: poll.id,
    details: { shareCode, pollType: data.pollType, allowAnonymous: data.allowAnonymous },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return poll;
}

export async function listActivePolls(filters: {
  search?: string;
  pollType?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(50, Math.max(1, filters.limit || 10));
  const skip = (page - 1) * limit;
  const search = filters.search?.trim();

  const where: Prisma.PollWhereInput = {
    status: { in: ['PUBLISHED', 'REPUBLISHED'] },
    creator: { status: 'ACTIVE', deletedAt: null },
    ...(filters.pollType ? { pollType: filters.pollType as PollType } : {}),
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
    prisma.poll.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        title: true,
        shareCode: true,
        pollType: true,
        allowAnonymous: true,
        endsAt: true,
        createdAt: true,
        _count: { select: { votes: true } },
      },
    }),
    prisma.poll.count({ where }),
  ]);

  return { items, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

export async function castVote(
  shareCode: string,
  userId: string | undefined,
  anonCookieToken: string | undefined,
  payload: {
    votes?: Array<{ optionId: string; ratingValue?: number; feedback?: string; rankOrder?: number }>;
    surveyAnswers?: Record<string, unknown>;
  },
  meta: ClientMeta
) {
  const poll = await prisma.poll.findUnique({
    where: { shareCode },
    include: { options: true, creator: { select: { status: true, deletedAt: true } } },
  });

  if (
    !poll ||
    poll.creator.deletedAt ||
    poll.creator.status !== 'ACTIVE' ||
    poll.status === 'PERMANENTLY_REMOVED' ||
    poll.status === 'TEMPORARILY_HIDDEN'
  ) {
    throw new AppError('পোলটি পাওয়া যায়নি বা সাময়িকভাবে বন্ধ রয়েছে।', 404);
  }

  if (poll.endsAt && poll.endsAt < new Date()) {
    throw new AppError('এই পোলের ভোট গ্রহণের সময়সীমা শেষ হয়েছে।', 400);
  }

  if (!poll.allowAnonymous && !userId) {
    throw new AppError('এই পোলে ভোট দিতে Google দিয়ে সাইন-ইন করা বাধ্যতামূলক।', 401);
  }

  const anonVoterHash = !userId
    ? sha256(`${poll.id}:${meta.ip}:${meta.userAgent}:${meta.acceptLanguage || ''}`)
    : null;

  if (!userId && anonCookieToken === shareCode) {
    throw new AppError('আপনি ইতোমধ্যে এই ব্রাউজার থেকে ভোট দিয়েছেন।', 409);
  }

  if (poll.pollType !== 'SURVEY') {
    const votes = payload.votes || [];
    if (votes.length === 0) {
      throw new AppError('কমপক্ষে একটি পছন্দ নির্বাচন করুন।', 400);
    }

    const validOptionIds = new Set(poll.options.map((o) => o.id));
    for (const v of votes) {
      if (!validOptionIds.has(v.optionId)) {
        throw new AppError('অবৈধ অপশন নির্বাচন করা হয়েছে।', 400);
      }
    }

    if ((poll.pollType === 'SINGLE_CHOICE' || poll.pollType === 'YES_NO' || poll.pollType === 'RATING') && votes.length !== 1) {
      throw new AppError('এই পোলে একটি উত্তর নির্বাচন করতে হবে।', 400);
    }

    if (poll.pollType === 'MULTIPLE_CHOICE' && votes.length > poll.maxChoices) {
      throw new AppError(`সর্বোচ্চ ${poll.maxChoices}টি অপশন নির্বাচন করা যাবে।`, 400);
    }
  } else if (!payload.surveyAnswers || Object.keys(payload.surveyAnswers).length === 0) {
    throw new AppError('অনুগ্রহ করে জরিপের প্রশ্নগুলোর উত্তর দিন।', 400);
  }

  await prisma.$transaction(
    async (tx) => {
      if (userId) {
        const alreadyVoted = await tx.pollVote.findFirst({ where: { pollId: poll.id, userId } });
        if (alreadyVoted) throw new AppError('আপনি ইতোমধ্যে এই পোলে অংশগ্রহণ করেছেন।', 409);
      } else if (anonVoterHash) {
        const alreadyVotedAnon = await tx.pollVote.findFirst({
          where: { pollId: poll.id, anonVoterHash },
        });
        if (alreadyVotedAnon) throw new AppError('এই ডিভাইস/নেটওয়ার্ক থেকে ইতোমধ্যে ভোট দেওয়া হয়েছে।', 409);
      }

      if (poll.pollType === 'SURVEY') {
        await tx.pollVote.create({
          data: {
            pollId: poll.id,
            userId: userId ?? null,
            anonVoterHash: userId ? null : anonVoterHash,
            surveyAnswers: payload.surveyAnswers as Prisma.InputJsonValue,
          },
        });
      } else {
        const votes = payload.votes || [];
        await tx.pollVote.createMany({
          data: votes.map((v) => ({
            pollId: poll.id,
            optionId: v.optionId,
            userId: userId ?? null,
            anonVoterHash: userId ? null : anonVoterHash,
            ratingValue: poll.pollType === 'RATING' ? Number((v.ratingValue ?? 5).toFixed(1)) : null,
            feedback: poll.pollType === 'RATING' && v.feedback ? v.feedback.trim() : null,
            rankOrder: poll.pollType === 'RANKED' ? v.rankOrder ?? null : null,
          })),
        });
      }
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );

  return { message: 'আপনার মতামত/ভোট সফলভাবে গৃহীত হয়েছে।' };
}

export async function getPollWithResults(shareCode: string) {
  const poll = await prisma.poll.findUnique({
    where: { shareCode },
    include: {
      creator: { select: { id: true, status: true, deletedAt: true, profile: { select: { displayName: true } } } },
      options: {
        orderBy: { displayOrder: 'asc' },
        include: {
          votes: {
            select: {
              userId: true,
              anonVoterHash: true,
              ratingValue: true,
              feedback: true,
              rankOrder: true,
              createdAt: true,
            },
          },
        },
      },
    },
  });

  if (
    !poll ||
    poll.creator.deletedAt ||
    poll.creator.status !== 'ACTIVE' ||
    poll.status === 'PERMANENTLY_REMOVED' ||
    poll.status === 'TEMPORARILY_HIDDEN'
  ) {
    throw new AppError('পোলটি পাওয়া যায়নি।', 404);
  }

  const participants = new Set<string>();
  const ratingFeedbacks: Array<{ ratingValue: number; feedback: string | null; createdAt: Date }> = [];

  const results = poll.options.map((opt) => {
    let ratingSum = 0;
    let ratingCount = 0;
    let rankScoreSum = 0;

    for (const v of opt.votes) {
      const voterKey = v.userId || v.anonVoterHash || '';
      if (voterKey) participants.add(voterKey);

      if (v.ratingValue !== null) {
        ratingSum += v.ratingValue;
        ratingCount++;
        if (v.feedback) {
          ratingFeedbacks.push({
            ratingValue: v.ratingValue,
            feedback: v.feedback,
            createdAt: v.createdAt,
          });
        }
      }
      if (v.rankOrder !== null) {
        rankScoreSum += poll.options.length - v.rankOrder + 1;
      }
    }

    return {
      id: opt.id,
      label: opt.label,
      voteCount: opt.votes.length,
      averageRating: ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(2)) : null,
      rankScore: poll.pollType === 'RANKED' ? rankScoreSum : null,
    };
  });

  let surveyCount = 0;
  if (poll.pollType === 'SURVEY') {
    surveyCount = await prisma.pollVote.count({ where: { pollId: poll.id } });
  }

  return {
    id: poll.id,
    creatorId: poll.creatorId,
    title: poll.title,
    description: poll.description,
    shareCode: poll.shareCode,
    pollType: poll.pollType,
    allowAnonymous: poll.allowAnonymous,
    maxChoices: poll.maxChoices,
    surveyQuestions: poll.surveyQuestions,
    startsAt: poll.startsAt,
    endsAt: poll.endsAt,
    totalParticipants: poll.pollType === 'SURVEY' ? surveyCount : participants.size,
    results,
    ratingFeedbacks: ratingFeedbacks.slice(0, 30),
  };
}

export async function exportPollCsv(shareCode: string, requesterId: string, requesterRole: string) {
  const poll = await prisma.poll.findUnique({
    where: { shareCode },
    include: {
      options: { include: { votes: true } },
      votes: true,
    },
  });

  if (!poll) throw new AppError('পোলটি পাওয়া যায়নি।', 404);

  const isStaff = ['MODERATOR', 'ADMIN', 'SUPER_ADMIN'].includes(requesterRole);
  if (poll.creatorId !== requesterId && !isStaff) {
    throw new AppError('শুধুমাত্র পোলের নির্মাতা বা অ্যাডমিন ফলাফল ডাউনলোড করতে পারবেন।', 403);
  }

  const lines: string[] = [];
  if (poll.pollType === 'RATING') {
    lines.push(['Rating', 'Feedback', 'Date'].map(escapeCsvCell).join(','));
    for (const v of poll.votes) {
      lines.push([v.ratingValue, v.feedback || '', v.createdAt.toISOString()].map(escapeCsvCell).join(','));
    }
  } else if (poll.pollType === 'SURVEY') {
    lines.push(['SubmissionID', 'AnswersJSON', 'Date'].map(escapeCsvCell).join(','));
    for (const v of poll.votes) {
      lines.push([v.id, JSON.stringify(v.surveyAnswers), v.createdAt.toISOString()].map(escapeCsvCell).join(','));
    }
  } else {
    lines.push(['Option', 'Votes'].map(escapeCsvCell).join(','));
    for (const o of poll.options) {
      lines.push([o.label, o.votes.length].map(escapeCsvCell).join(','));
    }
  }

  return `\uFEFF${lines.join('\n')}`;
}