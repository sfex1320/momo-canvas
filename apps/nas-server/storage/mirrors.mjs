import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { lstat, readdir, readFile, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { check, directory, exclusive, receive, recoverDirectory, regular, sendFile, validName } from './files.mjs';

/** 内置镜像文件中文注释目录：让所有用户和管理员一眼看懂每个引擎/模型文件的用途 */
const MIRROR_CATALOG = [
  {
    match: /momo-local-bridge\.exe$/i,
    title: 'Windows 本机算力桥接引擎',
    category: 'bridge',
    description: '打通网页版与您本机显卡、绿色 Python 和 ComfyUI，开启本地 GPU 超分与离线加速。',
  },
  {
    match: /config\.example\.json$/i,
    title: '本机算力桥配置模板',
    category: 'bridge',
    description: '用于自定义允许连接的网页来源与本地端口；使用「一键启动包」会自动生成，无需手改。',
  },
  {
    match: /启动说明\.txt$/i,
    title: '本机算力桥中文使用说明',
    category: 'bridge',
    description: '包含本机算力桥启动、配对和常见排查步骤说明。',
  },
  {
    match: /4xLocalSRPhoto_PULSE/i,
    title: '4 倍照片超清放大模型（PULSE 轻量版）',
    category: 'model',
    description: '本地 GPU DirectML 4 倍超分模型，体积轻巧（约 2.4 MB），适合日常图片与海报极速清晰放大。',
  },
  {
    match: /ffdnet-color/i,
    title: '结构保护彩色去噪模型（FFDNet 轻量版）',
    category: 'model',
    description: 'v0.4.1 随本地放大自动启用的轻量彩色去噪模型（约 3.26 MB，MIT），受 5×5 双保险噪声门控保护，对干净原图零变动、对加噪图去除随机彩噪并保住毛孔/发丝/云山层次；缺失时自动安全跳过不阻断超分。',
  },
  {
    match: /1xDeJPG_realplksr/i,
    title: 'JPEG 压缩噪点与伪影去除模型',
    category: 'model',
    description: '1 倍无损画质修复模型，专门去除网图/截图的压缩块、马赛克与文字边缘毛刺。',
  },
  {
    match: /4xFaceUpDAT/i,
    title: '人脸皮肤纹理与五官质感增强模型',
    category: 'model',
    description: '配合 VOSR 超分进行人像皮肤微纹理回贴，让人物特写放大后毛孔与发丝更自然不塑料。',
  },
  {
    match: /scrfd_2\.5g_bnkps/i,
    title: '人脸区域与五官关键点检测模型',
    category: 'model',
    description: '人像超分与质感增强时自动定位五官区域，精准保护眼睛/嘴唇不变形。',
  },
];

function describeMirror(relativePath) {
  const hit = MIRROR_CATALOG.find(entry => entry.match.test(relativePath));
  if (hit) return { title: hit.title, category: hit.category, description: hit.description };
  if (/\.onnx$/i.test(relativePath)) {
    return { title: relativePath.split('/').pop(), category: 'model', description: '本地 ONNX 视觉推理模型（可供本机 GPU DirectML 离线调用）。' };
  }
  if (/\.exe$|\.msi$|\.zip$|\.7z$/i.test(relativePath)) {
    return { title: relativePath.split('/').pop(), category: 'runtime', description: '本地运行环境或工具离线安装包（优先从当前 NAS 满速拉取）。' };
  }
  return { title: relativePath.split('/').pop(), category: 'other', description: 'NAS 本地优先镜像缓存文件。' };
}

/** 标准 CRC32 查找表（零依赖原生 ZIP Store 打包器，Windows 双击原生直接解压） */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 将若干 { name, data: Buffer } 打包为标准无压缩 ZIP（UTF-8 文件名支持中文，零外部依赖） */
function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const dataBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const crc = crc32(dataBuf);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 flag
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, dataBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + dataBuf.length;
  }
  const centralSize = centrals.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, ...centrals, end]);
}

