import { z } from 'zod';

export const googleLoginSchema = z.object({
  idToken: z.string().min(20, 'অবৈধ Google টোকেন'),
});

export const onboardingSchema = z.object({
  displayName: z.string().min(2, 'ডিসপ্লে নাম কমপক্ষে ২ অক্ষরের হতে হবে').max(50),
  division: z.string().max(50).optional(),
  district: z.string().max(50).optional(),
  profession: z.string().max(80).optional(),
  skills: z.array(z.string().min(1).max(40)).max(15).optional(),
  bio: z.string().max(500).optional(),
  termsVersionId: z.string().uuid('সঠিক শর্তাবলি সংস্করণ নির্বাচন করুন'),
  acceptedTerms: z.literal(true, {
    errorMap: () => ({ message: 'শর্তাবলি ও প্রাইভেসি নীতিমালায় সম্মতি দেওয়া বাধ্যতামূলক।' }),
  }),
});

export const deleteAccountSchema = z.object({
  confirmText: z.literal('DELETE', {
    errorMap: () => ({ message: 'নিশ্চিত করতে বড় হাতের DELETE লিখুন' }),
  }),
});