// Optional browser regression. Requires Playwright and a Chromium installation.
const {buildSync}=require('../upstreams/arknights-live/node_modules/esbuild');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const live=path.resolve(__dirname,'../upstreams/arknights-live');
const out=process.argv[2];
if(!out)throw Error('用法 node tools/validate-live-ui.cjs <报告目录>');
fs.mkdirSync(out,{recursive:true});
const bundle=buildSync({stdin:{contents:"import{render,h}from'preact';import{WsxyTacticsWidget}from'./ui/overlay/widgets/WsxyTacticsWidget';window.draw=p=>render(h(WsxyTacticsWidget,{...p,assetsBase:'',onRerun(){}}),document.getElementById('root'));",resolveDir:live},
  bundle:true,write:false,format:'iife',jsx:'automatic',jsxImportSource:'preact',tsconfig:path.join(live,'tsconfig.ui.json')}).outputFiles[0].text;
const unit={uid:1,name:'测试干员',x:2,y:2,dir:0};
const score={leaks:0,layers:4,worst:0,clear:1,byBond:{A:4},board:[unit],changes:0};
const result={mapName:'地图',count:2,evaluated:4,seeds:4,provisional:true,targetRound:null,same:true,
  assumptions:[],original:score,plans:[{...score,key:'guard',label:'保血'}],bondNames:{A:'盟约'},tiles:[],summons:[]};
const initial=()=>({state:{round:5,mySeat:1,phase:'prep',board:[{id:1,x:2,y:2,dn:0}],bench:[]},
  tactics:{schema:'wsxy.overlay-tactics/1',round:5,seat:1,follow:true,revision:7,status:'running',
    boardSignature:'1:2:2:0',progress:{done:4,limit:32,seeds:4},result}});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||
   (fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),headless:true});
 const reports=[];
 try {
  for(const viewport of [{width:1280,height:720},{width:1920,height:1080},{width:2560,height:1440}])
  for(const deviceScaleFactor of [1,1.25,1.5,2]) {
   const context=await browser.newContext({viewport,deviceScaleFactor}),page=await context.newPage(),errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.route('http://validation.local/**',r=>r.fulfill({contentType:'text/html',body:'<div id="root" style="width:420px"></div>'}));
   await page.goto('http://validation.local/');
   await page.addStyleTag({path:path.join(live,'ui/shared/theme.css')});
   await page.addStyleTag({path:path.join(live,'ui/overlay/overlay.css')});
   await page.addStyleTag({path:path.join(live,'ui/shared/wsxy-tactics.css')});
   await page.addScriptTag({content:bundle});
   await page.evaluate(()=>{window.requests=[];window.overlayApi={wsxyTacticsApply:(...args)=>{
     requests.push(args);return new Promise(resolve=>{window.confirmApplication=resolve;});}};});
   const props=initial();
   await page.evaluate(p=>draw(p),props);
   const apply=page.getByRole('button',{name:'应用',exact:true});
   const bounds=await apply.boundingBox();
   assert.ok(bounds&&bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=viewport.width&&
     bounds.y+bounds.height<=viewport.height,'应用按钮必须位于可见视口内');
   await apply.click();
   assert.deepEqual(await page.evaluate(()=>requests[0]),['guard',7,'1:2:2:0']);
   props.state.board[0].x=3;
   await page.evaluate(p=>draw(p),props);
   await page.getByRole('button',{name:'正在固定…',exact:true}).waitFor();
   await page.evaluate(()=>confirmApplication(true));
   await page.getByRole('button',{name:'取消应用并重算',exact:true}).waitFor();
   props.tactics.appliedPlan='guard';props.tactics.status='ready';
   await page.evaluate(p=>draw(p),props);
   await page.getByRole('button',{name:'取消应用并重算',exact:true}).click();
   assert.deepEqual(await page.evaluate(()=>requests[1].slice(0,2)),[null,7]);
   await page.evaluate(()=>confirmApplication(true));
   props.state.round=6;
   await page.evaluate(p=>draw(p),props);
   await page.waitForFunction(()=>![...document.querySelectorAll('button')].some(b=>b.textContent==='取消应用并重算'));
   assert.equal(await page.getByRole('button',{name:'应用',exact:true}).count(),0,'跨回合不得继续应用旧方案');
   props.state.round=5;props.state.viewingSeat=2;
   props.tactics.seat=2;props.tactics.appliedPlan=undefined;props.tactics.boardSignature='1:3:2:0';
   props.tactics.result={...result,simulationOnly:true,plans:[],provisional:false,seeds:12};
   await page.evaluate(p=>draw(p),props);
   await page.getByText('队友当前阵容模拟',{exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'应用',exact:true}).count(),0);
   assert.equal(await page.getByRole('tab').count(),0);
   assert.deepEqual(errors,[]);
   if(viewport.width===1280&&deviceScaleFactor===2)
     await page.screenshot({path:path.join(out,'teammate-1280-200.png')});
   reports.push({viewport,deviceScaleFactor,status:'passed'});
   await context.close();
  }
 } finally {await browser.close();}
 fs.writeFileSync(path.join(out,'ui.json'),JSON.stringify(reports,null,2)+'\n');
 console.log(`PASS ${reports.length} 浏览器显示组合，覆盖应用确认、手动调整保持、取消、跨回合清理和观战`);
})().catch(error=>{console.error(error);process.exitCode=1});