async function scan(ctx, dir, prefix, withHashes) {
  await recoverDirectory(ctx.db, dir);
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!validName(entry.name)) continue;
    const relative = prefix + entry.name;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...await scan(ctx, path, relative + '/', withHashes));
      continue;
    }
    if (!entry.isFile()) continue;
    const stat = await lstat(path, { bigint: true });
    const item = { path: relative, size: Number(stat.size) };
    if (withHashes) {
      const stamp = [stat.dev, stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs].join('-');
      let hash = ctx.db.prepare('SELECT sha256 FROM mirror_hashes WHERE path=? AND stamp=?').get(relative, stamp)?.sha256;
      if (!hash) {
        const file = await regular(path);
        try {
          const digest = createHash('sha256');
          for await (const chunk of file.createReadStream()) digest.update(chunk);
          hash = digest.digest('hex');
        } finally { await file.close(); }
        ctx.db.prepare('INSERT OR REPLACE INTO mirror_hashes VALUES(?,?,?)').run(relative, stamp, hash);
      }
      item.sha256 = hash;
      item.url = '/api/mirrors/' + relative.split('/').map(encodeURIComponent).join('/');
    }
    result.push(item);
  }
  return result;
}

function partsFor(parts) {
  check(parts.length && parts.length <= 16 && parts.every(validName), 400, '镜像文件路径无效。');
  check(!['manifest', 'bundle', 'quick-setup', 'quick-launcher', 'dl-bridge'].includes(parts[0]), 400, '该名称已保留给系统接口。');
  return parts;
}

function signBridgeDownload(masterKey, exp) {
  return createHmac('sha256', masterKey).update('momo-bridge-dl-v1:' + exp).digest('base64url');
}

