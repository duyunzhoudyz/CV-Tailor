import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/curves/utils';
import { sha256 } from '@noble/hashes/sha2';
import type { LicensePlanType, LicenseState } from './editionManager';

const DEVICE_ID_STORAGE_KEY = 'jj_device_fingerprint_v1';
const LICENSE_STATE_STORAGE_KEY = 'rmp_license_state_v1';
const DEVICE_PROOF_STORAGE_KEY = 'rmp_license_device_proof_v1';
const SERVER_CLOCK_STORAGE_KEY = 'rmp_license_max_observed_server_sec_v1';
const LAST_TRUSTED_USE_STORAGE_KEY = 'rmp_license_last_trusted_use_sec_v1';
const PENDING_BACKUP_STORAGE_KEY = 'rmp_unacked_recovery_v1';
const PENDING_TRANSFER_KEY_PREFIX = 'rmp_pending_license_transfer_v1:';
export const LICENSE_BACKUP_FORMAT = 'cv-tailor-license-backup-v1';
const DEMO_KEY = 'RMP-PRO-2026-OPEN';
const PRO_KEY_PATTERN = /^(?:CVT-[ML]-[2-9A-HJ-NP-Z]{8}-[0-9A-F]{12}|JJ-PRO-[ML]-(?:[A-Z0-9]{8}-[0-9A-F]{12}|[A-Z0-9]{4}-(?:[A-Z0-9]{4}|[0-9A-F]{12}))|RMP-PRO-[A-Z0-9]{4}-[A-Z0-9]{4})$/i;
const RECOVERY_CODE_PATTERN = /^RCV-(?:[0-9A-F]{6}|[0-9A-F]{32}|DEMO)$/;

function normalizePastedText(raw: string): string {
  return raw.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[\uFF01-\uFF5E]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/[－—–―﹣]/g, '-').replace(/。/g, '.').trim();
}

export function normalizeLicenseOrRecoveryCode(raw: string, kind: 'license' | 'recovery'): string {
  const clean = normalizePastedText(raw).toUpperCase();
  if (kind === 'recovery') {
    const extracted = clean.match(/\bRCV\s*-\s*(?:[A-F0-9OIL]{32}|[A-F0-9OIL]{6}|DEMO)(?![A-Z0-9-])/)?.[0] ?? clean;
    return extracted.replace(/\s/g, '').replace(/^(RCV-)([A-F0-9OIL]+)$/, (_, prefix, tag: string) =>
      prefix + tag.replace(/O/g, '0').replace(/[IL]/g, '1'));
  }
  const extracted = clean.match(/\b(?:CVT-[ML]\s*-\s*[A-Z0-9]{8}\s*-\s*[0-9A-FOIL]{12}|JJ-PRO-[ML]\s*-\s*(?:[A-Z0-9]{8}\s*-\s*[0-9A-F]{12}|[A-Z0-9]{4}\s*-\s*(?:[0-9A-F]{12}|[A-Z0-9]{4}))|RMP-PRO\s*-\s*[A-Z0-9]{4}\s*-\s*[A-Z0-9]{4})(?![A-Z0-9-])/)?.[0] ?? clean;
  return extracted.replace(/\s/g, '').replace(/^(CVT-[ML]-[A-Z0-9]{8}-)([0-9A-FOIL]{12})$/, (_, prefix, tag: string) =>
    prefix + tag.replace(/O/g, '0').replace(/[IL]/g, '1'));
}

export function normalizeOwnerAccount(raw: string): { normalized: string; valid: boolean; errorHint?: string } {
  const text = normalizePastedText(raw).toLowerCase();
  if (text.includes('@')) {
    const normalized = text.replace(/\s/g, '');
    const valid = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(normalized);
    return { normalized, valid, errorHint: valid ? undefined : '邮箱格式有误，请检查邮箱地址。' };
  }
  const digits = text.replace(/[()\s-]/g, '').replace(/^(?:\+?86|0086)(?=1[3-9]\d{8,10}$)/, '');
  if (/^1[3-9](?:\d{8}|\d{10})$/.test(digits)) {
    return { normalized: digits, valid: false, errorHint: '中国大陆手机号应为 11 位，请检查是否少输或多输了一位。' };
  }
  const valid = /^\+?[1-9]\d{7,14}$/.test(digits);
  return {
    normalized: valid ? digits.replace(/^\+/, '') : text,
    valid,
    errorHint: valid ? undefined : '请输入有效的手机号或邮箱。',
  };
}

