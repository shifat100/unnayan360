import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middlewares/errorHandler';
import { generateSecureToken, sha256 } from '../../utils/crypto';
import { logAuditEvent } from '../audit/audit.service';

interface ClientMeta {
  ip: string;
  userAgent: string;
}

const googleClient = new OAuth2Client(env.GOOGLE_CLIENT_ID || undefined);

function signAccessToken(userId: string): string {
  return jwt.sign({ sub: userId, purpose: 'access' }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

async function createSessionTokens(userId: string, meta: ClientMeta) {
  const accessToken = signAccessToken(userId);
  const rawRefreshToken = generateSecureToken(48);
  const refreshTokenHash = sha256(rawRefreshToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await prisma.session.create({
    data: {
      userId,
      refreshTokenHash,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      expiresAt,
    },
  });

  return { accessToken, rawRefreshToken };
}

export async function getActiveTerms() {
  let terms = await prisma.termsVersion.findFirst({
    where: { isActive: true },
    orderBy: { publishedAt: 'desc' },
  });

  if (!terms) {
    terms = await prisma.termsVersion.create({
      data: {
        version: '1.0.0',
        title: 'প্ল্যাটফর্ম ব্যবহারের শর্তাবলি ও ব্যক্তিগত উপাত্ত সুরক্ষা নীতিমালা',
        content:
          '১. এই প্ল্যাটফর্মে কোনো ভুয়া তথ্য, মানহানি, ব্যক্তিগত NID/ঠিকানা প্রকাশ, স্প্যাম বা বাংলাদেশের প্রচলিত আইনবিরোধী কনটেন্ট প্রকাশ করা যাবে না।\n' +
          '২. ব্যবহারকারীর প্রদত্ত তথ্য বাংলাদেশের ব্যক্তিগত উপাত্ত সুরক্ষা আইন, ২০২৬ অনুযায়ী সুরক্ষিত থাকবে।\n' +
          '৩. স্বচ্ছতা ও নিরাপত্তার স্বার্থে সকল প্রশাসনিক ও কনটেন্ট কার্যক্রমের অডিট লগ সংরক্ষিত থাকবে।',
        isActive: true,
      },
    });
  }

  return terms;
}

// শুধুমাত্র Google Sign-In দিয়ে প্রবেশ (কোনো পাসওয়ার্ড বা ম্যানুয়াল রেজিস্ট্রেশন নেই)
export async function loginWithGoogle(idToken: string, meta: ClientMeta) {
  if (!env.GOOGLE_CLIENT_ID) {
    throw new AppError('সার্ভারে GOOGLE_CLIENT_ID কনফিগার করা হয়নি।', 500);
  }

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken,
      audience: env.GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch {
    throw new AppError('Google সাইন-ইন টোকেন যাচাই করা যায়নি।', 401);
  }

  if (!payload || !payload.sub || !payload.email || !payload.email_verified) {
    throw new AppError('যাচাইকৃত Google ইমেইল পাওয়া যায়নি।', 401);
  }

  const email = payload.email.toLowerCase();
  const googleSub = payload.sub;

  let user = await prisma.user.findFirst({
    where: { OR: [{ googleSub }, { email }] },
  });

  if (user && (user.deletedAt || user.status === 'SUSPENDED')) {
    throw new AppError('এই অ্যাকাউন্টটি স্থগিত বা অপসারিত রয়েছে।', 403);
  }

  let isNewUser = false;

  if (!user) {
    isNewUser = true;
    user = await prisma.user.create({
      data: {
        email,
        googleSub,
        emailVerifiedAt: new Date(),
        status: 'PENDING_PROFILE',
        lastLoginAt: new Date(),
        lastLoginIp: meta.ip,
      },
    });
  } else {
    user = await prisma.user.update({
      where: { id: user.id },
      data: {
        googleSub,
        emailVerifiedAt: user.emailVerifiedAt || new Date(),
        lastLoginAt: new Date(),
        lastLoginIp: meta.ip,
      },
    });
  }

  const tokens = await createSessionTokens(user.id, meta);

  await logAuditEvent({
    actorId: user.id,
    actorRole: user.role,
    action: isNewUser ? 'GOOGLE_FIRST_SIGNIN' : 'GOOGLE_LOGIN',
    targetType: 'USER',
    targetId: user.id,
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return {
    accessToken: tokens.accessToken,
    rawRefreshToken: tokens.rawRefreshToken,
    needsDisplayName: user.status === 'PENDING_PROFILE' || !user.profileCompletedAt,
    user: { id: user.id, email: user.email, role: user.role, status: user.status },
  };
}

// প্রথমবার Google দিয়ে ঢোকার পর ডিসপ্লে নাম সেট করা ও শর্তাবলিতে সম্মতি
export async function completeFirstTimeOnboarding(
  userId: string,
  data: {
    displayName: string;
    division?: string;
    district?: string;
    profession?: string;
    skills?: string[];
    bio?: string;
    termsVersionId: string;
  },
  meta: ClientMeta
) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.deletedAt) throw new AppError('ব্যবহারকারী পাওয়া যায়নি।', 404);

  const terms = await prisma.termsVersion.findUnique({ where: { id: data.termsVersionId } });
  if (!terms || !terms.isActive) {
    throw new AppError('শর্তাবলির এই সংস্করণটি আর সক্রিয় নেই।', 400);
  }

  await prisma.$transaction(async (tx) => {
    await tx.userProfile.upsert({
      where: { userId },
      create: {
        userId,
        fullName: data.displayName,
        displayName: data.displayName,
        division: data.division,
        district: data.district,
        profession: data.profession,
        skills: data.skills ?? [],
        bio: data.bio,
      },
      update: {
        displayName: data.displayName,
        division: data.division,
        district: data.district,
        profession: data.profession,
        skills: data.skills ?? [],
        bio: data.bio,
      },
    });

    await tx.userConsent.upsert({
      where: { userId_termsVersionId: { userId, termsVersionId: terms.id } },
      create: {
        userId,
        termsVersionId: terms.id,
        ipAddress: meta.ip,
        userAgent: meta.userAgent,
      },
      update: {},
    });

    await tx.user.update({
      where: { id: userId },
      data: {
        profileCompletedAt: new Date(),
        status: 'ACTIVE',
      },
    });
  });

  await logAuditEvent({
    actorId: userId,
    actorRole: user.role,
    action: 'ONBOARDING_COMPLETED',
    targetType: 'USER',
    targetId: userId,
    details: { displayName: data.displayName, termsVersion: terms.version },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return { message: 'স্বাগতম! আপনার প্রোফাইল ও ডিসপ্লে নাম সেট সম্পন্ন হয়েছে।' };
}

export async function rotateRefreshToken(rawToken: string, meta: ClientMeta) {
  const tokenHash = sha256(rawToken);
  const session = await prisma.session.findUnique({
    where: { refreshTokenHash: tokenHash },
    include: { user: true },
  });

  if (!session || session.expiresAt < new Date()) {
    throw new AppError('সেশন মেয়াদোত্তীর্ণ। আবার Google দিয়ে সাইন-ইন করুন।', 401);
  }

  if (session.revokedAt) {
    await prisma.session.updateMany({
      where: { userId: session.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await logAuditEvent({
      actorId: session.userId,
      actorRole: session.user.role,
      action: 'SESSION_THEFT_DETECTED',
      targetType: 'USER',
      targetId: session.userId,
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    });

    throw new AppError('সন্দেহজনক সেশন শনাক্ত হয়েছে। সব সেশন বন্ধ করা হয়েছে।', 401);
  }

  await prisma.session.update({
    where: { id: session.id },
    data: { revokedAt: new Date() },
  });

  return createSessionTokens(session.userId, meta);
}

export async function logoutSession(rawToken: string | undefined) {
  if (!rawToken) return;
  const tokenHash = sha256(rawToken);
  await prisma.session.updateMany({
    where: { refreshTokenHash: tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function getMyProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      profileCompletedAt: true,
      createdAt: true,
      profile: true,
    },
  });
  if (!user) throw new AppError('ব্যবহারকারী পাওয়া যায়নি।', 404);
  return user;
}

export async function deleteMyAccount(userId: string, meta: ClientMeta) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.deletedAt) throw new AppError('অ্যাকাউন্ট পাওয়া যায়নি।', 404);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        email: `deleted_${userId}@anonymized.local`,
        googleSub: null,
        passwordHash: null,
        status: 'DELETED',
        deletedAt: new Date(),
        lastLoginIp: null,
      },
    });

    await tx.userProfile.updateMany({
      where: { userId },
      data: {
        fullName: 'অবসরপ্রাপ্ত ব্যবহারকারী',
        displayName: 'সাবেক ব্যবহারকারী',
        division: null,
        district: null,
        profession: null,
        skills: [],
        bio: null,
      },
    });

    await tx.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });

  await logAuditEvent({
    actorId: userId,
    actorRole: user.role,
    action: 'USER_ACCOUNT_DELETED_PDPA',
    targetType: 'USER',
    targetId: userId,
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  });

  return { message: 'আপনার অ্যাকাউন্ট ও ব্যক্তিগত তথ্য স্থায়ীভাবে অপসারণ করা হয়েছে।' };
}