export async function mirrors(ctx, config) {
  const { req, parts, user } = ctx;
  const admin = parts[1] === 'admin';
  if (admin) check(user?.role === 'admin', 403, '仅管理员可管理镜像。');
  const names = parts.slice(admin ? 3 : 2);
  const root = await directory(ctx.options.dataDir, ['mirrors'], true);
  const budget = Math.min(config.nasMirror.storageBudgetGb * 1024 ** 3,
    ctx.options.mirrorBudgetBytes ?? Infinity);
  const key = root;
  if (req.method === 'GET' && ((admin && !names.length) || (!admin && names.join('/') === 'manifest'))) {
    const files = await exclusive(key, () => scan(ctx, root, '', true));
    const usedBytes = files.reduce((sum, item) => sum + item.size, 0);
    const catalog = Object.fromEntries(files.map(item => [item.path, describeMirror(item.path)]));
    return ctx.json(200, { ...(admin ? {} : config), files, catalog, usedBytes, budgetBytes: budget });
  }
  if (!admin && req.method === 'GET' && names.join('/') === 'bundle') {
    const url = new URL(req.url, 'http://localhost');
    const scope = url.searchParams.get('scope') || 'all';
    const files = await exclusive(key, () => scan(ctx, root, '', false));
    const picked = files.filter(f => {
      if (scope === 'models') return f.path.startsWith('models/') || /\.onnx$/i.test(f.path);
      if (scope === 'bridge') return f.path.startsWith('local-bridge/');
      return true;
    });
    check(picked.length > 0, 404, '当前分类下尚无镜像文件可打包。');
    const totalSize = picked.reduce((s, f) => s + f.size, 0);
    check(totalSize <= 512 * 1024 * 1024, 413, '单次打包超过 512 MB 上限，请按分类或单文件下载。');
    const entries = [];
    const readmeLines = [
      'MOMO 智能画布 — NAS 本地优先镜像离线包',
      '==========================================',
      '',
      '包含文件及中文用途说明：',
      ...picked.map(f => {
        const meta = describeMirror(f.path);
        return `- ${f.path}（${(f.size / 1024 / 1024).toFixed(2)} MB）\n  用途：${meta.title} — ${meta.description}`;
      }),
      '',
      '模型默认目录：%APPDATA%\\MOMO\\models\\',
      '本机算力桥目录：任意目录解压后双击运行即可。',
    ];
    entries.push({ name: '中文用途说明.txt', data: Buffer.from(readmeLines.join('\r\n'), 'utf8') });
    for (const f of picked) {
      const data = await readFile(join(root, ...f.path.split('/')));
      entries.push({ name: f.path, data });
    }
    const zip = buildZip(entries);
    const filename = scope === 'models' ? 'MOMO-本地超清与视觉模型离线包.zip' : scope === 'bridge' ? 'MOMO-本机算力桥接包.zip' : 'MOMO-NAS完整镜像离线包.zip';
    ctx.res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': zip.length,
      'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    });
    return ctx.res.end(zip);
  }
  if (!admin && ['GET', 'HEAD'].includes(req.method) && names[0] === 'dl-bridge' && names.length === 2) {
    const match = /^(\d{10,16})\.([\w-]{43})$/.exec(names[1]);
    check(match && Number(match[1]) > Date.now(), 403, '下载链接已过期，请在网页端重新点击一键启动获取最新链接。');
    const expected = signBridgeDownload(ctx.masterKey, match[1]);
    check(timingSafeEqual(Buffer.from(match[2]), Buffer.from(expected)), 403, '下载签名无效。');
    return sendFile(ctx, join(root, 'local-bridge', 'momo-local-bridge.exe'), 'application/octet-stream');
  }
  if (!admin && req.method === 'GET' && names.join('/') === 'quick-launcher') {
    const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'canvas.jinpengi.site:8118').split(',')[0].trim();
    const currentOrigin = `${proto}://${host}`;
    const bridgeExePath = join(root, 'local-bridge', 'momo-local-bridge.exe');
    try { await lstat(bridgeExePath); } catch { check(false, 404, 'NAS 镜像库尚未上传 momo-local-bridge.exe，请联系管理员上传。'); }
    const exp = String(Date.now() + 15 * 60 * 1000);
    const sig = signBridgeDownload(ctx.masterKey, exp);
    const dlUrl = `${currentOrigin}/api/mirrors/dl-bridge/${exp}.${sig}`;
    const cmdScript = [
      '@echo off',
      'chcp 65001 >nul',
      'title MOMO 本机算力桥接引擎 · 一键免解压启动',
      'echo ==========================================================',
      'echo   MOMO 智能画布 · Windows 本机算力桥接引擎 一键免解压启动',
      'echo ==========================================================',
      'echo.',
      'set "CFG_DIR=%APPDATA%\\momo-local-bridge"',
      'set "BIN_DIR=%LOCALAPPDATA%\\MOMO\\local-bridge"',
      'set "EXE_PATH=%BIN_DIR%\\momo-local-bridge.exe"',
      'if not exist "%CFG_DIR%" mkdir "%CFG_DIR%"',
      'if not exist "%BIN_DIR%" mkdir "%BIN_DIR%"',
      'echo [1/3] 正在写入端口 14310 与网站白名单配置...',
      `> "%CFG_DIR%\\config.json" echo {"port":14310,"allowedOrigins":["${currentOrigin}","http://localhost:5173","http://127.0.0.1:5173"]}`,
      'if exist "%EXE_PATH%" (',
      '  echo [2/3] 已检测到本机引擎，无需重复下载！',
      ') else (',
      '  echo [2/3] 正在从群晖 NAS 满速下载本机算力引擎（约 5.8 MB）...',
      `  curl.exe -fL --progress-bar "${dlUrl}" -o "%EXE_PATH%"`,
      '  if errorlevel 1 (',
      '    echo 下载失败，请检查网络或回到网页重新点击一键启动。',
      '    pause',
      '    exit /b 1',
      '  )',
      ')',
      'echo [3/3] 正在启动本机算力引擎（监听 127.0.0.1:14310）...',
      'echo       网页端将自动感应上线，请将下方 6 位配对码填入网页即可！',
      'echo.',
      '"%EXE_PATH%"',
      'pause',
    ].join('\r\n');
    const buf = Buffer.from(cmdScript, 'utf8');
    const filename = 'MOMO-一键安装并启动本机算力.cmd';
    ctx.res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': buf.length,
      'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    });
    return ctx.res.end(buf);
  }
  if (!admin && req.method === 'GET' && names.join('/') === 'quick-setup') {
    const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'canvas.jinpengi.site:8118').split(',')[0].trim();
    const currentOrigin = `${proto}://${host}`;
    const bridgeExePath = join(root, 'local-bridge', 'momo-local-bridge.exe');
    let exeBuf;
    try { exeBuf = await readFile(bridgeExePath); } catch { check(false, 404, 'NAS 镜像库尚未上传 momo-local-bridge.exe，请联系管理员在镜像中心上传。'); }
    const cfg = JSON.stringify({
      port: 14310,
      allowedOrigins: [currentOrigin, 'http://localhost:5173', 'http://127.0.0.1:5173'],
    }, null, 2);
    const bat = [
      '@echo off',
      'chcp 65001 >nul',
      'title MOMO 本机算力桥接引擎（自动配置）',
      'echo ======================================================',
      'echo   MOMO 智能画布 · Windows 本机算力桥接引擎 一键启动',
      'echo ======================================================',
      'echo.',
      'set "CFG_DIR=%APPDATA%\\momo-local-bridge"',
      'if not exist "%CFG_DIR%" mkdir "%CFG_DIR%"',
      'copy /Y "%~dp0config.json" "%CFG_DIR%\\config.json" >nul',
      `echo [1/2] 已自动写入端口 14310 与可信网站白名单：${currentOrigin}`,
      'echo [2/2] 正在启动本机算力引擎，请保持本窗口运行...',
      'echo       网页端将自动检测本机引擎，请将下方 6 位配对码填入网页即可完成绑定！',
      'echo.',
      '"%~dp0momo-local-bridge.exe"',
      'pause',
    ].join('\r\n');
    const zip = buildZip([
      { name: 'momo-local-bridge.exe', data: exeBuf },
      { name: 'config.json', data: Buffer.from(cfg, 'utf8') },
      { name: '双击一键启动本机算力.bat', data: Buffer.from(bat, 'utf8') },
      { name: '使用说明.txt', data: Buffer.from(`1. 解压本压缩包到任意文件夹。\r\n2. 双击「双击一键启动本机算力.bat」。\r\n3. 脚本会自动写入 ${currentOrigin} 的连接授权并启动本机算力引擎。\r\n4. 回到浏览器，网页会自动检测到引擎上线，输入窗口里的 6 位配对码即可永久记住绑定。\r\n`, 'utf8') },
    ]);
    const filename = 'MOMO-一键配置本机算力.zip';
    ctx.res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': zip.length,
      'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    });
    return ctx.res.end(zip);
  }
  if (admin && req.method === 'POST' && names.join('/') === 'upload') {
    const relative = new URL(req.url, 'http://localhost').searchParams.get('path');
    const target = partsFor((relative ?? '').split('/'));
    const sha256 = req.headers['x-content-sha256']?.toLowerCase();
    const declared = req.headers['x-file-size'] ?? req.headers['content-length'];
    const size = Number(declared);
    check(/^[a-f0-9]{64}$/.test(sha256 ?? '') && /^\d+$/.test(declared ?? '') &&
      Number.isSafeInteger(size), 400, '请提供文件字节数和 SHA-256。');
    return exclusive(key, async () => {
      const used = (await scan(ctx, root, '', false)).reduce((sum, item) => sum + item.size, 0);
      const parent = await directory(root, target.slice(0, -1), true);
      const path = join(parent, target.at(-1));
      let oldSize = 0;
      try {
        const old = await lstat(path);
        check(old.isFile(), 400, '目标不是普通文件。');
        oldSize = old.size;
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      check(used - oldSize + size <= budget, 413, '镜像缓存空间不足。');
      const staging = await receive(req, parent, size, { size, sha256 });
      try { await rename(staging.path, path); }
      catch (error) { await unlink(staging.path); throw error; }
      ctx.json(201, { path: relative, size, sha256 });
    });
  }
  const target = partsFor(names);
  const parent = await directory(root, target.slice(0, -1), false);
  const path = join(parent, target.at(-1));
  if (admin && req.method === 'DELETE') {
    return exclusive(key, async () => {
      check((await lstat(path)).isFile(), 404, '镜像文件不存在。');
      await unlink(path);
      ctx.db.prepare('DELETE FROM mirror_hashes WHERE path=?').run(target.join('/'));
      ctx.json(200, { deleted: true });
    });
  }
  check(!admin && ['GET', 'HEAD'].includes(req.method), 405, '请求方式不支持。');
  return sendFile(ctx, path);
}


