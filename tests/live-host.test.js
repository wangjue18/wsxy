import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLiveWorkbench} from '../src/desktop/live-host.js';

test('Live owns its workbench, follows without a window and validates IPC senders',async()=>{
 const root=await mkdtemp(join(tmpdir(),'live-host-'));
 const handlers=new Map(),windows=[];
 class Window extends EventEmitter {
   constructor(options){super();this.options=options;this.webContents=new EventEmitter();this.webContents.mainFrame={};
     this.events=[];this.webContents.send=(channel,event)=>this.events.push(event);this.webContents.setWindowOpenHandler=()=>{};windows.push(this);}
   isDestroyed(){return !!this.dead}
   loadFile(file){this.file=file;return Promise.resolve()}
   show(){} focus(){}
   destroy(){this.dead=true;this.emit('closed')}
 }
 class Session {
   constructor(publish){this.publish=publish;this.opens=[];}
   async open(location,file,follow){this.child={connected:true};this.opens.push({location,file,follow});this.publish({type:'opening',follow});}
   close(){this.child=null;}
   command(type,data){this.last={type,data};}
 }
 const deps={app:{getPath:()=>root},BrowserWindow:Window,
   ipcMain:{handle:(name,fn)=>handlers.set(name,fn),removeHandler:name=>handlers.delete(name)},
   dialog:{showOpenDialog:async()=>({canceled:true,filePaths:[]})},
   location:root,stateDirectory:root,SessionClass:Session};
 let host;
 try{
  await mkdir(join(root,'wsyx','workspace'),{recursive:true});
  await writeFile(join(root,'wsyx','workspace','state.json'),JSON.stringify({schema:1,records:[],paths:{},groups:{old:{label:'old',ids:[]}}}));
  host=await createLiveWorkbench(deps);
  assert.equal(windows.length,0);
  assert.equal(host.session.opens.length,1);
  for(let i=0;i<100;i++)host.session.publish({type:'waiting',message:'waiting '+i});
  host.open();host.open();
  assert.equal(windows.length,1);
  const win=windows[0],event={sender:win.webContents,senderFrame:win.webContents.mainFrame};
  const invoke=(name,...args)=>handlers.get('live-workbench:'+name)(event,...args);
  await assert.rejects(handlers.get('live-workbench:state')({sender:{},senderFrame:{}}),/Invalid sender/);
  const state=await invoke('state');assert.equal(state.nativeLive,true);assert.equal(state.groups.old.label,'old');assert.equal(state.plugins.length,3);
  assert.deepEqual(win.events,[]);
  await invoke('ready');assert.equal(win.events[0].type,'opening');
  host.session.publish({type:'view',revision:1,round:3,seat:1,gameVersion:'V3_1_1',profile:'normal',
    ctx:{bondNames:{}},board:[],locked:[],targetBonds:[]});
  await writeFile(join(root,'overlay-tactics-run.json'),JSON.stringify({
    schema:'wsyx.overlay-tactics-run/1',id:101,bonds:['yanShip']}));
  const deadline=Date.now()+900;
  while(!host.session.last&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(host.session.last?.type,'run');
  assert.deepEqual(host.session.last.data.bonds,['yanShip']);
  assert.equal(host.session.last.data.profile,'normal');
  const score={leaks:0,layers:1,worst:0,clear:1,byBond:{A:1},board:[{uid:1,x:2,y:2,dir:0}],changes:0};
  host.session.publish({type:'view',revision:1,round:1,seat:1,board:score.board,ctx:{units:[]}});
  host.session.publish({type:'partial',revision:1,result:{baseline:score,guard:score,stack:score,balance:score,scores:[score],same:true,seeds:4,provisional:true}});
  assert.equal(host.apply('guard',0),false,'a stale request must not pin a new position');
  const confirmation=host.apply('guard',1,'1:2:2:0');
  assert.equal(host.session.last.type,'apply');
  assert.equal(host.session.last.data.layoutSignature,'1:2:2:0');
  host.session.publish({type:'applied',revision:1,score,plan:'guard',requestId:host.session.last.data.requestId});
  assert.equal(await confirmation,true);
  const replay=async()=>{
    win.webContents.emit('did-start-loading');win.events.length=0;
    await invoke('ready');return win.events;
  };
  let cached=await replay();
  assert.ok(cached.findIndex(x=>x.type==='partial')<cached.findIndex(x=>x.type==='applied'),
    'a pinned reference must replay its result before its application');
  const released=host.apply(null,1);
  assert.equal(host.session.last.type,'release');
  host.session.publish({type:'released',revision:1,requestId:host.session.last.data.requestId});
  assert.equal(await released,true);
  cached=await replay();
  assert.equal(cached.some(x=>x.type==='applied'),false,'reopening must not restore a released reference');
  host.session.publish({type:'result',revision:1,result:{baseline:score,seeds:12}});
  host.session.publish({type:'verified',revision:1,report:{old:true}});
  host.session.publish({type:'progress',revision:1,done:0,limit:32,seeds:4});
  cached=await replay();
  assert.equal(cached.some(x=>['partial','result','verified','released'].includes(x.type)),false,
    'restarting in the same revision must discard previous simulation state');
  assert.ok(cached.some(x=>x.type==='view'),'a restart must retain the current board');
  host.session.publish({type:'partial',revision:1,result:{baseline:score,seeds:4}});
  cached=await replay();
  assert.equal(cached.filter(x=>x.type==='partial').length,1);
  assert.equal(cached.some(x=>x.type==='applied'),false);
  await invoke('tactics','close');assert.equal(host.session.child,null,'explicit stop pauses the worker');
  await invoke('tactics','follow');assert.equal(host.session.opens.length,2);
  win.destroy();assert.equal(host.session.opens.length,2);
  assert.equal(host.session.child.connected,true,'closing the UI must retain background simulation');
  host.open();assert.equal(windows.length,2);
  host.dispose();assert.equal(handlers.size,0);assert.equal(host.session.child,null);
 }finally{host?.dispose();await rm(root,{recursive:true,force:true});}
});
