// Actual Preact interaction regression. Requires Playwright and Chromium.
const {buildSync}=require('../upstreams/arknights-live/node_modules/esbuild');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const live=path.resolve(__dirname,'../upstreams/arknights-live');
const bundle=buildSync({stdin:{contents:`
  import {render,h} from 'preact';
  import {WsxyTacticsWidget} from './ui/overlay/widgets/WsxyTacticsWidget';
  import {QuickModalLayer} from './ui/overlay/widgets/QuickModalLayer';
  window.requests=[];
  const run=bonds=>window.requests.push(bonds);
  window.draw=({modal,...p})=>render(modal
    ? h(QuickModalLayer,{...p,assetsBase:'',tab:'sim',onSelectTab(){},onClose(){},onRerunSim:run})
    : h(WsxyTacticsWidget,{...p,assetsBase:'',onRerun:run}),document.getElementById('root'));
`,resolveDir:live},bundle:true,write:false,format:'iife',jsx:'automatic',jsxImportSource:'preact',
  tsconfig:path.join(live,'tsconfig.ui.json')}).outputFiles[0].text;
const score={leaks:0,layers:6,worst:0,clear:1,byBond:{A:1,B:2,C:3},
  board:[{uid:1,name:'测试干员',x:2,y:2,dir:0}],changes:0};
const names={A:'炎',B:'医师',C:'技力'};
const result={mapName:'地图',count:2,evaluated:4,seeds:4,provisional:true,targetRound:null,same:true,
  assumptions:[],original:score,plans:[{...score,key:'guard',label:'保血'},
    {...score,key:'stack',label:'叠层最高',sameAs:'guard'},{...score,key:'balance',label:'平衡',sameAs:'guard'}],
  targetBonds:[],bondChoices:['A','B','C'],bondNames:names,tiles:[],summons:[]};
const initial=modal=>({modal,state:{round:5,mySeat:1,phase:'prep',board:[{id:1,x:2,y:2,dn:0}],bench:[]},
  tactics:{schema:'wsxy.overlay-tactics/1',round:5,seat:1,follow:true,revision:7,status:'running',updatedAt:1,
    boardSignature:'1:2:2:0',targetBonds:[],bondChoices:['A','B','C'],bondNames:names,
    progress:{done:4,limit:32,seeds:4},result}});
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium',headless:true});
  try {
    for(const {modal,width} of [{modal:false,width:240},{modal:false,width:420},{modal:true,width:420}]){
      const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.setContent(`<div id="root" style="width:${width}px"></div>`);
      for(const file of ['ui/shared/theme.css','ui/overlay/overlay.css','ui/shared/wsxy-tactics.css'])
        await page.addStyleTag({path:path.join(live,file)});
      await page.addScriptTag({content:bundle});
      const props=initial(modal),draw=()=>page.evaluate(p=>draw(p),props);
      await draw();
      assert.equal(await page.getByRole('tab').count(),3,'provisional results retain all objectives');
      const group=page.getByRole('group',{name:'叠层有效词条'});
      const chip=name=>group.getByRole('button',{name,exact:true});
      const submit=()=>chip('按所选重算').click();
      const requests=()=>page.evaluate(()=>requests);
      const positions=()=>group.locator('.wsxy-effective-chip').evaluateAll(els=>els.map(el=>{
        const {x,y,width,height}=el.getBoundingClientRect();return {name:el.textContent,x,y,width,height};
      }));
      const before=await positions();
      await chip('炎').click();await chip('医师').click();
      assert.deepEqual(await positions(),before,'selection must not resize or move any option');
      assert.deepEqual(await requests(),[],'multiple edits must not start searches');
      assert.equal(await chip('炎').getAttribute('aria-pressed'),'true');
      props.tactics.progress.done=8;props.tactics.updatedAt++;
      await draw();
      assert.deepEqual(await positions(),before,'progress must not move the controls');
      assert.equal(await chip('医师').getAttribute('aria-pressed'),'true','progress must retain the draft');
      await submit();assert.deepEqual(await requests(),[['A','B']]);
      await group.evaluate(el=>window.selector=el);
      await chip('技力').click();
      props.tactics.result=undefined;props.tactics.targetBonds=['A','B'];props.tactics.progress.done=0;
      props.tactics.updatedAt++;await draw();
      assert.deepEqual(await positions(),before,'clearing recommendations must not move the controls');
      assert.equal(await group.evaluate(el=>el===window.selector),true,'selector must remain mounted without a result');
      assert.equal(await chip('技力').getAttribute('aria-pressed'),'true','acknowledgement must preserve newer edits');
      await chip('炎').click();
      assert.deepEqual(await requests(),[['A','B']],'editing during a search must not interrupt it');
      await submit();assert.deepEqual(await requests(),[['A','B'],['B','C']]);
      props.tactics.targetBonds=['B','C'];props.tactics.status='ready';
      props.tactics.bondChoices=['C','B','A'];
      props.tactics.result={...result,provisional:false,targetBonds:['B','C']};props.tactics.updatedAt++;
      await draw();
      assert.deepEqual(await positions(),before,'new result ranking must not reorder the controls');
      assert.equal(await page.getByRole('tab').count(),3,'final results retain all objectives even for identical layouts');
      const tabPositions=()=>page.getByRole('tab').evaluateAll(els=>els.map(el=>{
        const {x,y,width,height}=el.getBoundingClientRect();return {name:el.textContent,x,y,width,height};
      }));
      const tabsBefore=await tabPositions();
      await page.getByRole('tab',{name:'平衡',exact:true}).click();
      assert.deepEqual(await tabPositions(),tabsBefore,'switching objectives must not move any tab');
      await page.getByText('与保血推荐摆位相同',{exact:true}).waitFor();
      assert.equal(await chip('按所选重算').isDisabled(),true);
      await chip('全部').click();assert.equal((await requests()).length,2);
      await submit();assert.deepEqual(await requests(),[['A','B'],['B','C'],[]]);
      props.tactics.targetBonds=[];await draw();
      await chip('炎').click();
      props.tactics.revision++;props.tactics.updatedAt++;await draw();
      assert.equal(await chip('炎').getAttribute('aria-pressed'),'false','a new revision clears an unsubmitted draft');
      props.state.round++;await draw();assert.equal(await group.count(),0,'no stale controls across rounds');
      props.state.round=5;props.state.viewingSeat=2;props.tactics.seat=2;
      props.tactics.result={...result,simulationOnly:true,plans:[]};await draw();
      assert.equal(await group.count(),0,'spectating provides simulation only');
      assert.deepEqual(errors,[]);
      await page.close();
      console.log(`PASS ${modal?'详情弹窗':`${width}px 悬浮窗`}：按钮坐标固定、多选后重算、推演中编辑、全部、草稿清理与观战`);
    }
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
