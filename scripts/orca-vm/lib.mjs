import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function log(message) {
  process.stderr.write(`[orca-vm] ${message}\n`);
}

export function fail(message) {
  process.stderr.write(`[orca-vm] error: ${message}\n`);
  process.exit(1);
}

export function stateRoot() {
  if (process.env.ORCA_VM_STATE_ROOT) {
    return path.resolve(process.env.ORCA_VM_STATE_ROOT);
  }
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'orca-vm');
  }
  const base = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  return path.join(base, 'orca-vm');
}

export function toolsRoot() {
  if (process.env.ORCA_VM_TOOLS_ROOT) {
    return path.resolve(process.env.ORCA_VM_TOOLS_ROOT);
  }
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'orca-vm', 'tools');
  }
  const base = process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
  return path.join(base, 'orca-vm', 'tools');
}

export function sanitizeInstanceId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)) {
    throw new Error(`Invalid instance id: ${JSON.stringify(value)}`);
  }
  return value;
}

export function instanceDirFor(instanceId) {
  const id = sanitizeInstanceId(instanceId);
  const root = path.resolve(stateRoot(), 'instances');
  const dir = path.resolve(root, id);
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  if (!dir.startsWith(prefix)) {
    throw new Error(`Instance path escapes the state root: ${dir}`);
  }
  return dir;
}

export function readJsonFile(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
}

export function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tempPath, filePath);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return Boolean(error && error.code === 'EPERM');
  }
}

export function killProcessTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true
    });
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }
}

export async function waitForProcessExit(pid, timeoutMs = 5000) {
  if (!Number.isInteger(pid) || pid <= 0) return true;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    await sleep(200);
  }
  return !isProcessAlive(pid);
}

export function forceKillProcessTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (process.platform !== 'win32') {
    try {
      process.kill(-pid, 'SIGKILL');
      return;
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Already gone.
      }
    }
  }
}

export function removeDirRecursive(dir) {
  fs.rmSync(dir, {
    recursive: true,
    force: true,
    maxRetries: 12,
    retryDelay: 250
  });
}

export function stopProcessesForMarker(marker) {
  if (process.platform === 'win32') {
    const script = [
      '$marker = $env:ORCA_VM_PROCESS_MARKER',
      'if (-not $marker) { exit 0 }',
      "$names = @('Orca.exe', 'orca.exe', 'node.exe', 'orca-runtime.exe', 'orca-sidecar.exe', 'orca-terminal-host.exe')",
      '$processes = @(Get-CimInstance Win32_Process)',
      '$byId = @{}',
      'foreach ($p in $processes) { $byId[[int]$p.ProcessId] = [int]$p.ParentProcessId }',
      '$protected = New-Object System.Collections.Generic.HashSet[int]',
      '$cursor = [int]$PID',
      'while ($cursor -gt 0 -and $protected.Add($cursor)) {',
      '  if (-not $byId.ContainsKey($cursor)) { break }',
      '  $cursor = [int]$byId[$cursor]',
      '}',
      'foreach ($p in $processes) {',
      '  if ($names -contains $p.Name -and -not $protected.Contains([int]$p.ProcessId) -and $p.CommandLine -and $p.CommandLine.Contains($marker)) {',
      '    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue',
      '  }',
      '}'
    ].join('\n');
    spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { ...process.env, ORCA_VM_PROCESS_MARKER: marker },
      stdio: 'ignore',
      windowsHide: true,
      timeout: 30000
    });
    return;
  }
  const listing = spawnSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8', windowsHide: true });
  if (listing.status !== 0) return;
  const rows = [];
  const parentById = new Map();
  for (const line of (listing.stdout || '').split(/\r?\n/)) {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    if (!match) continue;
    const pid = Number(match[1]);
    const ppid = Number(match[2]);
    rows.push({ pid, args: match[3] });
    parentById.set(pid, ppid);
  }
  const protectedPids = new Set();
  let cursor = process.pid;
  while (cursor > 0 && !protectedPids.has(cursor)) {
    protectedPids.add(cursor);
    if (!parentById.has(cursor)) break;
    cursor = parentById.get(cursor);
  }
  const pids = rows
    .filter((row) => !protectedPids.has(row.pid) && row.args.includes(marker))
    .map((row) => row.pid);
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }
  if (pids.length > 0) {
    spawnSync('sleep', ['0.5'], { stdio: 'ignore' });
    for (const pid of pids) {
      if (isProcessAlive(pid)) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // Already gone.
        }
      }
    }
  }
}

