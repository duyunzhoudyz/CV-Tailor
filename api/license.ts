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
  env?: NodeJS.ProcessEnv;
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

const DEMO_KEY = 'RMP-PRO-2026-OPEN';
const KEY_PATTERN = /^(?:JJ-PRO-[ML]-(?:[A-Z0-9]{8}-[0-9A-F]{12}|[A-Z0-9]{4}-(?:[A-Z0-9]{4}|[0-9A-F]{12}))|RMP-PRO-[A-Z0-9]{4}-[A-Z0-9]{4})$/i;
const checkLicenseRate = createRateLimiter('license', { maxRequests: 12, windowMs: 60_000 });

export function getSigningSecret(override?: string, env = process.env): string {
  const secret = (override ?? env.LICENSE_SIGNING_SECRET ?? '').trim();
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

function resolveEd25519PrivateKey(options?: LicenseActionOptions): crypto.KeyObject | null {
  const pem = normalizePem(options?.ed25519PrivateKey ?? (options?.env ?? process.env).LICENSE_ED25519_PRIVATE_KEY);
  if (!pem) return null;
  try {
    const key = crypto.createPrivateKey(pem);
    if (key.asymmetricKeyType === 'ed25519') return key;
  } catch { /* Invalid PEM. */ }
  throw new LicenseConfigError('LICENSE_ED25519_PRIVATE_KEY 格式无效，无法加载 Ed25519 私钥。');
}

function resolveEd25519PublicKey(options?: LicenseActionOptions): crypto.KeyObject | null {
  const env = options?.env ?? process.env;
  const pubPem = normalizePem(options?.ed25519PublicKey ?? env.LICENSE_ED25519_PUBLIC_KEY ?? env.VITE_LICENSE_ED25519_PUBLIC_KEY);
  if (pubPem) {
    try {
      const key = crypto.createPublicKey(pubPem);
      if (key.asymmetricKeyType === 'ed25519') return key;
    } catch { /* Invalid PEM. */ }
    throw new LicenseConfigError('LICENSE_ED25519_PUBLIC_KEY 格式无效，无法加载 Ed25519 公钥。');
  }
  const privKey = resolveEd25519PrivateKey(options);
  if (privKey) {
    return crypto.createPublicKey(privKey);
  }
  return null;
}

function requireUsableSigningKey(options?: LicenseActionOptions): void {
  if (!options?.requireEd25519) return;
  const env = options.env ?? process.env;
  const privateKey = resolveEd25519PrivateKey(options);
  const published = normalizePem(env.VITE_LICENSE_ED25519_PUBLIC_KEY) ?? normalizePem(env.LICENSE_ED25519_PUBLIC_KEY);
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
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const rawSeed = seed?.trim().toUpperCase() ?? Array.from({ length: 8 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
  if (!/^(?:[A-Z0-9]{4}|[A-Z0-9]{8})$/.test(rawSeed)) {
    throw new Error('卡密种子必须为 8 位大写字母或数字（兼容旧版 4 位种子）。');
  }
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

export function isDemoLicenseAllowed(localDevelopment = true, env = process.env): boolean {
  if (!localDevelopment || !isLocalLicenseDevelopment()) return false;
  return env.ALLOW_DEMO_LICENSE !== 'false';
}

export function isValidSignedShopKey(rawCode: string, secretOverride?: string, env = process.env): boolean {
  const secret = getSigningSecret(secretOverride, env);
  const code = rawCode.trim().toUpperCase();
  if (code === DEMO_KEY) return isDemoLicenseAllowed(undefined, env);
  const m = code.match(/^(JJ-PRO-[ML])-([A-Z0-9]{4}(?:[A-Z0-9]{4})?)-([0-9A-F]{12}|[0-9A-F]{4})$/);
  if (!m) return false;
  const [, prefix, seed, sig] = m;
  const legacy = sig.length === 4;
  if (legacy && (seed.length !== 4 || env.LICENSE_ALLOW_LEGACY_SHOP_KEYS !== 'true')) return false;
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
  const privKey = resolveEd25519PrivateKey(options);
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

  const secret = getSigningSecret(options?.secret, options?.env);
  const sig = hmacSign(body, secret);
  return `${body}.${sig}`;
}

export function verifyDeviceTokenSignature(
  token: string,
  options?: LicenseActionOptions,
  allowExpired = false,
): DeviceTokenPayload | null {
  if (typeof token !== 'string' || token.length > 4096 || !/^[\w-]+\.[\w-]+$/.test(token)) return null;
  const [body, sig] = token.split('.');

  let parsed: Partial<DeviceTokenPayload>;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<DeviceTokenPayload>;
  } catch {
    return null;
  }

  const nowSec = resolveNowSec(options);
  if (
    !parsed ||
    typeof parsed.code !== 'string' ||
    !isValidKeyFormat(parsed.code) ||
    typeof parsed.deviceId !== 'string' ||
    !parsed.deviceId ||
    typeof parsed.tokenVersion !== 'number' ||
    !Number.isSafeInteger(parsed.tokenVersion) || parsed.tokenVersion < 1 ||
    (parsed.plan !== 'monthly' && parsed.plan !== 'lifetime') ||
    typeof parsed.iat !== 'number' ||
    !Number.isSafeInteger(parsed.iat) || parsed.iat <= 0 || parsed.iat > nowSec + 60 ||
    typeof parsed.exp !== 'number' ||
    !Number.isSafeInteger(parsed.exp) ||
    parsed.exp <= parsed.iat ||
    parsed.exp - parsed.iat > DEVICE_TOKEN_TTL_SEC + 60 ||
    (!allowExpired && parsed.exp <= nowSec) ||
    (parsed.expiresAt != null && typeof parsed.expiresAt !== 'string') ||
    (parsed.alg !== 'Ed25519' && parsed.alg !== 'HS256')
  ) {
    return null;
  }

  const pubKey = resolveEd25519PublicKey(options);
  const env = options?.env ?? process.env;
  const allowHs256 = options?.allowHs256 ?? env.LICENSE_ALLOW_HS256 === 'true';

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
    const secret = (options?.secret ?? env.LICENSE_SIGNING_SECRET ?? '').trim();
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

function requireUpstashConfig(env?: NodeJS.ProcessEnv): { kvUrl: string; kvToken: string } {
  const config = getUpstashConfig(env);
  if (!config) throw new LicenseStoreUnavailableError();
  return config;
}

async function readRecord(code: string, env?: NodeJS.ProcessEnv): Promise<LicenseRecord | null> {
  const { kvUrl, kvToken } = requireUpstashConfig(env);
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
  if (json.result === null) return null;
  if (typeof json.result !== 'string') throw new Error('KV_READ_FAILED');
  return JSON.parse(json.result) as LicenseRecord;
}

const WRITE_IF_CURRENT = `local raw = redis.call('GET', KEYS[1])
local current = raw and cjson.decode(raw)
if ARGV[1] == 'UNUSED' then
  if raw and current.status ~= 'UNUSED' then return 0 end
elseif not raw or current.status ~= 'REDEEMED' or current.tokenVersion ~= tonumber(ARGV[1]) then
  return 0
end
redis.call('SET', KEYS[1], ARGV[2])
return 1`;

type WriteCondition = 'UNUSED' | number;

async function writeRecord(record: LicenseRecord, expected: WriteCondition, env?: NodeJS.ProcessEnv): Promise<boolean> {
  const { kvUrl, kvToken } = requireUpstashConfig(env);
  const res = await fetch(kvUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${kvToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(['EVAL', WRITE_IF_CURRENT, 1, `jj_lic:${record.code}`, String(expected), JSON.stringify(record)]),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`KV_WRITE_FAILED_${res.status}`);
  const { result } = await res.json() as { result?: number };
  if (result !== 0 && result !== 1) throw new Error('KV_WRITE_FAILED');
  return result === 1;
}

// Explicit dev/test stores share one process; keep the check and write in one per-store queue.
const localWrites = new WeakMap<LicenseStore, Promise<unknown>>();
function writeLocalRecord(store: LicenseStore, record: LicenseRecord, expected: WriteCondition): Promise<boolean> {
  const commit = (localWrites.get(store) ?? Promise.resolve()).then(async () => {
    const current = await store.read(record.code);
    const matches = expected === 'UNUSED'
      ? !current || current.status === 'UNUSED'
      : current?.status === 'REDEEMED' && current.tokenVersion === expected;
    if (!matches) return false;
    await store.write(record);
    return true;
  });
  localWrites.set(store, commit.catch(() => {}));
  return commit;
}

function purchaseIsCurrent(expiresAt: string | null | undefined, nowMs: number): boolean {
  return expiresAt == null || Date.parse(expiresAt) > nowMs;
}

type ActionResult = { status: number; payload: Record<string, unknown> };

function redemptionConflict(existing: LicenseRecord | null, nowMs: number): ActionResult {
  if (existing?.status === 'REVOKED') {
    return { status: 403, payload: { ok: false, code: 'REVOKED', message: '该授权码已作废，请联系小铺客服核查。' } };
  }
  if (existing?.status === 'REDEEMED') {
    if (!purchaseIsCurrent(existing.expiresAt, nowMs)) {
      return { status: 403, payload: { ok: false, code: 'EXPIRED', message: '该授权已到期，请使用新卡密激活。' } };
    }
    return {
      status: 409,
      payload: {
        ok: false, code: 'ALREADY_REDEEMED',
        message: '该一次性授权码已核销。如为本人换机，请使用绑定账号与恢复口令迁移。',
      },
    };
  }
  return { status: 409, payload: { ok: false, code: 'REDEEM_CONFLICT', message: '卡密状态已变化，请重试。' } };
}

function checkTransfer(existing: LicenseRecord | null, nowMs: number, ownerAccount: string, recoveryCode: string) {
  if (existing?.status === 'REVOKED') return { error: redemptionConflict(existing, nowMs) };
  if (existing?.status !== 'REDEEMED') {
    return { error: { status: 404, payload: { ok: false, code: 'NOT_FOUND', message: '未找到该授权码的激活记录，请先核销激活。' } } };
  }
  if (!purchaseIsCurrent(existing.expiresAt, nowMs)) {
    return { error: { status: 403, payload: { ok: false, code: 'EXPIRED', message: '该月卡授权已到期，无法继续换机迁移，请续费新卡密。' } } };
  }
  if (!timingSafeEqualHex(existing.ownerHash, sha256(ownerAccount)) ||
      !timingSafeEqualHex(existing.recoveryHash, sha256(recoveryCode))) {
    return { error: { status: 403, payload: { ok: false, code: 'IDENTITY_MISMATCH', message: '绑定账号或恢复口令不匹配，拒绝迁移。' } } };
  }
  const recentTransfers = existing.transferTimestamps.filter((ts) => ts >= nowMs - 30 * 86400 * 1000);
  if (recentTransfers.length >= 2) {
    return { error: { status: 429, payload: { ok: false, code: 'TRANSFER_LIMIT', message: '该授权码 30 天内已迁移 2 次，请稍后再试或联系客服。' } } };
  }
  return { existing, recentTransfers };
}

export async function processLicenseAction(
  body: Record<string, unknown>,
  customStore?: LicenseStore,
  options?: LicenseActionOptions
): Promise<ActionResult> {
  try {
    const env = options?.env ?? process.env;
    const getRec = (code: string) => customStore ? customStore.read(code) : readRecord(code, env);
    const putRec = (record: LicenseRecord, expected: WriteCondition) => customStore
      ? writeLocalRecord(customStore, record, expected)
      : writeRecord(record, expected, env);
    const nowSec = resolveNowSec(options);
    const nowMs = nowSec * 1000;

    const action = String(body.action || '');
    const code = String(body.licenseKey || '').trim().toUpperCase();
    const deviceId = String(body.deviceId || '').trim();
    const ownerAccount = String(body.ownerAccount || '').trim().toLowerCase();
    const recoveryCode = String(body.recoveryCode || '').trim().toUpperCase();
    const deviceToken = String(body.deviceToken || '').trim();
    const demoAllowed = isDemoLicenseAllowed(options?.localDevelopment, env);

    if (code === DEMO_KEY && !demoAllowed) {
      return {
        status: 403,
        payload: { ok: false, code: 'UNISSUED_KEY', message: '此环境不允许使用演示码。' },
      };
    }

    if (action === 'redeem') {
      // Fail-closed config check before issuing or validating shop keys
      getSigningSecret(options?.secret, env);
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
        return redemptionConflict(existing, nowMs);
      }

      // Cryptographic authenticity check: reject keys not pre-issued in store AND not HMAC-signed by server secret
      const demoBypass = code === DEMO_KEY && demoAllowed;
      if (!existing && !demoBypass && !isValidSignedShopKey(code, options?.secret, env)) {
        return {
          status: 403,
          payload: {
            ok: false,
            code: 'UNISSUED_KEY',
            message: '授权码防伪签名校验未通过。请使用 16688 小铺官方发出的有效卡密。',
          },
        };
      }

      if (demoBypass && existing && existing.status === 'REDEEMED') {
        if (!purchaseIsCurrent(existing.expiresAt, nowMs)) return redemptionConflict(existing, nowMs);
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
          if (!purchaseIsCurrent(existing.expiresAt, nowMs)) return redemptionConflict(existing, nowMs);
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
        return redemptionConflict(existing, nowMs);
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
      if (!await putRec(record, 'UNUSED')) return redemptionConflict(await getRec(code), nowMs);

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
              ? 'Pro 月卡（¥8.8/月）核销成功！该码已作废不可二次转让，请妥善保存恢复口令用于换设备。'
              : 'Pro 永久买断版（¥28.8）核销成功！该码已作废不可二次转让，请妥善保存恢复口令用于换设备。',
        },
      };
    }

    if (action === 'transfer') {
      requireUsableSigningKey(options);
      // Require valid signing credentials before processing transfer
      if (!resolveEd25519PrivateKey(options)) {
        getSigningSecret(options?.secret, env);
      }

      if (!deviceId) {
        return {
          status: 400,
          payload: { ok: false, code: 'MISSING_DEVICE', message: '缺少目标设备指纹标识，拒绝迁移。' },
        };
      }
      const checked = checkTransfer(await getRec(code), nowMs, ownerAccount, recoveryCode);
      if (checked.error) return checked.error;
      const { existing, recentTransfers } = checked;

      const nextVersion = existing.tokenVersion + 1;
      const updated: LicenseRecord = {
        ...existing,
        activeDeviceId: deviceId,
        tokenVersion: nextVersion,
        transferTimestamps: [...recentTransfers, nowMs],
      };
      if (!await putRec(updated, existing.tokenVersion)) {
        const latest = checkTransfer(await getRec(code), nowMs, ownerAccount, recoveryCode);
        return latest.error ?? {
          status: 409, payload: { ok: false, code: 'TRANSFER_CONFLICT', message: '设备绑定已变化，请确认当前绑定状态后重试。' },
        };
      }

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
        getSigningSecret(options?.secret, env);
      }

      // exp governs offline use. Online, even an expired signed ticket must match the live binding.
      const parsed = verifyDeviceTokenSignature(deviceToken, options, true);
      if (parsed?.code.toUpperCase() === DEMO_KEY && !demoAllowed) {
        return { status: 403, payload: { ok: false, valid: false, reason: 'LOCAL_TOKEN_REJECTED', message: '此环境不允许使用演示凭证。' } };
      }
      if (!parsed || (deviceId && deviceId !== parsed.deviceId)) {
        return { status: 200, payload: { ok: false, valid: false, reason: 'INVALID_TOKEN' } };
      }
      if (!purchaseIsCurrent(parsed.expiresAt, nowMs)) {
        return { status: 200, payload: { ok: false, valid: false, reason: 'EXPIRED' } };
      }
      const existing = await getRec(parsed.code);
      const demoBypass = parsed.code === DEMO_KEY && demoAllowed;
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
        if (!purchaseIsCurrent(existing?.expiresAt, nowMs)) {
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
      if (!purchaseIsCurrent(existing.expiresAt, nowMs)) {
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
      requireUsableSigningKey(options);
      if (parsed.alg === 'Ed25519' && !resolveEd25519PrivateKey(options)) {
        throw new LicenseConfigError('续签需要 Ed25519 私钥。');
      }
      const expiresAt = existing.expiresAt ?? null;
      return {
        status: 200,
        payload: {
          ok: true,
          valid: true,
          plan: existing.plan,
          expiresAt,
          renewedDeviceToken: issueDeviceToken(parsed.code, parsed.deviceId, existing.tokenVersion, existing.plan, expiresAt, options),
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
    const env = local?.options.env ?? process.env;
    const retryAfter = await checkLicenseRate(clientIp(req), !local?.store, undefined, env);
    if (retryAfter === null) {
      if (!getUpstashConfig(env)) getSigningSecret(local?.options.secret, env);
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
    const localDemo = isDemoLicenseAllowed(local?.options.localDevelopment, env) &&
      String(body.licenseKey ?? '').trim().toUpperCase() === DEMO_KEY;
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
