import {boardSignature} from '../tactics/overlay-live.js';
import { sortBattleRows } from '../core/battle.js';
import { targetRoutes, planChance } from '../tactics/prediction.js';
import { references, planAt } from '../core/lineup.js';
import { effects, effectName, forecast, upgrades, exampleDraw, narrowTargets } from '../tactics/forecast.js';
import { profiles,rankLayouts,targetGain,meetsRiskCap } from '../tactics/placement.js';

const el=(tag,text,cls)=>{
  const n=document.createElement(tag);
  if (text!==undefined) n.textContent=text;
  if (cls) n.className=cls;
  return n;
};
const group=(cls,...children)=>{ const n=el('div',undefined,cls); n.append(...children); return n; };
const btn=(label,click,cls)=>{ const b=el('button',label,cls); b.onclick=click; return b; };
function select(label,options,value,change) {
  const s=el('select');
  s.setAttribute('aria-label',label);
  for (const [key,name] of options) s.add(new Option(name,key));
  s.value=String(value);
  s.onchange=()=>change(s.value);
  return s;
}
const num=x=>Number(x.toFixed(2)).toString();
const pct=x=>num(x*100)+'%';
const delta=x=>(x>0?'+':'')+num(x);
const cell=p=>p.x+','+p.y;
const position=p=>'('+cell(p)+') 朝'+'上右下左'[p.dir];
const changed=(p,q)=>!q || p.uid!==q.uid || p.x!==q.x || p.y!==q.y || p.dir!==q.dir;
function boardView(board,summons,tiles,base) {
  const grid=group('field');
  grid.setAttribute('aria-label','上方为 x=5，左侧为 y=2');
  const land=new Map(tiles.map(t=>[cell(t),t.type]));
  const units=new Map(board.map(u=>[cell(u),u]));
  const fixed=new Set(summons.map(cell));
  const old=new Map(base.map(u=>[u.uid,u]));
  for (let x=5;x>=2;x--) for (let y=2;y<=10;y++) {
    const key=x+','+y, u=units.get(key);
    const tile=group('tile '+(land.get(key)||'void'));
    tile.title='('+key+')';
    if (u) {
      tile.classList.add('occupied');
      if (changed(u,old.get(u.uid))) tile.classList.add('changed');
      tile.title+=' '+u.name+' #'+u.uid+' '+'↑→↓←'[u.dir];
      tile.append(el('b','↑→↓←'[u.dir]),el('span',u.name));
    } else if (fixed.has(key)) tile.append(el('span','召唤物'));
    grid.append(tile);
  }
  return grid;
}
function metrics(score) {
  return group('numbers',...[['平均漏怪',num(score.leaks)],['新增层数',num(score.layers)],
    ['最多漏怪',score.worst],['零漏占比',pct(score.clear)]].map(([k,v])=>group('',el('small',k),el('strong',v))));
}
const STAGE_NAMES=[['battle','战斗'],['prepEnd','休整期结束'],['battleEnd','战斗结束'],['roundStart','回合开始'],['nextPrep','进入休整期'],['other','其他']];
function layerBreakdown(score,view) {
  const units=Object.entries(score.byUnit||{}).map(([uid,bonds])=>({
    uid:Number(uid),name:score.board.find(u=>String(u.uid)===uid)?.name||view.ctx.units.find(u=>String(u.uid)===uid)?.name||('#'+uid),
    total:Object.values(bonds).reduce((a,n)=>a+n,0),bonds:Object.entries(bonds).filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1])
  })).filter(u=>u.total>0).sort((a,b)=>b.total-a.total||a.uid-b.uid);
  const stages=STAGE_NAMES.map(([id,label])=>[label,Object.values(score.byStage?.[id]||{}).reduce((a,n)=>a+n,0)]).filter(([,n])=>n>0);
  if (!units.length && !stages.length) return null;
  const box=el('section',undefined,'layer-breakdown');
  box.append(el('div','叠层预估明细 · 逐干员','layer-head'));
  if (units.length) {
    const list=group('layer-units');
    for (const u of units) {
      const row=group('layer-unit');
      row.append(el('span',u.name+' #'+u.uid,'layer-name'),el('strong','+'+num(u.total),'layer-total'),
        el('small',u.bonds.map(([id,n])=>(view.ctx.bondNames[id]||id)+' +'+num(n)).join(' · '),'layer-detail'));
      list.append(row);
    }
    box.append(list);
  }
  if (stages.length) box.append(el('p','时点：' + stages.map(([label,n])=>label+' +'+num(n)).join('　'),'layer-stages'));
  return box;
}
function resultPanel(label,score,result,view,style,apply) {
  const base=result.baseline.board;
  const panel=group('card assessment '+style,el('h2',label),metrics(score),
  el('div','相对原位　平均漏怪 '+delta(score.leaks-result.baseline.leaks)+'　总叠层 '+delta(score.layers-result.baseline.layers),'diff'),
  boardView(score.board,view.summons,result.tiles,base));
  if (score.diagnosis) {
    const why=group('leak-reason is-'+score.diagnosis.kind,el('strong','漏怪原因　'+score.diagnosis.summary));
    for (const line of score.diagnosis.details) why.append(el('p',line));
    panel.append(why);
  }
  if(apply)panel.append(btn('应用此方案',()=>apply(style==='stack'?'stack':'guard',score)));
  const breakdown=layerBreakdown(score,view);
  if (breakdown) panel.append(breakdown);
  if (score.remaining!=null) panel.append(el('p','协防情景下平均剩余 '+num(score.remaining)+' 只'));
  if (result.bond) {
    const label=view.ctx.bondNames[result.bond]||result.bond;
    panel.append(el('p',label+' 平均新增 '+num(targetGain(score,result.bond))+' 层，较原位 '+
      delta(targetGain(score,result.bond)-targetGain(result.baseline,result.bond))+' 层','target-text'));
  }
  const moves=[],swaps=[];
  for (const [i,p] of score.board.entries()) {
    const old=base[i];
    if (p.uid!==old.uid) {
      swaps.push('备战第 '+(p.fromSlot+1)+' 格 '+p.name+' #'+p.uid+' 换下 '+old.name+' #'+old.uid+'，部署至 '+position(p));
    } else if (changed(p,old)) moves.push(p.name+' #'+p.uid+'　'+position(old)+' → '+position(p));
  }
  if (!swaps.length && !moves.length) panel.append(el('p','保持原摆位'));
  for (const text of [...swaps,...moves]) panel.append(el('div',text,'move'));
  if (score.bondChanges?.length) panel.append(el('p','换人后盟约档位　'+score.bondChanges.map(({id,from,to})=>
    (view.ctx.bondNames[id]||id)+' '+from+' → '+to).join('　'),'tip'));
  const bonds=Object.entries(score.byBond).filter(([,gain])=>gain>0)
    .map(([id,gain])=>(view.ctx.bondNames[id]||id)+' +'+num(gain));
  panel.append(el('p',bonds.join('　') || '本次未测得盟约新增层数','bonds'));
  return panel;
}
function boards(result,view,apply) {
  const {baseline,guard,stack,balance,alternative}=result;
  const original=el('details');
  original.append(el('summary','原摆位　平均漏怪 '+num(baseline.leaks)+'　平均新增 '+num(baseline.layers)+' 层'),
    boardView(baseline.board,view.summons,result.tiles,baseline.board));
  const box=group('outcome',el('p',result.mapName+' · '+(result.finalists!=null&&result.pilotSeeds!==result.seeds?'初筛 '+result.evaluated+' 套、精评 '+result.finalists+' 套，共 '+result.simulations+' 场；精评每套 ':result.evaluated+' 套摆位 × ')+result.seeds+
    ' 次推演 · '+result.count+' 名预计敌人 · 本次搜索范围内排名'),original);
  if (result.benchEvaluated) box.append(el('p','其中 '+result.benchEvaluated+' 套包含备战区换人，装备随干员保留，按换人后的盟约推演。'));
  if (result.search?.submitted) box.append(el('p','模拟退火快速评分 '+result.search.scored+
    ' 套不同摆位，其中 '+result.search.submitted+' 套进入 Live 推演。三项目标只按推演结果排名。','tip'));
  if (view.support.length) box.append(el('p','协防情景 · 假设队友能接住此前各轮为本席接住的数量，逐场估算剩余。原位平均剩余 '+
    num(baseline.remaining)+' 只。样本 '+view.support.map(x=>'R'+x.round+' 接住 '+x.caught+'/'+x.leaks).join('、')+'。不计入排名。'));
  if (result.targetRound>view.round) box.prepend(el('p','预演 R'+result.targetRound+' · 仅使用当前持有的干员，不含未来养成、悬赏及临时增援。','tip'));
  if (result.cap!=='any') box.append(el('p','符合叠层与平衡方案漏怪限制的摆位　'+result.eligible+' / '+(result.finalists??result.evaluated)));
  if (result.same) {
    box.append(el('p','两项目标同解。'+(alternative?'另列一套备选摆位，便于比较。':'没有其他可比较的摆位。'),'tip'));
  }
  const target=result.bond?(view.ctx.bondNames[result.bond]||result.bond)+'叠层最高':'叠层最高';
  const pair=group('pair',resultPanel(result.same?'保血 · 漏怪最少 · '+target:'保血 · 漏怪最少',guard,result,view,'guard',apply));
  if (!result.same) pair.append(resultPanel(target,stack,result,view,'stack',apply));
  else if (alternative) pair.append(resultPanel('备选 · 按叠层排序',alternative,result,view,'stack',apply));
  if (balance===guard || balance===stack) box.append(el('p','平衡方案与'+(balance===guard?'保血':'叠层')+'方案同位。','tip'));
  else pair.append(resultPanel('平衡 · 兼顾保血与叠层',balance,result,view,'guard',apply));
  box.append(el('p','平衡方案在符合限制的摆位中，尽量缩小平均漏怪和目标叠层相对各自最优值的最大差距。'),pair,el('p','位置按 (x,y) 标注，左下角为 (2,2)，向上 x 增加，向右 y 增加。高台用斜纹表示，描边表示调整，箭头表示朝向。'),
    el('p','叠层统计本场各盟约平均新增层数之和。结果受推演模型与抽样影响。'));
  if (result.assumptions.length) box.append(el('p',result.assumptions.join(' · '),'tip'));
  return box;
}