export async function cleanupInstanceDir(instanceDir) {
  const stateFile = path.join(instanceDir, 'state.json');
  const state = readJsonFile(stateFile);
  const pid = state && Number.isInteger(state.pid) ? state.pid : null;
  let killed = false;
  if (pid && isProcessAlive(pid)) {
    log(`stopping local Orca server pid ${pid}`);
    killProcessTree(pid);
    killed = true;
    if (!(await waitForProcessExit(pid, 8000))) {
      forceKillProcessTree(pid);
      await waitForProcessExit(pid, 3000);
    }
  }
  // The detached server and its browser/daemon children carry the instance path in their
  // command line, so they can also be found after the short-lived CLI wrapper exits.
  stopProcessesForMarker(instanceDir);
  await sleep(300);
  if (fs.existsSync(instanceDir)) {
    try {
      removeDirRecursive(instanceDir);
    } catch (error) {
      stopProcessesForMarker(instanceDir);
      await sleep(750);
      if (pid) {
        forceKillProcessTree(pid);
      }
      removeDirRecursive(instanceDir);
    }
  }
  return { pid, killed };
}

export function findExecutableOnPath(name) {
  const pathValue = process.env.PATH || '';
  const dirs = pathValue.split(path.delimiter).filter(Boolean);
  const extensions = process.platform === 'win32'
    ? (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : [''];
  const hasExtension = path.extname(name).length > 0;
  for (const dir of dirs) {
    const candidates = hasExtension ? [name] : extensions.map((ext) => `${name}${ext.toLowerCase()}`);
    for (const candidate of candidates) {
      const fullPath = path.join(dir, candidate);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile()) return fullPath;
      } catch {
        // Keep looking.
      }
    }
  }
  return null;
}

export function resolveOrcaCli() {
  const candidates = [];
  if (process.env.ORCA_CLI_COMMAND) {
    candidates.push(process.env.ORCA_CLI_COMMAND);
  }
  if (process.platform === 'win32') {
    candidates.push(findExecutableOnPath('orca.exe'));
    candidates.push(findExecutableOnPath('orca'));
    candidates.push(findExecutableOnPath('orca.cmd'));
  } else {
    candidates.push(findExecutableOnPath('orca'));
    candidates.push(findExecutableOnPath('orca-dev'));
  }
  for (const candidate of candidates) {
    if (!candidate) continue;
    const resolved = path.resolve(candidate);
    if (fs.existsSync(resolved)) return resolved;
  }
  throw new Error('Could not locate the Orca CLI. Set ORCA_CLI_COMMAND or put orca on PATH.');
}

export function findAppExecutable(cliPath) {
  const override = process.env.ORCA_APP_EXECUTABLE;
  if (override && fs.existsSync(override)) return path.resolve(override);
  if (process.platform === 'win32') {
    const candidate = path.resolve(path.dirname(cliPath), '..', '..', 'Orca.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function runGit(args, cwd, options = {}) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      ...(options.env || {}),
      GIT_TERMINAL_PROMPT: options.allowPrompt ? (process.env.GIT_TERMINAL_PROMPT ?? '') : '0'
    }
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(`git ${args.join(' ')} failed (exit ${result.status}): ${detail}`);
  }
  return (result.stdout || '').trim();
}

export function stripUrlCredentials(value) {
  if (typeof value !== 'string' || !value) return value;
  try {
    const url = new URL(value);
    url.username = '';
    url.password = '';
    return url.toString();
  } catch {
    return value;
  }
}
