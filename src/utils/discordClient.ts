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

export interface StickerMediaInfo {
  mime: string;
  ext: string;
  supported: boolean;
  reason?: string;
}

export function sanitizeStickerName(name: string): string {
  const cleaned = String(name ?? "").trim();
  if (cleaned.length >= 2) return cleaned.slice(0, 30);
  if (cleaned.length === 1) return `${cleaned}_`;
  return "sticker";
}

export function sanitizeStickerTags(tags: unknown): string {
  let raw = "";
  if (Array.isArray(tags)) {
    const first = tags.find((entry) => typeof entry === "string" && entry.trim().length > 0);
    raw = first ? String(first).trim() : "";
  } else if (typeof tags === "string") {
    raw = tags.trim();
  }

  // Older servers or backups may store a custom emoji snowflake ID in tags,
  // which Discord rejects on sticker creation in another server.
  if (!raw || /^\d{15,22}$/.test(raw)) {
    return "sparkles";
  }

  const firstTag = raw.split(",")[0].trim();
  if (!firstTag || /^\d{15,22}$/.test(firstTag)) {
    return "sparkles";
  }

  return firstTag.slice(0, 200);
}

export function sanitizeStickerDescription(description: unknown): string {
  const cleaned = typeof description === "string" ? description.trim() : "";
  if (cleaned.length < 2) return "";
  return cleaned.slice(0, 100);
}

export function detectStickerMediaType(
  bytes: Buffer,
  url?: string,
  contentType?: string | null
): StickerMediaInfo {
  // PNG / APNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    const isApng = bytes.indexOf(Buffer.from("acTL", "ascii")) !== -1;
    return {
      mime: isApng ? "image/apng" : "image/png",
      ext: "png",
      supported: true,
    };
  }

  // GIF magic bytes: GIF87a / GIF89a
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { mime: "image/gif", ext: "gif", supported: true };
  }

  // Lottie JSON (non-partner guilds cannot upload Lottie stickers via API)
  const trimmedStart = bytes.subarray(0, 32).toString("utf8").trimStart();
  if (
    trimmedStart.startsWith("{") ||
    (url && /\.json(\?|$)/i.test(url)) ||
    (contentType && /json/i.test(contentType))
  ) {
    return {
      mime: "application/json",
      ext: "json",
      supported: false,
      reason: "Lottie (.json) stickers are not supported for standard servers",
    };
  }

  // WebP magic bytes: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return {
      mime: "image/webp",
      ext: "webp",
      supported: false,
      reason: "WebP stickers must be PNG, APNG, or GIF",
    };
  }

  const normalizedCt = (contentType ?? "").split(";")[0].trim().toLowerCase();
  if (normalizedCt === "image/png" || normalizedCt === "image/apng") {
    return { mime: normalizedCt, ext: "png", supported: true };
  }
  if (normalizedCt === "image/gif") {
    return { mime: "image/gif", ext: "gif", supported: true };
  }

  if (url && /\.gif(\?|$)/i.test(url)) {
    return { mime: "image/gif", ext: "gif", supported: true };
  }

  return { mime: "image/png", ext: "png", supported: true };
}

export type StickerUploadResult =
  | { status: "ok"; data: any }
  | { status: "skipped"; reason: string }
  | { status: "limit_reached" }
  | { status: "rate_limited"; timeoutMs: number; global: boolean; path: string };

/**
 * Uploads a guild sticker directly via native fetch + standard FormData/Blob.
 * Bypasses discord.js-selfbot-v13's APIRequest FormData shim, which breaks on
 * undici v7 (coercing the fake File object into "[object File]").
 */
