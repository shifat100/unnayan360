import { z } from 'zod';

const surveyQuestionSchema = z.object({
  id: z.string().min(1).max(40),
  prompt: z.string().min(3, 'প্রশ্ন কমপক্ষে ৩ অক্ষরের হতে হবে').max(250),
  type: z.enum(['SINGLE', 'MULTIPLE', 'YES_NO', 'RATING', 'TEXT']),
  options: z.array(z.string().min(1).max(120)).max(15).optional(),
});

export const createPollSchema = z
  .object({
    title: z.string().min(5, 'শিরোনাম কমপক্ষে ৫ অক্ষরের হতে হবে').max(250),
    description: z.string().max(2000).optional(),
    pollType: z.enum([
      'SINGLE_CHOICE',
      'MULTIPLE_CHOICE',
      'YES_NO',
      'RATING',
      'RANKED',
      'SURVEY',
    ]),
    allowAnonymous: z.boolean().default(false),
    maxChoices: z.number().int().min(1).max(20).default(1),
    endsAt: z.string().datetime().optional(),
    options: z.array(z.string().min(1).max(150)).max(20).default([]),
    surveyQuestions: z.array(surveyQuestionSchema).max(20).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.pollType === 'SINGLE_CHOICE' ||
        data.pollType === 'MULTIPLE_CHOICE' ||
        data.pollType === 'RANKED') &&
      data.options.length < 2
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'কমপক্ষে ২টি অপশন দিতে হবে',
        path: ['options'],
      });
    }
    if (data.pollType === 'SURVEY' && (!data.surveyQuestions || data.surveyQuestions.length < 1)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'জরিপে কমপক্ষে ১টি প্রশ্ন যুক্ত করুন',
        path: ['surveyQuestions'],
      });
    }
  });

export const castVoteSchema = z.object({
  votes: z
    .array(
      z.object({
        optionId: z.string().uuid(),
        ratingValue: z.number().min(1).max(5).optional(),
        feedback: z.string().max(500).optional(),
        rankOrder: z.number().int().min(1).max(20).optional(),
      })
    )
    .optional(),
  surveyAnswers: z.record(z.string(), z.unknown()).optional(),
});