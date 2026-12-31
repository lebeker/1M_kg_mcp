// Run only in the throwaway Docker project created by testing/database.ts.
const { strict: assert } = require('node:assert');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { Postgres } = require('../dist-test/storage/postgres/client');
const { request, query } = require('../dist-test/storage/dgraph/client');
const { embed } = require('../dist-test/storage/embeddings');
const project = process.env.KG_TEST_PROJECT;
assert.match(project || '', /^kgtest-[a-f0-9-]{36}$/);
const pool = new Postgres();
let db;
const log = data => console.log(JSON.stringify(data));
const round = n => +n.toFixed(2);
const sizes = [128, 1024, 4096, 1024];
const graphs = sizes.map(()=>randomUUID());
const user = randomUUID();
const topics = ['songbird migration','hearing threshold','glucose control','steam turbine',
  'coral bleaching','volcanic lava','wind farm','urban railway','solar eclipse','cotton harvest',
  'groundwater testing','forest fire','ocean current','mountain glacier','battery chemistry','lunar orbit'];
const labels = ['annual survey','instrument calibration','site visit','longitudinal review','case report','observations'];
const docs = sizes.flatMap((size,g)=>Array.from({length:size},(_,i)=>({
  g, id:randomUUID(), kind:i%9===0?'study':'topic',
  title:topics[i%topics.length]+' '+labels[Math.floor(i/16)%6]+' '+(1900+Math.floor(i/96))+' station '+g,
})));
const probes = topics.map(t=>t+' research');
const mutate = set=>request('/mutate?commitNow=true',{set});
function disk(){
  return execFileSync('docker',['compose','-p',project,'exec','-T','alpha','du','-sk','/dgraph/p','/dgraph/w'],
    {encoding:'utf8'}).trim().split('\n').map(l=>parseInt(l)*1024);
}
async function size(stage){
  const {rows:[pg]}=await db.query("SELECT pg_total_relation_size('search_records')::int AS total,pg_relation_size('search_cosine')::int AS hnsw");
  const [posting,wal]=disk();
  log({stage,pg,posting,wal});
}
async function timed(label,fn){
  const start=performance.now();
  await fn();
  log({label,ms:round(performance.now()-start)});
}
async function write(rows,store){
  for(let i=0;i<rows.length;i+=128){
    const chunk=rows.slice(i,i+128);
    if(store==='pg'){
      const input=chunk.map(d=>({graph:graphs[d.g],id:d.id,kind:d.kind,
        evidence:{title:d.title,nodeId:d.id,excerpt:''},vec:d.vec}));
      await db.query(`INSERT INTO search_records
        SELECT graph,'node',id,ARRAY[kind],evidence,vec::vector FROM jsonb_to_recordset($1)
        AS d(graph uuid,id uuid,kind text,evidence jsonb,vec text)
        ON CONFLICT (graph_id,category,id) DO UPDATE SET embedding=excluded.embedding,evidence=excluded.evidence`,
        [JSON.stringify(input)]);
    }else{
      await mutate(chunk.map(d=>({uid:d.uid,[store]:d.vec})));
    }
  }
}
async function main(){
  db = await pool.connect();
  await db.query('CREATE EXTENSION IF NOT EXISTS vector; CREATE SCHEMA bench; SET search_path=bench,public');
  await db.query(readFileSync(__dirname+'/pgvector.sql','utf8'));
  for(const id of graphs) await db.query("INSERT INTO search_graphs VALUES ($1,$2,'test')",[id,randomUUID()]);
  await request('/alter',{schema:'benchExact: float32vector .\nbenchAnn: float32vector @index(hnsw(metric:"cosine")) .'});
  const root=await mutate([...graphs.map((id,i)=>({uid:'_:g'+i,'kg.graphId':id})),
    {'kg.userId':user,'kg.access':graphs.slice(0,3).map((_,i)=>({uid:'_:g'+i,'kg.access|role':'viewer'}))}]);
  for(let i=0;i<docs.length;i+=512){
    const batch=docs.slice(i,i+512);
    const {uids}=await mutate(batch.map((d,k)=>({uid:'_:n'+k,'kg.memberOf':{uid:root.uids['g'+d.g]},
      'kg.nodeId':d.id,'kg.kind':d.kind,'kg.label':d.title})));
    batch.forEach((d,k)=>d.uid=uids['n'+k]);
  }
  const vectors=await embed(probes);
  await timed('shared encoder',async()=>{
    for(let i=0;i<docs.length;i+=32){
      const batch=docs.slice(i,i+32);
      const encoded=await embed(batch.map(d=>d.title+'. '));
      batch.forEach((d,k)=>d.vec=JSON.stringify(encoded[k]));
    }
  });
  // Put exact matches outside the caller's grants.
  vectors.forEach((v,i)=>docs[docs.length-1-i].vec=JSON.stringify(v));
  await size('base');
  for(const store of ['pg','benchExact','benchAnn']){
    await timed(store+' load',()=>write(docs,store));
    await size(store+' load');
  }
  await db.query('ANALYZE search_records');
  await db.query("SET hnsw.iterative_scan='strict_order'");
  const scope=`var(func:eq(kg.userId,"${user}")){g as kg.access @facets(eq(role,"viewer"))}`;
  for(const [name,groups,kind] of [['small',[0]],['medium',[1]],['large',[2]],['all',[0,1,2]],['kind',[0,1,2],'study'],['small kind',[0],'study']]){
    const ids=groups.map(i=>graphs[i]);
    const pg=`SELECT id FROM search_records WHERE graph_id=ANY($1) AND ($2::text IS NULL OR $2=ANY(kinds)) ORDER BY embedding <=> $3 LIMIT 10`;
    const filter=kind?'@filter(eq(kg.kind,"study"))':'';
    const allowed=scope+` var(func:uid(g)) @filter(eq(kg.graphId,${JSON.stringify(ids)})){m as ~kg.memberOf ${filter}}`;
    const exact=`query q($v:float32vector){${allowed} var(func:uid(m)){v as benchExact s as math(v dot $v)}
      hits(func:uid(s),orderdesc:val(s),first:10){id:kg.nodeId}}`;
    const ann=`query q($v:float32vector){${allowed} hits(func:similar_to(benchAnn,10,$v)) @filter(uid(m)){id:kg.nodeId}}`;
    const cases={
      pg:async v=>(await db.query(pg,[ids,kind,v])).rows,
      exact:async v=>(await query(exact,{$v:v})).hits,
      ann:async v=>(await query(ann,{$v:v})).hits,
    };
    const plan=(await db.query('EXPLAIN '+pg,[ids,kind,JSON.stringify(vectors[0])])).rows;
    const valid=new Set(docs.filter(d=>groups.includes(d.g)&&(!kind||kind===d.kind)).map(d=>d.id));
    const truth=[];
    for(const v of vectors){
      const rows=(await db.query(pg.replace('ORDER BY embedding <=> $3','ORDER BY (embedding <=> $3)+0'),[ids,kind,JSON.stringify(v)])).rows;
      truth.push(new Set(rows.map(r=>r.id)));
    }
    const stats={};
    for(let i=-3;i<32;i++){
      const n=(i+vectors.length)%vectors.length;
      const keys=Object.keys(cases);
      for(let j=0;j<keys.length;j++){
        const key=keys[(i+j+3)%keys.length];
        const v=JSON.stringify(vectors[n]);
        const t=performance.now();
        const hits=await cases[key](v);
        const ms=performance.now()-t;
        assert.ok(hits.every(h=>valid.has(h.id)));
        if(i<0)continue;
        const st=stats[key]??={times:[],correct:0};
        st.times.push(round(ms));
        st.correct+=hits.filter(h=>truth[n].has(h.id)).length;
      }
    }
    for(const stat of Object.values(stats)){
      const sorted=stat.times.slice().sort((a,b)=>a-b);
      Object.assign(stat,{p50:sorted[15],p95:sorted[30],recall:stat.correct/320});
    }
    log({name,count:valid.size,hnsw:JSON.stringify(plan).includes('search_cosine'),stats});
  }
  const edited=docs.slice(1200,1264);
  const old=edited.map(d=>d.vec);
  edited.forEach((d,i)=>d.vec=old[(i+1)%old.length]);
  // Rotate every vector to simulate a complete replacement, avoiding no-op writes.
  const replaced=docs.map((d,i)=>({...d,vec:docs[(i+32)%docs.length].vec}));
  for(const store of ['pg','benchExact','benchAnn']){
    await timed(store+' 64 edits',()=>write(edited,store));
    await timed(store+' rebuild',()=>write(replaced,store));
    await size(store+' rebuilt');
  }
}
main().finally(()=>{db?.release(); return pool.end();});
