import crypto from "node:crypto";
export { HttpError } from "./http.ts";
export const sha256Code = (challenge: string, code: string) => crypto.createHash("sha256").update(challenge + ":" + code).digest("hex");