export function verifyLicenseKey(rawKey: string): boolean {
  return PRO_KEY_PATTERN.test(normalizeLicenseOrRecoveryCode(rawKey, 'license'));
}

export function isLocalDemoAllowed(): boolean {
  return typeof __TAILORCV_ALLOW_LOCAL_DEMO__ !== 'undefined' && __TAILORCV_ALLOW_LOCAL_DEMO__ === true;
}

function secureRandomHex(bytes: number): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

let ephemeralDeviceId: string | undefined;
let inMemoryProof: { deviceId: string; deviceSecret: string; activationNonce: string } | undefined;

export function getOrCreateDeviceId(): string {
  const createId = () => `dev-${crypto.randomUUID?.() ?? secureRandomHex(16)}`;
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 10 && existing !== 'dev-ephemeral') return existing;
    const created = ephemeralDeviceId ?? createId();
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return ephemeralDeviceId ??= createId();
  }
}

function getDeviceProof() {
  const deviceId = getOrCreateDeviceId();
  try {
    const raw = localStorage.getItem(DEVICE_PROOF_STORAGE_KEY);
    const saved = raw ? JSON.parse(raw) as typeof inMemoryProof : undefined;
    if (saved?.deviceId === deviceId && /^[0-9a-f]{64}$/.test(saved.deviceSecret) && /^[0-9a-f]{32}$/.test(saved.activationNonce)) return saved;
  } catch { /* Keep the same proof in memory for this browser session. */ }
  const proof = inMemoryProof?.deviceId === deviceId ? inMemoryProof
    : { deviceId, deviceSecret: secureRandomHex(32), activationNonce: secureRandomHex(16) };
  inMemoryProof = proof;
  try { localStorage.setItem(DEVICE_PROOF_STORAGE_KEY, JSON.stringify(proof)); } catch { /* Temporary browser. */ }
  return proof;
}

export async function detectEphemeralBrowserWarning(): Promise<'embedded' | 'temporary' | 'safari' | null> {
  if (/MicroMessenger|DingTalk|MQQBrowser|xhsdiscover|BiliApp|aweme|Lark|ZhihuHybrid|AlipayClient/i.test(navigator.userAgent)) return 'embedded';
  try {
    const probe = 'cv-tailor-license-storage-probe';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
  } catch { return 'temporary'; }
  try {
    const { quota } = await navigator.storage?.estimate?.() ?? {};
    if (typeof quota === 'number' && quota < 120 * 1024 * 1024) return 'temporary';
  } catch { /* Quota estimates are best effort. */ }
  return /Safari/i.test(navigator.userAgent) && !/Chrom(?:e|ium)|CriOS|Edg|Android/i.test(navigator.userAgent) ? 'safari' : null;
}

export interface LicenseBackup {
  format: typeof LICENSE_BACKUP_FORMAT;
  licenseKey: string;
  ownerAccountHint: string;
  recoveryCode: string;
  plan: LicensePlanType;
  savedAt: string;
}

export function parseLicenseBackup(raw: string): LicenseBackup | null {
  try {
    const value = JSON.parse(raw) as Partial<LicenseBackup>;
    if (value?.format !== LICENSE_BACKUP_FORMAT || typeof value.licenseKey !== 'string' ||
        typeof value.ownerAccountHint !== 'string' || typeof value.recoveryCode !== 'string' ||
        typeof value.savedAt !== 'string' || !Number.isFinite(Date.parse(value.savedAt)) ||
        (value.plan !== 'monthly' && value.plan !== 'lifetime')) return null;
    const licenseKey = normalizeLicenseOrRecoveryCode(value.licenseKey, 'license');
    const recoveryCode = normalizeLicenseOrRecoveryCode(value.recoveryCode, 'recovery');
    if (!verifyLicenseKey(licenseKey) || !RECOVERY_CODE_PATTERN.test(recoveryCode)) return null;
    return { format: LICENSE_BACKUP_FORMAT, licenseKey, recoveryCode, plan: value.plan, savedAt: value.savedAt, ownerAccountHint: value.ownerAccountHint };
  } catch { return null; }
}

