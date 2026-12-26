import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

import {
  cleanupInstanceDir,
  findAppExecutable,
  instanceDirFor,
  log,
  resolveOrcaCli,
  runGit,
  stateRoot,
  stripUrlCredentials,
  writeJsonAtomic
} from './lib.mjs';

const SERVER_READY_TIMEOUT_MS = 10 * 60 * 1000;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : null;
      server.close((error) => {
        if (error) reject(error);
        else if (!port) reject(new Error('Could not allocate a local port.'));
        else resolve(port);
      });
    });
  });
}

function cloneRepository(instanceDir) {
  const localRepo = path.resolve(process.env.ORCA_REPO_PATH || process.cwd());
  const head = runGit(['rev-parse', 'HEAD'], localRepo);
  let branch = null;
  try {
    branch = runGit(['symbolic-ref', '--short', '-q', 'HEAD'], localRepo);
    if (!branch) branch = null;
  } catch {
    branch = null;
  }
  let remoteUrl = process.env.ORCA_REPO_URL || '';
  if (!remoteUrl) {
    try {
      remoteUrl = runGit(['remote', 'get-url', 'origin'], localRepo);
    } catch {
      remoteUrl = '';
    }
  }
  remoteUrl = stripUrlCredentials(remoteUrl);

  const cloneDir = path.join(instanceDir, 'repo');
  log(`cloning checkout for ${branch ?? head.slice(0, 12)}`);
  runGit(['clone', '--no-hardlinks', '--quiet', localRepo, cloneDir], instanceDir);
  if (branch) {
    runGit(['checkout', '--quiet', '-B', branch, head], cloneDir);
  } else {
    runGit(['checkout', '--quiet', '--detach', head], cloneDir);
  }
  if (remoteUrl) {
    runGit(['remote', 'set-url', 'origin', remoteUrl], cloneDir);
  }
  for (const key of ['user.name', 'user.email']) {
    try {
      const value = runGit(['config', key], localRepo);
      if (value) runGit(['config', key, value], cloneDir);
    } catch {
      // Fall back to inherited Git configuration.
    }
  }
  return { cloneDir, head, branch, remoteUrl };
}

function seedSharedOrcadArtifacts(dataDir) {
  const cacheDir = path.join(stateRoot(), 'cache', 'orcad-artifacts');
  fs.mkdirSync(cacheDir, { recursive: true });
  const linkPath = path.join(dataDir, 'orcad-artifacts');
  if (fs.existsSync(linkPath)) return { cacheDir, linked: false };
  try {
    fs.symlinkSync(cacheDir, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    return { cacheDir, linked: true };
  } catch (error) {
    log(`could not share the local Orca runtime cache (${error.message}); using per-instance cache`);
    return { cacheDir, linked: false };
  }
}

function buildCliInvocation(cliPath, args) {
  if (/\.(cmd|bat)$/i.test(cliPath)) {
    const comspec = process.env.ComSpec || 'cmd.exe';
    const quoted = [cliPath, ...args]
      .map((value) => (/[\s"&|<>^()]/.test(value) ? `"${value.replaceAll('"', '\\"')}"` : value))
      .join(' ');
    return { command: comspec, args: ['/d', '/s', '/c', quoted] };
  }
  return { command: cliPath, args };
}

function parseRecipeLine(line) {
  const normalized = line.replace(/\r$/, '').trim();
  if (!normalized.startsWith('{')) return null;
  try {
    const value = JSON.parse(normalized);
    if (value && typeof value === 'object' && typeof value.pairingCode === 'string' && typeof value.projectRoot === 'string') {
      return value;
    }
  } catch {
    // Not the recipe line.
  }
  return null;
}

function startLocalServer({ cliPath, appExecutable, args, dataDir }) {
  const invocation = buildCliInvocation(cliPath, args);
  const env = {
    ...process.env,
    ORCA_USER_DATA_PATH: dataDir
  };
  if (appExecutable) {
    env.ORCA_APP_EXECUTABLE = appExecutable;
  }
  if (process.platform === 'win32' && !env.ORCA_SERVE_RUNTIME) {
    env.ORCA_SERVE_RUNTIME = 'orcad';
  }

  log('starting local Orca server');
  const child = spawn(invocation.command, invocation.args, {
    env,
    cwd: dataDir,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timeout = setTimeout(() => {
      finish(new Error(`Timed out after ${SERVER_READY_TIMEOUT_MS / 1000}s waiting for the local Orca server.`));
    }, SERVER_READY_TIMEOUT_MS);
    timeout.unref();

    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      child.stdout?.removeAllListeners();
      child.stderr?.removeAllListeners();
      child.removeAllListeners();
      child.stdout?.destroy();
      child.stderr?.destroy();
      child.unref();
      if (error) reject(error);
      else resolve({ result, child });
    };

    const processStdout = () => {
      let newline = stdout.indexOf('\n');
      while (newline !== -1) {
        const line = stdout.slice(0, newline);
        stdout = stdout.slice(newline + 1);
        const parsed = parseRecipeLine(line);
        if (parsed) {
          finish(null, parsed);
          return;
        }
        newline = stdout.indexOf('\n');
      }
      if (stdout.length > 1024 * 1024) {
        stdout = stdout.slice(-1024 * 1024);
      }
    };

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      processStdout();
    });
    child.stderr?.on('data', (chunk) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-4000);
    });
    child.once('error', (error) => finish(error));
    child.once('exit', (code, signal) => {
      if (settled) return;
      if (stdout.trim()) processStdout();
      if (settled) return;
      const detail = stderr.trim();
      finish(new Error(
        `Local Orca server exited before printing recipe JSON (code ${code ?? 'null'}, signal ${signal ?? 'none'}).${detail ? `\n${detail}` : ''}`
      ));
    });
  });
}

