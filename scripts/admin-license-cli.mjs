import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import {
  createRedisLicenseStore, currentLicenseWriteCondition, generateRecoveryCode,
  inferPlanFromCode, isValidKeyFormat, isValidSignedShopKey, licenseTransferAllowance, normalizeLicenseOrRecoveryCode, normalizeOwnerAccount, sha256,
} from '../api/license.ts';
const COMMANDS = new Set(['inspect', 'reset-recovery', 'reset-transfers', 'revoke', 'verify-stock', 'find-by-owner']);
const USAGE = [
  'node scripts/admin-license-cli.mjs inspect <CODE>',
  'node scripts/admin-license-cli.mjs reset-recovery <CODE> --confirm-owner <手机号后 4 位或邮箱前缀>',
  'node scripts/admin-license-cli.mjs reset-transfers <CODE>',
  'node scripts/admin-license-cli.mjs revoke <CODE> [--reason refund|leak]',
  'node scripts/admin-license-cli.mjs verify-stock <file.txt> --expect-plan monthly|lifetime',
  'node scripts/admin-license-cli.mjs find-by-owner <手机或邮箱>',
  '卡密也可从 LICENSE_ADMIN_CODE 读取。',
].join('\n');

function summary(record, nowMs) {
  return {
    status: record.status,
    plan: record.plan,
    expiresAt: record.expiresAt ?? null,
    redeemedAt: record.redeemedAt ?? null,
    clientUaFamily: record.clientUaFamily ?? null,
    redeemIpPrefixHash: record.redeemIpPrefixHash ?? null,
    verifyCount: record.verifyCount ?? 0,
    distinctIpPrefixes24h: (record.recentIpPrefixes ?? []).filter(({ at }) => at > nowMs - 86_400_000).length,
    lastVerifiedAt: record.lastVerifiedAt ?? null,
    ownerMasked: record.ownerMasked ?? null,
    transfersTracked: record.transferTimestamps.length,
    transfersIn90d: record.transferTimestamps.filter((at) => at > nowMs - 90 * 86_400_000).length,
    ...licenseTransferAllowance(record, nowMs),
    failedAttempts: record.lockedUntil && record.lockedUntil <= nowMs ? 0 : record.failedAttempts ?? 0,
    lockedUntil: record.lockedUntil > nowMs ? new Date(record.lockedUntil).toISOString() : null,
    revokedAt: record.revokedAt ?? null,
    adminAuditTrail: record.adminAuditTrail ?? [],
  };
}

function matchesOwnerHint(masked, confirmation) {
  const phoneSuffix = masked?.match(/\*+(\d{4})$/)?.[1];
  const emailPrefix = masked?.match(/^([^*]+)\*+@/)?.[1];
  const submitted = confirmation?.trim().toLowerCase();
  return Boolean(submitted && (submitted === phoneSuffix || submitted === emailPrefix));
}

export async function runLicenseAdminAction(command, rawCode, options, store, env = process.env, nowMs = Date.now()) {
  const code = normalizeLicenseOrRecoveryCode(rawCode, 'license');
  if (!['inspect', 'reset-recovery', 'reset-transfers', 'revoke'].includes(command) || !isValidKeyFormat(code) || code === 'RMP-PRO-2026-OPEN') {
    throw new Error('请提供有效命令和正式卡密。');
  }
  const current = await store.read(code);
  if (!current) {
    if (!isValidSignedShopKey(code, undefined, env)) throw new Error('未找到匹配的正式卡密记录，签名也未通过。');
    if (env.LICENSE_REQUIRE_ISSUED_HASH === 'true' && !await store.hasIssuedHash?.(sha256(code))) {
      throw new Error('卡密不在当前白名单中，或未配置白名单存储。');
    }
  }
  const record = current ?? {
    code, status: 'UNUSED', plan: inferPlanFromCode(code), channel: '16688', tokenVersion: 0, transferTimestamps: [],
  };
  if (command === 'inspect' || (command === 'revoke' && record.status === 'REVOKED')) return summary(record, nowMs);
  if (command !== 'revoke' && record.status !== 'REDEEMED') throw new Error('只有已核销且有效的绑定状态可以重置。');
  if (command !== 'revoke' && record.expiresAt != null && Date.parse(record.expiresAt) <= nowMs) throw new Error('该月卡已到期。');

  const at = new Date(nowMs).toISOString();
  const updated = {
    ...record,
    stateVersion: (record.stateVersion ?? 0) + 1,
    adminAuditTrail: [...(record.adminAuditTrail ?? []).slice(-19), { at, action: command }],
  };
  let recoveryCode;
  if (command === 'reset-recovery') {
    if (!matchesOwnerHint(record.ownerMasked, options?.confirmOwner)) {
      throw new Error('绑定账号核对失败。请确认订单及绑定手机号后 4 位或脱敏邮箱前缀。');
    }
    recoveryCode = generateRecoveryCode();
    updated.previousRecoveryHash = record.recoveryHash;
    updated.recoveryHash = sha256(recoveryCode);
    updated.initialActivationNonce = undefined;
    updated.activeDeviceId = undefined;
    updated.deviceSecretHash = undefined;
    updated.recentIpPrefixes = undefined;
    updated.tokenVersion += 1;
    updated.failedAttempts = undefined;
    updated.lockedUntil = undefined;
  } else if (command === 'reset-transfers') {
    updated.transferResetAt = nowMs;
  } else {
    updated.status = 'REVOKED';
    updated.tokenVersion += 1;
    updated.revokedAt = at;
    updated.revokeReason = options?.reason?.trim().slice(0, 200) || undefined;
    updated.recoveryHash = undefined;
    updated.previousRecoveryHash = undefined;
    updated.initialActivationNonce = undefined;
  }

  const expected = record.status === 'UNUSED' ? 'UNUSED' : currentLicenseWriteCondition(record);
  if (!await store.writeIfCurrent(updated, expected)) throw new Error('授权记录刚刚变化，请重新查询后再执行。');
  return { ...summary(updated, nowMs), ...(recoveryCode ? { recoveryCode } : {}) };
}

