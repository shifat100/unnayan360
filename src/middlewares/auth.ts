import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AccountStatus, Role } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { AppError } from './errorHandler';

export interface AuthUserPayload {
  userId: string;
  role: Role;
  status: AccountStatus;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
    }
  }
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('অনুগ্রহ করে প্রথমে লগইন করুন।', 401);
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as {
      sub: string;
      purpose?: string;
    };

    if (decoded.purpose !== 'access') {
      throw new AppError('অবৈধ অ্যাক্সেস টোকেন।', 401);
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      select: { id: true, role: true, status: true, deletedAt: true },
    });

    if (!user || user.deletedAt || user.status === 'SUSPENDED' || user.status === 'DELETED') {
      throw new AppError('এই অ্যাকাউন্টটি সক্রিয় নয়।', 403);
    }

    req.user = {
      userId: user.id,
      role: user.role,
      status: user.status,
    };

    next();
  } catch (err) {
    if (err instanceof AppError) {
      next(err);
    } else {
      next(new AppError('সেশন মেয়াদোত্তীর্ণ বা অবৈধ। আবার লগইন করুন।', 401));
    }
  }
}

// ইমেইল যাচাই ও প্রোফাইল সম্পূর্ণ করা না থাকলে মূল ফিচার ব্লক করবে (Section 3)
export function requireActiveAccount(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) {
    return next(new AppError('অথেনটিকেশন প্রয়োজন।', 401));
  }

  if (req.user.status === 'PENDING_VERIFICATION') {
    return next(new AppError('অ্যাকাউন্ট সক্রিয় করতে আগে ইমেইল যাচাই করুন।', 403));
  }

  if (req.user.status === 'PENDING_PROFILE') {
    return next(new AppError('প্ল্যাটফর্ম ব্যবহারের আগে অনুগ্রহ করে প্রোফাইল তথ্য পূরণ করুন।', 403));
  }

  if (req.user.status !== 'ACTIVE') {
    return next(new AppError('আপনার অ্যাকাউন্টটি বর্তমানে সীমাবদ্ধ রয়েছে।', 403));
  }

  next();
}

// Role-Based Access Control (RBAC)
export function authorizeRoles(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return next(new AppError('এই কাজের জন্য আপনার প্রয়োজনীয় অনুমতি নেই।', 403));
    }
    next();
  };
}

export async function optionalAuthenticate(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }
  return authenticate(req, _res, next);
}