const statusNames={inclusion:'条件下必含',certain:'规则确定',conditional:'有条件唯一',open:'候选范围',missing:'信息不足',blocked:'不可使用'};
function searchPanel(raw,view,verify,apply) {
  const chart=group(''), report=group('validation');
  const filters={bond:'',cap:'any'};
  const cap=select('叠层与平衡方案漏怪限制',[
    ['any','不限漏怪'],['baseline','平均漏怪不高于原位'],['guard','只看平均漏怪最少的摆位'],
    ['worst','单次最多漏怪不高于原位'],['both','平均和单次最多漏怪均不高于原位']
  ],filters.cap,value=>{filters.cap=value;refresh();});
  const bond=select('目标盟约',[],'',value=>{filters.bond=value;refresh();});
  const check=btn('独立复测',()=>verify(filters));
  check.disabled=!!raw.provisional;
  const panel=group('search-results',group('toolbar',el('small','叠层目标'),bond,cap,check),report,chart);
  function bondOptions() {
    const names=[...new Set(raw.scores.flatMap(s=>Object.keys(s.byBond)))].filter(id=>raw.scores.some(s=>s.byBond[id]>0));
    const desired=new Set(view.plan?.goals.map(g=>g.id));
    names.sort((a,b)=>Number(desired.has(b))-Number(desired.has(a)));
    bond.replaceChildren(new Option('全部盟约',''));
    for (const id of names) bond.add(new Option((desired.has(id)?'★ ':'')+(view.ctx.bondNames[id]||id),id));
    bond.value=filters.bond;
    bond.disabled=!names.length;
  }
  function refresh() {
    report.replaceChildren();
    const current=rankLayouts(raw.scores,filters);
    chart.replaceChildren(boards({...raw,...current},view,apply));
  }
  function busy(value) {
    cap.disabled=check.disabled=value;
    bond.disabled=value || bond.options.length<=1;
  }
  function verified({results,seeds,total}) {
    busy(false);
    const labels={baseline:'原摆位',balance:'平衡方案',guard:'保血方案',stack:'叠层方案',alternative:'备选方案'};
    if (!results.stack) labels.guard='两项目标同解';
    const table=el('table'), head=el('tr');
    const goal=filters.bond ? (view.ctx.bondNames[filters.bond]||filters.bond)+'叠层' : '总叠层';
    const support=view.support.length>0;
    for (const label of ['独立复测','平均漏怪','最多漏怪','零漏占比',goal,...(support?['协防后估算']:[])]) head.append(el('th',label));
    table.append(head);
    for (const [key,row] of Object.entries(results)) {
      const tr=el('tr');
      for (const v of [labels[key],num(row.leaks),row.worst,pct(row.clear),num(targetGain(row,filters.bond)),...(support?[num(row.remaining)]:[])]) tr.append(el('td',v));
      table.append(tr);
    }
    const winner=results.stack||results.guard;
    const flags=[];
    if (results.guard.leaks>results.baseline.leaks) flags.push('漏怪方案高于原位');
    if (targetGain(winner,filters.bond)<targetGain(results.baseline,filters.bond)) flags.push('叠层方案低于原位');
    if (!meetsRiskCap(winner,results.baseline,results.guard,filters.cap)) flags.push('叠层方案超过漏怪限制');
    if (!meetsRiskCap(results.balance,results.baseline,results.guard,filters.cap)) flags.push('平衡方案超过漏怪限制');
    report.replaceChildren(table,el('p',total+' 个不同摆位各复测 '+seeds+' 次，使用另一批固定模拟条件。相同摆位共用结果。下方保留原搜索评分。'));
    if (flags.length) report.append(el('p','复测提示　'+flags.join('，'),'tip'));
  }
  bondOptions(); refresh();
  return {panel,bondOptions,busy,verified,clear:()=>report.replaceChildren()};
}

