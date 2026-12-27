import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { AppError } from '../middlewares/errorHandler';

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_PORT === 465,
  auth: {
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
  },
  connectionTimeout: 8000,
  greetingTimeout: 8000,
  socketTimeout: 10000,
});

function isPlaceholderSmtp(): boolean {
  return (
    !env.SMTP_USER ||
    !env.SMTP_PASS ||
    env.SMTP_USER.includes('your_') ||
    env.SMTP_PASS.includes('your_')
  );
}

async function sendMailSafe(
  mailOptions: nodemailer.SendMailOptions,
  devLabel: string,
  devPreviewValue: string
): Promise<void> {
  if (env.NODE_ENV === 'development' && isPlaceholderSmtp()) {
    console.log(`\n[${devLabel}] To: ${String(mailOptions.to)}\n${devPreviewValue}\n`);
    return;
  }

  try {
    await transporter.sendMail(mailOptions);
  } catch (err) {
    if (env.NODE_ENV === 'development') {
      console.warn(`\n⚠️ SMTP ব্যর্থ হয়েছে (${(err as Error).message})। ডেভেলপমেন্ট প্রিভিউ নিচে দেওয়া হলো:`);
      console.log(`[${devLabel}] To: ${String(mailOptions.to)}\n${devPreviewValue}\n`);
      return;
    }
    throw new AppError('ইমেইল সার্ভারে সংযোগ করা যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন।', 503);
  }
}

export async function sendVerificationEmail(toEmail: string, token: string): Promise<void> {
  const verifyUrl = `${env.FRONTEND_URL}/verify-email?token=${token}`;
  await sendMailSafe(
    {
      from: `"উন্নয়ন বাংলাদেশ" <${env.EMAIL_FROM}>`,
      to: toEmail,
      subject: 'আপনার ইমেইল ঠিকানা যাচাই করুন',
      html: `<p>অ্যাকাউন্ট সক্রিয় করতে লিংকে ক্লিক করুন (মেয়াদ ৩০ মিনিট): <a href="${verifyUrl}">${verifyUrl}</a></p>`,
    },
    'DEV EMAIL PREVIEW',
    `Verify Link: ${verifyUrl}`
  );
}

export async function sendPasswordResetEmail(toEmail: string, token: string): Promise<void> {
  const resetUrl = `${env.FRONTEND_URL}/reset-password?token=${token}`;
  await sendMailSafe(
    {
      from: `"উন্নয়ন বাংলাদেশ" <${env.EMAIL_FROM}>`,
      to: toEmail,
      subject: 'পাসওয়ার্ড রিসেট করার অনুরোধ',
      html: `<p>পাসওয়ার্ড পরিবর্তনের লিংক (মেয়াদ ১৫ মিনিট): <a href="${resetUrl}">${resetUrl}</a></p>`,
    },
    'DEV PASSWORD RESET',
    `Reset Link: ${resetUrl}`
  );
}

export async function sendLoginOtpEmail(toEmail: string, otp: string): Promise<void> {
  await sendMailSafe(
    {
      from: `"উন্নয়ন বাংলাদেশ" <${env.EMAIL_FROM}>`,
      to: toEmail,
      subject: 'আপনার ওয়ান-টাইম লগইন কোড (OTP)',
      html: `<p>আপনার ৬ অঙ্কের লগইন কোড: <strong>${otp}</strong> (মেয়াদ ৫ মিনিট)। এই কোডটি কারও সাথে শেয়ার করবেন না।</p>`,
    },
    'DEV LOGIN OTP',
    `6-Digit OTP: ${otp}`
  );
}

export async function sendSecurityAlertEmail(toEmail: string, message: string): Promise<void> {
  await sendMailSafe(
    {
      from: `"নিরাপত্তা সতর্কতা" <${env.EMAIL_FROM}>`,
      to: toEmail,
      subject: 'অ্যাকাউন্ট নিরাপত্তা সতর্কতা',
      html: `<p>${message}</p><p>এটি আপনি না হয়ে থাকলে দ্রুত পাসওয়ার্ড পরিবর্তন করুন।</p>`,
    },
    'DEV SECURITY ALERT',
    `Alert: ${message}`
  );
}