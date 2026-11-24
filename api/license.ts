import crypto from 'node:crypto';
import { clientIp, createRateLimiter, getUpstashConfig, readApiJson, sendJson, type ApiRequest } from './_http';

/**
 * Vercel Serverless Function: /api/license
 * Unified single-use redemption & anti-sharing device-binding authority shared between
 * this web app and external storefront (16688 shop).
 *
 * Security & Commercial Rules:
 * 1. One-time redemption (UNUSED -> REDEEMED): each key issued to 16688 shop can be redeemed ONCE globally.
 * 2. Anti-sharing: binds `ownerAccount` (phone/email) + `deviceId`; rejects activation by any other device.
 * 3. Device transfer: holder provides `licenseKey + ownerAccount + recoveryCode` (max 2 transfers / 30 days),
 *    which revokes old deviceToken and issues a fresh signed token for the new device.
 * 4. Fail-Closed Storage & Keys: requires LICENSE_SIGNING_SECRET (and optional Ed25519 keypair) plus
 *    Upstash Redis (UPSTASH_REDIS_REST_URL / TOKEN) unless an explicit customStore/options is injected.
 */

export type LicensePlan = 'monthly' | 'lifetime';

export interface LicenseRecord {
  code: string;
  plan: LicensePlan;
  channel: '16688' | 'direct';
  status: 'UNUSED' | 'REDEEMED' | 'REVOKED';
  redeemedAt?: string;
  expiresAt?: string | null;
  ownerHash?: string;
  ownerMasked?: string;
  recoveryHash?: string;
  activeDeviceId?: string;
  tokenVersion: number;
  transferTimestamps: number[];
}

export interface LicenseStore {
  read: (code: string) => Promise<LicenseRecord | null>;
  write: (rec: LicenseRecord) => Promise<void>;
}

export interface LicenseActionOptions {
  secret?: string;
  ed25519PrivateKey?: string;
  ed25519PublicKey?: string;
  allowHs256?: boolean;
  nowSec?: number;
  localDevelopment?: boolean;
  requireEd25519?: boolean;
}

export interface DeviceTokenPayload {
  code: string;
  deviceId: string;
  tokenVersion: number;
  plan: LicensePlan;
  expiresAt: string | null;
  alg: 'Ed25519' | 'HS256';
  iat: number;
  exp: number;
}

export const DEVICE_TOKEN_TTL_SEC = 7 * 86400;

export class LicenseConfigError extends Error {
  public readonly status = 500;
  public readonly code = 'SERVER_MISCONFIGURED' as const;

  constructor(message = '服务端未配置 LICENSE_SIGNING_SECRET，授权服务拒绝启动。') {
    super(message);
    this.name = 'LicenseConfigError';
  }
}

export class LicenseStoreUnavailableError extends Error {
  public readonly status = 503;
  public readonly code = 'KV_NOT_CONFIGURED' as const;

  constructor(
    message = '服务端未配置持久化授权存储（UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN），已拒绝降级至内存模式。'
  ) {
    super(message);
    this.name = 'LicenseStoreUnavailableError';
  }
}

const KEY_PATTERN = /^(?:JJ-PRO-[ML]-[A-Z0-9]{4}-(?:[A-Z0-9]{4}|[0-9A-F]{12})|RMP-PRO-[A-Z0-9]{4}-[A-Z0-9]{4})$/i;
const checkLicenseRate = createRateLimiter('license', { maxRequests: 12, windowMs: 60_000 });

export function getSigningSecret(override?: string): string {
  const secret = (override ?? process.env.LICENSE_SIGNING_SECRET ?? '').trim();
  if (!secret) {
    throw new LicenseConfigError();
  }
  return secret;
}

function normalizePem(raw?: string): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  return trimmed.replace(/\\n/g, '\n');
}

