import { makeRecord, requireThat, object, number, time, string } from '../core/record.js';
import { normalizePlan } from '../core/lineup.js';
export default {
  id:'stronghold-assistant', name:'StrongholdAssistant', version:'v1.5.0',
  source:'https://github.com/LBEILC/StrongholdAssistant', license:'GPL-3.0-only',
  exe:'StrongholdAssistant.exe', extensions:['json'],
  capabilities:['阵容规划、阶段目标、装备追踪与商店标记','站位推荐与棋盘识别','图鉴、策略、盟约、资金估计','森空岛攻略与战绩、阵容广场及云同步'],
  parse(text) {
    const raw=JSON.parse(text);
    const records=Array.isArray(raw)?raw:[raw];
    requireThat(records.length>0 && records.length<=10000,'历史记录数量不支持');
    return records.map(r=>{
      requireThat(object(r)&&typeof r.id==='string'&&time(r.time)&&
        ('local' in r)&&('skland' in r)&&(object(r.local)||object(r.skland)), '不支持的 Stronghold MatchRecord');
      const local=object(r.local)?r.local:{}, skland=object(r.skland)?r.skland:{};
      const rounds=Array.isArray(local.rounds)?local.rounds:[];
      return makeRecord(this.id,JSON.stringify(r),{
        title:string(local.mode?.name)||'卫戍协议 · 阵容记录',
        observedAt:time(r.time), duration:null,
        outcome:skland.success===true?'victory':skland.success===false?'defeat':null,
        coverage:'历史摘要；无实时状态',
        metrics:{round:number(skland.passRound)??number(local.lastRound), kills:number(skland.kills),
          banned:Array.isArray(local.bannedOperators)?local.bannedOperators.length:null},
        rounds:rounds.filter(x=>object(x)&&number(x.round)!==null&&number(x.startMoney)!==null)
          .map(x=>({round:x.round,startMoney:x.startMoney})), rows:[],
        lineup:string(local.lineup?.name), plan:normalizePlan(local.lineup)
      });
    });
  }
};
