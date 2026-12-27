import test from 'node:test';
import assert from 'node:assert/strict';
import {formatAccuracyReport} from '../src/tactics/validation-report.js';

test('accuracy report keeps missing observations, timeout counts and failed Boss kills distinct',()=>{
  const report=formatAccuracyReport([{recording:1,rounds:[{round:9,actual:null,
    predicted:{leaks:4,minLeaks:4,maxLeaks:4,timeoutRate:1,layers:2},
    layers:{status:'missing'},assistance:null}],
    boss:{status:'completed',fights:[{round:15,name:'鳍',real:161,simulated:null,rate:0,caps:13.3}]}}]);
  assert.match(report,/R9 \| 缺失 \| 4.00 \| 4–4 \| 100% \| 缺失/);
  assert.match(report,/R15 \| 鳍 \| 161 \| 未击杀 \| 0 \| 13.3/);
  assert.match(report,/限伤取消为游戏规则事件/);
  assert.match(report,/已配对 0 回合/);
});
