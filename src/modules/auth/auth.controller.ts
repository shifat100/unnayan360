import { Request, Response, NextFunction } from 'express';
import { env } from '../../config/env';
import { getClientContext } from '../../middlewares/security';
import { deleteAccountSchema, googleLoginSchema, onboardingSchema } from './auth.schema';
import * as authService from './auth.service';

const REFRESH_COOKIE_NAME = 'bdp_refresh_token';

function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/v1/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export async function getTerms(_req: Request, res: Response, next: NextFunction) {
  try {
    const terms = await authService.getActiveTerms();
    res.json({ success: true, data: terms });
  } catch (err) {
    next(err);
  }
}

export async function googleSignIn(req: Request, res: Response, next: NextFunction) {
  try {
    const { idToken } = googleLoginSchema.parse(req.body);
    const meta = getClientContext(req);
    const result = await authService.loginWithGoogle(idToken, meta);

    setRefreshCookie(res, result.rawRefreshToken);
    res.json({
      success: true,
      accessToken: result.accessToken,
      needsDisplayName: result.needsDisplayName,
      user: result.user,
    });
  } catch (err) {
    next(err);
  }
}

export async function completeOnboarding(req: Request, res: Response, next: NextFunction) {
  try {
    const data = onboardingSchema.parse(req.body);
    const meta = getClientContext(req);
    const result = await authService.completeFirstTimeOnboarding(req.user!.userId, data, meta);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

export async function refresh(req: Request, res: Response, next: NextFunction) {
  try {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!rawToken) {
      res.status(401).json({ success: false, message: 'রিফ্রেশ টোকেন পাওয়া যায়নি।' });
      return;
    }
    const meta = getClientContext(req);
    const tokens = await authService.rotateRefreshToken(rawToken, meta);
    setRefreshCookie(res, tokens.rawRefreshToken);
    res.json({ success: true, accessToken: tokens.accessToken });
  } catch (err) {
    next(err);
  }
}

export async function logout(req: Request, res: Response, next: NextFunction) {
  try {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
    await authService.logoutSession(rawToken);
    res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
    res.json({ success: true, message: 'সফলভাবে লগআউট হয়েছেন।' });
  } catch (err) {
    next(err);
  }
}

export async function getMe(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await authService.getMyProfile(req.user!.userId);
    res.json({ success: true, data: user });
  } catch (err) {
    next(err);
  }
}

export async function deleteMe(req: Request, res: Response, next: NextFunction) {
  try {
    deleteAccountSchema.parse(req.body);
    const meta = getClientContext(req);
    const result = await authService.deleteMyAccount(req.user!.userId, meta);
    res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}