function resolveEd25519PrivateKey(override?: string): crypto.KeyObject | null {
  const pem = normalizePem(override ?? process.env.LICENSE_ED25519_PRIVATE_KEY);
  if (!pem) return null;
  try {
    const key = crypto.createPrivateKey(pem);
    if (key.asymmetricKeyType === 'ed25519') return key;
  } catch { /* Invalid PEM. */ }
  throw new LicenseConfigError('LICENSE_ED25519_PRIVATE_KEY 格式无效，无法加载 Ed25519 私钥。');
}

function resolveEd25519PublicKey(options?: {
  ed25519PublicKey?: string;
  ed25519PrivateKey?: string;
}): crypto.KeyObject | null {
  const pubPem = normalizePem(options?.ed25519PublicKey ?? process.env.LICENSE_ED25519_PUBLIC_KEY ?? process.env.VITE_LICENSE_ED25519_PUBLIC_KEY);
  if (pubPem) {
    try {
      const key = crypto.createPublicKey(pubPem);
      if (key.asymmetricKeyType === 'ed25519') return key;
    } catch { /* Invalid PEM. */ }
    throw new LicenseConfigError('LICENSE_ED25519_PUBLIC_KEY 格式无效，无法加载 Ed25519 公钥。');
  }
  const privKey = resolveEd25519PrivateKey(options?.ed25519PrivateKey);
  if (privKey) {
    return crypto.createPublicKey(privKey);
  }
  return null;
}

function requireUsableSigningKey(options?: LicenseActionOptions): void {
  if (!options?.requireEd25519) return;
  const privateKey = resolveEd25519PrivateKey(options.ed25519PrivateKey);
  const published = normalizePem(process.env.VITE_LICENSE_ED25519_PUBLIC_KEY ?? process.env.LICENSE_ED25519_PUBLIC_KEY);
  const verifierKey = resolveEd25519PublicKey(options);
  if (!privateKey || !published || !verifierKey ||
      !crypto.createPublicKey(privateKey).equals(verifierKey) ||
      !resolveEd25519PublicKey({ ed25519PublicKey: published })?.equals(verifierKey)) {
    throw new LicenseConfigError('正式授权需要匹配的 Ed25519 签名密钥和公开验签密钥。');
  }
}

