import { ed25519 } from '@noble/curves/ed25519';
import type { LicensePlanType, LicenseState } from './editionManager';

const DEVICE_ID_STORAGE_KEY = 'jj_device_fingerprint_v1';
const LICENSE_STATE_STORAGE_KEY = 'rmp_license_state_v1';
const DEMO_KEY = 'RMP-PRO-2026-OPEN';
const PRO_KEY_PATTERN = /^(?:JJ-PRO-[ML]-(?:[A-Z0-9]{8}-[0-9A-F]{12}|[A-Z0-9]{4}-(?:[A-Z0-9]{4}|[0-9A-F]{12}))|RMP-PRO-[A-Z0-9]{4}-[A-Z0-9]{4})$/i;

export function verifyLicenseKey(rawKey: string): boolean {
  return PRO_KEY_PATTERN.test(rawKey.trim());
}

export function isLocalDemoAllowed(): boolean {
  return typeof __TAILORCV_ALLOW_LOCAL_DEMO__ !== 'undefined' && __TAILORCV_ALLOW_LOCAL_DEMO__ === true;
}

/**
 * Generates or loads a stable browser device identifier for single-device license binding.
 */
export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 10) return existing;
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `dev-${crypto.randomUUID().slice(0, 12)}`
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return 'dev-ephemeral';
  }
}

export interface RedeemLicenseResponse {
  ok: boolean;
  plan?: LicensePlanType;
  expiresAt?: string | null;
  ownerMasked?: string;
  recoveryCode?: string;
  deviceToken?: string;
  message: string;
  code?: string;
}

export interface TransferLicenseResponse {
  ok: boolean;
  plan?: LicensePlanType;
  expiresAt?: string | null;
  ownerMasked?: string;
  deviceToken?: string;
  remainingTransfersIn30d?: number;
  message: string;
}

export async function redeemSingleUseLicense(
  params: {
    licenseKey: string;
    ownerAccount: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<RedeemLicenseResponse> {
  const deviceId = getOrCreateDeviceId();
  const normalizedKey = params.licenseKey.trim().toUpperCase();
  if (normalizedKey === DEMO_KEY && !isLocalDemoAllowed()) {
    return { ok: false, code: 'UNISSUED_KEY', message: '此环境不允许使用演示码。' };
  }

  try {
    const res = await fetchImpl('/api/license', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'redeem',
        licenseKey: normalizedKey,
        ownerAccount: params.ownerAccount.trim(),
        deviceId,
      }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const result = (await res.json()) as RedeemLicenseResponse;
      if (result.ok && normalizedKey === DEMO_KEY && isLocalDemoAllowed()) {
        return { ...result, deviceToken: `local.${DEMO_KEY}.${deviceId}` };
      }
      return result;
    }
  } catch {
    // Network failure falls through. A real 16688 key must still be redeemed server-side.
  }

  // Only allow offline demo key in local dev/test; production builds always require server-side redemption.
  if (isLocalDemoAllowed() && normalizedKey === DEMO_KEY) {
    return {
      ok: true,
      plan: 'lifetime',
      expiresAt: null,
      ownerMasked: params.ownerAccount.trim() || '评审演示',
      recoveryCode: 'RCV-DEMO',
      deviceToken: `local.${normalizedKey}.${deviceId}`,
      message: '演示码已在本机解锁 Pro。16688 正式卡密必须联网核销，每张只能用一次。',
    };
  }
  if (!verifyLicenseKey(normalizedKey)) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      message: '授权码格式或校验位无效。请核对 16688 小铺卡密。',
    };
  }
  return {
    ok: false,
    code: 'SERVER_UNREACHABLE',
    message: '授权服务暂时连不上。正式卡密不会在本机离线解锁，请稍后重试。',
  };
}

