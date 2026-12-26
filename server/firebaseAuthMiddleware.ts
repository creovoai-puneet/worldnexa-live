import type { NextFunction, Request, Response } from 'express';
import { getAdminAuth } from './firebaseAdmin.ts';

export interface VerifiedFirebaseCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface AuthenticatedRequest extends Request {
  verifiedUser?: VerifiedFirebaseCaller;
}

export type TokenVerifierFn = (idToken: string) => Promise<{
  uid: string;
  email?: string;
  email_verified?: boolean;
}>;

export const ADMIN_EMAIL = 'takkar.puneet123@gmail.com';

export function isVerifiedAdminClaims(caller: Pick<VerifiedFirebaseCaller, 'email' | 'emailVerified'>): boolean {
  return Boolean(
    caller.emailVerified && caller.email && caller.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );
}

/**
 * Zero-IAM Firebase ID token verification middleware.
 * Rejects missing, malformed, expired, or invalid Bearer tokens with HTTP 401.
 */
export function createFirebaseAuthMiddleware(
  verifyToken: TokenVerifierFn = (token) => getAdminAuth().verifyIdToken(token)
) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Authentication required. Please sign in with Firebase Authentication.',
        code: 'AUTH_REQUIRED',
      });
    }

    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken) {
      return res.status(401).json({
        error: 'Missing Bearer Firebase ID token.',
        code: 'AUTH_REQUIRED',
      });
    }

    try {
      const decoded = await verifyToken(idToken);
      req.verifiedUser = {
        uid: decoded.uid,
        email: (decoded.email || '').trim(),
        emailVerified: Boolean(decoded.email_verified),
      };
      return next();
    } catch (err) {
      const errCode = typeof err === 'object' && err !== null && 'code' in err ? String(err.code) : '';
      if (errCode === 'auth/id-token-expired') {
        return res.status(401).json({
          error: 'Your authentication session has expired. Please refresh your sign-in.',
          code: 'TOKEN_EXPIRED',
        });
      }
      return res.status(401).json({
        error: 'Invalid or expired authentication token.',
        code: 'INVALID_TOKEN',
      });
    }
  };
}