export async function verifyLicenseStock(content, plan, store, env = process.env) {
  if (plan !== 'monthly' && plan !== 'lifetime') throw new Error('请通过 --expect-plan 指定 monthly 或 lifetime。');
  if (content.includes('\uFEFF') || content.includes('\r')) throw new Error('库存文件须为 UTF-8 无 BOM，使用 LF 换行。');
  const codes = content.split('\n');
  const seen = new Set();
  for (const [index, code] of codes.entries()) {
    if (!code || code !== normalizeLicenseOrRecoveryCode(code, 'license') || !/^CVT-|^JJ-PRO-/.test(code) ||
        inferPlanFromCode(code) !== plan || !isValidSignedShopKey(code, undefined, env) || seen.has(code)) {
      throw new Error(`第 ${index + 1} 行为空、重复、套餐不匹配或签名无效。`);
    }
    seen.add(code);
  }
  const records = await store.readStock(codes);
  for (const [index, record] of records.entries()) {
    if (record && record.status !== 'UNUSED') throw new Error(`第 ${index + 1} 行卡密已核销或作废。`);
    if (env.LICENSE_REQUIRE_ISSUED_HASH === 'true' && !await store.hasIssuedHash(sha256(codes[index]))) {
      throw new Error(`第 ${index + 1} 行卡密缺少发卡白名单记录。`);
    }
  }
  return { status: 'UNUSED', plan, count: codes.length };
}

async function main([command, ...args], env) {
  if (command === '--help') {
    process.stdout.write(USAGE + '\n');
    return;
  }
  if (!COMMANDS.has(command)) throw new Error(USAGE);
  const target = args[0]?.startsWith('--') ? env.LICENSE_ADMIN_CODE : (args.shift() ?? env.LICENSE_ADMIN_CODE);
  if (!target) throw new Error(USAGE);
  const store = createRedisLicenseStore(env);
  let result;
  if (command === 'verify-stock' && args[0] === '--expect-plan' && args.length === 2) {
    result = await verifyLicenseStock(await readFile(target, 'utf8'), args[1], store, env);
  } else if (command === 'find-by-owner' && args.length === 0) {
    const owner = normalizeOwnerAccount(target);
    if (!owner.valid) throw new Error(owner.errorHint);
    const records = await store.findByOwner(owner.normalized);
    const now = Date.now();
    result = records.filter(Boolean).map((record) => ({ licenseKeyHint: record.codeHint, ...summary(record, now) }));
  } else if (command === 'reset-recovery' && args[0] === '--confirm-owner' && args.length === 2) {
    result = await runLicenseAdminAction(command, target, { confirmOwner: args[1] }, store, env);
  } else if (command === 'revoke' && (args.length <= 1 || (args[0] === '--reason' && args.length === 2))) {
    result = await runLicenseAdminAction(command, target, { reason: args.at(-1) }, store, env);
  } else if ((command === 'inspect' || command === 'reset-transfers') && args.length === 0) {
    result = await runLicenseAdminAction(command, target, {}, store, env);
  } else {
    throw new Error(USAGE);
  }
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2), process.env).catch((error) => {
    process.stderr.write((error?.code === 'ENOENT' ? '无法读取库存文件。' : error instanceof Error ? error.message : '授权运维操作失败。') + '\n');
    process.exitCode = 1;
  });
}
