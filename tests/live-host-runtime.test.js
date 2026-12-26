import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createLiveWorkbench} from '../src/desktop/live-host.js';

test('Live built-in workbench opens a replay using its own worker without WSYX.exe',
 {skip:!process.env.WSYX_TEST_LIVE,timeout:30000},async()=>{
 const root=await mkdtemp(join(tmpdir(),'live-native-runtime-'));
 const handlers=new Map(),events=[];
 let window,resolveView,rejectView;
 const view=new Promise((yes,no)=>{resolveView=yes;rejectView=no});
 class Window extends EventEmitter {
  constructor(){super();window=this;this.webContents=new EventEmitter();this.webContents.mainFrame={};
   this.webContents.setWindowOpenHandler=()=>{};
   this.webContents.send=(channel,event)=>{events.push(event);if(event.type==='view')resolveView(event);if(event.type==='error')rejectView(Error(event.message));};}
  isDestroyed(){return false} show(){} focus(){} loadFile(){return Promise.resolve()}
  destroy(){this.emit('closed')}
 }
 const file=resolve('upstreams/arknights-live/scripts/fixtures/records/fixture-v3_1_1-multi-full.jsonl');
 let host;
 try{
  host=await createLiveWorkbench({app:{getPath:()=>root},BrowserWindow:Window,
    ipcMain:{handle:(name,fn)=>handlers.set(name,fn),removeHandler:name=>handlers.delete(name)},
    dialog:{showOpenDialog:async()=>({canceled:false,filePaths:[file]})},
    location:resolve(process.env.WSYX_TEST_LIVE),stateDirectory:root});
  host.open();
  const sender={sender:window.webContents,senderFrame:window.webContents.mainFrame};
  await handlers.get('live-workbench:ready')(sender);
  await handlers.get('live-workbench:tactics')(sender,'open');
  const v=await view;
  assert.equal(v.round,1);assert.ok(v.board.length>0);
  assert.ok(events.some(x=>x.type==='index'));
  await handlers.get('live-workbench:tactics')(sender,'cancel',{revision:v.revision});
  assert.ok(host.session.child.connected);
 }finally{host?.dispose();await rm(root,{recursive:true,force:true});}
});
