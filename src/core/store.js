import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
export class Store {
  #pending=Promise.resolve();
  constructor(dir) { this.dir=dir; this.file=join(dir,'state.json'); }
  async read() {
    try {
      const data=JSON.parse(await readFile(this.file,'utf8'));
      if(data.schema!==1 || !Array.isArray(data.records) || !data.paths || !data.groups) throw Error('数据版本不支持');
      return data;
    } catch(e) {
      if(e.code==='ENOENT') return {schema:1,records:[],paths:{},groups:{}};
      throw e;
    }
  }
  change(fn) {
    const run=this.#pending.then(async()=>{
      const data=await this.read();
      const result=fn(data);
      await mkdir(this.dir,{recursive:true});
      const tmp=this.file+'.'+randomUUID()+'.tmp';
      await writeFile(tmp,JSON.stringify(data,null,2),{encoding:'utf8',mode:0o600});
      await rename(tmp,this.file);
      return result;
    });
    this.#pending=run.catch(()=>{});
    return run;
  }
  add(records) {
    return this.change(state=>{
      const ids=new Map(state.records.map(r=>[r.id,r]));
      let added=0,updated=0;
      for (const record of records) {
        const existing=ids.get(record.id);
        if (!existing) {state.records.push(record);ids.set(record.id,record);added++;}
        else if (existing.pluginId==='stronghold-assistant' && !existing.plan && record.plan) {
          existing.plan=record.plan;
          updated++;
        }
      }
      return {added,duplicates:records.length-added-updated,...(updated?{updated}:{})};
    });
  }
  setPath(id,path) { return this.change(s=>{s.paths[id]=path;}); }
  group(ids,label) {
    return this.change(s=>{
      if(!Array.isArray(ids)||ids.length<2||new Set(ids).size!==ids.length||!ids.every(id=>s.records.some(r=>r.id===id))) throw Error('请选择至少两条不同记录');
      if(Object.values(s.groups).some(g=>g.ids.some(id=>ids.includes(id)))) throw Error('记录已归组，请先取消原分组');
      const id=randomUUID();s.groups[id]={label:String(label||'手动关联').slice(0,80),ids,method:'manual'};return id;
    });
  }
  ungroup(id){return this.change(s=>{delete s.groups[id]});}
}