function instanceIdFromEnv() {
  const provided = process.env.ORCA_VM_INSTANCE_ID;
  if (provided && provided.trim()) return provided.trim();
  return `orca-manual-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

async function main() {
  const instanceId = instanceIdFromEnv();
  const instanceDir = instanceDirFor(instanceId);
  const stateFile = path.join(instanceDir, 'state.json');

  if (fs.existsSync(instanceDir)) {
    log(`reusing id ${instanceId}: cleaning the previous attempt first`);
    await cleanupInstanceDir(instanceDir);
  }
  fs.mkdirSync(instanceDir, { recursive: true });

  const state = {
    version: 1,
    provider: 'local-orca-process',
    instanceId,
    status: 'creating',
    pid: null,
    port: null,
    projectRoot: null,
    instanceDir,
    createdAt: new Date().toISOString()
  };
  writeJsonAtomic(stateFile, state);

  let child = null;
  try {
    const checkout = cloneRepository(instanceDir);
    state.projectRoot = checkout.cloneDir;
    writeJsonAtomic(stateFile, state);

    const dataDir = path.join(instanceDir, 'orca-data');
    fs.mkdirSync(dataDir, { recursive: true });
    const artifacts = seedSharedOrcadArtifacts(dataDir);

    const cliPath = resolveOrcaCli();
    const appExecutable = findAppExecutable(cliPath);
    const port = await getFreePort();
    const pairingAddress = `ws://127.0.0.1:${port}`;
    const args = [
      'serve',
      '--port', String(port),
      '--bind', '127.0.0.1',
      '--pairing-address', pairingAddress,
      '--project-root', checkout.cloneDir,
      '--recipe-json'
    ];

    const started = await startLocalServer({ cliPath, appExecutable, args, dataDir });
    child = started.child;
    const recipe = started.result;
    if (recipe.projectRoot && path.resolve(recipe.projectRoot) !== path.resolve(checkout.cloneDir)) {
      log(`server returned projectRoot ${recipe.projectRoot}`);
    }

    state.status = 'running';
    state.pid = child.pid ?? null;
    state.port = port;
    state.pairingAddress = pairingAddress;
    state.projectRoot = recipe.projectRoot || checkout.cloneDir;
    state.runtimeCacheLinked = artifacts.linked;
    state.startedAt = new Date().toISOString();
    writeJsonAtomic(stateFile, state);

    const output = {
      schemaVersion: 1,
      pairingCode: recipe.pairingCode,
      projectRoot: state.projectRoot,
      userData: {
        provider: 'local-orca-process',
        resourceId: instanceId,
        instanceDir,
        port,
        pid: state.pid
      }
    };
    log(`local Orca server ready at ${pairingAddress} (${state.projectRoot})`);
    process.stdout.write(`${JSON.stringify(output)}\n`);
  } catch (error) {
    state.status = 'failed';
    state.error = error instanceof Error ? error.message : String(error);
    try {
      writeJsonAtomic(stateFile, state);
    } catch {
      // Best effort.
    }
    if (child?.pid) {
      // Kill the wrapper and any children it already started.
      try {
        process.kill(child.pid, 'SIGKILL');
      } catch {
        // Ignore.
      }
    }
    await cleanupInstanceDir(instanceDir).catch(() => {});
    throw error;
  }
}

main().catch((error) => {
  process.stderr.write(`[orca-vm] create failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
