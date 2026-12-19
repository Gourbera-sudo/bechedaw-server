import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "../config/env.js";
import { collections, maybeObjectId, type Role, type UserDoc } from "../db/mongo.js";
import { ApiError, asyncHandler } from "../utils/http.js";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  sellerStatus?: "pending" | "approved" | "rejected";
  isBanned: boolean;
  isSuspended: boolean;
  businessName?: string;
  image?: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const jwks = createRemoteJWKSet(new URL(env.betterAuthJwksUrl));

async function resolveUser(token: string): Promise<AuthUser> {
  let payload: Record<string, any>;
  try {
    const result = await jwtVerify(token, jwks, {
      issuer: env.betterAuthUrl,
      audience: env.betterAuthUrl,
    });
    payload = result.payload as Record<string, any>;
  } catch (err) {
    try {
      // Some BetterAuth deployments omit issuer/audience; verify signature + exp only.
      const result = await jwtVerify(token, jwks);
      payload = result.payload as Record<string, any>;
    } catch {
      throw new ApiError(401, "Invalid or expired authentication token");
    }
  }

  const userId = payload.sub ?? payload.id;
  const objectId = maybeObjectId(userId);
  if (!objectId) throw new ApiError(401, "Invalid token subject");

  const user = await collections.users().findOne({ _id: objectId });
  if (!user) throw new ApiError(401, "Account no longer exists");
  if (user.isBanned) throw new ApiError(403, "Your account has been banned");

  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: (user.role as Role) ?? "user",
    sellerStatus: user.sellerStatus,
    isBanned: Boolean(user.isBanned),
    isSuspended: Boolean(user.isSuspended),
    businessName: user.businessName,
    image: user.image ?? user.profileImage ?? null,
  };
}

export const requireAuth = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    throw new ApiError(401, "Authentication required");
  }
  req.user = await resolveUser(header.slice(7).trim());
  next();
});

export const optionalAuth = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (header?.startsWith("Bearer ")) {
      try {
        req.user = await resolveUser(header.slice(7).trim());
      } catch {
        req.user = undefined;
      }
    }
    next();
  },
);

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new ApiError(401, "Authentication required"));
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, "You do not have permission to perform this action"));
    }
    next();
  };
}

export function requireApprovedSeller(req: Request, _res: Response, next: NextFunction) {
  const user = req.user;
  if (!user) return next(new ApiError(401, "Authentication required"));
  if (user.role !== "seller") {
    return next(new ApiError(403, "Only sellers can access this resource"));
  }
  if (user.sellerStatus !== "approved") {
    return next(new ApiError(403, "Your seller account is awaiting admin approval"));
  }
  if (user.isSuspended) {
    return next(new ApiError(403, "Your seller account has been suspended"));
  }
  next();
}

export async function getFreshUser(userId: string): Promise<UserDoc> {
  const user = await collections.users().findOne({ _id: maybeObjectId(userId)! });
  if (!user) throw new ApiError(404, "User not found");
  return user;
}
