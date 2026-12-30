import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Request, Response } from "express";
import { and, eq, gt } from "drizzle-orm";
import { db, staffAccountsTable, staffSessionsTable } from "@workspace/db";

export const SESSION_COOKIE = "gadget_staff";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export type Staff = { userId: string; email: string };

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export function hashCode(email: string, purpose: string, code: string): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET is not configured");
  return createHmac("sha256", secret).update(`${email}:${purpose}:${code}`).digest("hex");
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await scryptAsync(password, salt, 64)).toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  // Hash even with no account, so both cases take as long.
  const [salt = "00", hash = ""] = stored?.split(":") ?? [];
  const actual = await scryptAsync(password, Buffer.from(salt, "hex"), 64);
  const expected = Buffer.from(hash, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/api",
});

function sessionToken(req: Request): string | null {
  const token = req.cookies?.[SESSION_COOKIE];
  return typeof token === "string" && token.length <= 128 ? token : null;
}

export async function startSession(res: Response, accountId: number): Promise<void> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(staffSessionsTable).values({ tokenHash: sha256(token), accountId, expiresAt });
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), expires: expiresAt });
}

export async function endSession(req: Request, res: Response): Promise<void> {
  const token = sessionToken(req);
  if (token) await db.delete(staffSessionsTable).where(eq(staffSessionsTable.tokenHash, sha256(token)));
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}

export async function signedInStaff(req: Request): Promise<Staff | null> {
  const token = sessionToken(req);
  if (!token) return null;
  const [row] = await db
    .select({ id: staffAccountsTable.id, email: staffAccountsTable.email })
    .from(staffSessionsTable)
    .innerJoin(staffAccountsTable, eq(staffAccountsTable.id, staffSessionsTable.accountId))
    .where(and(eq(staffSessionsTable.tokenHash, sha256(token)), gt(staffSessionsTable.expiresAt, new Date())))
    .limit(1);
  return row ? { userId: `staff:${row.id}`, email: row.email } : null;
}
