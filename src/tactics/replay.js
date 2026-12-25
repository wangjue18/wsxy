import {settlement} from './review.js';
import { capture } from './snapshot.cjs';
import { effects, effectName } from './forecast.js';
import { replayEngine } from './runtime.js';

const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);

// Observation is kept outside the pre-action snapshot. Only compare the immediate
// authoritative update of a local replay, never search later frames for a likely match.
export function revealed(event, after) {
  const { entry:before, effect, advanced } = event;
  if (!after || before.round !== after.round || before.seat !== after.seat) return [];
  switch (effect) {
    case '驮兽储蓄罐': {
      const delta = after.gold - before.gold;
      if (!Number.isInteger(before.gold) || !Number.isInteger(after.gold) ||
          delta < (advanced ? 2 : 1) || delta > (advanced ? 12 : 6)) return [];
      return [String(delta)];
    }
    case '人事部记录':
      return same(before.shop,after.shop) || after.offerOpen ? [] : after.shop.map(x=>x.n);
    case '投机骰子':
      return same(before.commandChoices,after.commandChoices) ? [] : after.commandChoices;
    case '简易通讯机':
    case '紧急调度券':
    case '拟态物质': {
      const additions = after.visible.filter(u=>!before.visible.some(v=>v.uid===u.uid));
      return additions.length === (advanced ? 2 : 1) ? additions.map(u=>u.name) : [];
    }
    default:
      return same(before.options,after.options) ? [] : after.options;
  }
}

export function timeline(paths, file) {
  const { engine, frames } = replayEngine(paths, file);
  if (frames.length > 150000) throw Error('回放过长，请选择单局文件');
  const rows = [], rounds = new Map();
  let prev = null, pending = null;
  for (const f of frames) {
    const steps = engine.push(f);
    const entry = capture(engine);
    if (!entry) { prev=null; pending=null; continue; }
    if (entry.round > 100 || rows.length > 512) throw Error('超出单局回放范围');
    if (prev && (prev.round !== entry.round || prev.seat !== entry.seat)) {
      prev=null; pending=null;
    }
    if (pending && (f.t < pending.time || f.t-pending.time > 2000 ||
        (f.dir==='c2s' && f.msg!==1))) pending=null;
    if (pending && f.dir==='s2c' && [306,354].includes(f.msg)) {
      pending.outcome = revealed(pending,entry);
      pending=null;
    }
    if (prev) {
      const use = steps.find(s=>s.kind==='use');
      if (use && f.dir==='c2s' && f.msg===323 && f.data.length>=8) {
        const uid=f.data.readUInt32BE(0), id=f.data.readUInt32BE(4);
        const item=prev.inventory.find(i=>i.id===id);
        const effect=effectName(item?.name || use.label.replace(/^使用\s*/, ''));
        if (effects.includes(effect)) {
          pending={entry:prev,effect,uid,advanced:!!item?.advanced,time:f.t,outcome:[]};
          rows.push(pending);
        }
      }
      if (steps.some(s=>s.kind==='merge') && steps.some(s=>s.kind==='choices') && entry.options.length) {
        const event={entry:prev,effect:'三连发现',time:f.t};
        rows.push({...event,outcome:revealed(event,entry)});
      }
    }
    rounds.set(entry.round,{entry,time:f.t});
    prev=entry;
  }
  for (const row of rounds.values()) {
    row.review=settlement(engine.current,row.entry.round,row.entry.seat);
  }
  rows.push(...rounds.values());
  if (!rows.length) throw Error('回放中没有可用的本席休整期');
  return rows.sort((a,b)=>a.time-b.time);
}

export function describe(rows) {
  return rows.map(({entry,effect,uid,advanced},i)=>{
    const target=entry.visible.find(u=>u.uid===uid);
    const suffix=effect ? effect + (advanced?' ★':'') + (target?' · '+target.name:'') + ' 前' :
      entry.snapshot?.board?.length ? '战前阵容' : '休整期';
    return {index:i, label:'第 '+entry.round+' 回合 · '+suffix};
  });
}
