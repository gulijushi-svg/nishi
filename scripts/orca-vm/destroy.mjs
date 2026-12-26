import fs from 'node:fs';

import { cleanupInstanceDir, instanceDirFor, log, sanitizeInstanceId } from './lib.mjs';

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function parsePayload(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    return JSON.parse(trimmed);
  } catch {
    throw new Error('Expected a JSON lifecycle payload on stdin.');
  }
}

function resolveResourceId(payload) {
  const fromResult = payload?.recipeResult?.userData?.resourceId;
  if (typeof fromResult === 'string' && fromResult.trim()) return fromResult.trim();
  if (typeof payload?.instanceId === 'string' && payload.instanceId.trim()) return payload.instanceId.trim();
  return '';
}

async function main() {
  const payload = parsePayload(readStdin());
  const resourceId = resolveResourceId(payload);
  if (!resourceId) {
    throw new Error('No resource id in lifecycle payload.');
  }
  const id = sanitizeInstanceId(resourceId);
  const instanceDir = instanceDirFor(id);
  if (!fs.existsSync(instanceDir)) {
    log(`instance ${id} is already absent`);
    return;
  }
  await cleanupInstanceDir(instanceDir);
  log(`removed local Orca environment ${id}`);
}

main().catch((error) => {
  process.stderr.write(`[orca-vm] destroy failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
