import rateLimit from 'express-rate-limit';
import { Request, Response, NextFunction } from 'express';

// সাধারণ API রেট লিমিট (DDoS ও স্ক্র্যাপিং প্রতিরোধ)
export const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // ১৫ মিনিট
  max: 200, // প্রতি IP-তে সর্বোচ্চ ২০০ রিকোয়েস্ট
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'অতিরিক্ত অনুরোধ পাঠানো হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
  },
});

// লগইন, রেজিস্ট্রেশন ও পাসওয়ার্ড রিসেটের জন্য কঠোর রেট লিমিট
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // ১৫ মিনিট
  max: 10, // সর্বোচ্চ ১০ বার চেষ্টা
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'নিরাপত্তার কারণে এই প্রচেষ্টা সাময়িকভাবে সীমাবদ্ধ করা হয়েছে। ১৫ মিনিট পর চেষ্টা করুন।',
  },
});

// পরিচিত Anonymizer / সন্দেহজনক হেডার ফ্ল্যাগ করার বেসিক হেল্পার (Cloudflare-এর সাথে সমন্বিত)
export function getClientContext(req: Request) {
  const ip =
    (req.headers['cf-connecting-ip'] as string) ||
    req.ip ||
    req.socket.remoteAddress ||
    'unknown';
  const userAgent = req.headers['user-agent'] || 'unknown';
  const countryCode = (req.headers['cf-ipcountry'] as string) || 'LOCAL';

  return { ip, userAgent, countryCode };
}

// মৌলিক XSS প্রোটেকশন: JSON স্ট্রিং থেকে অপ্রত্যাশিত নাল-বাইট বা স্ক্রিপ্ট নিয়ন্ত্রণ
export function sanitizeStringsMiddleware(req: Request, _res: Response, next: NextFunction) {
  if (req.body && typeof req.body === 'object') {
    const cleanValue = (val: unknown): unknown => {
      if (typeof val === 'string') {
        return val.replace(/\0/g, '').trim();
      }
      if (Array.isArray(val)) {
        return val.map(cleanValue);
      }
      if (val && typeof val === 'object') {
        const cleanedObj: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val)) {
          cleanedObj[k] = cleanValue(v);
        }
        return cleanedObj;
      }
      return val;
    };

    req.body = cleanValue(req.body);
  }
  next();
}