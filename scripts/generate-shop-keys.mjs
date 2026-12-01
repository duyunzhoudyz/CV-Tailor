import { createHash, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const DEFAULT_OUT = 'secrets/shop-keys-output';
const USAGE = '用法：node scripts/generate-shop-keys.mjs --monthly 100 --lifetime 100 [--batch A2] --out secrets/shop-keys-output';

function takeOptions(args) {
  const allowed = new Set(['--monthly', '--lifetime', '--out', '--secret', '--ed25519-private-key', '--batch']);
  const options = new Map();
  for (let index = 0; index < args.length; index += 2) {
    const [flag, value] = args.slice(index, index + 2);
    if (!allowed.has(flag) || options.has(flag) || !value || value.startsWith('--')) throw new Error(USAGE);
    options.set(flag, value);
  }
  return options;
}

function readCount(value = '0', batch = '') {
  const count = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(count) || count > ALPHABET.length ** (8 - batch.length)) {
    throw new Error('月卡和买断卡的数量必须为防混淆字符集可容纳的非负整数。');
  }
  return count;
}

function signature(prefix, seed, secret) {
  return createHmac('sha256', secret).update('shop-key-v3:' + prefix + ':' + seed).digest('hex').slice(0, 12).toUpperCase();
}

function validateKey(code, secret) {
  const match = /^(CVT-[ML])-([2-9A-HJ-NP-Z]{8})-([0-9A-F]{12})$/.exec(code);
  return Boolean(match && timingSafeEqual(Buffer.from(match[3]), Buffer.from(signature(match[1], match[2], secret))));
}

