import type { Request, Response, NextFunction, RequestHandler } from "express";
import { ZodError, type ZodTypeAny, type z } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string, public code = "error") { super(message); }
}
export const bad = (m: string) => new HttpError(400, m, "bad_request");
export const forbidden = (m = "You don't have access to this.") => new HttpError(403, m, "forbidden");
export const notFound = (m = "Not found.") => new HttpError(404, m, "not_found");
export const conflict = (m: string) => new HttpError(409, m, "conflict");

/** Wrap async handlers so thrown errors reach the error middleware. */
export const h = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res, next).catch(next); };

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, r.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "), "validation");
  return r.data;
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err instanceof ZodError) return res.status(400).json({ error: "Invalid input", code: "validation" });
  if (err?.type === "entity.too.large") return res.status(413).json({ error: "Request too large", code: "too_large" });
  if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "File is too large (5 MB max).", code: "too_large" });
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again.", code: "server_error" });
}
