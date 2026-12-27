const {buildSync}=require('../upstreams/arknights-live/node_modules/esbuild');
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),live=path.join(root,'upstreams/arknights-live'),out=process.argv[2];
if(!out)throw Error('用法 node tools/validate-overlay-panel.cjs <报告目录>');
fs.mkdirSync(out,{recursive:true});
const built=buildSync({stdin:{contents:`import{render,h}from'preact';import{OverlayApp}from'./ui/overlay/OverlayApp';import{Settings}from'./ui/studio/career/Companion';import{normalizeOverlayPreferences}from'./ui/shared/phase-layout';
window.normalizePrefs=normalizeOverlayPreferences;window.mount=()=>render(h(OverlayApp),document.getElementById('root'));window.settings=()=>{document.getElementById('root').style.overflow='auto';render(h(Settings,{prefs:{autoStart:false,hideOnStart:false},interfaces:[],appInfo:null,overlayPrefs:window.prefs,onOverlayPrefsPatch:async p=>{await overlayApi.setPreferences(p);settings()},update(){}}),document.getElementById('root'))};`,resolveDir:live},bundle:true,write:false,format:'iife',jsx:'automatic',jsxImportSource:'preact',tsconfig:path.join(live,'tsconfig.ui.json'),outfile:path.join(out,'bundle.js')});
(async()=>{
 const {layout,replayEngine}=await import(pathToFileURL(path.join(root,'src/tactics/runtime.js')));
 const {boardSignature}=await import(pathToFileURL(path.join(root,'src/tactics/overlay-live.js')));
 const {engine,frames}=replayEngine(layout(live),path.join(live,'scripts/fixtures/records/fixture-v3_1_1-multi-full.jsonl'));
 let state,snapshot;for(const f of frames){engine.push(f);if(engine.current.round===8&&engine.current.phase==='prep'){state=structuredClone(engine.snapshot());snapshot=engine.buildSimSnapshot()}else if(state&&engine.current.phase==='battle')break;}
 const board=snapshot.board.map(({uid,name,x,y,dir})=>({uid,name,x,y,dir}));
 const score={board,leaks:0,layers:5,worst:0,clear:1,byBond:{A:5},changes:0};
 const tactics={schema:'wsyx.overlay-tactics/1',revision:1,follow:true,status:'ready',round:8,seat:state.mySeat,boardSignature:boardSignature(board),
 result:{mapName:'公开样例',count:2,evaluated:8,seeds:12,same:true,original:score,plans:[{...score,key:'guard',label:'保血'}],bondNames:{A:'盟约'},tiles:[],summons:[],assumptions:[]},
 intel:{waves:[],shop:[{i:0,n:'测试装备',kind:'item',p:2}],equipmentCatalog:[{name:'测试装备',tier:1}],equipmentSources:[]}};
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)}),reports=[];
 try{for(const [width,height,dpr]of [[1280,720,2],[1920,1080,1],[2560,1440,1.5]]){
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:dpr}),page=await context.newPage(),errors=[];page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('http://panel.local/**',r=>r.fulfill({contentType:'text/html',body:'<div id="root"></div>'}));
 await page.addInitScript(({state,tactics})=>{
 window.fixture=state;window.tactics=tactics;window.callbacks={};window.calls=[];window.prefs=JSON.parse(localStorage.getItem('prefs')||'null');
 const sub=k=>cb=>{callbacks[k]=cb;return()=>{delete callbacks[k]}};
 window.panelStatus={preview:true,attached:true,mode:'fullscreen',railVisible:false,unlocked:false,unlockReason:'none',widgetsHidden:false,targetTitle:'预览',calibrating:false};
 window.overlayApi={assetsBase:'http://panel.local/assets',onFrame:sub('frame'),onSimState:sub('sim'),onStatus:sub('status'),onPreferences:sub('prefs'),onDrawerToggle:sub('drawer'),onCursor:sub('cursor'),onModal:sub('modal'),
 getPreferences:async()=>prefs||normalizePrefs({}),routeData:async()=>null,terrainMap:async()=>null,
 ready:async()=>{prefs=prefs||normalizePrefs({});callbacks.frame({state:fixture,listening:true});callbacks.status(window.panelStatus);callbacks.prefs(prefs)},
 setPreferences:async p=>{prefs=normalizePrefs({...prefs,...p},prefs);localStorage.setItem('prefs',JSON.stringify(prefs));callbacks.prefs?.(prefs);calls.push(p);return prefs},
 wsyxTactics:async()=>window.tactics,wsyxTacticsRun:async()=>{},wsyxTacticsApply:async()=>true,setHoverInteractive:async on=>{window.lastHover=on},setDrawerOpen:async()=>{},openModal:async()=>{},
 toggleUnlock:async()=>{window.panelStatus={...window.panelStatus,unlocked:!window.panelStatus.unlocked};callbacks.status(window.panelStatus)},setCalibrating:async on=>{window.panelStatus={...window.panelStatus,calibrating:on};callbacks.status(window.panelStatus)},
 enemyIntel:async()=>({hpKind:'unit',hp:1000,attack:100,defense:50,resistance:10,speed:1,interval:2,range:1,weight:1,tilesPerSecond:1,mechanics:['测试机制'],immune:[],source:'base',attackType:'物理',flying:false})};
 },{state,tactics});
 const mount=async()=>{await page.goto('http://panel.local/');for(const f of ['ui/shared/theme.css','ui/overlay/overlay.css','ui/shared/wsyx-tactics.css'])await page.addStyleTag({path:path.join(live,f)});for(const f of built.outputFiles.filter(f=>f.path.endsWith('.css')))await page.addStyleTag({content:f.text});await page.addScriptTag({content:built.outputFiles.find(f=>f.path.endsWith('.js')).text});await page.evaluate(()=>mount())};
 await mount();const panel=page.getByRole('region',{name:'战局助手'});await panel.getByRole('button',{name:'收起 ▴',exact:true}).waitFor();
 assert.equal(await page.locator('.ov-top-bar-root:not(.is-embedded)').count(),0);
 const rect=await panel.boundingBox();assert.ok(rect.x+rect.width>width*.95&&rect.x+rect.width<=width+1&&rect.y<height*.05&&rect.y+rect.height<height,'默认主面板应贴合右上角');
 await panel.getByRole('button',{name:'应用',exact:true}).click();await panel.getByRole('button',{name:'取消应用并重算',exact:true}).waitFor();
 await page.evaluate(()=>{fixture={...fixture,board:fixture.board.map((u,i)=>i?u:{...u,dn:(u.dn+1)%4})};callbacks.frame({state:fixture,listening:true})});
 await panel.getByRole('button',{name:'收起 ▴',exact:true}).click();assert.equal(await panel.getByRole('button',{name:'取消应用并重算',exact:true}).isVisible(),false);
 await page.waitForFunction(()=>lastHover===false);
 if(width===1920)await page.screenshot({path:path.join(out,'collapsed.png')});
 await panel.getByRole('button',{name:'展开 ▾',exact:true}).click();await panel.getByRole('button',{name:'取消应用并重算',exact:true}).waitFor();
 await panel.getByRole('button',{name:'收起 ▴',exact:true}).click();await mount();await panel.getByRole('button',{name:'展开 ▾',exact:true}).waitFor();
 await page.evaluate(()=>callbacks.drawer());await panel.getByRole('button',{name:'收起 ▴',exact:true}).waitFor();
 if(width===1920)await page.screenshot({path:path.join(out,'combined.png')});
 await page.evaluate(()=>settings());
 for(const label of ['战术摆位','敌情与出怪','装备追踪','本轮商店','本回合叠层','协防与血量','布局工具','禁用干员','首领预测','首领伤害统计'])await page.getByRole('checkbox',{name:'悬浮窗'+label,exact:true}).uncheck();
 if(width===1920)await page.screenshot({path:path.join(out,'settings.png')});
 await page.evaluate(()=>mount());await panel.getByText('功能已关闭，可在 Live 设置中开启。',{exact:true}).waitFor();
 assert.equal(await panel.getByRole('button',{name:'应用',exact:true}).count(),0);assert.equal(await panel.getByText('装备追踪',{exact:true}).count(),0);assert.equal(await panel.locator('[data-enemy-id]').count(),0);
 await page.evaluate(async()=>overlayApi.setPreferences({panelSections:{enemy:true}}));
 const enemy=panel.locator('[data-enemy-id]').first();await enemy.scrollIntoViewIfNeeded();await enemy.hover();await page.getByRole('tooltip').waitFor();
 const tip=await page.getByRole('tooltip').boundingBox();assert.ok(tip.x>=0&&tip.x+tip.width<=width+1&&tip.y>=0&&tip.y+tip.height<=height+1);
 await panel.getByRole('button',{name:'收起 ▴',exact:true}).click();await page.getByRole('tooltip').waitFor({state:'detached'});
 await page.evaluate(async()=>{await overlayApi.setPreferences({panelCollapsed:false,panelSections:{tactics:true,enemy:true},disabledWidgets:{sim:true,enemy:true}});settings()});
 for(const name of ['战术摆位','敌情与出怪']){
   const box=page.getByRole('checkbox',{name:'悬浮窗'+name,exact:true});assert.equal(await box.isChecked(),false);await box.check();
 }
 await page.evaluate(()=>mount());await panel.getByRole('button',{name:'应用',exact:true}).waitFor();
 await page.evaluate(()=>overlayApi.toggleUnlock());
 await panel.getByRole('button',{name:'4角校准',exact:true}).click();
 await panel.getByRole('button',{name:'完成校准',exact:true}).click();
 await panel.getByRole('button',{name:'✓ 完成',exact:true}).click();
 await panel.getByRole('button',{name:'应用',exact:true}).waitFor();
 await page.evaluate(()=>overlayApi.setPreferences({positionOverrides:{prep:{sim:{x:94,y:80}}},scaleOverrides:{prep:{sim:1.5}}}));
 await page.waitForFunction(()=>document.querySelector('.unified-live-panel').getBoundingClientRect().top>innerHeight*.7);
 const moved=await panel.boundingBox();assert.ok(moved.x>=0&&moved.x+moved.width<=width+1&&moved.y+moved.height<=height+1,'旧坐标或放大后仍应在屏内');
 assert.deepEqual(errors,[]);reports.push({width,height,dpr,status:'passed'});await context.close();
 }}finally{await browser.close()}
 fs.writeFileSync(path.join(out,'ui.json'),JSON.stringify(reports,null,2)+'\n');console.log(`PASS ${reports.length} 组合：合并、收起保持方案、重启恢复、F10、设置开关、敌人属性`);
})().catch(e=>{console.error(e);process.exitCode=1});
