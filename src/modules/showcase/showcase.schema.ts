import { z } from 'zod';

export function isSafePublicUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;

    const host = parsed.hostname.toLowerCase();
    // SSRF প্রতিরোধ: লোকালহোস্ট বা প্রাইভেট নেটওয়ার্ক IP নিষিদ্ধ
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export const createProjectSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().min(15).max(2000),
  category: z.enum(['AI', 'GAME', 'WEB_APP', 'MOBILE_APP', 'OPEN_SOURCE', 'OTHER']),
  targetUrl: z
    .string()
    .url('সঠিক URL দিন')
    .refine(isSafePublicUrl, 'নিরাপত্তার কারণে এই URL-টি অনুমোদিত নয়'),
  thumbnailUrl: z.string().url().refine(isSafePublicUrl).optional(),
});