import { randomInt } from "node:crypto";
import { Router, type IRouter, type Request, type Response } from "express";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { db, emailCodesTable, staffAccountsTable, staffSessionsTable, storeMembersTable, storesTable } from "@workspace/db";
import { endSession, hashCode, hashPassword, signedInStaff, startSession, verifyPassword } from "../lib/auth";
import { sendLibertyEmail } from "../services/sendliberty";

const router: IRouter = Router();
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
type Purpose = "sign-up" | "reset";

// Counters live in memory: the store runs as a single instance.
const counters = new Map<string, { count: number; resetAt: number }>();
function limited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = counters.get(key);
  if (!entry || entry.resetAt <= now) {
    counters.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > max;
}

function readEmail(req: Request): string {
  const value = req.body?.email;
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}
function readPassword(req: Request): string {
  const value = req.body?.password;
  return typeof value === "string" && value.length >= 8 && value.length <= 200 ? value : "";
}

// Accounts exist only for the store owner and invited team members.
async function findStore(email: string) {
  const slug = process.env.DEFAULT_STORE_SLUG || "gadget-store";
  const [store] = await db.select().from(storesTable).where(eq(storesTable.slug, slug)).limit(1);
  if (!store) return null;
  if (store.ownerEmail?.trim().toLowerCase() === email) return store;
  const [member] = await db.select({ id: storeMembersTable.id }).from(storeMembersTable).where(and(
    eq(storeMembersTable.storeId, store.id),
    eq(sql`lower(${storeMembersTable.email})`, email),
    eq(storeMembersTable.active, true),
  )).limit(1);
  return member ? store : null;
}

async function findAccount(email: string) {
  const [account] = await db.select().from(staffAccountsTable).where(eq(staffAccountsTable.email, email)).limit(1);
  return account;
}

// Answers the same way whether or not the address may have an account.
async function sendCode(res: Response, email: string, purpose: Purpose, passwordHash: string | null): Promise<void> {
  if (limited(`minute:${purpose}:${email}`, 1, 60_000) || limited(`hour:${purpose}:${email}`, 5, 3_600_000)) {
    res.status(429).json({ error: "Please wait before asking for another code" });
    return;
  }
  const store = await findStore(email);
  const account = await findAccount(email);
  if (store && (purpose === "sign-up" ? !account : account)) {
    const code = String(randomInt(100000, 1000000));
    const values = { codeHash: hashCode(email, purpose, code), passwordHash, attempts: 0, expiresAt: new Date(Date.now() + CODE_TTL_MS) };
    await db.insert(emailCodesTable).values({ email, purpose, ...values })
      .onConflictDoUpdate({ target: [emailCodesTable.email, emailCodesTable.purpose], set: values });
    const action = purpose === "sign-up" ? "sign-up" : "password reset";
    const status = await sendLibertyEmail({
      fromName: store.emailFromName,
      fromEmail: store.emailFromEmail,
      to: email,
      subject: `${store.name} ${action} code`,
      text: `Your ${action} code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.`,
      html: `<p>Your ${action} code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:8px">${code}</p><p>It expires in 10 minutes. If you did not request this, ignore this email.</p>`,
    });
    if (status !== "sent") {
      res.status(503).json({ error: "The email could not be sent. Check the Send Liberty setup." });
      return;
    }
  }
  res.json({ sent: true });
}

async function useCode(req: Request, email: string, purpose: Purpose) {
  const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
  if (!email || !/^\d{6}$/.test(code)) return null;
  // Counting the attempt in the same statement stops parallel guessing.
  const [row] = await db.update(emailCodesTable)
    .set({ attempts: sql`${emailCodesTable.attempts} + 1` })
    .where(and(
      eq(emailCodesTable.email, email),
      eq(emailCodesTable.purpose, purpose),
      lt(emailCodesTable.attempts, MAX_ATTEMPTS),
      gt(emailCodesTable.expiresAt, new Date()),
    )).returning();
  if (!row || row.codeHash !== hashCode(email, purpose, code)) return null;
  const [used] = await db.delete(emailCodesTable).where(eq(emailCodesTable.id, row.id)).returning();
  return used ?? null;
}

const badCode = (res: Response) => res.status(400).json({ error: "That code is wrong or has expired" });
const badInput = (res: Response) => res.status(400).json({ error: "Enter a valid email and a password of at least 8 characters" });

router.use("/auth", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.get("/auth/session", async (req, res): Promise<void> => {
  const staff = await signedInStaff(req);
  res.json({ email: staff?.email ?? null });
});

router.post("/auth/sign-up", async (req, res): Promise<void> => {
  const email = readEmail(req);
  const password = readPassword(req);
  if (!email || !password) return void badInput(res);
  await sendCode(res, email, "sign-up", await hashPassword(password));
});

router.post("/auth/sign-up/verify", async (req, res): Promise<void> => {
  const email = readEmail(req);
  const used = await useCode(req, email, "sign-up");
  if (!used?.passwordHash) return void badCode(res);
  const [account] = await db.insert(staffAccountsTable)
    .values({ email, passwordHash: used.passwordHash }).onConflictDoNothing().returning();
  if (!account) return void badCode(res);
  await startSession(res, account.id);
  res.json({ email });
});

router.post("/auth/sign-in", async (req, res): Promise<void> => {
  const email = readEmail(req);
  const password = readPassword(req);
  if (limited(`sign-in:${email}:${req.get("x-real-ip") ?? req.ip}`, 10, 15 * 60_000)) {
    res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
    return;
  }
  const account = email ? await findAccount(email) : undefined;
  if (!(await verifyPassword(password, account?.passwordHash)) || !account) {
    res.status(401).json({ error: "Wrong email or password" });
    return;
  }
  await startSession(res, account.id);
  res.json({ email });
});

router.post("/auth/forgot-password", async (req, res): Promise<void> => {
  const email = readEmail(req);
  if (!email) return void res.status(400).json({ error: "Enter a valid email" });
  await sendCode(res, email, "reset", null);
});

router.post("/auth/reset-password", async (req, res): Promise<void> => {
  const email = readEmail(req);
  const password = readPassword(req);
  if (!password) return void badInput(res);
  if (!(await useCode(req, email, "reset"))) return void badCode(res);
  const account = await findAccount(email);
  if (!account) return void badCode(res);
  await db.update(staffAccountsTable).set({ passwordHash: await hashPassword(password) })
    .where(eq(staffAccountsTable.id, account.id));
  // A reset signs out every other device.
  await db.delete(staffSessionsTable).where(eq(staffSessionsTable.accountId, account.id));
  await startSession(res, account.id);
  res.json({ email });
});

router.post("/auth/sign-out", async (req, res): Promise<void> => {
  await endSession(req, res);
  res.clearCookie("gadget_admin_verified", { path: "/api" });
  res.json({ email: null });
});

export default router;
