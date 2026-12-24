import type { Client, ClientOptions, Guild } from "discord.js-selfbot-v13";

export type RestAuthErrorKind =
  | "AUTH_401"
  | "ACCOUNT_VERIFICATION_403"
  | "MISSING_PERMISSIONS_403"
  | "NETWORK_OR_UNKNOWN";

export interface RestAuthCheckResult {
  ok: boolean;
  kind?: RestAuthErrorKind;
  httpStatus?: number;
  apiCode?: number;
  message?: string;
}

export class FatalAuthError extends Error {
  public readonly kind: RestAuthErrorKind;
  public readonly httpStatus?: number;
  public readonly apiCode?: number;

  constructor(
    kind: RestAuthErrorKind,
    message: string,
    httpStatus?: number,
    apiCode?: number
  ) {
    super(message);
    this.name = "FatalAuthError";
    this.kind = kind;
    this.httpStatus = httpStatus;
    this.apiCode = apiCode;
  }
}

export function classifyAuthError(error: any): RestAuthErrorKind | null {
  if (!error) return null;
  if (error instanceof FatalAuthError) return error.kind;

  const httpStatus = Number(error?.httpStatus ?? error?.status ?? 0);
  const apiCode = Number(error?.code ?? -1);
  const msg = String(error?.message ?? error ?? "");

  if (
    httpStatus === 401 ||
    apiCode === 40001 ||
    apiCode === 50014 ||
    /401:\s*Unauthorized/i.test(msg) ||
    /invalid authentication token/i.test(msg) ||
    /TOKEN_INVALID|TOKEN_MISSING/i.test(msg)
  ) {
    return "AUTH_401";
  }

  if (
    apiCode === 40002 ||
    /verify your account/i.test(msg)
  ) {
    return "ACCOUNT_VERIFICATION_403";
  }

  return null;
}

export function isFatalAuthError(error: any): boolean {
  return classifyAuthError(error) !== null;
}

export function toFatalAuthError(error: any): FatalAuthError {
  if (error instanceof FatalAuthError) return error;
  const kind = classifyAuthError(error) ?? "AUTH_401";
  const httpStatus = Number(error?.httpStatus ?? error?.status ?? 0) || undefined;
  const apiCode = typeof error?.code === "number" ? error.code : undefined;
  const msg = String(error?.message ?? error ?? "401: Unauthorized");
  return new FatalAuthError(kind, msg, httpStatus, apiCode);
}

const FALLBACK_BUILD_NUMBER = 621195;
const MODERN_CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

let cachedBuildNumber: number | null = null;

/**
 * Fetches Discord's live web client_build_number so x-super-properties does not
 * advertise the archived 2025 build number baked into discord.js-selfbot-v13.
 */
export async function fetchLiveDiscordBuildNumber(timeoutMs = 4000): Promise<number> {
  if (cachedBuildNumber) return cachedBuildNumber;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const loginRes = await fetch("https://discord.com/login", {
      headers: { "User-Agent": MODERN_CHROME_UA },
      signal: controller.signal,
    });
    if (!loginRes.ok) {
      cachedBuildNumber = FALLBACK_BUILD_NUMBER;
      return cachedBuildNumber;
    }

    const html = await loginRes.text();
    const assetMatches = [...html.matchAll(/\/assets\/([a-zA-Z0-9._-]+\.js)/g)].map((m) => m[1]);
    const candidates = assetMatches.slice(-6).reverse();

    for (const asset of candidates) {
      const jsRes = await fetch(`https://discord.com/assets/${asset}`, {
        headers: { "User-Agent": MODERN_CHROME_UA },
        signal: controller.signal,
      });
      if (!jsRes.ok) continue;
      const jsText = await jsRes.text();
      const match =
        jsText.match(/buildNumber["']?\s*[:=]\s*["']?(\d{6,7})["']?/) ||
        jsText.match(/build_number["']?\s*[:=]\s*["']?(\d{6,7})["']?/);
      if (match && match[1]) {
        const parsed = Number.parseInt(match[1], 10);
        if (parsed >= 450000 && parsed <= 9999999) {
          cachedBuildNumber = parsed;
          return cachedBuildNumber;
        }
      }
    }
  } catch {
    // Offline or timeout: use modern fallback
  } finally {
    clearTimeout(timer);
  }

  cachedBuildNumber = FALLBACK_BUILD_NUMBER;
  return cachedBuildNumber;
}

export async function buildModernClientOptions(): Promise<ClientOptions> {
  const buildNumber = await fetchLiveDiscordBuildNumber();
  return {
    partials: [],
    ws: {
      properties: {
        os: "Windows",
        browser: "Chrome",
        device: "",
        system_locale: "en-US",
        browser_user_agent: MODERN_CHROME_UA,
        browser_version: "142.0.0.0",
        os_version: "10",
        referrer: "",
        referring_domain: "",
        referrer_current: "",
        referring_domain_current: "",
        release_channel: "stable",
        client_build_number: buildNumber,
        client_event_source: null,
      } as any,
    },
    http: {
      headers: {
        "User-Agent": MODERN_CHROME_UA,
        "sec-ch-ua": '"Chromium";v="142", "Not_A Brand";v="24"',
      },
    },
  };
}

/**
 * Verifies that Discord REST API accepts the current session token (GET /users/@me).
 * Gateway WebSocket login can stay open even when REST returns 401: Unauthorized.
 */
export async function verifyRestAuth(
  client: Client,
  targetGuild?: Guild | null
): Promise<RestAuthCheckResult> {
  try {
    const restApi = (client as any).api;
    if (restApi?.users) {
      await restApi.users("@me").get();
    } else if (client.user) {
      await client.users.fetch(client.user.id, { force: true });
    }

    if (targetGuild) {
      await targetGuild.fetch();
    }

    return { ok: true };
  } catch (err: any) {
    const kind = classifyAuthError(err);
    const httpStatus = Number(err?.httpStatus ?? err?.status ?? 0) || undefined;
    const apiCode = typeof err?.code === "number" ? err.code : undefined;
    const message = String(err?.message ?? err ?? "Unknown REST error");

    if (kind) {
      return { ok: false, kind, httpStatus, apiCode, message };
    }
    if (httpStatus === 403 || apiCode === 50013 || apiCode === 50001) {
      return { ok: false, kind: "MISSING_PERMISSIONS_403", httpStatus, apiCode, message };
    }
    return { ok: false, kind: "NETWORK_OR_UNKNOWN", httpStatus, apiCode, message };
  }
}
