import { z } from 'zod';

const safeUrlSchema = z
  .string()
  .url('সঠিক URL দিন')
  .refine((url) => url.startsWith('https://') || url.startsWith('http://'), {
    message: 'শুধুমাত্র http বা https লিংক গ্রহণযোগ্য',
  });

export const createPostSchema = z.object({
  title: z.string().min(5, 'শিরোনাম কমপক্ষে ৫ অক্ষরের হতে হবে').max(200),
  content: z.string().min(20, 'বিস্তারিত বিবরণ কমপক্ষে ২০ অক্ষরের হতে হবে').max(30000),
  category: z.enum([
    'AGRICULTURE',
    'INDUSTRY',
    'ECONOMY',
    'EDUCATION',
    'HEALTH',
    'TECHNOLOGY',
    'ENERGY',
    'ENVIRONMENT',
    'INFRASTRUCTURE',
    'OTHER',
  ]),
  attachments: z
    .array(
      z.object({
        label: z.string().min(1).max(100),
        url: safeUrlSchema,
        type: z.enum(['DOCUMENT', 'IMAGE', 'REFERENCE']),
      })
    )
    .max(10)
    .optional(),
});

export const updatePostSchema = z.object({
  title: z.string().min(5).max(200),
  content: z.string().min(20).max(30000),
  changeSummary: z.string().min(3, 'কী পরিবর্তন করেছেন তা সংক্ষেপে লিখুন').max(300),
});

export const createCommentSchema = z.object({
  content: z.string().min(2, 'মন্তব্য খালি রাখা যাবে না').max(2000),
  parentId: z.string().uuid().optional(),
});