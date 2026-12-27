import { createTactics } from './tactics.js';
const api=window.wsxy,content=document.querySelector('#content'),summary=document.querySelector('#summary'),status=document.querySelector('#status');
let state,view=api.nativeLive?'tactics':'modules',selected=new Set(),filter='all',detailId=null;
const E=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n};
const button=(label,fn,cls)=>{const b=E('button',label,cls);b.onclick=fn;return b};
const fmt=x=>x===null||x===undefined?'—':typeof x==='number'?x.toLocaleString('zh-CN',{maximumFractionDigits:1}):String(x);
const pluginName=id=>state.plugins.find(p=>p.id===id)?.name||id;
const date=x=>x?new Date(x).toLocaleString('zh-CN'):'未知';
const outcome=x=>({victory:'胜利',defeat:'失败',abandoned:'退出'}[x]||'未知');
function message(m,error=false){status.textContent=m;status.className=error?'error':''}
async function run(fn){
  try{message('处理中…');const result=await fn();state=await api.state();render();message(typeof result==='string'?result:'完成');}
  catch(e){message(e.message||String(e),true)}
}
function table(head,rows){const t=E('table'),thead=E('thead'),hr=E('tr');head.forEach(h=>hr.append(E('th',h)));thead.append(hr);t.append(thead);const body=E('tbody');for(const row of rows){const tr=E('tr');for(const value of row){const td=E('td');if(value instanceof Node)td.append(value);else td.textContent=fmt(value);tr.append(td)}body.append(tr)}t.append(body);return t}
function stats(){summary.replaceChildren();const g=E('div',undefined,'grid');for(const [label,value] of [[api.nativeLive?'支持数据来源':'已配置上游',api.nativeLive?state.plugins.length:Object.keys(state.paths).length+'/'+state.plugins.length],['已导入历史',state.records.length],['手动关联对局',Object.keys(state.groups).length]]){const c=E('div',undefined,'card');c.append(E('div',label,'tag'),E('div',fmt(value),'metric'));g.append(c)}summary.append(g)}
function modules(){
  const grid=E('div',undefined,'grid');
  for(const p of state.plugins){
    const embedded=state.embedded?.[p.id];
    const historyOnly=state.nativeLive||state.packaged&&!embedded&&p.id==='ark-dps';
    const card=E('article',undefined,'card');
    card.append(E('h2',p.name),E('p',p.version+' · '+p.license,'tag'),E('p',state.nativeLive?'历史与阵容适配器已内置':embedded?'已内置（随 WSXY 分发）':historyOnly?'历史导入已内置 · 独立程序未内置（可选）':state.paths[p.id]?'已配置（未验证连接）':'未配置上游程序'));
    const list=E('ul');for(const cap of p.capabilities)list.append(E('li',cap));
    const description=state.nativeLive?'在 Live 内导入此来源的历史数据，查看统计、目标阵容并手动关联对局。':embedded?p.id==='arknights-live'?'推演与实时导出使用随 WSXY 分发的内置程序，无需另行下载、选择 exe 或修改上游源码。':p.id==='stronghold-assistant'?'完整的自包含程序随 WSXY 分发，无需另行下载、配置 .NET 或选择 exe；点击「启动内置程序」由它打开自己的窗口，历史文件也可直接导入。':'推演与实时导出使用随 WSXY 分发的内置程序，无需另行下载、选择 exe 或修改上游源码。':historyOnly?'BattleRecord JSON 历史摘要导入已内置，无需安装 ArkDPS。独立的 ArkDPS 桌面程序未内置于发行包，WSXY 的战术推演与历史功能也不依赖它。':p.id==='arknights-live'?'战术推演使用本机 Live 引擎。支持回放和可选源码版实时桥接。':'支持独立启动与历史摘要导入。';
    card.append(E('h3','上游功能范围'),list,E('p',description));
    const actions=E('div',undefined,'actions');
    if(!historyOnly){
      const launch=button(embedded?'启动内置程序':'启动上游',()=>run(()=>api.launch(p.id)));
      launch.disabled=embedded?!embedded.canLaunch:!state.paths[p.id];
      if(embedded&&!embedded.canLaunch)launch.title='内置程序未完整构建';
      if(!embedded)actions.append(button('选择程序',()=>run(()=>api.chooseExe(p.id))));
      actions.append(launch);
    }
    actions.append(button('导入历史',()=>run(async()=>{const r=await api.importRecords(p.id);return r?'新增 '+r.added+'，补充阵容 '+(r.updated||0)+'，重复 '+r.duplicates:'已取消导入'}),'primary'));
    card.append(actions);grid.append(card);
  }
  content.append(grid);
}
function recordDetail(r){const c=E('article',undefined,'card detail');c.append(E('h2',r.title),E('p',pluginName(r.pluginId)+' · '+r.coverage),E('p','时间：'+date(r.observedAt)+' · 时长（秒）：'+fmt(r.duration)+' · 结果：'+outcome(r.outcome)));if(r.lineup)c.append(E('p','目标阵容：'+r.lineup));const labels={frames:'帧数',seat:'席位',operators:'统计行数',round:'回合',kills:'击杀',banned:'禁用干员数'};c.append(table(['字段','数值'],Object.entries(r.metrics||{}).map(([k,v])=>[labels[k]||k,v])));if(r.rows.length)c.append(E('h3','干员累计数据'),table(['干员','总伤害','有效伤害','DPS','治疗','HPS','吸收护盾','采样'],r.rows.map(x=>[x.name,x.damage,x.effectiveDamage,x.dps,x.healing,x.hps,x.shield,x.coverage])));if(r.rounds?.length)c.append(table(['回合','起始资金'],r.rounds.map(x=>[x.round,x.startMoney])));content.append(c)}
function history(){const bar=E('div',undefined,'toolbar'),sel=E('select');sel.setAttribute('aria-label','来源筛选');for(const p of [{id:'all',name:'全部来源'},...state.plugins]){const o=E('option',p.name);o.value=p.id;sel.append(o)}sel.value=filter;sel.onchange=()=>{filter=sel.value;render()};const label=E('input');label.type='text';label.placeholder='关联名称（可选）';const group=button('关联选中记录',()=>run(async()=>{await api.group([...selected],label.value);selected.clear();return '已手动关联'}),'primary');group.disabled=selected.size<2;bar.append(sel,label,group);content.append(bar);const records=state.records.filter(r=>filter==='all'||r.pluginId===filter).sort((a,b)=>String(b.observedAt).localeCompare(String(a.observedAt)));if(!records.length){content.append(E('div',api.nativeLive?'尚无记录，可在数据导入中选择历史文件。':'尚无记录。可在模块管理中选择上游历史文件导入。','card empty'));return}const rows=records.map(r=>{const cb=E('input');cb.type='checkbox';cb.checked=selected.has(r.id);cb.setAttribute('aria-label','选择 '+r.title);cb.onchange=()=>{if(cb.checked)selected.add(r.id);else selected.delete(r.id);group.disabled=selected.size<2};return [cb,button(r.title,()=>{detailId=r.id;render()}),pluginName(r.pluginId),date(r.observedAt),outcome(r.outcome),fmt(r.duration)]});const c=E('div',undefined,'card');c.append(table(['选择','记录','来源','观察时间','结果','秒'],rows));content.append(c);const r=state.records.find(r=>r.id===detailId);if(r)recordDetail(r)}
function groups(){const entries=Object.entries(state.groups);if(!entries.length){content.append(E('div','暂无关联。从历史与复盘选择两条或更多记录进行手动关联。','card empty'));return}for(const [id,g] of entries){const c=E('article',undefined,'card detail');c.append(E('h2',g.label),E('p','手动关联，不代表已核实是同一小局；不同来源的数值不会自动相加。'),table(['来源','记录','时间'],g.ids.map(id=>state.records.find(r=>r.id===id)).filter(Boolean).map(r=>[pluginName(r.pluginId),r.title,date(r.observedAt)])),button('解除关联',()=>run(()=>api.ungroup(id))));content.append(c)}}
const tactical=createTactics(api,message,()=>state);
function tactics(){summary.replaceChildren();content.append(tactical.root)}
const headings={tactics:['战术推演','基于本席休整期局面，比较摆位并查看随机效果。'],modules:[api.nativeLive?'数据导入':'模块管理',api.nativeLive?'导入 Live、StrongholdAssistant 与 ArkDPS 历史数据。':'配置上游工具或导入已保存的历史数据。'],history:['历史与复盘','按来源浏览记录，不完整的指标保持未知。'],groups:['对局关联','显式建立跨来源记录关联。']};
function render(){document.querySelector('#title').textContent=headings[view][0];document.querySelector('#subtitle').textContent=headings[view][1];document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('selected',b.dataset.view===view));stats();content.replaceChildren();({modules,tactics,history,groups}[view])()}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{if(!state)return;if(!api.nativeLive && view==='tactics' && b.dataset.view!=='tactics')tactical.close();message('');view=b.dataset.view;render()});
api.state().then(s=>{state=s;if(api.nativeLive){document.title='Live · 战术与复盘';document.querySelector('.brand').textContent='Live 作战分析';document.querySelector('[data-view="modules"]').textContent='数据导入';document.querySelector('aside footer').textContent='Live 内置工作台 · 本地数据';}render();void api.ready?.();}).catch(e=>message(e.message,true));