function auditPanel(report) {
  const box=group('audit-report');
  if (!report.length) {box.append(el('p','这份回放没有可核对的道具使用或三连事件。'));return box;}
  const table=el('table'), header=el('tr');
  for (const label of ['效果','规则命中','条件命中','候选覆盖','未知','未符回合']) header.append(el('th',label));
  table.append(header);
  const fmt=metric=>metric.n?metric.hit+'/'+metric.n:'—';
  for (const row of report) {
    const tr=el('tr');
    for (const v of [row.name,fmt(row.certain),fmt(row.conditional),fmt(row.coverage),row.unknown,
      row.misses.join('、')||'—']) tr.append(el('td',v));
    table.append(tr);
  }
  box.append(el('p','按回放原操作和使用前信息核对。分子为符合次数，分母为可核对次数。候选覆盖只说明实际结果符合候选及数量约束。'),table);
  return box;
}

function forecasts(view,command) {
  const {ctx,inventory,effect,uid,advanced,offers}=view;
  const box=group('forecasts'), list=group('prediction-list'), reveal=group('reveal');
  let target=ctx.units.find(u=>u.uid===uid)?.uid ?? (effect ? null : ctx.units[0]?.uid);
  const gold=el('input');
  gold.type='checkbox'; gold.checked=!!advanced;
  const label=el('label'); label.append(gold,' 查看可升级道具的强化效果');
  const chooser=select('目标干员',[['','选择目标干员'],...ctx.units.map(u=>[u.uid,
    u.name+(u.elite?' ★':'')+' #'+u.uid+' · '+u.tier+' 阶 · '+(ctx.bondNames[u.bonds[0]]||'未知盟约')])],target??'',
    id=>{target=id===''?null:Number(id);update();});
  const held=new Set(inventory.map(i=>effectName(i.name)));
  const items=effects.toSorted((a,b)=>Number(b===effect)-Number(a===effect)||Number(held.has(b))-Number(held.has(a)));
  if (effect) {
    const observe=btn('查看回放结果',()=>command('reveal'));
    observe.disabled=!view.hasOutcome;
    reveal.append(el('span',effect+'使用前 · '+(view.hasOutcome?'结果已隐藏':'无可靠后续记录')),observe);
    box.append(reveal);
  }
  const offerLine=el('p',undefined,'tip');box.append(offerLine);
  const shortcuts=el('details',undefined,'shortcuts');
  const routes=group('target-routes');
  let desired='';
  const report=group('audit');
  const audit=btn('核对整局预测',()=>command('audit'));
  if (!view.follow) report.append(audit);
  box.append(group('toolbar',chooser,label),routes,shortcuts,report,el('p','包含未持有道具的假设推演。库存、抽取权重和随机选择可能影响结果。'+
    (ctx.rosterKnown?'':'当前名单不完整。')+(ctx.warning||'')),list);
  function update() {
    held.clear();for(const item of view.inventory)held.add(effectName(item.name));
    offerLine.hidden=!view.offers?.length;
    offerLine.textContent='当前已公开选项　'+(view.offers||[]).join('、');
    list.replaceChildren();
    const wanted=new Set([...(view.plan?.wanted||[]),...(view.plan?.equipment||[])]);
    const pool=new Set([...ctx.cards,...ctx.items,...ctx.units].map(c=>c.name));
    for (const s of ctx.shop||[]) if (s.n) pool.add(s.n);
    const sorted=[...pool].sort((a,b)=>Number(wanted.has(b))-Number(wanted.has(a))||a.localeCompare(b,'zh-CN'));
    const goal=select('想获得的干员或装备',[['','选择想获得的干员或装备'],...sorted.map(n=>[n,(wanted.has(n)?'★ ':'')+n])],desired,v=>{
      desired=v;renderRoutes();
    });
    const links=group('route-links');
    function renderRoutes() {
      links.replaceChildren();
      if (!desired) return;
      const results=targetRoutes(ctx,desired,gold.checked);
      if (!results.length) {links.append(el('p','当前条件下未识别到可行途径。'));return;}
      for (const r of results) {
        const chance=r.chance===null ? (r.fallback?'只在补位池':'概率未知') :
          r.chance===1 ? statusNames[r.status] : '等权估算 '+pct(r.chance);
        const carrier=r.carrier?' · '+r.carrier+(r.elite?' ★':'')+' #'+r.uid:'';
        links.append(btn(r.name+(r.advanced?' ★':'')+carrier+' · '+chance+(r.held?' · 持有':''),()=>{
          if (r.uid!=null) {target=r.uid;chooser.value=String(target);update();}
          const panel=list.children[items.indexOf(r.name)];
          panel.open=true;panel.scrollIntoView({block:'nearest'});
        }));
      }
      links.prepend(el('p','估算的是至少出现一次的机会，假设当前候选等权且库存充足。真实权重未知。'));
    }
    routes.replaceChildren(group('plan-strip',el('small','反查获取途径'),goal),links);
    renderRoutes();
    const matches=narrowTargets(ctx,gold.checked);
    shortcuts.hidden=!matches.length;
    shortcuts.replaceChildren(el('summary','可缩小到唯一结果的目标 · '+matches.length+' 组'));
    for (const match of matches) {
      const link=btn(match.name+' → '+match.carrier+' #'+match.uid+'　'+match.values.join('、')+' · '+statusNames[match.status],()=>{
        target=match.uid; chooser.value=String(target); update();
        const panel=list.children[items.indexOf(match.name)];
        panel.open=true;
        panel.scrollIntoView({block:'nearest'});
      });
      shortcuts.append(link);
    }
    for (const name of items) {
      const upgraded=gold.checked && upgrades.has(name);
      const value=forecast(name,ctx,target,upgraded);
      const panel=el('details',undefined,'prediction '+value.status);
      const header=el('summary');
      const short=value.values?.join('、') || (value.groups.length ?
        value.groups.filter(g=>g.take).map(g=>g.label+' '+g.values.length+' 取 '+g.take).join(' · '):value.reason);
      header.append(el('strong',name+(upgraded?' ★':'')+(held.has(name)?' · 持有':'')),
        el('small',statusNames[value.status]),el('span',short));
      panel.append(header,el('p',value.reason));
      if (name==='驮兽储蓄罐') panel.append(el('p','也称“驼兽储存罐”'));
      const chance=planChance(name,value,view.plan);
      if (chance!==null) panel.append(el('p','结果或选项中至少出现一个阶段目标 · 当前池等权估算 '+pct(chance),'target-text'));
      if (value.gift) panel.append(el('p',value.gift,'tip'));
      for (const g of value.groups) {
        panel.append(el('h3',g.label+(g.take?' · 取 '+g.take+(g.repeat?'，可重复':''):'')),
          group('chips',...g.values.map(v=>el('span',v,wanted.has(v)?'tracked':''))));
      }
      if (value.included?.length) panel.append(el('p','按当前候选及库存假设必含　'+value.included.join('、')));
      if (value.pairs?.length) {
        const pairs=el('details');
        pairs.append(el('summary','双人组合 · 等权估算（共 '+value.pairs.length+' 种）'));
        for (const pair of value.pairs) pairs.append(el('p',
          pair.values.join(' + ')+'　'+pair.ways+'/'+pair.total+' 格对　'+pct(pair.chance)));
        panel.append(pairs);
      }
      if (value.odds) panel.append(el('p','至少获得一名的估算概率　'+value.odds.map(o=>o.name+' '+pct(o.chance)).join('　')));
      if (value.status==='open') {
        const draw=el('span',undefined,'tag');
        panel.append(group('draw',btn('模拟抽取一次',()=>{
          draw.textContent='等权示例，不能预知实机抽取　'+exampleDraw(value).join('、');
        }),draw));
      }
      panel.open=effect ? name===effect : held.has(name) || value.status==='certain';
      list.append(panel);
    }
  }
  gold.onchange=update;
  update();
  return {box,refresh:update,audit:({report:rows})=>report.replaceChildren(audit,auditPanel(rows)),
    observed:({values,prediction,comparison})=>{
      const label={certain:'规则预测',conditional:'有条件唯一预测',coverage:'候选范围',unknown:'无法核对'}[comparison.kind];
      const verdict=comparison.kind==='unknown'?'':comparison.kind==='coverage' ?
        (comparison.hit?' · 覆盖':' · 未覆盖') : (comparison.hit?' · 命中':' · 未命中');
      const original=prediction.values?.length?'　'+prediction.values.join('、'):'';
      reveal.replaceChildren(el('strong',effect+' · 原操作观测　'+values.join('、')),
        el('small',label+original+verdict+'（按原目标和强化状态核对）'));
    }};
}

