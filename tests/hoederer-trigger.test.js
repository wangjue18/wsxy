import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Hoederer S3 fires only for an enemy inside his ordinary attack range',()=>{
  const source=readFileSync(new URL(
    '../upstreams/arknights-live/vendor/stronghold-sim/server/sim/content/kits/ops/op-hodrer.js',import.meta.url
  ),'utf8');
  const s3=source.slice(source.indexOf('[S3]: {'),source.indexOf('talents:',source.indexOf('[S3]: {')));
  assert.match(s3,/trigger:\s*\{\s*rule:\s*'SKILL_RANGE'\s*,\s*grid:\s*\[\[0,\s*0\],\s*\[0,\s*1\]\]\s*\}/,
    '赫德雷 S3 只认普通攻击范围两格内的敌人，不使用扩大射程的 ACTIVE_RANGE 或因阻挡就开的 SEARCH');
  assert.doesNotMatch(s3,/rule:\s*'(SEARCH|ACTIVE_RANGE)'/,
    '不能回退到阻挡也触发或按技能扩大射程触发');
});
