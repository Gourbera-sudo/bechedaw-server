import type { NextFunction, Request, Response } from "express";

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function parsePagination(query: Record<string, unknown>, defaultLimit = 9) {
  const page = Math.max(1, Number.parseInt(String(query.page ?? "1"), 10) || 1);
  const limit = Math.min(
    50,
    Math.max(1, Number.parseInt(String(query.limit ?? defaultLimit), 10) || defaultLimit),
  );
  return { page, limit, skip: (page - 1) * limit };
}

export function parseNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function serialize<T extends Record<string, unknown>>(doc: T | null | undefined) {
  if (!doc) return doc;
  const result: Record<string, unknown> = { ...doc };
  if (result._id) {
    result.id = String(result._id);
    delete result._id;
  }
  for (const key of Object.keys(result)) {
    const value = result[key];
    if (value && typeof value === "object" && !Array.isArray(value) && "_bsontype" in value) {
      result[key] = String(value);
    } else if (Array.isArray(value)) {
      result[key] = value.map((item) =>
        item && typeof item === "object" && "_bsontype" in item ? String(item) : item,
      );
    }
  }
  return result;
}

export function publicUser(user: Record<string, any>) {
  const safe = serialize(user) as Record<string, any>;
  delete safe.password;
  delete safe.emailVerified;
  return safe;
}
