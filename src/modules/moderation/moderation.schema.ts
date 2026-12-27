import { z } from 'zod';

export const createReportSchema = z.object({
  targetType: z.enum(['POST', 'COMMENT', 'POLL', 'MAP_ISSUE', 'DIGITAL_PROJECT']),
  targetId: z.string().uuid('সঠিক কনটেন্ট আইডি দিন'),
  reason: z.enum([
    'SPAM',
    'MISINFORMATION',
    'FRAUD',
    'HARASSMENT',
    'DOXXING',
    'COPYRIGHT',
    'ILLEGAL_ACTIVITY',
    'OTHER',
  ]),
  description: z.string().min(10, 'অভিযোগের কারণ বিস্তারিত লিখুন').max(1000),
});

export const reviewReportSchema = z.object({
  decision: z.enum(['REMOVE', 'DISMISS']),
  reviewNote: z.string().min(5, 'সিদ্ধান্তের কারণ উল্লেখ করুন').max(1000),
});

export const createAppealSchema = z.object({
  reportId: z.string().uuid(),
  reason: z.string().min(15, 'আপিলের যুক্তি বিস্তারিত লিখুন').max(1500),
});

export const reviewAppealSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  decisionNote: z.string().min(5).max(1000),
});