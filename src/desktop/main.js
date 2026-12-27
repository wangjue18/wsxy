import {app,BrowserWindow,dialog,ipcMain} from 'electron';
import {fileURLToPath} from 'node:url';
import {dirname,join,basename,extname} from 'node:path';
import {stat,readFile} from 'node:fs/promises';
import {readFileSync,writeFileSync,renameSync,mkdirSync,unlinkSync} from 'node:fs';
import {homedir} from 'node:os';
import {spawn} from 'node:child_process';
import {Session} from './session.js';
import {registry} from '../plugins/index.js';
import {Store} from '../core/store.js';
import {embeddedUpstream,embeddedModules,resolveLiveLocation} from '../tactics/embedded.js';
import {OVERLAY_RUN_SCHEMA,nextOverlay} from '../tactics/overlay-live.js';
import {DEFAULT_PROFILE} from '../tactics/placement.js';

const root=dirname(fileURLToPath(import.meta.url));
const exporterPath=fileURLToPath(new URL('../tactics/exporter.cjs',import.meta.url));
let win,store;
// Live 单独启动时会把 WYX 作为隐藏伴随进程拉起；--auto-follow 让它无需用户点按钮即可进入后台推演。
const startedWithAutoFollow=process.argv.includes('--auto-follow');
let autoFollowWanted=startedWithAutoFollow,autoFollowStarter=null,autoParentWatchdog=null,autoFollowPageReady=false;
function startAutoParentWatchdog(argv=process.argv){
  if(autoParentWatchdog){clearInterval(autoParentWatchdog);autoParentWatchdog=null;}
  const arg=argv.find(v=>typeof v==='string'&&v.startsWith('--parent-pid='));
  const parentPid=Number(arg?.slice('--parent-pid='.length));
  if(!Number.isInteger(parentPid)||parentPid<=0)return;
  autoParentWatchdog=setInterval(()=>{
    try{process.kill(parentPid,0);}catch{
      if(autoParentWatchdog){clearInterval(autoParentWatchdog);autoParentWatchdog=null;}
      app.quit();
    }
  },2000);
  autoParentWatchdog.unref?.();
}
const gotInstanceLock=app.requestSingleInstanceLock();
if(!gotInstanceLock){
  app.quit();
}else{
  app.on('second-instance',(_event,argv)=>{
    if(Array.isArray(argv)&&argv.includes('--auto-follow')){
      autoFollowWanted=true;
      startAutoParentWatchdog(argv);
      autoFollowStarter?.();
      return;
    }
    if(autoParentWatchdog){clearInterval(autoParentWatchdog);autoParentWatchdog=null;}
    if(!win||win.isDestroyed())return;
    if(win.isMinimized())win.restore();
    win.show();
    win.focus();
  });
  if(startedWithAutoFollow)startAutoParentWatchdog();
}
const MAX_BYTES=64*1024*1024;
// 局内悬浮窗桥：Arknights Live 只读取这一份小快照，不反向修改推演状态。
// 共用 WSXY 的 ~/.wsxy 状态目录，重算请求通过同目录的 request 文件发回本进程。
const overlayFile=join(homedir(),'.wsxy','overlay-tactics.json');
const overlayRunFile=join(homedir(),'.wsxy','overlay-tactics-run.json');
let overlayState=null,overlayRequestId=0;
try {
  const seen=JSON.parse(readFileSync(overlayRunFile,'utf8'));
  if(seen.schema===OVERLAY_RUN_SCHEMA&&Number.isFinite(seen.id)) overlayRequestId=seen.id;
} catch {}
function writeOverlayState(state){
  try{
    mkdirSync(dirname(overlayFile),{recursive:true});
    const text=JSON.stringify(state), temp=overlayFile+'.'+process.pid+'.tmp';
    writeFileSync(temp,text,'utf8');
    try{renameSync(temp,overlayFile);}catch{writeFileSync(overlayFile,text,'utf8');try{unlinkSync(temp);}catch{}}
  }catch{}
}
function publishOverlay(event){
  const next=nextOverlay(overlayState,event);
  if(!next)return;
  overlayState=next;
  writeOverlayState(next);
}
function handler(channel,fn){
  ipcMain.handle(channel,async(event,...args)=>{
    if(event.sender!==win?.webContents || event.senderFrame!==win.webContents.mainFrame) throw Error('Invalid sender');
    return fn(...args);
  });
}
app.whenReady().then(()=>{
  if(!gotInstanceLock)return;
  publishOverlay({type:'opening',follow:false});
  store=new Store(join(app.getPath('userData'),'workspace'));
  win=new BrowserWindow({width:1200,height:820,minWidth:760,minHeight:540,show:!startedWithAutoFollow,
    title:'WSXY · 作战工作台',backgroundColor:'#101722',
    webPreferences:{preload:join(root,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  handler('state',async()=>({plugins:registry.list(),embedded:embeddedModules(),packaged:app.isPackaged,...await store.read()}));
  handler('choose-exe',async id=>{
    const p=registry.get(id);
    if(embeddedUpstream(id)) throw Error(p.name+' 已内置于 WSXY，无需选择外部程序');
    if(process.platform!=='win32') throw Error('此模块的上游发行版需要 Windows');
    const chosen=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Windows 应用',extensions:['exe']}]});
    if(chosen.canceled) return false;
    const path=chosen.filePaths[0];
    if(basename(path).toLowerCase()!==p.exe.toLowerCase()||!(await stat(path)).isFile()) throw Error('请选择 '+p.exe);
    await store.setPath(id,path); return true;
  });
  handler('launch',async id=>{
    const p=registry.get(id);
    const bundled=embeddedUpstream(id);
    if(bundled){
      if(!bundled.appExe) throw Error('内置 '+p.name+' 程序尚未完整构建，请重新安装 WSXY 或运行 npm run build:'+(id==='arknights-live'?'live':'stronghold'));
      const env={...process.env};
      delete env.ELECTRON_RUN_AS_NODE;
      if(id==='arknights-live'){ env.WSXY_EXPORT='1'; env.WSXY_EXPORT_MODULE=exporterPath; }
      await new Promise((resolve,reject)=>{
        const child=spawn(bundled.appExe,[],{cwd:dirname(bundled.appExe),env,shell:false,detached:true,stdio:'ignore',windowsHide:false});
        child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});
      });
      return id==='arknights-live'
        ? '已启动内置 '+p.name+' 并开启只读局面导出；请在内置程序中确认监听与连接状态。'
        : '已启动内置 '+p.name+'；请在内置程序窗口中确认运行状态。';
    }
    const path=(await store.read()).paths[id];
    if(process.platform!=='win32'||!path||basename(path).toLowerCase()!==p.exe.toLowerCase()||!(await stat(path)).isFile()) throw Error('未配置有效的 Windows 上游程序');
    // Explicit user click only. No automatic injection, capture, downloads or privilege elevation.
    await new Promise((resolve,reject)=>{
      const child=spawn(path,[],{cwd:dirname(path),shell:false,detached:true,stdio:'ignore',windowsHide:false});
      child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});
    });
    return '已提交启动请求；连接与运行状态请在上游程序中确认。';
  });
  handler('import',async id=>{
    const p=registry.get(id);
    const chosen=await dialog.showOpenDialog(win,{properties:['openFile','multiSelections'],filters:[{name:'历史文件',extensions:p.extensions}]});
    if(chosen.canceled) return null;
    const all=[];
    for(const path of chosen.filePaths){
      const info=await stat(path);
      if(!info.isFile()||info.size>MAX_BYTES||!p.extensions.includes(extname(path).slice(1).toLowerCase())) throw Error('文件类型不符或超过 64 MB');
      all.push(...registry.import(id,await readFile(path,'utf8'),basename(path)));
    }
    return store.add(all);
  });
  const session=new Session(m=>{
    publishOverlay(m);
    if (!win.isDestroyed()) win.webContents.send('tactics-event',m);
  });
  const startAutoFollow=async()=>{
    if(!autoFollowWanted||!autoFollowPageReady||session.child?.connected)return;
    try{
      const location=resolveLiveLocation({configured:undefined,isPackaged:app.isPackaged});
      if(!location)throw Error('内置 Arknights Live 推演引擎缺失，请重新安装 WYX');
      await session.open(location,null,true);
    }catch(err){
      autoFollowWanted=false;
      const message=err?.message||String(err);
      publishOverlay({type:'error',message});
      if(autoFollowPageReady&&!win.isDestroyed())win.webContents.send('tactics-event',{type:'error',message});
    }
  };
  autoFollowStarter=()=>{void startAutoFollow();};
  win.webContents.on('did-finish-load',()=>{autoFollowPageReady=true;autoFollowStarter?.();});
  win.webContents.on('did-start-loading',()=>{autoFollowPageReady=false;});
  const stopOverlay=()=>publishOverlay({type:'opening',follow:false});
  win.on('closed',()=>{session.close();stopOverlay();});
  win.webContents.on('did-start-loading',()=>{session.close();stopOverlay();});
  win.webContents.on('render-process-gone',()=>{session.close();stopOverlay();});
  handler('tactics',async (type,data)=>{
    if(type==='close'){session.command(type,data);stopOverlay();return;}
    if (type!=='open' && type!=='follow') return session.command(type,data);
    const location=resolveLiveLocation({configured:(await store.read()).paths['arknights-live'],isPackaged:app.isPackaged});
    if (!location) throw Error(app.isPackaged
      ? '内置 Arknights Live 推演引擎缺失，请重新安装 WSXY'
      : '内置 Live 引擎尚未构建（请运行 npm run build:live），也未配置外部 arknights-live.exe');
    if (type==='follow') return session.open(location,null,true);
    const picked=await dialog.showOpenDialog(win,{properties:['openFile'],
      filters:[{name:'Arknights Live 单局回放',extensions:['jsonl']}]});
    if (!picked.canceled) await session.open(location,picked.filePaths[0],false);
  });
  const overlayRunTimer=setInterval(()=>{
    if(!overlayState?.follow||!Number.isInteger(overlayState.revision))return;
    let req;
    try{req=JSON.parse(readFileSync(overlayRunFile,'utf8'));}catch{return;}
    if(req?.schema!==OVERLAY_RUN_SCHEMA||!Number.isFinite(req.id)||req.id<=overlayRequestId)return;
    overlayRequestId=req.id;
    const bonds=Array.isArray(req.bonds)?req.bonds:Array.isArray(overlayState.targetBonds)?overlayState.targetBonds:[];
    try{session.command('run',{revision:overlayState.revision,profile:overlayState.profile||DEFAULT_PROFILE,
      locked:Array.isArray(overlayState.locked)?overlayState.locked:[],bonds});}catch{}
  },350);
  overlayRunTimer.unref?.();
  handler('group',(ids,label)=>store.group(ids,label));
  handler('ungroup',id=>store.ungroup(id));
  win.loadFile(join(root,'index.html'));
});
app.on('window-all-closed',()=>app.quit());
