import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

import { log, toolsRoot } from './lib.mjs';

const ANDROID_PLATFORM = 'android-36';
const ANDROID_BUILD_TOOLS = '36.0.0';
const COMMANDLINE_TOOLS_REVISION = '11076708';
const COMMANDLINE_TOOLS_URLS = {
  win32: `https://dl.google.com/android/repository/commandlinetools-win-${COMMANDLINE_TOOLS_REVISION}_latest.zip`,
  linux: `https://dl.google.com/android/repository/commandlinetools-linux-${COMMANDLINE_TOOLS_REVISION}_latest.zip`,
  darwin: `https://dl.google.com/android/repository/commandlinetools-mac-${COMMANDLINE_TOOLS_REVISION}_latest.zip`
};

function fileExists(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function dirExists(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function quoteWindowsArg(value) {
  if (!/[\s"&|<>^()%!;]/.test(value)) return value;
  return `"${value.replaceAll('"', '\\"')}"`;
}

function runTool(file, args, options = {}) {
  const env = options.env ?? process.env;
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(file)) {
    const comspec = process.env.ComSpec || 'cmd.exe';
    const commandLine = ['call', quoteWindowsArg(file), ...args.map(quoteWindowsArg)].join(' ');
    return spawnSync(comspec, ['/d', '/s', '/c', commandLine], {
      cwd: options.cwd,
      env,
      input: options.input,
      encoding: options.stdio === 'inherit' ? undefined : 'utf8',
      stdio: options.stdio === 'inherit' ? ['inherit', 'inherit', 'inherit'] : ['pipe', 'pipe', 'pipe'],
      timeout: options.timeout,
      windowsHide: true,
      maxBuffer: 32 * 1024 * 1024
    });
  }
  return spawnSync(file, args, {
    cwd: options.cwd,
    env,
    input: options.input,
    encoding: options.stdio === 'inherit' ? undefined : 'utf8',
    stdio: options.stdio === 'inherit' ? ['inherit', 'inherit', 'inherit'] : ['pipe', 'pipe', 'pipe'],
    timeout: options.timeout,
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024
  });
}

function describeFailure(result) {
  if (result.error) return result.error.message;
  const output = `${result.stderr || ''}\n${result.stdout || ''}`.trim();
  if (!output) return `exit code ${result.status ?? 'unknown'}`;
  return output.slice(-2000);
}

function findJava() {
  const javaName = process.platform === 'win32' ? 'java.exe' : 'java';
  const javaCommand = process.env.JAVA_HOME
    ? path.join(process.env.JAVA_HOME, 'bin', javaName)
    : 'java';
  const probe = spawnSync(javaCommand, ['-version'], { encoding: 'utf8', windowsHide: true });
  if (probe.error || probe.status !== 0) {
    throw new Error(`JDK 17 is required, but java could not be run. Install JDK 17 and set JAVA_HOME.`);
  }
  const text = `${probe.stderr || ''}\n${probe.stdout || ''}`;
  const match = text.match(/version "(\d+)(?:\.(\d+))?/);
  const major = match ? (Number(match[1]) === 1 ? Number(match[2]) : Number(match[1])) : null;
  if (!major || major < 17) {
    throw new Error(`JDK 17 or newer is required; found ${match ? match[0] : 'an unknown version'}.`);
  }

  let javaHome = process.env.JAVA_HOME || null;
  let javaExecutable = javaCommand;
  if (!javaHome) {
    const locator = process.platform === 'win32' ? 'where' : 'which';
    const located = spawnSync(locator, ['java'], { encoding: 'utf8', windowsHide: true });
    if (located.status === 0) {
      const first = (located.stdout || '').split(/\r?\n/).map((line) => line.trim()).find(Boolean);
      if (first) {
        let resolved = first;
        try {
          resolved = fs.realpathSync(first);
        } catch {
          // Keep the reported path.
        }
        javaExecutable = resolved;
        javaHome = path.dirname(path.dirname(resolved));
      }
    }
  }
  return { javaHome, javaExecutable, major, firstLine: text.trim().split(/\r?\n/)[0] };
}

function sdkLooksReady(sdkDir) {
  const adb = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const aapt2 = process.platform === 'win32' ? 'aapt2.exe' : 'aapt2';
  return (
    fileExists(path.join(sdkDir, 'platforms', ANDROID_PLATFORM, 'android.jar')) &&
    fileExists(path.join(sdkDir, 'build-tools', ANDROID_BUILD_TOOLS, aapt2)) &&
    fileExists(path.join(sdkDir, 'platform-tools', adb))
  );
}

function findSdkManagerDir(sdkDir) {
  const candidates = [path.join(sdkDir, 'cmdline-tools', 'latest')];
  const cmdlineToolsDir = path.join(sdkDir, 'cmdline-tools');
  if (dirExists(cmdlineToolsDir)) {
    for (const entry of fs.readdirSync(cmdlineToolsDir)) {
      if (entry !== 'latest') candidates.push(path.join(cmdlineToolsDir, entry));
    }
  }
  return candidates.find((dir) => fileExists(path.join(dir, 'lib', 'sdkmanager-classpath.jar'))) ?? null;
}

async function downloadFile(url, destination) {
  log(`downloading Android command-line tools from ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed with HTTP ${response.status}: ${url}`);
  }
  const total = Number(response.headers.get('content-length') || 0);
  const stream = fs.createWriteStream(destination);
  let received = 0;
  let lastReport = Date.now();
  let streamError = null;
  stream.on('error', (error) => {
    streamError = error;
  });
  try {
    for await (const chunk of response.body) {
      if (streamError) throw streamError;
      received += chunk.byteLength;
      if (!stream.write(Buffer.from(chunk))) {
        await once(stream, 'drain');
      }
      if (Date.now() - lastReport > 5000) {
        const suffix = total ? ` / ${(total / 1048576).toFixed(1)} MiB` : '';
        log(`downloaded ${(received / 1048576).toFixed(1)}${suffix}`);
        lastReport = Date.now();
      }
    }
    if (received === 0) {
      throw new Error('Download returned no bytes.');
    }
    if (total && received !== total) {
      log(`note: downloaded ${received} bytes while Content-Length reported ${total}; verifying archive contents`);
    }
    await new Promise((resolve, reject) => {
      stream.end(() => {
        if (streamError) reject(streamError);
        else resolve();
      });
    });
  } catch (error) {
    stream.destroy();
    throw error;
  }
  log(`downloaded ${(received / 1048576).toFixed(1)} MiB`);
}

function extractZip(zipPath, destination) {
  let result = spawnSync('tar', ['-xf', zipPath, '-C', destination], { encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) {
    const fallback = spawnSync('unzip', ['-q', zipPath, '-d', destination], { encoding: 'utf8', windowsHide: true });
    if (fallback.error || fallback.status !== 0) {
      throw new Error(`Could not extract ${zipPath}. tar: ${describeFailure(result)}; unzip: ${describeFailure(fallback)}`);
    }
  }
}

async function installCommandLineTools(sdkDir) {
  const url = COMMANDLINE_TOOLS_URLS[process.platform];
  if (!url) {
    throw new Error(`No Android command-line tools download is configured for ${process.platform}.`);
  }
  const downloadsDir = path.join(toolsRoot(), 'downloads');
  fs.mkdirSync(downloadsDir, { recursive: true });
  const zipPath = path.join(downloadsDir, `commandlinetools-${COMMANDLINE_TOOLS_REVISION}-${process.platform}.zip`);
  const zipTmp = `${zipPath}.part-${process.pid}`;
  try {
    await downloadFile(url, zipTmp);
    fs.renameSync(zipTmp, zipPath);
  } catch (error) {
    try {
      fs.rmSync(zipTmp, { force: true });
    } catch {
      // Ignore.
    }
    if (!fileExists(zipPath)) throw error;
    log(`reusing previously downloaded ${zipPath}`);
  }

  const extractDir = fs.mkdtempSync(path.join(downloadsDir, `extract-${process.pid}-`));
  try {
    extractZip(zipPath, extractDir);
    const source = path.join(extractDir, 'cmdline-tools');
    if (!dirExists(path.join(source, 'bin'))) {
      throw new Error('The downloaded Android command-line tools archive had an unexpected layout.');
    }
    const targetRoot = path.join(sdkDir, 'cmdline-tools');
    const target = path.join(targetRoot, 'latest');
    fs.mkdirSync(targetRoot, { recursive: true });
    fs.rmSync(target, { recursive: true, force: true });
    try {
      fs.renameSync(source, target);
    } catch {
      fs.cpSync(source, target, { recursive: true });
    }
    if (process.platform !== 'win32') {
      const binDir = path.join(target, 'bin');
      for (const entry of fs.readdirSync(binDir)) {
        const fullPath = path.join(binDir, entry);
        if (fileExists(fullPath)) fs.chmodSync(fullPath, 0o755);
      }
    }
  } finally {
    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.rmSync(zipPath, { force: true });
  }
}

function runSdkManager(javaExecutable, sdkManagerDir, sdkDir, args, env) {
  const classpath = path.join(sdkManagerDir, 'lib', 'sdkmanager-classpath.jar');
  const fullArgs = [
    `-Dcom.android.sdklib.toolsdir=${sdkManagerDir}`,
    '-classpath',
    classpath,
    'com.android.sdklib.tool.sdkmanager.SdkManagerCli',
    `--sdk_root=${sdkDir}`,
    ...args
  ];
  const result = runTool(javaExecutable, fullArgs, {
    env,
    input: 'y\n'.repeat(64),
    timeout: 20 * 60 * 1000
  });
  if (result.error || result.status !== 0) {
    throw new Error(`sdkmanager ${args.join(' ')} failed: ${describeFailure(result)}`);
  }
}

async function ensureAndroidSdk(java) {
  const sharedSdk = path.join(toolsRoot(), 'android-sdk');
  const envSdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '';
  const candidates = [];
  if (envSdk) candidates.push(path.resolve(envSdk));
  candidates.push(sharedSdk);

  for (const candidate of candidates) {
    if (sdkLooksReady(candidate)) {
      log(`using existing Android SDK at ${candidate}`);
      return candidate;
    }
  }

  const writableEnvSdk = envSdk && dirExists(envSdk);
  const sdkDir = writableEnvSdk ? path.resolve(envSdk) : sharedSdk;
  fs.mkdirSync(sdkDir, { recursive: true });

  let sdkManagerDir = findSdkManagerDir(sdkDir);
  if (!sdkManagerDir) {
    log(`installing Android command-line tools into ${sdkDir}`);
    await installCommandLineTools(sdkDir);
    sdkManagerDir = findSdkManagerDir(sdkDir);
  }
  if (!sdkManagerDir) {
    throw new Error(`Android command-line tools were not found under ${sdkDir} after installation.`);
  }

  const env = { ...process.env };
  if (java.javaHome) {
    env.JAVA_HOME = java.javaHome;
    env.PATH = `${path.join(java.javaHome, 'bin')}${path.delimiter}${env.PATH || ''}`;
  }

  log('accepting Android SDK licenses');
  runSdkManager(java.javaExecutable, sdkManagerDir, sdkDir, ['--licenses'], env);
  log(`installing Android SDK packages (${ANDROID_PLATFORM}, build-tools ${ANDROID_BUILD_TOOLS}, platform-tools)`);
  runSdkManager(
    java.javaExecutable,
    sdkManagerDir,
    sdkDir,
    ['platform-tools', `platforms;${ANDROID_PLATFORM}`, `build-tools;${ANDROID_BUILD_TOOLS}`],
    env
  );

  if (!sdkLooksReady(sdkDir)) {
    throw new Error(`Android SDK at ${sdkDir} is still missing required packages after installation.`);
  }
  return sdkDir;
}

function writeLocalProperties(repoRoot, sdkDir) {
  const filePath = path.join(repoRoot, 'local.properties');
  const sdkValue = sdkDir.replace(/\\/g, '/');
  let lines = [];
  if (fileExists(filePath)) {
    lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).filter((line) => !/^\s*sdk\.dir\s*=/.test(line));
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  lines.push(`sdk.dir=${sdkValue}`);
  fs.writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');
  log(`wrote sdk.dir to ${filePath}`);
}

function warmGradleDependencies(repoRoot, sdkDir, javaHome) {
  const gradlew = path.join(repoRoot, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
  if (!fileExists(gradlew)) {
    throw new Error(`Gradle wrapper not found at ${gradlew}.`);
  }
  if (process.platform !== 'win32') {
    fs.chmodSync(gradlew, 0o755);
  }
  const env = {
    ...process.env,
    ANDROID_HOME: sdkDir,
    ANDROID_SDK_ROOT: sdkDir
  };
  if (javaHome) {
    env.JAVA_HOME = javaHome;
    env.PATH = `${path.join(javaHome, 'bin')}${path.delimiter}${env.PATH || ''}`;
  }
  log('warming Gradle dependencies for Android unit tests');
  const result = runTool(
    gradlew,
    ['--no-daemon', '--console=plain', ':app:dependencies', '--configuration', 'debugUnitTestRuntimeClasspath'],
    { cwd: repoRoot, env, timeout: 30 * 60 * 1000 }
  );
  if (result.error || result.status !== 0) {
    throw new Error(`Gradle dependency warm-up failed: ${describeFailure(result)}`);
  }
  log('Gradle dependencies are ready');
}

async function main() {
  const repoRoot = process.cwd();
  log(`setting up ${repoRoot} on ${process.platform}/${process.arch} (Node ${process.version})`);

  const gitProbe = spawnSync('git', ['--version'], { encoding: 'utf8', windowsHide: true });
  if (gitProbe.error || gitProbe.status !== 0) {
    throw new Error('git is required in the environment.');
  }

  const java = findJava();
  log(`using Java ${java.major}${java.javaHome ? ` at ${java.javaHome}` : ''}`);

  const sdkDir = await ensureAndroidSdk(java);
  writeLocalProperties(repoRoot, sdkDir);
  warmGradleDependencies(repoRoot, sdkDir, java.javaHome);

  log(`setup complete (Android SDK: ${sdkDir})`);
}

main().catch((error) => {
  process.stderr.write(`[orca-vm] setup failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
