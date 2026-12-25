import {app,BrowserWindow,dialog,ipcMain} from 'electron';
import {fileURLToPath} from 'node:url';
import {dirname,join,basename,extname} from 'node:path';
import {stat,readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {Session} from './session.js';
import {registry} from '../plugins/index.js';
import {Store} from '../core/store.js';
import {embeddedUpstream,embeddedModules,resolveLiveLocation} from '../tactics/embedded.js';

const root=dirname(fileURLToPath(import.meta.url));
const exporterPath=fileURLToPath(new URL('../tactics/exporter.cjs',import.meta.url));
let win,store;
const MAX_BYTES=64*1024*1024;
function handler(channel,fn){
  ipcMain.handle(channel,async(event,...args)=>{
    if(event.sender!==win?.webContents || event.senderFrame!==win.webContents.mainFrame) throw Error('Invalid sender');
    return fn(...args);
  });
}
app.whenReady().then(()=>{
  store=new Store(join(app.getPath('userData'),'workspace'));
  win=new BrowserWindow({width:1200,height:820,minWidth:760,minHeight:540,
    title:'WSYX · 作战工作台',backgroundColor:'#101722',
    webPreferences:{preload:join(root,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  handler('state',async()=>({plugins:registry.list(),embedded:embeddedModules(),packaged:app.isPackaged,...await store.read()}));
  handler('choose-exe',async id=>{
    const p=registry.get(id);
    if(embeddedUpstream(id)) throw Error(p.name+' 已内置于 WSYX，无需选择外部程序');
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
      if(!bundled.appExe) throw Error('内置 '+p.name+' 程序尚未完整构建，请重新安装 WSYX 或运行 npm run build:'+(id==='arknights-live'?'live':'stronghold'));
      const env={...process.env};
      delete env.ELECTRON_RUN_AS_NODE;
      if(id==='arknights-live'){ env.WSYX_EXPORT='1'; env.WSYX_EXPORT_MODULE=exporterPath; }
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
    if (!win.isDestroyed()) win.webContents.send('tactics-event',m);
  });
  win.on('closed',()=>session.close());
  win.webContents.on('did-start-loading',()=>session.close());
  win.webContents.on('render-process-gone',()=>session.close());
  handler('tactics',async (type,data)=>{
    if (type!=='open' && type!=='follow') return session.command(type,data);
    const location=resolveLiveLocation({configured:(await store.read()).paths['arknights-live'],isPackaged:app.isPackaged});
    if (!location) throw Error(app.isPackaged
      ? '内置 Arknights Live 推演引擎缺失，请重新安装 WSYX'
      : '内置 Live 引擎尚未构建（请运行 npm run build:live），也未配置外部 arknights-live.exe');
    if (type==='follow') return session.open(location,null,true);
    const picked=await dialog.showOpenDialog(win,{properties:['openFile'],
      filters:[{name:'Arknights Live 单局回放',extensions:['jsonl']}]});
    if (!picked.canceled) await session.open(location,picked.filePaths[0],false);
  });
  handler('group',(ids,label)=>store.group(ids,label));
  handler('ungroup',id=>store.ungroup(id));
  win.loadFile(join(root,'index.html'));
});
app.on('window-all-closed',()=>app.quit());
