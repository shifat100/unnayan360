import { z } from 'zod';

const safeMediaUrl = z
  .string()
  .url('সঠিক মিডিয়া URL দিন')
  .refine((u) => u.startsWith('https://') || u.startsWith('http://'));

export const createMapIssueSchema = z.object({
  title: z.string().min(5).max(200),
  description: z.string().min(15).max(3000),
  category: z.enum([
    'BROKEN_ROAD',
    'TRAFFIC',
    'UNPLANNED_URBANIZATION',
    'WATERLOGGING',
    'BRIDGE_CULVERT',
    'CIVIC_FACILITIES',
    'SAFE_WATER',
    'HOUSING_INFRA',
    'OTHER',
  ]),
  division: z.string().min(2).max(50),
  district: z.string().min(2).max(50),
  upazila: z.string().min(2).max(50),
  latitude: z.number().min(20.34, 'অবস্থান বাংলাদেশের সীমানার ভেতর হতে হবে').max(26.64),
  longitude: z.number().min(88.01, 'অবস্থান বাংলাদেশের সীমানার ভেতর হতে হবে').max(92.68),
  panorama360Url: safeMediaUrl,
  extraMediaUrls: z.array(safeMediaUrl).max(5).optional(),
  severity: z.number().int().min(1).max(5).default(3),
});

export const updateIssueStatusSchema = z.object({
  progressStatus: z.enum(['PENDING', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS', 'RESOLVED']),
  approveForMap: z.boolean().optional(),
  afterPhotoUrl: safeMediaUrl.optional(),
  note: z.string().min(3).max(500),
});