export function readPendingLicenseBackup(licenseKey?: string): LicenseBackup | null {
  try {
    const backup = parseLicenseBackup(localStorage.getItem(PENDING_BACKUP_STORAGE_KEY) ?? '');
    return licenseKey === undefined || backup?.licenseKey === licenseKey ? backup : null;
  } catch { return null; }
}

export function savePendingLicenseBackup(backup: LicenseBackup): void {
  try { localStorage.setItem(PENDING_BACKUP_STORAGE_KEY, JSON.stringify(backup)); } catch { /* The modal still displays the backup. */ }
}

export function acknowledgeLicenseBackup(backup: LicenseBackup): void {
  if (readPendingLicenseBackup(backup.licenseKey)?.recoveryCode !== backup.recoveryCode) return;
  try { localStorage.removeItem(PENDING_BACKUP_STORAGE_KEY); } catch { /* Storage may be blocked. */ }
}

function ownerRequestInput(raw: string) {
  const { normalized } = normalizeOwnerAccount(raw);
  const legacy = raw.trim().toLowerCase();
  return { ownerAccount: normalized, ...(legacy === normalized ? {} : { legacyOwnerAccount: legacy }) };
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
  transfersRemaining30d?: number;
  transfersMax30d?: number;
  retryAfterSec?: number;
}

export interface TransferLicenseResponse extends RedeemLicenseResponse {
  remainingTransfersIn30d?: number;
}

function verifyIssuedDeviceToken<T extends RedeemLicenseResponse>(result: T, expectedLicenseKey: string): T {
  if (!result.ok || (typeof result.deviceToken === 'string' &&
      parseTicketPayload(result.deviceToken)?.code === expectedLicenseKey &&
      verifyLocalDeviceToken(result.deviceToken, undefined, 'online').valid)) return result;
  return {
    ...result,
    ok: false,
    code: 'LOCAL_DEVICE_TOKEN_INVALID',
    deviceToken: undefined,
    message: '服务端可能已记录本次操作，但本机未能验证授权凭证。请先妥善保存恢复口令，再刷新页面重试或联系小铺客服。',
  };
}

export async function redeemSingleUseLicense(
  params: {
    licenseKey: string;
    ownerAccount: string;
    deviceToken?: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<RedeemLicenseResponse> {
  const proof = getDeviceProof();
  const normalizedKey = normalizeLicenseOrRecoveryCode(params.licenseKey, 'license');
  if (normalizedKey === DEMO_KEY && !isLocalDemoAllowed()) {
    return { ok: false, code: 'UNISSUED_KEY', message: '此环境不允许使用演示码。' };
  }

  const owner = normalizeOwnerAccount(params.ownerAccount);
  if (!owner.valid && normalizedKey !== DEMO_KEY) return { ok: false, code: 'INVALID_OWNER', message: owner.errorHint ?? '请输入手机号或邮箱。' };

  try {
    const res = await fetchImpl('/api/license', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'redeem',
        licenseKey: normalizedKey,
        ...ownerRequestInput(params.ownerAccount),
        ...proof,
        deviceToken: params.deviceToken,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const result = (await res.json()) as RedeemLicenseResponse;
      if (result.ok && normalizedKey === DEMO_KEY && isLocalDemoAllowed()) {
        return { ...result, deviceToken: `local.${DEMO_KEY}.${proof.deviceId}` };
      }
      return verifyIssuedDeviceToken(result, normalizedKey);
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
      deviceToken: `local.${normalizedKey}.${proof.deviceId}`,
      message: '演示码已在本机解锁 Pro。16688 正式卡密必须联网核销，每张只能用一次。',
    };
  }
  if (!verifyLicenseKey(normalizedKey)) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      message: '请粘贴小铺发出的完整卡密，常见格式为 CVT-M 或 CVT-L 开头。',
    };
  }
  return {
    ok: false,
    code: 'SERVER_UNREACHABLE',
    message: '暂时无法确认核销结果，请用同一浏览器、卡密和绑定账号重试。',
  };
}

interface PendingTransfer {
  binding: string;
  id: string;
}

const pendingTransfers = new Map<string, PendingTransfer>();

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  if (!crypto.subtle?.digest) return bytesToHex(sha256(bytes));
  return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

