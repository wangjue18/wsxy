import { makeRecord, requireThat, object, number, time, string } from '../core/record.js';
export default {
  id:'arknights-live', name:'Arknights Live', version:'v0.3.1',
  source:'https://github.com/c-x-b/arknights-live', license:'GPL-3.0-or-later',
  exe:'arknights-live.exe', extensions:['jsonl'],
  capabilities:['实时敌情、Ban 位与路径投影','多核战斗推演和风险估计','Boss 分段伤害与盟约归因','对局回放、录屏与打点'],
  parse(text, filename) {
    const lines = text.split(/\r?\n/).filter(l=>l.trim());
    requireThat(lines.length >= 2, '记录为空或不完整');
    const header = JSON.parse(lines[0]);
    requireThat(object(header) && header.type === 'header' && header.schema === 1 &&
      typeof header.app === 'string' && header.app.startsWith('arknights-live/'), '不支持的 Live 记录头');
    let first = null, last = null, count = 0, ended = false;
    for (const line of lines.slice(1)) {
      const entry = JSON.parse(line);
      requireThat(object(entry) && !ended, '记录结构异常');
      if (entry.type === 'end') { ended = true; continue; }
      requireThat(entry.type === 'frame' && number(entry.t) !== null && typeof entry.msg === 'number' &&
        typeof entry.data === 'string' && typeof entry.dir === 'string', '无效帧');
      first = first === null ? entry.t : Math.min(first, entry.t);
      last = last === null ? entry.t : Math.max(last, entry.t); count++;
    }
    requireThat(count > 0, '没有有效帧');
    // Do not retain network payloads, source paths, or player identifiers.
    return [makeRecord(this.id, text, {
      title:'卫戍协议 · 旁路记录', observedAt:time(header.createdAt), duration:(last-first)/1000,
      outcome:null, gameVersion:string(header.gameVersion),
      coverage:ended && !header.interrupted ? '有结束标记；尚未解码验证' : '记录不完整',
      metrics:{frames:count, seat:number(header.seat)}, rows:[]
    })];
  }
};