function reviewPanel(view,send) {
  const box=group(''),actual=group(''),report=group('');
  const number=v=>Number.isFinite(v)?num(v):'未知';
  const run=btn('首领战复盘推演',()=>{
    run.disabled=true;stop.hidden=false;
    report.replaceChildren(el('p','正在模拟共享血池战斗…'));
    send('boss');
  });
  const stop=btn('停止首领推演',()=>send('stopBoss'));
  stop.hidden=true;
  if (view.hasReview) box.append(btn('揭晓本轮实战统计',()=>send('review')),actual);
  if (view.bossReady) box.append(run,stop,
    el('p','按回放分组和实战血池联算 3 次，使用事后信息，仅供复盘。'),report);
  else if (view.round>=14 && !view.follow && !view.effect)
    box.append(el('p','首领联算使用随 WSYX 分发的内置 Live 评测脚本，仅限事后复盘。'));
  return {box,
    settled({review:r}) {
      if (r.kind==='assist') {
        actual.replaceChildren(el('p','R'+view.round+' 协防 · '+(r.status==='settled'?'已结算':'记录不完整')+
          '　全队漏出 '+r.total+'，接住 '+r.caught+'　'+r.defenders.map(d=>d.seat+'P 接住 '+d.caught).join('、')),
          el('p','本席漏出 '+r.leaks+'，获救 '+r.saved+'，进入蓝门 '+r.final+'，超时 '+r.timeout));
      } else {
        actual.replaceChildren(el('p','R'+view.round+' 首领血池 '+number(r.hp)+' · '+
          (r.defeated==null?'未结算':r.defeated?'已击杀':'未击杀')+(r.partial?' · 记录不完整':'')),
          el('p','实战伤害　'+r.players.map(p=>p.seat+'P '+number(p.damage)+' ('+p.source+')').join('　')));
      }
    },
    bossReport({fight:f,message}) {
      run.disabled=false;stop.hidden=true;
      if (!f) return report.replaceChildren(el('p',message,'tip'));
      report.replaceChildren(el('strong','R'+f.round+' '+f.name),
        el('p','实战时长 '+number(f.real)+' 秒 · '+(Number.isFinite(f.simulated)
          ?'成功样本平均击杀 '+number(f.simulated)+' 秒':'模拟未击杀')+' · 样本击杀率 '+number(f.rate)+'%'),
        el('p','按实战时长截取的模拟平均伤害　'+f.players.map(p=>p.seat+'P '+number(p.damage)).join('　')));
      if (f.caps) report.append(el('p','模拟中平均每样本有 '+number(f.caps)+' 次伤害被首领单次限伤规则取消。','tip'));
    }
  };
}

