// Owned by Live's main process. No second Electron application or external executable.
import {fileURLToPath} from 'node:url';
import {dirname,join,extname,basename} from 'node:path';
import {stat,readFile} from 'node:fs/promises';
import {readFileSync,writeFileSync,renameSync,mkdirSync,unlinkSync,existsSync,copyFileSync,watch} from 'node:fs';
import {homedir} from 'node:os';
import {Session} from './session.js';
import {registry} from '../plugins/index.js';
import {Store} from '../core/store.js';
import {nextOverlay,OVERLAY_RUN_SCHEMA} from '../tactics/overlay-live.js';
import {DEFAULT_PROFILE} from '../tactics/placement.js';

export async function createLiveWorkbench({app,BrowserWindow,dialog,ipcMain,location,logger=console,SessionClass=Session,stateDirectory=join(homedir(),'.wsyx')}) {
  const root=dirname(fileURLToPath(import.meta.url));
  const store=new Store(join(app.getPath('userData'),'workbench'));
  const legacy=new Store(join(app.getPath('appData'),'wsyx','workspace'));
  if(!existsSync(store.file)&&existsSync(legacy.file)){
    try {
      await legacy.read(); // Validate the old schema before preserving a copy.
      mkdirSync(dirname(store.file),{recursive:true});
      copyFileSync(legacy.file,store.file);
    } catch(error) { logger.warn('legacy workspace migration failed',error); }
  }
  const overlayFile=join(stateDirectory,'overlay-tactics.json');
  const requestFile=join(stateDirectory,'overlay-tactics-run.json');
  let win=null, overlay=null, requestId=0, disposed=false, opening=false, pageReady=false, modeFollow=false, paused=false;
  let history=[],requestSequence=0;
  const applications=new Map();
  function writeOverlay(event) {
    const next=nextOverlay(overlay,event);
    if(!next)return;
    overlay=next;
    try {
      mkdirSync(dirname(overlayFile),{recursive:true});
      const text=JSON.stringify(next),temp=overlayFile+'.'+process.pid+'.tmp';
      writeFileSync(temp,text);
      try{renameSync(temp,overlayFile);}catch{writeFileSync(overlayFile,text);try{unlinkSync(temp);}catch{}}
    } catch(error) { logger.warn('workbench overlay state unavailable',error); }
  }
  const session=new SessionClass(event=>{
    writeOverlay(event);
    if(['applied','released','applyRejected'].includes(event.type)){
      const pending=applications.get(event.requestId);
      if(pending){clearTimeout(pending.timer);applications.delete(event.requestId);pending.resolve(event.type!=='applyRejected');}
    }
    // Replay the latest state when the optional workbench window is opened.
    if(event.type==='opening')history=[];
    if(event.type==='view')history=history.filter(x=>['opening','index','loading'].includes(x.type));
    if(event.type==='released')history=history.filter(x=>!['applied','applyRejected'].includes(x.type));
    if(event.type==='progress'&&event.done===0){
      // A manual rerun can reuse the same view/revision. Its old results and
      // application must not be restored when the renderer reconnects.
      const previousRun=new Set(['progress','partial','result','applied','released','applyRejected',
        'verifying','verified','verifyFailure','failure','stopped']);
      history=history.filter(x=>!previousRun.has(x.type));
    }
    history=history.filter(x=>x.type!==event.type);
    history.push(event);
    if(history.length>80)history.shift();
    if(pageReady&&win&&!win.isDestroyed())win.webContents.send('tactics-event',event);
  },{stateDirectory});
  async function follow() {
    if(disposed||opening||(modeFollow&&session.child?.connected))return;
    opening=true;
    try{await session.open(location,null,true);modeFollow=true;}
    finally{opening=false;}
  }
  const channels=[];
  function handle(name,fn) {
    const channel='live-workbench:'+name;
    channels.push(channel);
    ipcMain.handle(channel,async(event,...args)=>{
      if(!win||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame)throw Error('Invalid sender');
      return fn(...args);
    });
  }
  handle('ready',()=>{pageReady=true;for(const event of history)win.webContents.send('tactics-event',event);});
  handle('state',async()=>({plugins:registry.list(),embedded:{},packaged:true,nativeLive:true,...await store.read()}));
  handle('import',async id=>{
    const plugin=registry.get(id);
    const chosen=await dialog.showOpenDialog(win,{properties:['openFile','multiSelections'],filters:[{name:'历史文件',extensions:plugin.extensions}]});
    if(chosen.canceled)return null;
    const records=[];
    for(const file of chosen.filePaths){
      const info=await stat(file);
      if(!info.isFile()||info.size>64*1024*1024||!plugin.extensions.includes(extname(file).slice(1).toLowerCase()))throw Error('文件类型不符或超过 64 MiB');
      records.push(...registry.import(id,await readFile(file,'utf8'),basename(file)));
    }
    return store.add(records);
  });
  handle('group',(ids,label)=>store.group(ids,label));
  handle('ungroup',id=>store.ungroup(id));
  handle('tactics',async(type,data)=>{
    if(type==='close'){
      paused=true;modeFollow=false;session.close();history=[];
      writeOverlay({type:'opening',follow:false});
      return;
    }
    if(type==='follow'){paused=false;return follow();}
    if(type!=='open')return session.command(type,data);
    const chosen=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Live 单局回放',extensions:['jsonl']}]});
    if(!chosen.canceled){paused=false;await session.open(location,chosen.filePaths[0],false);modeFollow=false;}
  });
  try{const old=JSON.parse(readFileSync(requestFile,'utf8'));requestId=old.id||0;}catch{}
  await follow();
  function checkRequest(){
    if(disposed||!overlay?.follow||!Number.isInteger(overlay.revision))return;
    let req;
    try{req=JSON.parse(readFileSync(requestFile,'utf8'));}catch{return;}
    if(req.schema!==OVERLAY_RUN_SCHEMA||!Number.isFinite(req.id)||req.id<=requestId)return;
    requestId=req.id;
    try{
      if(req.action==='apply'||req.action==='release'){
        session.command(req.action,{revision:req.revision,plan:req.plan});
      }else session.command('run',{revision:overlay.revision,profile:overlay.profile||DEFAULT_PROFILE,
        locked:overlay.locked||[],bonds:Array.isArray(req.bonds)?req.bonds:overlay.targetBonds||[]});
    }catch{/* keep the consumed request; the worker reports its own failure */}
  }
  let queued=false, watcher=null;
  function requestChanged(){
    if(queued||disposed)return;
    queued=true;
    setImmediate(()=>{queued=false;checkRequest();});
  }
  try{
    watcher=watch(stateDirectory,(_event,filename)=>{
      if(filename && filename.toString()!==basename(requestFile))return;
      requestChanged();
    });
    watcher.on('error',()=>{});
  }catch{/* fall back to the low-frequency check */ }
  // Watching the request file makes an overlay click reach the worker immediately.
  // The slow timer only repairs a missed filesystem event or a partial write.
  const timer=setInterval(checkRequest,1000);
  timer.unref?.();
  return {
    apply(plan,revision,layoutSignature) {
      if(disposed||!session.child?.connected||!overlay?.follow||overlay.revision!==revision)return false;
      if(plan!==null&&(!overlay.result||overlay.result.simulationOnly||!['guard','stack','balance','alternative'].includes(plan)))return false;
      const requestId=++requestSequence;
      return new Promise(resolve=>{
        const timer=setTimeout(()=>{applications.delete(requestId);resolve(false);},5000);
        applications.set(requestId,{resolve,timer});
        try{session.command(plan===null?'release':'apply',{revision,plan,layoutSignature,requestId});}
        catch{clearTimeout(timer);applications.delete(requestId);resolve(false);}
      });
    },
    open() {
      if(disposed)return;
      if(win&&!win.isDestroyed()){win.show();win.focus();return;}
      win=new BrowserWindow({width:1200,height:820,minWidth:760,minHeight:540,title:'Live · 战术与复盘',
        backgroundColor:'#101722',webPreferences:{preload:join(root,'live-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
      win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      win.webContents.on('will-navigate',e=>e.preventDefault());
      win.webContents.on('did-start-loading',()=>{pageReady=false;});
      win.on('closed',()=>{win=null;pageReady=false;if(!paused)void follow().catch(error=>logger.warn('workbench follow failed',error));});
      void win.loadFile(join(root,'index.html'));
    },
    dispose() {
      if(disposed)return;
      disposed=true;clearInterval(timer);watcher?.close();watcher=null;session.close();
      for(const pending of applications.values()){clearTimeout(pending.timer);pending.resolve(false);}applications.clear();
      for(const channel of channels)ipcMain.removeHandler(channel);
      win?.destroy();win=null;
      writeOverlay({type:'opening',follow:false});
    },
    session,
  };
}
