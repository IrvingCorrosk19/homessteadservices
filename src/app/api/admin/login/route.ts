import { NextResponse } from "next/server";
import {
  adminCookieName,
  adminCookieOptions,
  adminCsrfCookieName,
  createAdminCsrfToken,
  createAdminSessionToken,
  isAdminAuthConfigured,
  safeAdminReturnUrl,
  verifyAdminPassword,
} from "@/lib/admin-auth";
import { isControlMobileClient } from "@/lib/control-auth";
import { isControlIsolated } from "@/lib/control-isolation";
import { persistAdminSession } from "@/lib/admin-session-store";
import { logError, logInfo } from "@/lib/log";

const attempts = new Map<string, { count: number; resetAt: number }>();

function clientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip") || "unknown";
}

/** Isolated test env: wider window for automation; production stays strict. */
function loginRatePolicy() {
  if (isControlIsolated()) {
    return { windowMs: 60_000, maxAttempts: 40 };
  }
  return { windowMs: 15 * 60 * 1000, maxAttempts: 8 };
}

function tooMany(ip: string) {
  const now = Date.now();
  const { windowMs, maxAttempts } = loginRatePolicy();
  const current = attempts.get(ip);
  if (!current || current.resetAt < now) {
    attempts.set(ip, { count: 1, resetAt: now + windowMs });
    return false;
  }
  current.count += 1;
  return current.count > maxAttempts;
}

function clearAttempts(ip: string) {
  attempts.delete(ip);
}

export async function POST(request: Request) {
  if (!isAdminAuthConfigured()) {
    return NextResponse.json({ ok: false, error: "unconfigured" }, { status: 503 });
  }
  const ip = clientIp(request);
  if (tooMany(ip)) {
    return NextResponse.json({ ok: false, error: "locked" }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as {
    password?: string;
    returnUrl?: string;
  } | null;
  const password = String(body?.password ?? "");
  const valid = await verifyAdminPassword(password);
  if (!valid) {
    logError("AdminLoginFailed", { ip: ip.slice(0, 40) });
    return NextResponse.json({ ok: false, error: "invalid" }, { status: 401 });
  }
  clearAttempts(ip);
  const token = await createAdminSessionToken();
  persistAdminSession(token);
  const csrf = await createAdminCsrfToken(token);
  const redirectTo = safeAdminReturnUrl(body?.returnUrl);
  const mobile = isControlMobileClient(request);
  const response = NextResponse.json({
    ok: true,
    redirect: redirectTo,
    csrf,
    // Session body only for the native Control client. Web keeps httpOnly cookie.
    ...(mobile ? { session: token, expiresInDays: 7 } : {}),
  });
  response.cookies.set(adminCookieName(), token, adminCookieOptions());
  response.cookies.set(adminCsrfCookieName(), csrf, {
    ...adminCookieOptions(),
    httpOnly: false,
  });
  logInfo("AdminLoginSucceeded", { stage: mobile ? "mobile" : "web" });
  return response;
}
