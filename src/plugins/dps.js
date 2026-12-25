import { makeRecord, requireThat, object, number, time, string } from '../core/record.js';
export default {
  id:'ark-dps', name:'ArkDPS', version:'main · 2026-12-17',
  source:'https://github.com/ChildeRolando/ArkDPS', license:'Tim23333 Non-Commercial Software License 1.0',
  exe:'ArkDPS.Desktop.exe', extensions:['json'],
  capabilities:['实时伤害、治疗、护盾与 DPS/HPS','逐击结算、有效伤害与技能期统计','敌情血量、队友与协防统计','普通关卡历史和 HUD'],
  parse(text) {
    const r=JSON.parse(text);
    requireThat(object(r) && r.schema_version===1 && typeof r.battle_id==='string' &&
      object(r.metadata) && object(r.statistics) && object(r.statistics.rows) &&
      number(r.duration)!==null, '不支持的 ArkDPS BattleRecord');
    requireThat(r.statistics.session===r.battle_id && r.statistics.adapter_session===r.battle_id &&
      r.statistics.game_time===r.duration, '战斗身份或时长不一致');
    const rows=Object.values(r.statistics.rows).map(row=>{
      requireThat(object(row), '非法统计行');
      const full=row.counter_snapshot_complete===true && row.coverage_start===0 &&
        r.statistics.ended===true && r.statistics.terminal_time_known!==false && r.duration>0;
      const damage=number(row.damage), healing=number(row.healing);
      return {name:string(row.name)||'未知干员', damage, healing,
        effectiveDamage:number(row.effective_damage), shield:number(row.shield_absorbed),
        dps:full && damage!==null ? damage/r.duration : null,
        hps:full && healing!==null ? healing/r.duration : null,
        coverage:full?'完整累计采样':'部分或未知'};
    });
    return [makeRecord(this.id,text,{
      title:string(r.metadata.stage_name)||string(r.metadata.stage_id)||'战斗记录',
      observedAt:time(r.observed_at)||time(r.recorded_at), duration:r.duration,
      outcome:['victory','defeat','abandoned'].includes(r.metadata.outcome)?r.metadata.outcome:null,
      coverage:'导入来源统计；未重新验证逐击结算',
      metrics:{operators:rows.length},rows
    })];
  }
};
