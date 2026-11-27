import { createHash, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';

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

function writeBatch(dir, outputs) {
  const created = [];
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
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