export async function uploadGuildSticker(
  guild: Guild,
  sticker: {
    name: string;
    tags?: string | string[];
    description?: string | null;
    url: string;
    base64?: string;
  }
): Promise<StickerUploadResult> {
  const token = guild.client.token;
  if (!token) {
    throw new FatalAuthError("AUTH_401", "Missing client token for sticker upload", 401);
  }

  let bytes: Buffer;
  let contentType: string | null = null;

  if (sticker.base64) {
    const rawB64 = sticker.base64.replace(/^data:[^;]+;base64,/, "");
    bytes = Buffer.from(rawB64, "base64");
  } else {
    const candidateUrls = /\.webp(\?|$)/i.test(sticker.url)
      ? [sticker.url.replace(/\.webp(\?|$)/i, ".png$1"), sticker.url]
      : [sticker.url];

    let downloaded: Buffer | null = null;
    let lastStatus = 0;

    for (const candidateUrl of candidateUrls) {
      const res = await fetch(candidateUrl, {
        headers: { "User-Agent": MODERN_CHROME_UA },
      });
      lastStatus = res.status;
      if (res.ok) {
        contentType = res.headers.get("content-type");
        downloaded = Buffer.from(await res.arrayBuffer());
        break;
      }
    }

    if (!downloaded) {
      throw new Error(`Could not download sticker asset (HTTP ${lastStatus || "network error"})`);
    }
    bytes = downloaded;
  }

  if (bytes.length === 0) {
    throw new Error("Sticker asset is empty (0 bytes)");
  }

  const media = detectStickerMediaType(bytes, sticker.url, contentType);
  if (!media.supported) {
    return {
      status: "skipped",
      reason: media.reason ?? `Unsupported sticker media type (${media.mime})`,
    };
  }

  const name = sanitizeStickerName(sticker.name);
  const tags = sanitizeStickerTags(sticker.tags);
  const description = sanitizeStickerDescription(sticker.description);

  const formData = new FormData();
  formData.append("name", name);
  formData.append("description", description);
  formData.append("tags", tags);
  const blob = new Blob([new Uint8Array(bytes)], { type: media.mime });
  formData.append("file", blob, `sticker.${media.ext}`);

  const wsProps = (guild.client.options as any)?.ws?.properties;
  const userAgent =
    (guild.client.options as any)?.http?.headers?.["User-Agent"] ?? MODERN_CHROME_UA;

  const headers: Record<string, string> = {
    Authorization: token,
    "User-Agent": userAgent,
    "X-Discord-Locale": "en-US",
  };
  if (wsProps) {
    headers["X-Super-Properties"] = Buffer.from(JSON.stringify(wsProps), "utf8").toString("base64");
  }

  const apiPath = `/guilds/${guild.id}/stickers`;
  const response = await fetch(`https://discord.com/api/v9${apiPath}`, {
    method: "POST",
    headers,
    body: formData,
  });

  const text = await response.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (response.status === 429) {
    const retryAfterSec = Number(json?.retry_after ?? response.headers.get("retry-after") ?? 5);
    const timeoutMs = Math.max(1000, Math.ceil(retryAfterSec * 1000));
    return {
      status: "rate_limited",
      timeoutMs,
      global: Boolean(json?.global),
      path: apiPath,
    };
  }

  if (response.ok) {
    return { status: "ok", data: json };
  }

  const apiCode = typeof json?.code === "number" ? json.code : undefined;
  const apiMessage =
    typeof json?.message === "string" && json.message.length > 0
      ? json.message
      : `HTTP ${response.status}`;

  // 30039 = Maximum number of stickers reached
  if (apiCode === 30039) {
    return { status: "limit_reached" };
  }

  const errObj: any = new Error(
    apiCode ? `${apiMessage} (code ${apiCode}, HTTP ${response.status})` : `${apiMessage} (HTTP ${response.status})`
  );
  errObj.httpStatus = response.status;
  errObj.code = apiCode;

  if (isFatalAuthError(errObj)) {
    throw toFatalAuthError(errObj);
  }

  if (json?.errors) {
    errObj.message += ` | ${JSON.stringify(json.errors)}`;
  }

  throw errObj;
}