async function prepareTransferRequest(licenseKey: string, owner: string, recoveryCode: string, deviceSecret: string) {
  const input = JSON.stringify([licenseKey, owner, recoveryCode, deviceSecret]);
  const [licenseDigest, requestDigest] = await Promise.all([sha256Hex(licenseKey), sha256Hex(input)]);
  const storageKey = `${PENDING_TRANSFER_KEY_PREFIX}${licenseDigest}`;
  let previous = pendingTransfers.get(storageKey);
  if (previous?.binding !== requestDigest) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as PendingTransfer | null;
      if (saved?.binding === requestDigest && typeof saved.id === 'string' && /^[0-9a-f]{32}$/.test(saved.id)) previous = saved;
    } catch { /* Keep the request in this tab if storage is unavailable. */ }
  }
  const pending = previous?.binding === requestDigest ? previous : { binding: requestDigest, id: secureRandomHex(16) };
  const serialized = JSON.stringify(pending);
  pendingTransfers.set(storageKey, pending);
  try { localStorage.setItem(storageKey, serialized); } catch { /* In-memory retry still works. */ }
  return {
    id: pending.id,
    confirm() {
      if (pendingTransfers.get(storageKey) === pending) pendingTransfers.delete(storageKey);
      try {
        if (localStorage.getItem(storageKey) === serialized) localStorage.removeItem(storageKey);
      } catch { /* An unremoved request can only replay its own short-lived result. */ }
    },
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
  const { deviceId, deviceSecret } = getDeviceProof();
  const licenseKey = normalizeLicenseOrRecoveryCode(params.licenseKey, 'license');
  const owner = ownerRequestInput(params.ownerAccount);
  const recoveryCode = normalizeLicenseOrRecoveryCode(params.recoveryCode, 'recovery');
  try {
    const pending = await prepareTransferRequest(licenseKey, owner.ownerAccount, recoveryCode, deviceSecret);
    const res = await fetchImpl('/api/license', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'transfer',
        licenseKey,
        ...owner,
        recoveryCode,
        deviceId,
        deviceSecret,
        transferRequestId: pending.id,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const result = verifyIssuedDeviceToken((await res.json()) as TransferLicenseResponse, licenseKey);
      if (!result.ok) return result;
      const recoveryHash = parseTicketPayload(result.deviceToken ?? '')?.recoveryHash;
      if (typeof result.recoveryCode !== 'string' || !RECOVERY_CODE_PATTERN.test(result.recoveryCode) ||
          (recoveryHash === null && result.recoveryCode !== recoveryCode) ||
          (recoveryHash && recoveryHash !== await sha256Hex(result.recoveryCode))) {
        return { ...result, ok: false, code: 'LOCAL_RECOVERY_CODE_INVALID', deviceToken: undefined, message: '换机回执中的恢复口令无效，请使用本浏览器重试。' };
      }
      pending.confirm();
      return result;
    }
  } catch {
    // ignore
  }
  return {
    ok: false,
    message: '暂时无法连接授权服务。请联网后重试，若屏幕提示口令已更新，请使用最新备份或联系小铺客服。',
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
  deviceBound?: true;
  recoveryHash?: string | null;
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
      deviceBound?: unknown;
      recoveryHash?: unknown;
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
      (parsed.recoveryHash !== undefined && parsed.recoveryHash !== null &&
        (typeof parsed.recoveryHash !== 'string' || !/^[0-9a-f]{64}$/.test(parsed.recoveryHash))) ||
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
      ...(parsed.deviceBound === true ? { deviceBound: true } : {}),
      ...(parsed.recoveryHash !== undefined ? { recoveryHash: parsed.recoveryHash } : {}),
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
  transfersRemaining30d?: number;
  transfersMax30d?: number;
}

const unavailableStorageFloors = new Map<string, number>();
let trustedUseResetPending = false;
let trustedTimeAnchor: { floor: number; monotonicMs: number } | undefined;

function parseClockFloor(raw: string | null): number {
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function mergeClockFloor(key: string, candidate = 0): number {
  let floor = Math.max(unavailableStorageFloors.get(key) ?? 0, candidate);
  const replaceStored = key === LAST_TRUSTED_USE_STORAGE_KEY && trustedUseResetPending;
  try {
    const stored = parseClockFloor(localStorage.getItem(key));
    if (!replaceStored) floor = Math.max(stored, floor);
    if (floor !== stored) localStorage.setItem(key, String(floor));
    unavailableStorageFloors.delete(key);
    if (replaceStored) trustedUseResetPending = false;
  } catch {
    unavailableStorageFloors.set(key, floor);
  }
  return floor;
}

function resetTrustedUseFloor(iat: number): void {
  // Keep the correction in memory until the browser allows the write.
  unavailableStorageFloors.set(LAST_TRUSTED_USE_STORAGE_KEY, iat);
  trustedUseResetPending = true;
  mergeClockFloor(LAST_TRUSTED_USE_STORAGE_KEY);
  trustedTimeAnchor = { floor: iat, monotonicMs: performance.now() };
}

function effectiveLicenseNowSec(nowSec?: number, serverClockFloor = mergeClockFloor(SERVER_CLOCK_STORAGE_KEY)): number {
  const floor = Math.max(serverClockFloor, mergeClockFloor(LAST_TRUSTED_USE_STORAGE_KEY));
  if (nowSec !== undefined) return Math.max(nowSec, floor);
  const monotonicMs = performance.now();
  if (trustedTimeAnchor?.floor !== floor) trustedTimeAnchor = { floor, monotonicMs };
  const elapsedSec = floor > 0 ? Math.floor((monotonicMs - trustedTimeAnchor.monotonicMs) / 1000) : 0;
  return Math.max(Math.floor(Date.now() / 1000), floor + elapsedSec);
}

export function shouldSkipRecentLicenseVerify(token: string): boolean {
  const claims = parseTicketPayload(token);
  if (!claims?.deviceBound || !verifyLocalDeviceToken(token).valid) return false;
  const now = effectiveLicenseNowSec();
  const purchase = claims.expiresAt ? Date.parse(claims.expiresAt) / 1000 : Infinity;
  return now - claims.iat < 6 * 3600 && Math.min(purchase, claims.exp) - now > 5 * 60;
}

function verifyLocalDeviceToken(
  deviceToken: string,
  options?: VerifyDeviceTokenOptions,
  source: 'offline' | 'online' = 'offline',
): DeviceVerification {
  if (!deviceToken) return { valid: false, reason: 'MISSING_TOKEN', message: '缺少设备凭证。' };
  if (deviceToken.startsWith('local.')) {
    return isLocalDemoAllowed() && deviceToken === `local.${DEMO_KEY}.${getOrCreateDeviceId()}`
      ? { valid: true }
      : { valid: false, reason: 'LOCAL_TOKEN_REJECTED', message: '本机演示凭证无效。' };
  }

  const payload = parseTicketPayload(deviceToken);
  if (!payload || payload.exp <= payload.iat || payload.exp - payload.iat > OFFLINE_TICKET_MAX_TTL_SEC ||
      (payload.alg !== 'Ed25519' && payload.iat > effectiveLicenseNowSec(options?.nowSec) + 60)) {
    return { valid: false, reason: 'INVALID_OFFLINE_TICKET', message: '离线授权凭证无效，请重新激活。' };
  }
  if (payload.code.toUpperCase() === DEMO_KEY && !isLocalDemoAllowed()) {
    return { valid: false, reason: 'LOCAL_TOKEN_REJECTED', message: '此环境不允许使用演示凭证。' };
  }
  if (payload.deviceId !== getOrCreateDeviceId()) {
    return { valid: false, reason: 'DEVICE_MISMATCH', message: '授权凭证不属于当前设备，请使用换机迁移。' };
  }
  const key = (options?.ed25519PublicKeyPem ?? import.meta.env.VITE_LICENSE_ED25519_PUBLIC_KEY ?? '').trim();
  if (!key || payload.alg !== 'Ed25519' || !verifyEd25519Ticket(deviceToken, key)) {
    return { valid: false, reason: 'INVALID_OFFLINE_SIGNATURE', message: '授权票据未通过 Ed25519 验签，请联网重新激活。' };
  }
  const serverClockFloor = mergeClockFloor(SERVER_CLOCK_STORAGE_KEY, payload.iat);
  if (source === 'online' && payload.iat < serverClockFloor) {
    return { valid: false, reason: 'STALE_SERVER_TICKET' };
  }
  const nowSec = source === 'online' ? payload.iat : effectiveLicenseNowSec(options?.nowSec, serverClockFloor);
  if (!isUnexpired(payload.expiresAt, nowSec * 1000)) {
    return expiredPurchase(payload.expiresAt, options?.nowSec, serverClockFloor);
  }
  if (nowSec >= payload.exp) {
    return { valid: false, reason: 'TICKET_EXPIRED', message: '设备授权票据已过期，请联网续签。', preserveTokenForOnlineRecovery: true };
  }
  if (source === 'online') {
    resetTrustedUseFloor(payload.iat);
  } else if (options?.nowSec === undefined) {
    const purchaseExpSec = payload.expiresAt == null ? Infinity : Math.ceil(Date.parse(payload.expiresAt) / 1000);
    mergeClockFloor(LAST_TRUSTED_USE_STORAGE_KEY, Math.min(nowSec, payload.exp - 1, purchaseExpSec - 1));
  }
  return { valid: true };
}

function isUnexpired(expiresAt: string | null | undefined, nowMs: number): boolean {
  return expiresAt == null || Date.parse(expiresAt) > nowMs;
}

function expiredPurchase(expiresAt: string | null | undefined, nowSec?: number, serverClockFloor = mergeClockFloor(SERVER_CLOCK_STORAGE_KEY)): DeviceVerification {
  const nowWithoutLastUse = Math.max(serverClockFloor, nowSec ?? Math.floor(Date.now() / 1000));
  const lastUse = mergeClockFloor(LAST_TRUSTED_USE_STORAGE_KEY);
  return {
    valid: false,
    reason: 'EXPIRED',
    message: '该授权已到期，请续费后重新激活。',
    preserveTokenForOnlineRecovery: isUnexpired(expiresAt, nowWithoutLastUse * 1000) && !isUnexpired(expiresAt, lastUse * 1000),
  };
}

/** A paid state is usable only with a verified, current ticket for this license and browser. */
function verifyStoredLicense(state: LicenseState, options?: VerifyDeviceTokenOptions): DeviceVerification {
  const { deviceToken, licenseKey } = state;
  if (state.tier !== 'pro' || typeof deviceToken !== 'string' || typeof licenseKey !== 'string') return { valid: false };
  const code = deviceToken.startsWith('local.') ? DEMO_KEY : parseTicketPayload(deviceToken)?.code;
  if (code !== normalizeLicenseOrRecoveryCode(licenseKey, 'license')) return { valid: false };
  const verified = verifyLocalDeviceToken(deviceToken, options);
  if (!verified.valid && !verified.preserveTokenForOnlineRecovery) return verified;
  return isUnexpired(state.expiresAt, effectiveLicenseNowSec(options?.nowSec) * 1000)
    ? verified : expiredPurchase(state.expiresAt, options?.nowSec);
}

export function isProStateStructurallyValid(state: LicenseState, options?: VerifyDeviceTokenOptions): boolean {
  return verifyStoredLicense(state, options).valid;
}

export function verifyBootLicenseState(state: LicenseState, options?: VerifyDeviceTokenOptions): LicenseState {
  if (state.tier !== 'pro') return state;
  const ticket = verifyStoredLicense(state, options);
  if (ticket.valid || ticket.preserveTokenForOnlineRecovery) return state;
  return { ...state, tier: 'community', deviceToken: undefined };
}

export async function verifyCurrentDeviceToken(
  deviceToken: string,
  fetchImpl: typeof fetch = fetch,
  nowSecOrOptions?: number | VerifyDeviceTokenOptions
): Promise<DeviceVerification> {
  const opts = typeof nowSecOrOptions === 'number' ? { nowSec: nowSecOrOptions } : nowSecOrOptions;
  const canRecoverFromWallClockExpiry = (result: DeviceVerification) => {
    // An explicit verification time still applies. Only the browser wall clock can be ignored for recovery.
    if (result.reason !== 'EXPIRED' || opts?.nowSec !== undefined) return false;
    const checked = verifyLocalDeviceToken(deviceToken, { ...opts, nowSec: 0 });
    return checked.valid || checked.preserveTokenForOnlineRecovery === true;
  };
  const local = verifyLocalDeviceToken(deviceToken, opts);
  if (deviceToken.startsWith('local.') ||
      (!local.valid && !local.preserveTokenForOnlineRecovery && !canRecoverFromWallClockExpiry(local))) {
    return local.valid ? local : { ...local, preserveTokenForOnlineRecovery: false };
  }

  try {
    const { deviceId, deviceSecret } = getDeviceProof();
    const res = await fetchImpl('/api/license', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'verify', deviceToken, deviceId, deviceSecret }),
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
          verifyLocalDeviceToken(replacement, opts, 'online').valid) {
        return {
          valid: true, renewedDeviceToken: replacement,
          transfersRemaining30d: json?.transfersRemaining30d, transfersMax30d: json?.transfersMax30d,
        };
      }
    }
  } catch {
    // Network failure cannot grant privileges that the local Ed25519 verification did not prove.
  }
  // Recheck after the request: an outage or old server cannot extend the offline ticket.
  const current = verifyLocalDeviceToken(deviceToken, opts);
  return canRecoverFromWallClockExpiry(current) ? { ...current, preserveTokenForOnlineRecovery: true } : current;
}