function generateBatch(prefix, count, secret, batch) {
  const codes = new Set();
  while (codes.size < count) {
    const seed = batch + Array.from({ length: 8 - batch.length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    codes.add([prefix, seed, signature(prefix, seed, secret)].join('-'));
  }
  return [...codes];
}

function loadKeyPair(pem) {
  if (!pem) return generateKeyPairSync('ed25519');
  let privateKey;
  try {
    privateKey = createPrivateKey(pem.replace(/\\n/g, '\n'));
  } catch { /* Report the invalid key without echoing it. */ }
  if (privateKey?.asymmetricKeyType !== 'ed25519') throw new Error('配置的 Ed25519 私钥无法解析。');
  return { privateKey, publicKey: createPublicKey(privateKey) };
}

function warnWindowsOutputPermissions(dir) {
  const outputPath = realpathSync(dir);
  let ancestor = outputPath;
  for (;;) {
    if (existsSync(path.join(ancestor, '.git'))) {
      process.stderr.write('安全警告：签发目录位于 Git 仓库内。请将产物移至仓库外的运维专用保密目录，严禁提交卡密或私钥。\n');
      break;
    }
    const parent = path.dirname(ancestor);
    if (parent === ancestor) break;
    ancestor = parent;
  }

  const windowsDir = process.env['SystemRoot'] ?? 'C:\\Windows';
  const powershell = path.join(windowsDir, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const acl = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    $acl = [System.IO.DirectoryInfo]::new($env:CV_TAILOR_SHOP_OUTPUT_PATH).GetAccessControl()
    $rules = $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])
    $broadSids = 'S-1-1-0', 'S-1-5-11', 'S-1-5-32-545'
    if ($rules | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -in $broadSids }) { exit 2 }
    exit 0
  `], { env: { SystemRoot: windowsDir, CV_TAILOR_SHOP_OUTPUT_PATH: outputPath }, windowsHide: true, timeout: 4000 });
  if (acl.status === 2) {
    process.stderr.write('安全警告：签发目录的显式或继承 ACL 向 Everyone、Authenticated Users 或 Users 授权。请改用受限的运维专用保密目录。\n');
  } else if (acl.status !== 0) {
    process.stderr.write('安全警告：无法自动检查签发目录的 ACL。\n');
  }
  process.stderr.write('安全提示：Windows 上的 0600 不代表 NTFS ACL 已收紧。请让管理员先用 icacls "<签发目录>" 检查权限，确认运维账号有显式授权后，用 icacls 的 /inheritance:r 移除宽泛继承并复查访问授权。\n');
}

function writeBatch(dir, outputs) {
  const created = [];
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (process.platform === 'win32') warnWindowsOutputPermissions(dir);
    for (const [name, content] of outputs) {
      const file = dir + '/' + name;
      writeFileSync(file, content, { flag: 'wx', mode: 0o600 });
      created.push(file);
    }
  } catch (error) {
    for (const file of created) {
      try { unlinkSync(file); } catch { /* Keep any partial files private and report the failed run. */ }
    }
    throw new Error(error?.code === 'EEXIST'
      ? '输出文件已存在，请使用新的批次目录。已存在的批次文件保留。'
      : '无法写入完整批次，请检查输出目录权限和剩余空间。');
  }
}

function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    process.stdout.write(USAGE + '\n');
    return;
  }
  const options = takeOptions(args);
  const batch = options.get('--batch')?.toUpperCase() ?? '';
  if (batch && !/^[2-9A-HJ-NP-Z]{2}$/.test(batch)) throw new Error('批次前缀须为两位防混淆字符。');
  const monthly = readCount(options.get('--monthly'), batch);
  const lifetime = readCount(options.get('--lifetime'), batch);
  if (!monthly && !lifetime) throw new Error('请指定至少一张月卡或买断卡。\n' + USAGE);
  const secret = (options.get('--secret') ?? process.env.LICENSE_SIGNING_SECRET)?.trim() || randomBytes(32).toString('hex');
  if (/[\r\n]/.test(secret) || Buffer.byteLength(secret) < 32) throw new Error('LICENSE_SIGNING_SECRET 须为单行且至少 32 字节。');
  const { privateKey, publicKey } = loadKeyPair((options.get('--ed25519-private-key') ?? process.env.LICENSE_ED25519_PRIVATE_KEY)?.trim());
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).trim().replaceAll('\n', '\\n');
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).trim().replaceAll('\n', '\\n');
  const monthlyCodes = generateBatch('CVT-M', monthly, secret, batch);
  const lifetimeCodes = generateBatch('CVT-L', lifetime, secret, batch);
  const codes = [...monthlyCodes, ...lifetimeCodes];
  if (new Set(codes).size !== monthly + lifetime || !codes.every((code) => validateKey(code, secret))) {
    throw new Error('签发自检未通过。');
  }

  const hashes = codes.map((code) => ({
    sha256: createHash('sha256').update(code).digest('hex'),
    plan: code.startsWith('CVT-M-') ? 'monthly' : 'lifetime',
  }));
  const lines = (values) => values.length ? values.join('\n') + '\n' : '';
  const out = options.get('--out') ?? DEFAULT_OUT;
  const outputs = [];
  if (monthlyCodes.length > 0) {
    outputs.push(['16688-monthly-8.8.txt', monthlyCodes.join('\n')]);
  }
  if (lifetimeCodes.length > 0) {
    outputs.push(['16688-lifetime-28.8.txt', lifetimeCodes.join('\n')]);
  }
  outputs.push(
    ['issued-key-hashes.json', JSON.stringify(hashes, null, 2) + '\n'],
    ['server-env-secrets.env', lines([
      'LICENSE_SIGNING_SECRET=' + secret,
      'LICENSE_ED25519_PRIVATE_KEY=' + privatePem,
      'LICENSE_ED25519_PUBLIC_KEY=' + publicPem,
      'VITE_LICENSE_ED25519_PUBLIC_KEY=' + publicPem,
    ])],
    ['USAGE.txt', lines([
      '此目录包含可兑换卡密与签名私钥。严禁提交至 Git 或上传到共享存储。',
      '首次部署请将环境文件中的前三项配置到服务端，将 VITE_LICENSE_ED25519_PUBLIC_KEY 配置到前端构建环境。',
      '续发前请加载原有 LICENSE_SIGNING_SECRET 和 LICENSE_ED25519_PRIVATE_KEY，使用新的批次目录。',
      '用 admin-license-cli 的 verify-stock 检查库存，再将文本导入对应套餐，每行一张。',
      '开启发卡白名单时，先把 SHA-256 哈希清单导入服务端，再上架对应库存。',
      '部署与校验步骤见仓库 docs/LICENSE_AND_SHOP_OPERATIONS.md。',
    ])],
  );
  writeBatch(out, outputs);
  process.stdout.write('签发并自检通过：月卡 ' + monthly + ' 张，买断卡 ' + lifetime + ' 张。\n');
}

try {
  main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(error.message + '\n');
  process.exitCode = 1;
}
