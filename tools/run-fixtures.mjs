// 仅供 npm run test:fixtures 使用。名称过滤可能空跑成功，须按独立基线对账。
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { reconcileTap } from './baseline-check.mjs';

const result = spawnSync(
  process.execPath,
  ['--test', '--test-reporter=tap', '--test-name-pattern=^契约组 Y：', 'tests/contract_v1.test.mjs'],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }
);
if (result.error) throw result.error;
process.stdout.write(result.stdout);
if (result.status !== 0) process.exit(result.status ?? 1);

const baseline = JSON.parse(readFileSync(new URL('../docs/BASELINE.json', import.meta.url), 'utf8'));
const report = reconcileTap(result.stdout, baseline, 'local_with_fixtures');
if (!report.ok) {
  console.error(report.errors.join('\n'));
  process.exitCode = 1;
}
