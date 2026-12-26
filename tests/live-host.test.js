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
  await invoke('tactics','close');assert.equal(host.session.child,null,'explicit stop pauses the worker');
  await invoke('tactics','follow');assert.equal(host.session.opens.length,2);
  win.destroy();assert.equal(host.session.opens.length,2);
  assert.equal(host.session.child.connected,true,'closing the UI must retain background simulation');
  host.open();assert.equal(windows.length,2);
  host.dispose();assert.equal(handlers.size,0);assert.equal(host.session.child,null);
 }finally{host?.dispose();await rm(root,{recursive:true,force:true});}
});
