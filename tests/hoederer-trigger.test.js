import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Hoederer S3 waits for an enemy inside his ordinary attack range',()=>{
  const source=readFileSync(new URL(
    '../upstreams/arknights-live/vendor/stronghold-sim/server/sim/content/kits/ops/op-hodrer.js',import.meta.url
  ),'utf8');
  const s3=source.slice(source.indexOf('[S3]: {'),source.indexOf('talents:',source.indexOf('[S3]: {')));
  assert.match(s3,/trigger:\s*\{\s*rule:\s*'SEARCH'\s*\}/,
    '赫德雷 S3 应使用普通攻击范围的 SEARCH 规则，而不是技能扩大射程的 ACTIVE_RANGE');
});
