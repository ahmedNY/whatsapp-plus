import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.0';
const NODE_DOWNLOAD_VERSION = process.env.WHATSAPP_PLUS_NODE_VERSION || 'v22.14.0';

const archArg = process.argv.find((a) => a.startsWith('--arch='));
const requestedArch = archArg ? archArg.split('=')[1] : 'x64';
const targetArches =
  requestedArch === 'all' ? ['x64', 'arm64'] : [requestedArch === 'arm64' ? 'arm64' : 'x64'];

const releaseDir = path.join(root, 'release');
const runtimeCacheDir = path.join(root, 'build', 'runtime-cache');

function readPeArch(exePath) {
  const fd = fs.openSync(exePath, 'r');
  try {
    const header = Buffer.alloc(64);
    fs.readSync(fd, header, 0, 64, 0);
    const peOffset = header.readUInt32LE(0x3c);
    const machineBuf = Buffer.alloc(6);
    fs.readSync(fd, machineBuf, 0, 6, peOffset);
    const machine = machineBuf.readUInt16LE(4);
    if (machine === 0x8664) return 'x64';
    if (machine === 0xaa64) return 'arm64';
    if (machine === 0x014c) return 'x86';
    return 'unknown';
  } finally {
    fs.closeSync(fd);
  }
}

async function resolveNodeExeForArch(arch) {
  if (process.env.WHATSAPP_PLUS_NODE_EXE && fs.existsSync(process.env.WHATSAPP_PLUS_NODE_EXE)) {
    const detected = readPeArch(process.env.WHATSAPP_PLUS_NODE_EXE);
    if (detected === arch) return process.env.WHATSAPP_PLUS_NODE_EXE;
  }

  if (readPeArch(process.execPath) === arch) {
    return process.execPath;
  }

  fs.mkdirSync(runtimeCacheDir, { recursive: true });
  const cached = path.join(runtimeCacheDir, `node-${NODE_DOWNLOAD_VERSION}-${arch}.exe`);
  if (fs.existsSync(cached) && readPeArch(cached) === arch) {
    return cached;
  }

  const url = `https://nodejs.org/dist/${NODE_DOWNLOAD_VERSION}/win-${arch}/node.exe`;
  console.log(`[MSI] Downloading official Node.js ${NODE_DOWNLOAD_VERSION} (${arch}) from ${url}...`);
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${resp.status}`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  const tmp = `${cached}.tmp`;
  fs.writeFileSync(tmp, buf);
  if (readPeArch(tmp) !== arch) {
    fs.rmSync(tmp, { force: true });
    throw new Error(`Downloaded binary from ${url} did not match expected arch ${arch}`);
  }
  fs.renameSync(tmp, cached);
  return cached;
}

console.log(`[MSI] Building project & injected browser script...`);
execFileSync(process.execPath, [path.join(root, 'scripts', 'build.mjs')], {
  cwd: root,
  stdio: 'inherit',
});

const cscExe = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
].find((p) => fs.existsSync(p));
if (!cscExe) {
  throw new Error('Could not find .NET Framework csc.exe to compile WhatsAppPlus.exe launcher');
}

for (const arch of targetArches) {
  const stagingDir = path.join(releaseDir, `staging-${arch}`);
  const msiOut = path.join(
    releaseDir,
    arch === 'x64'
      ? `WhatsAppPlus-${version}-x64-arm64.msi`
      : `WhatsAppPlus-${version}-${arch}.msi`
  );

  const nodeExeSource = await resolveNodeExeForArch(arch);

  fs.rmSync(stagingDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
  fs.mkdirSync(path.join(stagingDir, 'app', 'traybin'), { recursive: true });
  fs.mkdirSync(path.join(stagingDir, 'dist', 'injected'), { recursive: true });
  fs.mkdirSync(path.join(stagingDir, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(stagingDir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(stagingDir, 'runtime'), { recursive: true });

  console.log(`[MSI:${arch}] Bundling self-contained Node runtime app (CJS)...`);
  await esbuild.build({
    entryPoints: [path.join(root, 'src', 'index.ts')],
    outfile: path.join(stagingDir, 'app', 'whatsapp-plus.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: ['node22'],
    minify: true,
    sourcemap: false,
    banner: {
      js: 'var __importMetaUrl = require("url").pathToFileURL(__filename).href;',
    },
    define: {
      'import.meta.url': '__importMetaUrl',
    },
  });

  const copyPairs = [
    [
      path.join(root, 'node_modules', 'systray2', 'traybin', 'tray_windows_release.exe'),
      path.join(stagingDir, 'app', 'traybin', 'tray_windows_release.exe'),
    ],
    [
      path.join(root, 'dist', 'injected', 'whatsapp-mod.js'),
      path.join(stagingDir, 'dist', 'injected', 'whatsapp-mod.js'),
    ],
    [path.join(root, 'assets', 'icon.ico'), path.join(stagingDir, 'assets', 'icon.ico')],
    [
      path.join(root, 'scripts', 'launch-hidden.vbs'),
      path.join(stagingDir, 'scripts', 'launch-hidden.vbs'),
    ],
    [
      path.join(root, 'scripts', 'launch-all.vbs'),
      path.join(stagingDir, 'scripts', 'launch-all.vbs'),
    ],
    [
      path.join(root, 'scripts', 'launch-all.ps1'),
      path.join(stagingDir, 'scripts', 'launch-all.ps1'),
    ],
    [
      path.join(root, 'scripts', 'stop-tray.ps1'),
      path.join(stagingDir, 'scripts', 'stop-tray.ps1'),
    ],
    [path.join(root, 'README.md'), path.join(stagingDir, 'README.md')],
    [path.join(root, '.env.example'), path.join(stagingDir, '.env.example')],
    [nodeExeSource, path.join(stagingDir, 'runtime', 'node.exe')],
  ];

  for (const [src, dst] of copyPairs) {
    if (!fs.existsSync(src)) {
      throw new Error(`Missing required staging file: ${src}`);
    }
    fs.copyFileSync(src, dst);
  }

  const launcherExe = path.join(stagingDir, 'WhatsAppPlus.exe');
  console.log(`[MSI:${arch}] Compiling native AnyCPU WhatsAppPlus.exe launcher...`);
  execFileSync(
    cscExe,
    [
      '/nologo',
      '/optimize+',
      '/target:winexe',
      '/platform:anycpu',
      `/win32icon:${path.join(root, 'assets', 'icon.ico')}`,
      `/out:${launcherExe}`,
      path.join(root, 'installer', 'WhatsAppPlusLauncher.cs'),
    ],
    { cwd: root, stdio: 'inherit' }
  );

  console.log(`[MSI:${arch}] Compiling WiX v5 MSI (${arch}) -> ${msiOut}...`);
  execFileSync(
    'dotnet',
    [
      'wix',
      'build',
      path.join(root, 'installer', 'WhatsAppPlus.wxs'),
      '-arch',
      arch,
      '-d',
      `StagingDir=${stagingDir}`,
      '-d',
      `Version=${version}.0`,
      '-o',
      msiOut,
    ],
    { cwd: root, stdio: 'inherit' }
  );

  const stats = fs.statSync(msiOut);
  console.log(
    `[MSI:${arch}] Built distributable MSI: ${msiOut} (${(stats.size / (1024 * 1024)).toFixed(2)} MB)`
  );
}
