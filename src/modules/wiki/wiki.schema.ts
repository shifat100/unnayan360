import { z } from 'zod';

const sourceSchema = z.object({
  title: z.string().min(2).max(150),
  url: z
    .string()
    .url()
    .refine((u) => u.startsWith('https://') || u.startsWith('http://')),
});

export const proposeWikiSchema = z.object({
  articleId: z.string().uuid().optional(), // নতুন নিবন্ধ হলে খালি থাকবে, সংশোধনের ক্ষেত্রে ID দিতে হবে
  title: z.string().min(3, 'শিরোনাম কমপক্ষে ৩ অক্ষরের হতে হবে').max(200),
  category: z.string().min(2).max(80).default('GENERAL'),
  content: z.string().min(30, 'তথ্য কমপক্ষে ৩০ অক্ষরের হতে হবে').max(50000),
  sources: z.array(sourceSchema).max(15).optional(),
  editNote: z.string().min(3).max(300).optional(),
});

export const verifyWikiRevisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
});