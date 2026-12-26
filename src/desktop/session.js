import { riskCaps } from '../tactics/placement.js';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';

const workerPath=fileURLToPath(new URL('../tactics/worker.js',import.meta.url));
export class Session {
  child=null;
  constructor(publish) { this.publish=publish; }
  close() {
    const child=this.child;
    this.child=null;
    if (child?.connected) {
      child.disconnect();
      const timeout=setTimeout(()=>child.kill(),2500);
      timeout.unref();
      child.once('exit',()=>clearTimeout(timeout));
    } else child?.kill();
  }
  async open(location,file,follow) {
    if (!location) throw Error('未找到可用的 Arknights Live 运行目录');
    if (!follow) {
      const info=await stat(file);
      if (extname(file).toLowerCase()!=='.jsonl' || !info.isFile() || info.size>64*1024*1024) {
        throw Error('请选择单局 Live 回放文件，最大 64 MiB');
      }
    }
    this.close();
    const child=this.child=fork(workerPath,[],{
      env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},execArgv:[],
      stdio:['ignore','ignore','ignore','ipc'],windowsHide:true
    });
    const end=message=>{
      if (this.child===child) {
        this.close();
        this.publish({type:'error',message});
      }
    };
    child.on('message',m=>{ if (this.child===child) this.publish(m); });
    child.once('error',err=>end(err.message));
    child.once('exit',code=>end('推演进程已退出（'+code+'），请重新打开文件'));
    this.publish({type:'opening',follow});
    child.send({type:'open',location,file,follow});
  }
  command(type,{index,revision,profile,allowBench,locked=[],target,bond,cap,bonds}={}) {
    if (type==='close') return this.close();
    if (!this.child?.connected) throw Error('请重新打开回放或实时数据');
    if (!['select','run','cancel','reveal','audit','verify','review','boss','stopBoss'].includes(type) ||
        (type==='verify' && (typeof bond!=='string' || bond.length>120 || !riskCaps.includes(cap))) ||
        (type==='select' && (!Number.isInteger(index) || index<0 || index>620)) ||
        (type==='run' && ((target!==undefined && (!Number.isInteger(target)||target<1||target>13)) || !['quick','normal','deep'].includes(profile) ||
          (allowBench!==undefined && typeof allowBench!=='boolean') ||
          (bonds!==undefined && (!Array.isArray(bonds) || bonds.length>40 || bonds.some(id=>typeof id!=='string' || id.length>80))) ||
          !Array.isArray(locked) || locked.length>36 || !locked.every(Number.isSafeInteger)))) throw Error('无效推演操作');
    this.child.send({type,index,revision,profile,allowBench,locked,target,bond,cap,...(bonds===undefined?{}:{bonds})});
  }
}
