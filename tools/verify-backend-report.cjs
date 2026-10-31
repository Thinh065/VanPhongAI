'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EnvironmentChecks } = require('../lib/environment-checks');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'office-backend-report-'));
const project = { id: 'a'.repeat(24), mode: 'project' };
const other = { id: 'b'.repeat(24), mode: 'project' };
const checks = new EnvironmentChecks(scratch, { launch() { throw Error('Report must never execute anything'); } });
const dir = checks.directory(project.id);
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'backend-smoke.json');
const report = { schemaVersion: 1, projectId: project.id, directory: 'Backend', status: 'passed',
  finishedAt: new Date().toISOString(), pipCheck: 'passed', runtime: [{ name: 'fastapi', version: '0.143.0', compatible: true }],
  lockDifferences: [], health: { httpStatus: 200, status: 'ok', supabaseConfigured: true },
  configuration: { valid: true, supabaseConfigured: true, goongConfigured: false },
  stopped: true, sourceUnchanged: true, externalRequests: 0, secret: 'MUST_NOT_LEAK' };
const save = value => fs.writeFileSync(file, JSON.stringify(value));
try {
  assert.equal(checks.status(project).backendVerification, null);
  save(report);
  let shown = checks.status(project).backendVerification;
  assert.equal(shown.status, 'passed');
  assert.equal(shown.health.httpStatus, 200);
  assert.equal(shown.runtimeCount, 1);
  assert.ok(!JSON.stringify(shown).includes('MUST_NOT_LEAK'));
  assert.equal(checks.status(other).backendVerification, null);
  assert.equal(checks.status({ mode: 'demo' }).backendVerification, null);
  for (const change of [{ projectId: other.id }, { schemaVersion: 2 }, { directory: '../outside' },
    { finishedAt: 'invalid' }, { stopped: false }, { sourceUnchanged: false }, { externalRequests: 1 },
    { pipCheck: 'failed' }, { runtime: [] }, { health: { httpStatus: 503, status: 'ok', supabaseConfigured: true } }]) {
    save({ ...report, ...change });
    assert.equal(checks.status(project).backendVerification, null, JSON.stringify(change));
  }
  save({ ...report, status: 'blocked', pipCheck: 'failed', health: null, configuration: null, stopped: false });
  shown = checks.status(project).backendVerification;
  assert.equal(shown.status, 'blocked');
  assert.equal(shown.health, null);
  fs.writeFileSync(file, '{bad json');
  assert.equal(checks.status(project).backendVerification, null);
  fs.writeFileSync(file, ' '.repeat(32769));
  assert.equal(checks.status(project).backendVerification, null);
  fs.unlinkSync(file);
  const target = path.join(scratch, 'target.json');
  fs.writeFileSync(target, JSON.stringify(report));
  fs.linkSync(target, file);
  assert.equal(checks.status(project).backendVerification, null);
  console.log('PASS: backend evidence is read-only, project-scoped, bounded and allowlisted; invalid success claims, corrupt reports and links rejected.');
} finally {
  // Only this test's freshly allocated temporary directory is removed.
  assert.equal(path.dirname(path.resolve(scratch)), path.resolve(os.tmpdir()));
  assert.ok(path.basename(scratch).startsWith('office-backend-report-'));
  fs.rmSync(scratch, { recursive: true, force: true });
}