function wavePanel(view) {
  const box=group('card wave-plan');
  const details=el('details');
  details.append(el('summary','整局敌情 · 已知 '+view.waves.length+' / 15 回合'));
  for (const w of view.waves) {
    const enemies=w.enemies.map(e=>e.name+' ×'+e.count).join('、');
    details.append(el('p','R'+w.round+(w.round===view.round?' 本轮':'')+'　'+
      [w.boss,w.label,enemies].filter(Boolean).join(' · '),w.round===view.round?'target-text':''));
  }
  if (view.waves.length<15) details.append(el('p','未收到完整开局计划，仅展示已知波次。'));
  const rounds=values=>values.map(r=>'R'+r).join(' / ');
  const shop=(Array.isArray(view.ctx?.shop)?view.ctx.shop:[]).filter(s=>s&&!s.sold&&s.n);
  if (shop.length) {
    const line=group('wave-shop wave-stock',el('strong','当前商店'));
    for (const s of shop) {
      const kind=s.kind==='char'?'干员':s.kind==='item'||s.kind==='equipment'?'装备':'';
      line.append(el('span','#'+(s.i+1)+' '+s.n+(kind?' · '+kind:'')+(Number.isFinite(s.p)?' · '+num(s.p)+' 金':'')));
    }
    box.append(line);
  }
  if (view.shopTargets.length) {
    const line=group('wave-shop',el('strong','本轮商店可补'));
    for (const t of view.shopTargets) line.append(el('span','第 '+t.slot+' 格 · '+t.name+' → R'+t.round));
    box.append(line);
  }
  for (const tip of view.tips) {
    const row=el('details',undefined,'wave-advice');
    row.open=tip===view.tips[0] || tip.warnings.length>0;
    const title=el('summary');
    title.append(el('span',rounds(tip.rounds),'target-text'),el('strong',tip.reason));
    row.append(title);
    if (tip.advice) row.append(el('p',tip.advice));
    for (const warning of tip.warnings) row.append(el('p',warning,'tip'));
    if (tip.choices.length) row.append(el('p',tip.choices.join('、'),'wave-options'));
    for (const note of tip.notes) {
      const line=el('p',undefined,'wave-note');
      line.append(el('strong',rounds(note.rounds)+'　'),note.text);
      if (note.choices.length) line.append(el('span',note.choices.join('、'),'wave-options'));
      row.append(line);
    }
    box.append(row);
  }
  box.append(details);
  return box;
}