export async function transferLicenseToCurrentDevice(
  params: {
    licenseKey: string;
    ownerAccount: string;
    recoveryCode: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<TransferLicenseResponse> {
  const deviceId = getOrCreateDeviceId();
  try {
    const res = await fetchImpl('/api/license', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'transfer',
        licenseKey: params.licenseKey.trim().toUpperCase(),
        ownerAccount: params.ownerAccount.trim(),
        recoveryCode: params.recoveryCode.trim().toUpperCase(),
        deviceId,
      }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      return (await res.json()) as TransferLicenseResponse;
    }
  } catch {
    // ignore
  }
  return {
    ok: false,
    message: '当前为纯静态离线环境，换设备迁移需要连接线上授权核销服务（Vercel /api/license）。',
  };
}

const OFFLINE_TICKET_MAX_TTL_SEC = 7 * 86400 + 60;

export interface ParsedTicketPayload {
  code: string;
  deviceId: string;
  exp: number;
  iat: number;
  alg: 'Ed25519' | 'HS256';
  expiresAt: string | null;
}

export interface VerifyDeviceTokenOptions {
  nowSec?: number;
  ed25519PublicKeyPem?: string;
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const normalized = base64.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

function decodeBase64UrlUtf8(segment: string): string {
  return new TextDecoder().decode(decodeBase64ToBytes(segment));
}

function decodeSpkiPem(pem: string): Uint8Array | null {
  const normalized = pem.trim().replace(/\\n/g, '\n');
  const body = normalized
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  if (!body) return null;
  try {
    return decodeBase64ToBytes(body);
  } catch {
    return null;
  }
}

const ED25519_SPKI_PREFIX = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00];
let lastSignature: { token: string; key: string; valid: boolean } | undefined;

function verifyEd25519Ticket(token: string, key: string): boolean {
  // Capabilities and the initial storage read are synchronous; cache only the signature, never the expiry.
  if (lastSignature?.token === token && lastSignature.key === key) return lastSignature.valid;
  const [body, sig] = token.split('.');
  const spki = decodeSpkiPem(key);
  let valid = false;
  if (spki?.length === 44 && ED25519_SPKI_PREFIX.every((byte, i) => spki[i] === byte)) {
    try {
      valid = ed25519.verify(decodeBase64ToBytes(sig), new TextEncoder().encode(body), spki.subarray(12), {
        zip215: false,
      });
    } catch {
      // Malformed key or signature is not a verified ticket.
    }
  }
  lastSignature = { token, key, valid };
  return valid;
}

/**
 * Parses and validates the structural claims of a signed base64url device ticket payload.
 */
export function parseTicketPayload(deviceToken: string): ParsedTicketPayload | null {
  if (typeof deviceToken !== 'string' || deviceToken.length > 4096 || !/^[\w-]+\.[\w-]+$/.test(deviceToken)) return null;
  const parts = deviceToken.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  try {
    const parsed = JSON.parse(decodeBase64UrlUtf8(parts[0])) as {
      code?: unknown;
      deviceId?: unknown;
      exp?: unknown;
      iat?: unknown;
      alg?: unknown;
      expiresAt?: unknown;
    };
    if (
      typeof parsed.code !== 'string' ||
      !parsed.code.trim() ||
      typeof parsed.deviceId !== 'string' ||
      !parsed.deviceId.trim() ||
      typeof parsed.iat !== 'number' ||
      !Number.isSafeInteger(parsed.iat) ||
      parsed.iat <= 0 ||
      typeof parsed.exp !== 'number' ||
      !Number.isSafeInteger(parsed.exp) ||
      parsed.exp <= 0 ||
      (parsed.alg !== 'Ed25519' && parsed.alg !== 'HS256') ||
      (parsed.expiresAt !== undefined &&
        parsed.expiresAt !== null &&
        typeof parsed.expiresAt !== 'string')
    ) {
      return null;
    }
    return {
      code: parsed.code,
      deviceId: parsed.deviceId,
      iat: parsed.iat,
      exp: parsed.exp,
      alg: parsed.alg,
      expiresAt: parsed.expiresAt ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Parses the Unix timestamp `exp` claim from a signed base64url device ticket payload.
 * Returns null if the ticket structure is malformed or missing a valid expiry.
 */
export function parseTicketExpiry(deviceToken: string): number | null {
  return parseTicketPayload(deviceToken)?.exp ?? null;
}

/** A scheduling hint from the ticket claims, not proof of authorization. */
export function getDeviceTokenExpiryMs(deviceToken: string): number | null {
  const exp = parseTicketExpiry(deviceToken);
  return exp !== null && Number.isSafeInteger(exp * 1000) ? exp * 1000 : null;
}

/** The earlier purchase deadline wins; claims here are only used to stop privileges, not grant them. */
export function getPurchaseExpiryMs({ deviceToken, expiresAt }: Pick<LicenseState, 'deviceToken' | 'expiresAt'>): number | null {
  const deadline = (date: string | null | undefined) => {
    if (date == null) return Infinity;
    const ms = Date.parse(date);
    return Number.isFinite(ms) ? ms : -Infinity;
  };
  const ticketExpiresAt = deviceToken ? parseTicketPayload(deviceToken)?.expiresAt : null;
  const earliest = Math.min(deadline(ticketExpiresAt), deadline(expiresAt));
  return earliest === Infinity ? null : earliest;
}

export interface DeviceVerification {
  valid: boolean;
  reason?: string;
  message?: string;
  renewedDeviceToken?: string;
  preserveTokenForOnlineRecovery?: boolean;
}

function verifyLocalDeviceToken(deviceToken: string, options?: VerifyDeviceTokenOptions): DeviceVerification {
  if (!deviceToken) return { valid: false, reason: 'MISSING_TOKEN', message: '缺少设备凭证。' };
  if (deviceToken.startsWith('local.')) {
    return isLocalDemoAllowed() && deviceToken === `local.${DEMO_KEY}.${getOrCreateDeviceId()}`
      ? { valid: true }
      : { valid: false, reason: 'LOCAL_TOKEN_REJECTED', message: '本机演示凭证无效。' };
  }

  const payload = parseTicketPayload(deviceToken);
  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  if (!payload || payload.exp <= payload.iat || payload.iat > nowSec + 60 ||
      payload.exp - payload.iat > OFFLINE_TICKET_MAX_TTL_SEC) {
    return { valid: false, reason: 'INVALID_OFFLINE_TICKET', message: '离线授权凭证无效，请重新激活。' };
  }
  if (payload.code.toUpperCase() === DEMO_KEY && !isLocalDemoAllowed()) {
    return { valid: false, reason: 'LOCAL_TOKEN_REJECTED', message: '此环境不允许使用演示凭证。' };
  }
  if (payload.deviceId !== getOrCreateDeviceId()) {
    return { valid: false, reason: 'DEVICE_MISMATCH', message: '授权凭证不属于当前设备，请使用换机迁移。' };
  }
  if (!isUnexpired(payload.expiresAt, nowSec * 1000)) {
    return { valid: false, reason: 'EXPIRED', message: '该授权已到期，请续费后重新激活。' };
  }
  const key = (options?.ed25519PublicKeyPem ?? import.meta.env.VITE_LICENSE_ED25519_PUBLIC_KEY ?? '').trim();
  if (!key || payload.alg !== 'Ed25519' || !verifyEd25519Ticket(deviceToken, key)) {
    return { valid: false, reason: 'INVALID_OFFLINE_SIGNATURE', message: '授权票据未通过 Ed25519 验签，请联网重新激活。' };
  }
  if (nowSec >= payload.exp) {
    return { valid: false, reason: 'TICKET_EXPIRED', message: '设备授权票据已过期，请联网续签。' };
  }
  return { valid: true };
}

function isUnexpired(expiresAt: string | null | undefined, nowMs: number): boolean {
  return expiresAt == null || Date.parse(expiresAt) > nowMs;
}

/** A paid state is usable only with a verified, current ticket for this license and browser. */
function verifyStoredLicense(state: LicenseState, options?: VerifyDeviceTokenOptions): DeviceVerification {
  const { deviceToken, licenseKey } = state;
  if (state.tier !== 'pro' || typeof deviceToken !== 'string' || typeof licenseKey !== 'string' ||
      !isUnexpired(state.expiresAt, options?.nowSec === undefined ? Date.now() : options.nowSec * 1000)) return { valid: false };
  const code = deviceToken.startsWith('local.') ? DEMO_KEY : parseTicketPayload(deviceToken)?.code;
  return code === licenseKey.trim().toUpperCase() ? verifyLocalDeviceToken(deviceToken, options) : { valid: false };
}

export function isProStateStructurallyValid(state: LicenseState, options?: VerifyDeviceTokenOptions): boolean {
  return verifyStoredLicense(state, options).valid;
}

export function verifyBootLicenseState(state: LicenseState, options?: VerifyDeviceTokenOptions): LicenseState {
  if (state.tier !== 'pro') return state;
  const ticket = verifyStoredLicense(state, options);
  // Keep a signed expired ticket for online renewal; it grants no offline capabilities.
  if (ticket.valid || ticket.reason === 'TICKET_EXPIRED') return state;
  return { ...state, tier: 'community', deviceToken: undefined };
}

export async function verifyCurrentDeviceToken(
  deviceToken: string,
  fetchImpl: typeof fetch = fetch,
  nowSecOrOptions?: number | VerifyDeviceTokenOptions
): Promise<DeviceVerification> {
  const opts = typeof nowSecOrOptions === 'number' ? { nowSec: nowSecOrOptions } : nowSecOrOptions;
  const local = verifyLocalDeviceToken(deviceToken, opts);
  if ((!local.valid && local.reason !== 'TICKET_EXPIRED') || deviceToken.startsWith('local.')) {
    return local.valid ? local : { ...local, preserveTokenForOnlineRecovery: false };
  }

  try {
    const res = await fetchImpl('/api/license', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'verify', deviceToken }),
      signal: AbortSignal.timeout(8_000),
    });
    const contentType = res.headers?.get?.('content-type') || '';
    const isJson = !contentType || contentType.includes('application/json');
    if ([400, 401, 403].includes(res.status)) {
      let json: DeviceVerification | undefined;
      if (isJson) {
        try { json = await res.json() as DeviceVerification; } catch { /* This status is authoritative even without a body. */ }
      }
      return { valid: false, reason: json?.reason || `SERVER_REJECTED_${res.status}`, message: json?.message, preserveTokenForOnlineRecovery: false };
    }
    if (res.ok && isJson) {
      const json = (await res.json()) as DeviceVerification | null;
      if (json?.valid === false) return { valid: false, reason: json.reason, message: json.message, preserveTokenForOnlineRecovery: false };
      const replacement = json?.valid === true ? json.renewedDeviceToken : undefined;
      if (typeof replacement === 'string' && !replacement.startsWith('local.') &&
          parseTicketPayload(replacement)?.code === parseTicketPayload(deviceToken)?.code &&
          verifyLocalDeviceToken(replacement, opts).valid) {
        return { valid: true, renewedDeviceToken: replacement };
      }
    }
  } catch {
    // Network failure cannot grant privileges that the local Ed25519 verification did not prove.
  }
  // Recheck after the request: an outage or old server cannot extend the offline ticket.
  const current = verifyLocalDeviceToken(deviceToken, opts);
  return current.valid ? current : { ...current, preserveTokenForOnlineRecovery: current.reason === 'TICKET_EXPIRED' };
}

// The SPA reads this key during its first render. Repair it before the UI mounts without changing the storage key.
if (typeof window !== 'undefined') {
  try {
    const raw = localStorage.getItem(LICENSE_STATE_STORAGE_KEY);
    if (raw) {
      const state = JSON.parse(raw) as LicenseState;
      if (state?.tier === 'pro') {
        const verified = verifyBootLicenseState(state);
        if (verified !== state) localStorage.setItem(LICENSE_STATE_STORAGE_KEY, JSON.stringify(verified));
      }
    }
  } catch {
    // Storage may be unavailable; the edition gate still defaults to community.
  }
}
