const CREATE_SCORES=`CREATE TABLE IF NOT EXISTS scores (
  name TEXT PRIMARY KEY COLLATE BINARY,
  elapsed_ms INTEGER NOT NULL CHECK (elapsed_ms > 0)
) WITHOUT ROWID`;
const LIST_SCORES='SELECT name, elapsed_ms FROM scores ORDER BY elapsed_ms, name';
const SAVE_SCORE=`INSERT INTO scores (name, elapsed_ms) VALUES (?1, ?2)
  ON CONFLICT (name) DO UPDATE SET elapsed_ms = excluded.elapsed_ms
  WHERE excluded.elapsed_ms < scores.elapsed_ms`;
let schemaReady;

function json(data,status=200,headers={}){
  return Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
}
function initializeDB(db){
  schemaReady??=db.prepare(CREATE_SCORES).run().catch(error=>{
    schemaReady=null;
    throw error;
  });
  return schemaReady;
}
async function readSubmission(request){
  if(!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))return null;
  const reader=request.body?.getReader();
  if(!reader)return null;
  const decoder=new TextDecoder();
  let body='',size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>1024){
        await reader.cancel();
        return null;
      }
      body+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(body+decoder.decode());
  }catch{return null;}
}
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname==='/jogo'||url.pathname==='/jogo/'){
      url.pathname='/';
      return Response.redirect(url,308);
    }
    if(url.pathname!=='/api/ranking')return json({error:'Página não encontrada'},404);
    if(request.method!=='GET'&&request.method!=='POST'){
      return json({error:'Método não permitido'},405,{Allow:'GET, POST'});
    }
    let submission;
    if(request.method==='POST'){
      const origin=request.headers.get('Origin');
      if(origin&&origin!==url.origin)return json({error:'Origem não permitida'},403);
      submission=await readSubmission(request);
      if(!submission||typeof submission.name!=='string')return json({error:'Informe um nome válido.'},400);
      submission.name=submission.name.trim();
      if(submission.name.length>80||(submission.name.match(/\p{L}/gu)?.length??0)<3){
        return json({error:'Informe um nome válido.'},400);
      }
      if(!Number.isSafeInteger(submission.ms)||submission.ms<=0){
        return json({error:'Informe um tempo válido.'},400);
      }
    }
    try{
      await initializeDB(env.DB);
      const list=env.DB.prepare(LIST_SCORES);
      const result=submission?
        (await env.DB.batch([env.DB.prepare(SAVE_SCORE).bind(submission.name,submission.ms),list]))[1]:
        await list.all();
      return json({entries:result.results.map(({name,elapsed_ms})=>[name,elapsed_ms])});
    }catch(error){
      console.error('Falha no ranking',error);
      return json({error:'Ranking temporariamente indisponível.'},503);
    }
  },
};
