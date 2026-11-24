import { LicensePlanType, verifyLicenseKey } from './editionManager';

const DEVICE_ID_STORAGE_KEY = 'jj_device_fingerprint_v1';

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
      return (await res.json()) as RedeemLicenseResponse;
    }
  } catch {
    // Network failure falls through. A real 16688 key must still be redeemed server-side.
  }

  // Only allow offline demo key in local dev/test; production builds always require server-side redemption.
  const allowLocalDemo = import.meta.env.DEV || import.meta.env.MODE === 'test';
  if (allowLocalDemo && normalizedKey === 'RMP-PRO-2026-OPEN' && verifyLicenseKey(normalizedKey)) {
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

async function verifyEd25519TicketWebCrypto(
  deviceToken: string,
  publicKeyPem: string
): Promise<boolean> {
  const parts = deviceToken.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return false;
  const spkiBytes = decodeSpkiPem(publicKeyPem);
  if (!spkiBytes) return false;

  try {
    const spkiBuf = new Uint8Array(spkiBytes);
    const sigBuf = new Uint8Array(decodeBase64ToBytes(parts[1]));
    const dataBuf = new Uint8Array(new TextEncoder().encode(parts[0]));
    const key = await subtle.importKey('spki', spkiBuf, { name: 'Ed25519' }, false, ['verify']);
    return await subtle.verify('Ed25519', key, sigBuf, dataBuf);
  } catch {
    return false;
  }
}

/**
 * Parses and validates the structural claims of a signed base64url device ticket payload.
 */
export function parseTicketPayload(deviceToken: string): ParsedTicketPayload | null {
  if (!deviceToken || typeof deviceToken !== 'string') return null;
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
      !Number.isFinite(parsed.iat) ||
      parsed.iat <= 0 ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp) ||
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
      iat: Math.floor(parsed.iat),
      exp: Math.floor(parsed.exp),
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

export async function verifyCurrentDeviceToken(
  deviceToken: string,
  fetchImpl: typeof fetch = fetch,
  nowSecOrOptions?: number | VerifyDeviceTokenOptions
): Promise<{ valid: boolean; reason?: string; message?: string }> {
  const opts: VerifyDeviceTokenOptions =
    typeof nowSecOrOptions === 'number'
      ? { nowSec: nowSecOrOptions }
      : nowSecOrOptions || {};

  // A local token only proves the public demo was unlocked on THIS browser in dev/test builds.
  if (deviceToken.startsWith('local.')) {
    const allowLocalDemo = import.meta.env.DEV || import.meta.env.MODE === 'test';
    const [, code, boundDevice] = deviceToken.split('.');
    const mine = getOrCreateDeviceId();
    if (allowLocalDemo && code === 'RMP-PRO-2026-OPEN' && boundDevice === mine) {
      return { valid: true };
    }
    return {
      valid: false,
      reason: 'LOCAL_TOKEN_REJECTED',
      message: '本机演示凭证无效。正式卡密请联网后重新激活。',
    };
  }
  if (!deviceToken) {
    return { valid: false, reason: 'MISSING_TOKEN', message: '缺少设备凭证。' };
  }
  try {
    const res = await fetchImpl('/api/license', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'verify', deviceToken }),
    });
    const contentType = res.headers?.get?.('content-type') || '';
    const isJson = !contentType || contentType.includes('application/json');

    // Explicit server rejections (400/401/403 or 200 JSON valid:false) must NEVER fall back to offline mode.
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      let json: { reason?: string; message?: string } = {};
      if (isJson && typeof res.json === 'function') {
        try {
          json = (await res.json()) as { reason?: string; message?: string };
        } catch {
          // ignore non-JSON body on explicit 4xx rejection
        }
      }
      return {
        valid: false,
        reason: json.reason || `SERVER_REJECTED_${res.status}`,
        message: json.message || '授权校验被服务端拒绝，请重新激活。',
      };
    }

    if (res.ok && isJson) {
      const json = (await res.json()) as { valid?: boolean; reason?: string; message?: string };
      return { valid: Boolean(json.valid), reason: json.reason, message: json.message };
    }
  } catch {
    // Network unreachable: fall through to strictly bounded offline ticket verification.
  }

  const payload = parseTicketPayload(deviceToken);
  if (!payload) {
    return {
      valid: false,
      reason: 'INVALID_OFFLINE_TICKET',
      message: '离线授权凭证无效，请联网重新校验。',
    };
  }

  const configuredPubKey = (
    opts.ed25519PublicKeyPem ??
    import.meta.env.VITE_LICENSE_ED25519_PUBLIC_KEY ??
    ''
  ).trim();
  if (configuredPubKey) {
    if (payload.alg !== 'Ed25519') {
      return {
        valid: false,
        reason: 'INVALID_OFFLINE_SIGNATURE',
        message: '离线授权票据签名算法不受信任，请联网重新校验。',
      };
    }
    const sigOk = await verifyEd25519TicketWebCrypto(deviceToken, configuredPubKey);
    if (!sigOk) {
      return {
        valid: false,
        reason: 'INVALID_OFFLINE_SIGNATURE',
        message: '离线授权票据数字签名校验失败，请联网重新激活。',
      };
    }
  }

  if (payload.deviceId !== getOrCreateDeviceId()) {
    return {
      valid: false,
      reason: 'DEVICE_MISMATCH',
      message: '离线授权凭证与当前设备指纹不匹配，禁止跨设备复制。',
    };
  }

  if (
    !Number.isFinite(payload.iat) ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= payload.iat ||
    payload.exp - payload.iat > OFFLINE_TICKET_MAX_TTL_SEC
  ) {
    return {
      valid: false,
      reason: 'INVALID_OFFLINE_TICKET',
      message: '离线授权票据有效期范围异常，请联网重新校验。',
    };
  }

  const currentSec =
    typeof opts.nowSec === 'number' && Number.isFinite(opts.nowSec)
      ? Math.floor(opts.nowSec)
      : Math.floor(Date.now() / 1000);

  if (currentSec >= payload.exp) {
    return {
      valid: false,
      reason: 'TICKET_EXPIRED',
      message: '离线授权票据已超过 7 天有效期，请联网续签以继续使用 Pro 功能。',
    };
  }

  if (payload.exp - currentSec > OFFLINE_TICKET_MAX_TTL_SEC) {
    return {
      valid: false,
      reason: 'INVALID_OFFLINE_TICKET',
      message: '离线授权票据到期时间超出允许上限，请联网重新校验。',
    };
  }

  if (payload.expiresAt) {
    const licenseExpiryMs = new Date(payload.expiresAt).getTime();
    if (!Number.isFinite(licenseExpiryMs) || licenseExpiryMs <= currentSec * 1000) {
      return {
        valid: false,
        reason: 'EXPIRED',
        message: '该授权已到期，请续费后重新激活。',
      };
    }
  }

  return { valid: true };
}
