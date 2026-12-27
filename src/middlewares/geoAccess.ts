import { Request, Response, NextFunction } from 'express';
import { env } from '../config/env';
import { AppError } from './errorHandler';

export function geoAccessControl(req: Request, _res: Response, next: NextFunction) {
  if (env.GEO_ENFORCE !== 'true') {
    return next();
  }

  const countryCode = (req.headers['cf-ipcountry'] as string | undefined)?.toUpperCase();

  // ১. পরিচিত Tor নেটওয়ার্ক (Cloudflare দেশ কোড 'T1') সম্পূর্ণ ব্লক
  if (countryCode === 'T1') {
    return next(
      new AppError('নিরাপত্তার কারণে Tor বা Anonymizer নেটওয়ার্ক থেকে প্রবেশাধিকার সীমাবদ্ধ।', 403)
    );
  }

  // ২. সাধারণ পড়া (GET) সবার জন্য উন্মুক্ত রাখা হলে প্রবাসীরা জ্ঞান ও তথ্য পড়তে পারবেন
  if (req.method === 'GET' && env.ALLOW_GLOBAL_READ === 'true') {
    return next();
  }

  // ৩. নিবন্ধন, ভোটিং বা সংবেদনশীল POST/PUT/DELETE রিকোয়েস্ট বাংলাদেশের IP থেকে হতে হবে
  if (countryCode && countryCode !== 'BD') {
    return next(
      new AppError('এই কার্যক্রমটি বর্তমানে শুধুমাত্র বাংলাদেশের নেটওয়ার্ক থেকে অনুমোদিত।', 403)
    );
  }

  next();
}