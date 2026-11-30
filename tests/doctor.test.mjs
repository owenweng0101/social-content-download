import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const exec = promisify(execFile);
const script = fileURLToPath(new URL('../scripts/doctor.mjs', import.meta.url));
test('doctor: missing curl blocks readiness; missing optional ffprobe does not', async () => {
  const bin = await mkdtemp(join(tmpdir(), 'social-doctor-'));
  try {
    let error;
    try { await exec(process.execPath, [script], { env: { ...process.env, PATH: bin } }); }
    catch (e) { error = e; }
    assert.equal(error?.code, 1);
    assert.equal(JSON.parse(error.stdout).status, 'missing_dependencies');
    await writeFile(join(bin, 'curl'), `#!${process.execPath}\nconsole.log('curl test fixture');`, { mode: 0o755 });
    const { stdout } = await exec(process.execPath, [script], { env: { ...process.env, PATH: bin } });
    const result = JSON.parse(stdout);
    assert.equal(result.status, 'ready');
    assert.equal(result.optional.ffprobe.available, false);
    assert.equal(result.warnings.length, 1);
    assert.equal(result.network_tested, false);
  } finally { await rm(bin, { recursive: true, force: true }); }
});