export function readCrossTabLicenseState(previous?: Pick<LicenseState, 'tier' | 'deviceToken'>): LicenseState | null {
  try {
    const raw = localStorage.getItem(LICENSE_STATE_STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as LicenseState;
    if ((value?.tier !== 'pro' && value?.tier !== 'community') || typeof value.licenseKey !== 'string' ||
        (value.deviceToken !== undefined && typeof value.deviceToken !== 'string')) return null;
    if (previous && value.tier === previous.tier && value.deviceToken === previous.deviceToken) return null;
    return verifyBootLicenseState({ ...value, sandboxPreviewEnabled: isLocalDemoAllowed() && value.sandboxPreviewEnabled === true });
  } catch { return null; }
}

export function subscribeCrossTabLicenseSync(apply: (state: LicenseState) => void): () => void {
  const listener = (event: StorageEvent) => {
    if (event.key !== null && event.key !== LICENSE_STATE_STORAGE_KEY) return;
    if (event.storageArea && event.storageArea !== localStorage) return;
    const state = readCrossTabLicenseState();
    if (state) apply(state);
    else if (event.newValue === null) apply({ tier: 'community', licenseKey: '', sandboxPreviewEnabled: false });
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

// The SPA reads this key during its first render. Repair it before the UI mounts without changing the storage key.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    const { key } = event;
    if (key !== SERVER_CLOCK_STORAGE_KEY && key !== LAST_TRUSTED_USE_STORAGE_KEY) return;
    if (event.storageArea && event.storageArea !== localStorage) return;
    const previous = parseClockFloor(event.oldValue);
    const written = parseClockFloor(event.newValue);
    if (key === LAST_TRUSTED_USE_STORAGE_KEY) {
      // Only reconcile a live rollback. Queued events must not restore values removed by online renewal.
      if (trustedUseResetPending || written >= previous || written === 0) return;
      try { if (localStorage.getItem(key) !== event.newValue) return; } catch { return; }
      const serverClockFloor = mergeClockFloor(SERVER_CLOCK_STORAGE_KEY);
      if (written <= serverClockFloor) {
        unavailableStorageFloors.delete(key);
        trustedTimeAnchor = { floor: serverClockFloor, monotonicMs: performance.now() };
        return;
      }
    }
    mergeClockFloor(key, Math.max(previous, written));
  });
  try {
    const raw = localStorage.getItem(LICENSE_STATE_STORAGE_KEY);
    if (raw) {
      const state = JSON.parse(raw) as LicenseState;
      if (state?.tier === 'pro') {
        const verified = verifyBootLicenseState(state);
        if (verified !== state) {
          const { deviceToken } = state;
          const deadline = getPurchaseExpiryMs(state);
          // Keep a wall-clock-expired ticket in Community so boot can ask the server to confirm the deadline.
          const retainForRecovery = typeof deviceToken === 'string' && !deviceToken.startsWith('local.') &&
            deadline !== null && Number.isFinite(deadline) && Date.now() >= deadline &&
            verifyBootLicenseState(state, { nowSec: 0 }).deviceToken === deviceToken;
          const repaired = retainForRecovery ? { ...verified, deviceToken } : verified;
          localStorage.setItem(LICENSE_STATE_STORAGE_KEY, JSON.stringify(repaired));
        }
      }
    }
  } catch {
    // Storage may be unavailable; the edition gate still defaults to community.
  }
}