function referencePanel(view,refs,id,change) {
  const box=group('references');
  const planView=group('plan-view');
  const choices=[['','不使用阵容计划'],...refs.plans.map(r=>[r.id,
    r.plan.name+' · '+(r.observedAt?.slice(0,10)||'日期未知')+' · '+r.id.slice(0,6)])];
  function update(value) {
    const plan=refs.plans.find(r=>r.id===value)?.plan;
    const data=view.plan=planAt(plan,view.round,view.ctx);
    planView.replaceChildren();
    if (!data) return;
    const {missing,promote,goals,banned,offers,equipment,upgrade,groups}=data;
    planView.append(el('strong',data.phase));
    if (upgrade) planView.append(el('span','计划升至 '+upgrade+' 本','tip'));
    if (offers.length) planView.append(el('p','商店目标　'+offers.map(o=>o.n+'（格 '+(o.i+1)+'）').join('、'),'target-text'));
    if (missing.length) planView.append(el('p','待招募　'+missing.map(m=>(m.key?'★':'')+m.name).join('、')));
    if (promote.length) planView.append(el('p','待精锐　'+promote.join('、')));
    for (const g of groups) {
      if (g.left) planView.append(el('p','任选组还需 '+g.left+' 名　'+g.options.join(' / ')+(g.options.length<g.left?'（可用人数不足）':'')));
    }
    if (equipment.length) planView.append(el('p','关注装备　'+equipment.join('、')));
    if (goals.length) planView.append(el('p','目标盟约　'+goals.map(g=>(view.ctx.bondNames[g.id]||g.id)+' '+g.level+' 档').join('、')));
    if (banned.length) planView.append(el('p','本局名单未找到　'+banned.join('、'),'tip'));
  }
  if (refs.plans.length) {
    const chooser=select('StrongholdAssistant 阵容计划',choices,id,value=>{update(value);change(value);});
    box.append(group('plan-strip',el('small','阵容计划'),chooser),planView);
    update(id);
  }
  if (refs.battles.length) {
    const evidence=el('details',undefined,'dps-ref');
    evidence.append(el('summary','ArkDPS 关联实战 · '+refs.label+' · '+refs.battles.length+' 条'),
      el('p','手动关联的整场记录。仅供对照，不能推断对应回合，也不参与战斗推演。'));
    for (const record of refs.battles) {
      const table=el('table'), head=el('tr');
      const format=v=>typeof v==='number' ? num(v) : '—';
      evidence.append(el('strong',record.title+' · '+format(record.duration)+' 秒'));
      const columns=[['damage','总伤害'],['effectiveDamage','有效伤害'],['healing','总治疗'],
        ['shield','吸盾'],['dps','平均 DPS'],['hps','平均 HPS']];
      for (const title of ['干员',...columns.map(c=>c[1]),'覆盖']) head.append(el('th',title));
      function renderRows(key) {
        table.replaceChildren(head);
        for (const r of sortBattleRows(record.rows,key)) {
          const tr=el('tr');
          for (const v of [r.name,...columns.map(([field])=>format(r[field])),r.coverage]) tr.append(el('td',v));
          table.append(tr);
        }
      }
      const order=select('实战统计排序',[['','原始顺序'],...columns.map(([k,t])=>[k,t+' 降序'])],'',renderRows);
      renderRows('');
      evidence.append(order,group('battle-scroll',table));
    }
    box.append(evidence);
  }
  return box;
}

