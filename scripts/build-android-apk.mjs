/**
 * Zero-dependency Android APK builder for Paraglider Hours Tracker.
 *
 * Syncs ./public into android/app/src/main/assets/www and uses the standard
 * Android SDK CLI toolchain (aapt2, javac, d8, zipalign, apksigner) to compile,
 * package, align, and sign a sideloadable APK:
 *   dist/paraglider-hours-tracker-debug.apk
 *
 * Requires ANDROID_HOME / ANDROID_SDK_ROOT (defaults to /opt/android-sdk) and JDK 17+.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const ANDROID_MAIN = path.join(ROOT, 'android', 'app', 'src', 'main');
const ASSETS_WWW = path.join(ANDROID_MAIN, 'assets', 'www');
const BUILD_DIR = path.join(ROOT, 'android', 'build');
const DIST_DIR = path.join(ROOT, 'dist');

const SDK_ROOT =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  '/opt/android-sdk';

function pickHighestVersion(dirPath) {
  if (!fs.existsSync(dirPath)) return null;
  const entries = fs
    .readdirSync(dirPath)
    .filter((n) => !n.startsWith('.'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return entries[entries.length - 1] || null;
}

const buildToolsVer = pickHighestVersion(path.join(SDK_ROOT, 'build-tools'));
const platformVer =
  fs.existsSync(path.join(SDK_ROOT, 'platforms', 'android-35'))
    ? 'android-35'
    : pickHighestVersion(path.join(SDK_ROOT, 'platforms'));

if (!buildToolsVer || !platformVer) {
  console.error(`Android SDK build-tools or platforms not found under ${SDK_ROOT}`);
  process.exit(1);
}

const BUILD_TOOLS = path.join(SDK_ROOT, 'build-tools', buildToolsVer);
const ANDROID_JAR = path.join(SDK_ROOT, 'platforms', platformVer, 'android.jar');
const AAPT2 = path.join(BUILD_TOOLS, 'aapt2');
const D8 = path.join(BUILD_TOOLS, 'd8');
const ZIPALIGN = path.join(BUILD_TOOLS, 'zipalign');
const APKSIGNER = path.join(BUILD_TOOLS, 'apksigner');

function run(cmd, args, opts = {}) {
  execFileSync(cmd, args, { stdio: 'inherit', ...opts });
}

function listFilesRecursive(dir, ext = null) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full, ext));
    else if (!ext || entry.name.endsWith(ext)) out.push(full);
  }
  return out;
}

console.log(`Building Android APK using SDK ${platformVer} / build-tools ${buildToolsVer}...`);

// 1. Reset build dirs & copy shared web app ./public -> assets/www
fs.rmSync(BUILD_DIR, { recursive: true, force: true });
fs.rmSync(ASSETS_WWW, { recursive: true, force: true });
fs.mkdirSync(path.join(BUILD_DIR, 'res-compiled'), { recursive: true });
fs.mkdirSync(path.join(BUILD_DIR, 'gen'), { recursive: true });
fs.mkdirSync(path.join(BUILD_DIR, 'classes'), { recursive: true });
fs.mkdirSync(path.join(BUILD_DIR, 'dex'), { recursive: true });
fs.mkdirSync(DIST_DIR, { recursive: true });
fs.cpSync(PUBLIC_DIR, ASSETS_WWW, { recursive: true });

// 2. Compile Android resources with aapt2
const flatZip = path.join(BUILD_DIR, 'res-compiled', 'resources.zip');
run(AAPT2, [
  'compile',
  '--dir',
  path.join(ANDROID_MAIN, 'res'),
  '-o',
  flatZip,
]);

// 3. Link resources + manifest + bundled web assets into base APK & generate R.java
const unsignedApk = path.join(BUILD_DIR, 'unsigned.apk');
run(AAPT2, [
  'link',
  '-I',
  ANDROID_JAR,
  '--manifest',
  path.join(ANDROID_MAIN, 'AndroidManifest.xml'),
  '-A',
  path.join(ANDROID_MAIN, 'assets'),
  '--java',
  path.join(BUILD_DIR, 'gen'),
  '-o',
  unsignedApk,
  flatZip,
]);

// 4. Compile Java sources + generated R.java targeting Java 11 bytecode for d8
const javaFiles = [
  ...listFilesRecursive(path.join(ANDROID_MAIN, 'java'), '.java'),
  ...listFilesRecursive(path.join(BUILD_DIR, 'gen'), '.java'),
];
run('javac', [
  '--release',
  '11',
  '-classpath',
  ANDROID_JAR,
  '-d',
  path.join(BUILD_DIR, 'classes'),
  ...javaFiles,
]);

// 5. Convert .class files into classes.dex via d8
const classFiles = listFilesRecursive(path.join(BUILD_DIR, 'classes'), '.class');
run(D8, [
  '--min-api',
  '26',
  '--lib',
  ANDROID_JAR,
  '--output',
  path.join(BUILD_DIR, 'dex'),
  ...classFiles,
]);

// 6. Add classes.dex into unsigned.apk (stored in APK root)
run('jar', ['-uf', unsignedApk, '-C', path.join(BUILD_DIR, 'dex'), 'classes.dex']);

// 7. Align APK with zipalign
const alignedApk = path.join(BUILD_DIR, 'aligned.apk');
run(ZIPALIGN, ['-f', '-p', '4', unsignedApk, alignedApk]);

// 8. Create a local debug signing keystore if none is provided via env
const keystorePath =
  process.env.ANDROID_KEYSTORE_PATH || path.join(BUILD_DIR, 'debug.keystore');
const keyAlias = process.env.ANDROID_KEY_ALIAS || 'winghoursdebug';
const storePass = process.env.ANDROID_KEYSTORE_PASS || 'android';

if (!fs.existsSync(keystorePath)) {
  run('keytool', [
    '-genkeypair',
    '-v',
    '-keystore',
    keystorePath,
    '-alias',
    keyAlias,
    '-keyalg',
    'RSA',
    '-keysize',
    '2048',
    '-validity',
    '10000',
    '-storepass',
    storePass,
    '-keypass',
    storePass,
    '-dname',
    'CN=Paraglider Hours Tracker Debug, O=ParagliderHoursTracker, C=US',
  ]);
}

// 9. Sign APK with apksigner and verify signature
const finalApk = path.join(DIST_DIR, 'paraglider-hours-tracker-debug.apk');
run(APKSIGNER, [
  'sign',
  '--ks',
  keystorePath,
  '--ks-key-alias',
  keyAlias,
  '--ks-pass',
  `pass:${storePass}`,
  '--key-pass',
  `pass:${storePass}`,
  '--out',
  finalApk,
  alignedApk,
]);
run(APKSIGNER, ['verify', '--verbose', finalApk]);

const sizeKb = (fs.statSync(finalApk).size / 1024).toFixed(1);
console.log(`\nBuilt & verified sideloadable APK: ${finalApk} (${sizeKb} KB)`);
