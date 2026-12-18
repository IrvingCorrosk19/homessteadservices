import { NextResponse } from "next/server";
import { execSync } from "node:child_process";
import {
  adminCookieOptions,
  adminCsrfCookieName,
  createAdminCsrfToken,
} from "@/lib/admin-auth";
import { requireAdminSession } from "@/lib/control-auth";
import { isControlIsolated } from "@/lib/control-isolation";
import { getContentSettings } from "@/lib/content-catalog";

export const runtime = "nodejs";

function isolatedGitHead(): string | null {
  try {
    return execSync("git rev-parse HEAD", {
      encoding: "utf8",
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
    }).trim();
  } catch {
    return process.env.HOMESTEAD_CONTROL_GIT_HEAD || process.env.GIT_COMMIT || null;
  }
}

export async function GET(request: Request) {
  const session = await requireAdminSession(request);
  if (!session.ok) {
    return NextResponse.json({ ok: false, error: session.error }, { status: session.status });
  }
  const csrf = await createAdminCsrfToken(session.token);
  const response = NextResponse.json({
    ok: true,
    csrf,
    isolated: isControlIsolated(),
    ...(isControlIsolated()
      ? {
          backendCommit: isolatedGitHead(),
          dataDirHint: "control-dev",
        }
      : {}),
    settings: getContentSettings(),
  });
  response.cookies.set(adminCsrfCookieName(), csrf, { ...adminCookieOptions(), httpOnly: false });
  return response;
}