export function createTactics(api,message,getState=()=>({})) {
  let refs=references({}), planId='';
  let revision=0, follow=false, active=false, tab='battle', picker, model;
  const send=(type,data={})=>api.tactics(type,{...data,revision}).catch(e=>message(e.message,true));
  const stop=btn('关闭数据',close);
  const toolbar=group('toolbar',btn('打开 Live 回放',()=>send('open'),'primary'),btn('跟随实时局面',()=>send('follow')),stop);
  const choice=group('toolbar'), body=group('tactics-body'), root=group('tactics',group('sources',toolbar,choice),body);
  function intro() {
    stop.hidden=true;
    choice.replaceChildren();
    body.replaceChildren(group('card start',
      el('h2','选择推演数据'),
      el('p',api.nativeLive?'Live 已内置战术推演与随机结果分析，后台模拟不会阻塞主界面。':'Arknights Live 已随 WSYX 内置，无需下载或选择 exe。推演在独立进程中运行包内固定版本的引擎代码。'),
      el('h3','用回放复盘'),el('p','打开 Live 保存的单局 JSONL，在时间轴选择战前阵容，或查看道具使用前的局面。'),
      el('h3','跟随休整期'),el('p',api.nativeLive?'在 Live 主面板开启监听即可，战术服务会自动跟随休整期。':'请先在「模块管理 → Arknights Live」启动内置程序并确认正在监听。工作台会自动读取内置程序的本地只读导出；离开本页将停止跟随。')));
  }
  function close() {
    const wasActive=active;
    active=false; model=null; picker=null; intro();
    if (wasActive) send('close');
  }
  function render(view) {
    const {round,seat,gameVersion,ctx,board,pinned}=view;
    const control=group('toolbar'), pane=group('battle'), status=group('simulation-status'), output=group('');
    view.follow=follow;
    let search, modelResult;
    const panel=referencePanel(view,refs,planId,id=>{planId=id;fc.refresh();search?.bondOptions();});
    const fc=forecasts(view,send);
    const review=reviewPanel(view,send);
    const a=btn('三目标摆位',()=>switchTab('battle')), b=btn('随机结果 · '+effects.length,()=>switchTab('forecast'));
    function switchTab(key) {
      tab=key;
      a.classList.toggle('chosen',tab==='battle'); b.classList.toggle('chosen',tab==='forecast');
      pane.hidden=tab!=='battle'; fc.box.hidden=tab!=='forecast';
    }
    const info=el('small',(follow?'实时 · ':'')+'第 '+round+' 回合 · '+seat+'P · '+(ctx.level??'—')+' 本 · '+gameVersion);
    let waveBox=wavePanel(view);
    let refreshTarget=()=>{};
    const intel=m=>{
      Object.assign(ctx,m.ctx);
      for(const key of ['waves','tips','shopTargets','inventory','offers'])if(m[key]!==undefined)view[key]=m[key];
      const next=wavePanel(view);waveBox.replaceWith(next);waveBox=next;refreshTarget();fc.refresh();
    };
    body.replaceChildren(group('segments',a,b,info),waveBox,panel,review.box,pane,fc.box);
    if (!follow) tab=view.effect || !board.length ? 'forecast' : 'battle';
    switchTab(tab);
    if (!board.length) {
      if (round<14) pane.append(group('card',el('h2','当前局面无法推演'),el('p','需要本席普通回合的战前阵容、地图及波次。首领回合暂不支持自动摆位。')));
      return {intel,observed:fc.observed,audit:fc.audit,settled:review.settled,bossReport:review.bossReport};
    }
    const locks=new Set();
    const choose=select('推演档位',Object.entries(profiles).map(([key,p])=>[key,
      ({quick:'快速',normal:'标准',deep:'深入'})[key]+' · '+p.boards+' 套 × '+p.seeds+' 次']),view.profile,()=>start());
    const benchLabel=el('label'), allowBench=el('input');
    allowBench.type='checkbox';
    allowBench.checked=view.allowBench!==false;
    allowBench.onchange=start;
    benchLabel.append(allowBench,' 允许备战区换人（'+view.benchSize+' 人）');
    benchLabel.title='快速最多换 1 人，标准 2 人，深入 3 人。锁定的干员不会被换下。';
    const lockList=el('details',undefined,'pins');
    lockList.append(el('summary','锁定上场干员、位置与朝向'));
    const pins=group('pin-row');
    for (const u of board) {
      const label=el('label'), cb=el('input');
      cb.type='checkbox';
      cb.disabled=cb.checked=pinned.includes(u.uid);
      cb.onchange=()=>{if (cb.checked) locks.add(u.uid); else locks.delete(u.uid);start();};
      label.append(cb,u.name+' #'+u.uid+(cb.disabled?'（召唤物）':''));
      pins.append(label);
    }
    lockList.append(pins,el('p','切换局面会重置手动锁定。'));
    const run=btn('重新推演',start,'primary'), cancel=btn('取消',()=>send('cancel'));
    cancel.hidden=true;
    const targetOptions=()=>[[String(round),'本轮 R'+round],...view.waves
      .filter(w=>w.round>round && w.round<=13 && !w.boss && w.actions.length)
      .map(w=>[String(w.round),'预演 R'+w.round+' '+w.label])];
    const target=select('预演波次',targetOptions(),round,()=>start());
    refreshTarget=()=>{
      const selected=target.value,options=targetOptions();
      target.replaceChildren(...options.map(([id,label])=>new Option(label,id)));
      target.value=options.some(([id])=>id===selected)?selected:String(round);
    };
    function start(){send('run',{target:Number(target.value),locked:[...locks],allowBench:allowBench.checked,profile:choose.value});}
    control.append(target,choose,benchLabel,run,cancel);
    pane.append(control,lockList,status,output);
    if(view.autoPending)status.append(el('p','局面同步中，稳定后自动推演…'));
    if (view.effect) {
      run.textContent='开始推演';
      status.append(el('p','使用道具前的局面，点击开始推演可比较这时的摆位。'));
    }
    const busy=on=>{run.disabled=on;cancel.hidden=!on;};
    return {
      intel,
      observed:fc.observed,audit:fc.audit,settled:review.settled,bossReport:review.bossReport,
      progress(m) {
        busy(true);
        const bar=el('progress'); bar.max=m.limit; bar.value=m.done;
        if (!m.done) {search=null;output.replaceChildren();}
        status.replaceChildren(bar,el('span',(m.stage==='finalize'?'正在精评 ':m.stage==='screen'?'正在初筛 ':'正在推演 ')+m.done+' / '+m.limit+' 套，每套 '+m.seeds+' 次'));
      },
      applyRejected() { status.append(el('p','方案已更新，请重新选择后应用。')); },
      applied(m) {
        busy(false);
        status.replaceChildren(el('p','参考方案已固定，请手动照图调整。当前回合暂停自动重算。'),
          btn('取消应用并重新推演',()=>send('release')));
        output.replaceChildren(resultPanel('已应用方案',m.score,modelResult,view,'guard'));
      },
      partial(m) {
        modelResult=m.result;
        busy(true);
        status.replaceChildren(el('p','推演中 · 暂定推荐，每套 '+m.result.seeds+' 次，尚未完成精评。'));
        output.replaceChildren(searchPanel(m.result,view,()=>{},
          (plan,score)=>send('apply',{plan,layoutSignature:boardSignature(score.board)})).panel);
      },
      result(m) {
        modelResult=m.result;
        busy(false);status.replaceChildren();
        if(m.result.simulationOnly){
          output.replaceChildren(el('p','观战队友，仅模拟当前阵容'),metrics(m.result.baseline));
          return;
        }
        search=searchPanel(m.result,view,filters=>send('verify',filters),
          (plan,score)=>send('apply',{plan,layoutSignature:boardSignature(score.board)}));
        output.replaceChildren(search.panel);
      },
      verifying(m) {
        busy(true);search?.busy(true);search?.clear();
        status.replaceChildren(el('span','复测中　'+m.done+' / '+m.total+' 套，每套 '+m.seeds+' 次'));
      },
      verified(m) {busy(false);status.replaceChildren();search?.verified(m.report);},
      verifyFailure(m) {busy(false);search?.busy(false);status.replaceChildren(el('p',m.message,'tip'));},
      failure(m) {busy(false);status.replaceChildren(el('p',m.message,'tip'));},
      stopped() {busy(false);search?.busy(false);status.replaceChildren(el('p',search?'复测已取消，保留搜索评分':'已取消推演'));}
    };
  }
  api.onTactics(m=>{
    if (m.type==='opening') {
      refs=references(getState());planId='';
      active=true; follow=m.follow; picker=null; model=null; tab='battle'; revision=0;
      message(''); stop.hidden=false;
      choice.replaceChildren();body.replaceChildren(el('p',follow?'正在读取本地局面…':'正在从回放还原战前局面…'));return;
    }
    if (!active) return;
    if (m.type==='index') {
      refs=references(getState(),m.sourceId);planId=refs.suggested;
      picker=select('回合与事件',m.items.map(i=>[i.index,i.label]),m.index,index=>send('select',{index:Number(index)}));
      choice.replaceChildren(el('small','回合与事件'),picker,el('small',m.items.length+' 个局面'));
    } else if (m.type==='error' || m.type==='waiting' || m.type==='loading') {
      revision=m.revision; model=null;
      if (m.type==='loading' && picker) picker.value=String(m.index);
      body.replaceChildren(el('div',m.message||'正在准备局面…','card empty'));
    } else if (m.type==='view') {
      revision=m.revision;model=render(m);
    } else if (m.revision===revision) model?.[m.type]?.(m);
  });
  intro();
  return {root,close};
}
