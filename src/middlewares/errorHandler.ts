import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;

  constructor(message: string, statusCode = 400, isOperational = true) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = isOperational;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: 'ইনপুট ডেটা সঠিক নয়।',
      errors: err.errors.map((e) => ({
        field: e.path.join('.'),
        message: e.message,
      })),
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
    });
    return;
  }

  // প্রোডাকশনে সিস্টেমের অভ্যন্তরীণ এরর লুকিয়ে রাখা (Information Leakage প্রতিরোধ)
  console.error('Unexpected Server Error:', err);
  res.status(500).json({
    success: false,
    message:
      env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'সার্ভারে একটি অপ্রত্যাশিত ত্রুটি ঘটেছে।',
  });
}