export function generateEd25519KeyPairPem(): { privateKeyPem: string; publicKeyPem: string } {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  return { privateKeyPem: privateKey, publicKeyPem: publicKey };
}

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function timingSafeEqualHex(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function hmacSign(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

export function generateSignedShopKey(
  plan: LicensePlan,
  seed?: string,
  secretOverride?: string
): string {
  const secret = getSigningSecret(secretOverride);
  const prefix = plan === 'monthly' ? 'JJ-PRO-M' : 'JJ-PRO-L';
  const rawSeed = (seed || crypto.randomBytes(2).toString('hex'))
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
    .padEnd(4, 'A');
  const tag = crypto
    .createHmac('sha256', secret)
    .update(`shop-key-v2:${prefix}:${rawSeed}`)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();
  return `${prefix}-${rawSeed}-${tag}`;
}

export function isLocalLicenseDevelopment(): boolean {
  return process.env.NODE_ENV === 'development' && process.env.VERCEL !== '1' && process.env.CI !== 'true';
}

export function isDemoLicenseAllowed(localDevelopment = isLocalLicenseDevelopment()): boolean {
  if (process.env.ALLOW_DEMO_LICENSE === 'true') return true;
  if (process.env.ALLOW_DEMO_LICENSE === 'false') return false;
  return localDevelopment && isLocalLicenseDevelopment();
}

export function isValidSignedShopKey(rawCode: string, secretOverride?: string): boolean {
  const secret = getSigningSecret(secretOverride);
  const code = rawCode.trim().toUpperCase();
  if (code === 'RMP-PRO-2026-OPEN') return isDemoLicenseAllowed();
  const m = code.match(/^(JJ-PRO-[ML])-([A-Z0-9]{4})-([0-9A-F]{12}|[0-9A-F]{4})$/);
  if (!m) return false;
  const [, prefix, seed, sig] = m;
  const legacy = sig.length === 4;
  if (legacy && process.env.LICENSE_ALLOW_LEGACY_SHOP_KEYS !== 'true') return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${legacy ? 'shop-key' : 'shop-key-v2'}:${prefix}:${seed}`)
    .digest('hex')
    .slice(0, sig.length)
    .toUpperCase();
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
}

export function isValidKeyFormat(rawCode: string): boolean {
  const code = rawCode.trim().toUpperCase();
  return KEY_PATTERN.test(code);
}

function inferPlanFromCode(code: string): LicensePlan {
  if (code.startsWith('JJ-PRO-M-')) return 'monthly';
  return 'lifetime';
}

function maskOwner(owner: string): string {
  const s = owner.trim();
  if (s.includes('@')) {
    const [u, d] = s.split('@');
    return `${u.slice(0, 2)}***@${d}`;
  }
  if (s.length >= 7) {
    return `${s.slice(0, 3)}****${s.slice(-4)}`;
  }
  return `${s.slice(0, 2)}***`;
}

function resolveNowSec(options?: LicenseActionOptions): number {
  return typeof options?.nowSec === 'number' && Number.isFinite(options.nowSec)
    ? Math.floor(options.nowSec)
    : Math.floor(Date.now() / 1000);
}

function issueDeviceToken(
  code: string,
  deviceId: string,
  tokenVersion: number,
  plan: LicensePlan,
  expiresAt: string | null,
  options?: LicenseActionOptions
): string {
  const iat = resolveNowSec(options);
  const exp = iat + DEVICE_TOKEN_TTL_SEC;
  const privKey = resolveEd25519PrivateKey(options?.ed25519PrivateKey);
  const alg: 'Ed25519' | 'HS256' = privKey ? 'Ed25519' : 'HS256';
  const payload: DeviceTokenPayload = {
    code,
    deviceId,
    tokenVersion,
    plan,
    expiresAt,
    alg,
    iat,
    exp,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');

  if (privKey) {
    const sig = crypto.sign(null, Buffer.from(body, 'utf8'), privKey).toString('base64url');
    return `${body}.${sig}`;
  }

  const secret = getSigningSecret(options?.secret);
  const sig = hmacSign(body, secret);
  return `${body}.${sig}`;
}

export function verifyDeviceTokenSignature(
  token: string,
  options?: LicenseActionOptions
): DeviceTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  let parsed: Partial<DeviceTokenPayload>;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<DeviceTokenPayload>;
  } catch {
    return null;
  }

  if (
    typeof parsed.code !== 'string' ||
    typeof parsed.deviceId !== 'string' ||
    typeof parsed.tokenVersion !== 'number' ||
    (parsed.plan !== 'monthly' && parsed.plan !== 'lifetime') ||
    typeof parsed.iat !== 'number' ||
    !Number.isFinite(parsed.iat) ||
    typeof parsed.exp !== 'number' ||
    !Number.isFinite(parsed.exp) ||
    parsed.exp <= parsed.iat ||
    parsed.exp - parsed.iat > DEVICE_TOKEN_TTL_SEC + 60 ||
    (parsed.alg !== 'Ed25519' && parsed.alg !== 'HS256')
  ) {
    return null;
  }

  const pubKey = resolveEd25519PublicKey(options);
  const allowHs256 = options?.allowHs256 ?? process.env.LICENSE_ALLOW_HS256 === 'true';

  if (parsed.alg === 'Ed25519') {
    if (!pubKey) return null;
    try {
      const sigBuf = Buffer.from(sig, 'base64url');
      const ok = crypto.verify(null, Buffer.from(body, 'utf8'), pubKey, sigBuf);
      if (!ok) return null;
    } catch {
      return null;
    }
  } else {
    // Reject HS256 downgrade when Ed25519 is configured unless explicitly allowed;
    // also return null (instead of throwing 500) when HS256 secret is absent.
    if (pubKey && !allowHs256) {
      return null;
    }
    const secret = (options?.secret ?? process.env.LICENSE_SIGNING_SECRET ?? '').trim();
    if (!secret) {
      return null;
    }
    const expected = hmacSign(body, secret);
    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
  }

  const nowSec = resolveNowSec(options);
  if (parsed.exp <= nowSec) {
    return null;
  }

  return {
    code: parsed.code,
    deviceId: parsed.deviceId,
    tokenVersion: parsed.tokenVersion,
    plan: parsed.plan,
    expiresAt: parsed.expiresAt ?? null,
    alg: parsed.alg,
    iat: parsed.iat,
    exp: parsed.exp,
  };
}

function requireUpstashConfig(): { kvUrl: string; kvToken: string } {
  const config = getUpstashConfig();
  if (!config) throw new LicenseStoreUnavailableError();
  return config;
}

async function readRecord(code: string): Promise<LicenseRecord | null> {
  const { kvUrl, kvToken } = requireUpstashConfig();
  const res = await fetch(`${kvUrl}/get/jj_lic:${encodeURIComponent(code)}`, {
    headers: { Authorization: `Bearer ${kvToken}` },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    // Fail closed on KV outage so already-redeemed keys can never be overwritten or bypass revocation
    throw new Error(`KV_READ_FAILED_${res.status}`);
  }
  const json = (await res.json()) as { result?: string | null };
  if (json.result) return JSON.parse(json.result) as LicenseRecord;
  return null;
}

async function writeRecord(record: LicenseRecord): Promise<void> {
  const { kvUrl, kvToken } = requireUpstashConfig();
  const res = await fetch(`${kvUrl}/set/jj_lic:${encodeURIComponent(record.code)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${kvToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(record),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`KV_WRITE_FAILED_${res.status}`);
  }
}

export async function processLicenseAction(
  body: Record<string, unknown>,
  customStore?: LicenseStore,
  options?: LicenseActionOptions
): Promise<{ status: number; payload: Record<string, unknown> }> {
  try {
    const getRec = customStore?.read || readRecord;
    const putRec = customStore?.write || writeRecord;
    const nowSec = resolveNowSec(options);
    const nowMs = nowSec * 1000;

    const action = String(body.action || '');
    const code = String(body.licenseKey || '').trim().toUpperCase();
    const deviceId = String(body.deviceId || '').trim();
    const ownerAccount = String(body.ownerAccount || '').trim().toLowerCase();
    const recoveryCode = String(body.recoveryCode || '').trim().toUpperCase();
    const deviceToken = String(body.deviceToken || '').trim();
    const demoAllowed = isDemoLicenseAllowed(options?.localDevelopment);

    if (code === 'RMP-PRO-2026-OPEN' && !demoAllowed) {
      return {
        status: 403,
        payload: { ok: false, code: 'UNISSUED_KEY', message: '此环境不允许使用演示码。' },
      };
    }

    if (action === 'redeem') {
      // Fail-closed config check before issuing or validating shop keys
      getSigningSecret(options?.secret);
      requireUsableSigningKey(options);

      if (!isValidKeyFormat(code)) {
        return {
          status: 400,
          payload: {
            ok: false,
            code: 'INVALID_FORMAT',
            message: '授权码格式或校验位无效。请核对 16688 小铺订单发出的完整卡密。',
          },
        };
      }
      if (!ownerAccount || ownerAccount.length < 4) {
        return {
          status: 400,
          payload: {
            ok: false,
            code: 'MISSING_OWNER',
            message: '请填写绑定手机号或邮箱（用于后续更换设备核验身份）。',
          },
        };
      }
      if (!deviceId) {
        return {
          status: 400,
          payload: { ok: false, code: 'MISSING_DEVICE', message: '缺少设备指纹标识。' },
        };
      }

      const existing = await getRec(code);
      if (existing && existing.status === 'REVOKED') {
        return {
          status: 403,
          payload: { ok: false, code: 'REVOKED', message: '该授权码已作废，请联系小铺客服核查。' },
        };
      }

      // Cryptographic authenticity check: reject keys not pre-issued in store AND not HMAC-signed by server secret
      const isPreIssued = existing !== null;
      if (!isPreIssued && !isValidSignedShopKey(code, options?.secret)) {
        return {
          status: 403,
          payload: {
            ok: false,
            code: 'UNISSUED_KEY',
            message: '授权码防伪签名校验未通过。请使用 16688 小铺官方发出的有效卡密。',
          },
        };
      }

      // One-time global redemption check (demo code only allowed when explicitly enabled or non-prod)
      const demoBypass = code === 'RMP-PRO-2026-OPEN' && demoAllowed;
      if (demoBypass && existing && existing.status === 'REDEEMED') {
        const token = issueDeviceToken(
          code,
          deviceId,
          existing.tokenVersion,
          existing.plan,
          existing.expiresAt ?? null,
          options
        );
        return {
          status: 200,
          payload: {
            ok: true,
            plan: existing.plan,
            expiresAt: existing.expiresAt ?? null,
            ownerMasked: maskOwner(ownerAccount),
            recoveryCode: 'RCV-DEMO',
            deviceToken: token,
            message: '演示码已解锁商业增强版 Pro（多设备演示互不踢出）。',
          },
        };
      }
      if (existing && existing.status === 'REDEEMED' && !demoBypass) {
        if (
          existing.activeDeviceId === deviceId &&
          timingSafeEqualHex(existing.ownerHash, sha256(ownerAccount))
        ) {
          if (existing.expiresAt && Date.parse(existing.expiresAt) <= nowMs) {
            return { status: 403, payload: { ok: false, code: 'EXPIRED', message: '该授权已到期，请使用新卡密激活。' } };
          }
          const token = issueDeviceToken(
            code,
            deviceId,
            existing.tokenVersion,
            existing.plan,
            existing.expiresAt ?? null,
            options
          );
          return {
            status: 200,
            payload: {
              ok: true,
              plan: existing.plan,
              expiresAt: existing.expiresAt ?? null,
              ownerMasked: existing.ownerMasked,
              deviceToken: token,
              message: '当前设备已绑定此授权码，已为您恢复商业增强版 Pro。',
            },
          };
        }
        return {
          status: 409,
          payload: {
            ok: false,
            code: 'ALREADY_REDEEMED',
            message:
              '该一次性授权码已被其他设备核销使用，禁止转借他人。如为本人更换电脑，请切换到「换设备迁移」凭绑定账号与恢复口令解绑旧设备。',
          },
        };
      }

      const plan = inferPlanFromCode(code);
      const now = new Date(nowMs);
      const expiresAt =
        plan === 'monthly'
          ? new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString()
          : null;
      const generatedRecovery = `RCV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      const record: LicenseRecord = {
        code,
        plan,
        channel: code.startsWith('JJ-PRO-') ? '16688' : 'direct',
        status: 'REDEEMED',
        redeemedAt: now.toISOString(),
        expiresAt,
        ownerHash: sha256(ownerAccount),
        ownerMasked: maskOwner(ownerAccount),
        recoveryHash: sha256(generatedRecovery),
        activeDeviceId: deviceId,
        tokenVersion: 1,
        transferTimestamps: [],
      };
      await putRec(record);

      const token = issueDeviceToken(code, deviceId, 1, plan, expiresAt, options);
      return {
        status: 200,
        payload: {
          ok: true,
          plan,
          expiresAt,
          ownerMasked: record.ownerMasked,
          recoveryCode: generatedRecovery,
          deviceToken: token,
          message:
            plan === 'monthly'
              ? 'Pro 月卡（¥8/月）核销成功！该码已作废不可二次转让，请妥善保存恢复口令用于换设备。'
              : 'Pro 永久买断版（¥28）核销成功！该码已作废不可二次转让，请妥善保存恢复口令用于换设备。',
        },
      };
    }

    if (action === 'transfer') {
      requireUsableSigningKey(options);
      // Require valid signing credentials before processing transfer
      if (!resolveEd25519PrivateKey(options?.ed25519PrivateKey)) {
        getSigningSecret(options?.secret);
      }

      if (!deviceId) {
        return {
          status: 400,
          payload: { ok: false, code: 'MISSING_DEVICE', message: '缺少目标设备指纹标识，拒绝迁移。' },
        };
      }
      const existing = await getRec(code);
      if (!existing || existing.status !== 'REDEEMED') {
        return {
          status: 404,
          payload: { ok: false, code: 'NOT_FOUND', message: '未找到该授权码的激活记录，请先核销激活。' },
        };
      }
      if (existing.expiresAt && new Date(existing.expiresAt).getTime() < nowMs) {
        return {
          status: 403,
          payload: { ok: false, code: 'EXPIRED', message: '该月卡授权已到期，无法继续换机迁移，请续费新卡密。' },
        };
      }
      if (
        !timingSafeEqualHex(existing.ownerHash, sha256(ownerAccount)) ||
        !timingSafeEqualHex(existing.recoveryHash, sha256(recoveryCode))
      ) {
        return {
          status: 403,
          payload: {
            ok: false,
            code: 'IDENTITY_MISMATCH',
            message: '绑定账号或恢复口令不匹配，拒绝迁移（防转借保护）。',
          },
        };
      }

      const thirtyDaysAgo = nowMs - 30 * 24 * 60 * 60 * 1000;
      const recentTransfers = existing.transferTimestamps.filter((ts) => ts >= thirtyDaysAgo);
      if (recentTransfers.length >= 2) {
        return {
          status: 429,
          payload: {
            ok: false,
            code: 'TRANSFER_LIMIT',
            message: '该授权码 30 天内已迁移 2 次，触发防共享频率保护，请稍后再试或联系客服。',
          },
        };
      }

      const nextVersion = existing.tokenVersion + 1;
      const updated: LicenseRecord = {
        ...existing,
        activeDeviceId: deviceId,
        tokenVersion: nextVersion,
        transferTimestamps: [...recentTransfers, nowMs],
      };
      await putRec(updated);

      const token = issueDeviceToken(
        code,
        deviceId,
        nextVersion,
        updated.plan,
        updated.expiresAt ?? null,
        options
      );
      return {
        status: 200,
        payload: {
          ok: true,
          plan: updated.plan,
          expiresAt: updated.expiresAt ?? null,
          ownerMasked: updated.ownerMasked,
          deviceToken: token,
          remainingTransfersIn30d: Math.max(0, 2 - updated.transferTimestamps.length),
          message: '换设备迁移成功！旧设备授权已立即吊销，本设备已解锁商业增强版 Pro。',
        },
      };
    }

    if (action === 'verify') {
      // Ensure at least one verification credential (Ed25519 public key or HMAC secret) is configured
      if (!resolveEd25519PublicKey(options)) {
        getSigningSecret(options?.secret);
      }

      const parsed = verifyDeviceTokenSignature(deviceToken, options);
      if (!parsed || (parsed.code === 'RMP-PRO-2026-OPEN' && !demoAllowed)) {
        return { status: 200, payload: { ok: false, valid: false, reason: 'INVALID_TOKEN' } };
      }
      if (parsed.expiresAt && new Date(parsed.expiresAt).getTime() < nowMs) {
        return { status: 200, payload: { ok: false, valid: false, reason: 'EXPIRED' } };
      }
      const existing = await getRec(parsed.code);
      const demoBypass = parsed.code === 'RMP-PRO-2026-OPEN' && demoAllowed;
      if (demoBypass) {
        if (existing && existing.status === 'REVOKED') {
          return {
            status: 200,
            payload: {
              ok: false,
              valid: false,
              reason: 'TRANSFERRED_OR_REVOKED',
              message: '此演示授权已被吊销，当前设备已退回社区版。',
            },
          };
        }
        if (existing?.expiresAt && new Date(existing.expiresAt).getTime() < nowMs) {
          return {
            status: 200,
            payload: { ok: false, valid: false, reason: 'EXPIRED', message: '该授权已到期，请续费后重新激活。' },
          };
        }
        return {
          status: 200,
          payload: {
            ok: true,
            valid: true,
            plan: existing?.plan ?? parsed.plan,
            expiresAt: existing?.expiresAt ?? parsed.expiresAt,
          },
        };
      }
      if (!existing) {
        return {
          status: 200,
          payload: {
            ok: false,
            valid: false,
            reason: 'RECORD_NOT_FOUND',
            message: '未检索到服务端授权记录，请重新激活或使用换机迁移恢复。',
          },
        };
      }
      if (existing.expiresAt && new Date(existing.expiresAt).getTime() < nowMs) {
        return {
          status: 200,
          payload: {
            ok: false,
            valid: false,
            reason: 'EXPIRED',
            message: '该授权已到期，请续费后重新激活。',
          },
        };
      }
      if (
        existing.status !== 'REDEEMED' ||
        existing.activeDeviceId !== parsed.deviceId ||
        existing.tokenVersion !== parsed.tokenVersion
      ) {
        return {
          status: 200,
          payload: {
            ok: false,
            valid: false,
            reason: 'TRANSFERRED_OR_REVOKED',
            message: '此授权已迁移至其他设备或被吊销，当前设备已退回社区版。',
          },
        };
      }
      return {
        status: 200,
        payload: {
          ok: true,
          valid: true,
          plan: existing.plan,
          expiresAt: existing.expiresAt ?? null,
        },
      };
    }

    return { status: 400, payload: { ok: false, message: '未知授权操作类型' } };
  } catch (err) {
    if (err instanceof LicenseConfigError) {
      return {
        status: err.status,
        payload: { ok: false, code: err.code, message: err.message },
      };
    }
    if (err instanceof LicenseStoreUnavailableError) {
      return {
        status: err.status,
        payload: { ok: false, code: err.code, message: err.message },
      };
    }
    throw err;
  }
}

export default async function handler(
  req: ApiRequest,
  res: any,
  local?: { store?: LicenseStore; options: LicenseActionOptions }
) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, message: 'Method Not Allowed' });
    return;
  }
  try {
    const retryAfter = await checkLicenseRate(clientIp(req), !local?.store);
    if (retryAfter === null) {
      if (!getUpstashConfig()) getSigningSecret();
      throw new LicenseStoreUnavailableError('授权存储或限流服务不可用，请稍后重试。');
    }
    if (retryAfter) {
      res.setHeader('Retry-After', String(retryAfter));
      sendJson(res, 429, { ok: false, code: 'RATE_LIMITED', message: '授权操作过于频繁，请稍后重试。' });
      return;
    }
    const body = await readApiJson(req, 12 * 1024);
    if (!body) {
      sendJson(res, 400, { ok: false, message: '授权请求必须是有效的 JSON 对象。' });
      return;
    }
    const localDemo = Boolean(local?.store) && String(body.licenseKey ?? '').trim().toUpperCase() === 'RMP-PRO-2026-OPEN';
    const result = await processLicenseAction(body, local?.store, { ...local?.options, requireEd25519: !localDemo });
    sendJson(res, result.status, result.payload);
  } catch (err) {
    if (err instanceof LicenseConfigError) {
      sendJson(res, err.status, { ok: false, code: err.code, message: err.message });
      return;
    }
    if (err instanceof LicenseStoreUnavailableError) {
      sendJson(res, err.status, { ok: false, code: err.code, message: err.message });
      return;
    }
    sendJson(res, 500, {
      ok: false,
      message: '授权服务处理异常',
    });
  }
}
