export function formatAccuracyReport(reports) {
const text=['# 录像与实战结算核对','',
  '使用最后一个本席战前局面，仅评估原阵容，每轮 12 次。事后结果不进入推演输入。样本最小至最大值仅描述本次种子，不是实战保证或置信区间。',
  '', '模型漏怪包含到时仍存活的计数敌人。客户端个人结果来自作战期击杀/漏怪消息，模型超时或实测击杀加漏怪不等于计划数时，需要额外核对计数范围，不能仅凭总数差异断定战斗逻辑错误。',
  '', '叠层观察截至下一回合首次进入休整期，可能包含协防和队友收益。逐盟约对照只使用两端均可观测的层数，缺失与新出现盟约单列于 JSON，不伪造零值。', ''];
for(const report of reports) {
  text.push('## 录像 '+report.recording,'',
    '| 回合 | 个人实漏 | 模型均漏 | 模型漏怪范围 | 模型超时率 | 观察正增层数 | 模型整回合增层 | 本席协防接怪 |',
    '|---|---:|---:|---|---:|---:|---:|---:|');
  for(const r of report.rounds)text.push(`| R${r.round} | ${r.actual?.leaks??'缺失'} | ${r.predicted.leaks.toFixed(2)} | ${r.predicted.minLeaks}–${r.predicted.maxLeaks} | ${Math.round(r.predicted.timeoutRate*100)}% | ${r.layers.positive??'缺失'}${r.layers.status==='partial'?'（部分）':''} | ${r.predicted.layers.toFixed(2)} | ${r.assistance?.defended??'未知'} |`);
  const paired=report.rounds.filter(r=>r.actual),outside=paired.filter(r=>!r.actualLeaksInSampleRange);
  text.push('',`已配对 ${paired.length} 回合，${outside.length} 回合实漏在本次模拟范围之外。`,
    `个人漏怪均值绝对误差 ${(paired.reduce((n,r)=>n+Math.abs(r.leakError),0)/(paired.length||1)).toFixed(2)}。`, '');
  const aligned=report.rounds.filter(r=>r.inputAlignment?.status==='matched');
  const changed=report.rounds.filter(r=>r.inputAlignment?.status==='changed');
  text.push(`开战输入核对 ${aligned.length} 回合一致，${changed.length} 回合存在变化，其余未取得核对快照。`,
    '数组顺序按内容归一化，盟约层数边界增量另行比较；不同输入的回合不能直接归因为模型误差。','');
  if(report.boss){text.push('### Boss 事后推演','');
    if(report.boss.status==='failed')text.push(report.boss.message,'');
    else {text.push('| 回合 | 首领 | 实战秒 | 成功样本击杀秒 | 击杀率 | 平均限伤取消次数 |','|---|---|---:|---:|---:|---:|');
      for(const f of report.boss.fights)text.push(`| R${f.round} | ${f.name} | ${f.real} | ${f.simulated??'未击杀'} | ${f.rate} | ${f.caps} |`);
      text.push('','使用实战血池、分组与时长，是事后模型核对，不是战前预测。限伤取消为游戏规则事件，不是程序执行上限。');}}
}
return text.join('\n')+'\n';
}
