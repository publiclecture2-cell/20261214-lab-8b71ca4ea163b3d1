const encoder = new TextEncoder();
const mediaTypes = new Set(['image/png','image/jpeg','image/webp']);
const privateHeaders = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json = (data,status=200,headers={}) => Response.json(data,{status,headers:{...privateHeaders,...headers}});
const equal = (a,b) => {
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
};
async function signature(expiry,secret){
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode('fandom-admin:'+expiry)));
  return Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');
}
async function authorized(request,secret){
  if(!secret)return false;
  const cookie=request.headers.get('Cookie')?.match(/(?:^|;\s*)fandom_admin=(\d+)\.([a-f0-9]{64})(?:;|$)/);
  return !!cookie && Number(cookie[1])>Date.now() && equal(cookie[2],await signature(cookie[1],secret));
}
function syntheticAsset(request,env,path){
  return env.ASSETS.fetch(new Request(new URL(path,request.url)));
}
function validProject(project){
  return project && typeof project.title==='string' && project.title.length<=300 &&
    typeof project.source==='string' && project.source.length<=2000 &&
    (!project.source || /^https?:\/\/[^\s]+$/i.test(project.source)) &&
    Array.isArray(project.cards) && project.cards.length===4 && project.cards.every(card=>
      card && /^#[a-f0-9]{6}$/i.test(card.background) && Array.isArray(card.layers) && card.layers.length<=30 &&
      card.layers.every(item=>item && [item.x,item.y,item.w,item.h].every(Number.isInteger) &&
        item.x>=0 && item.y>=0 && item.w>=60 && item.h>=60 && item.x+item.w<=1080 && item.y+item.h<=1350 &&
        (item.kind==='image' ? typeof item.src==='string' && /^\/admin(?:-ui\/seed\/photo-[1-4]\.jpg|\/api\/images\/[a-f0-9-]{36})$/.test(item.src)
         : item.kind==='text' && typeof item.text==='string' && item.text.length<=4000 &&
           ['sans','serif','mono'].includes(item.font) && Number.isInteger(item.size) && item.size>=16 && item.size<=160 &&
           /^#[a-f0-9]{6}$/i.test(item.color) && [400,700,800,900].includes(item.weight) && ['left','center','right'].includes(item.align))));
}
async function bodyBytes(request,max){
  const reader=request.body?.getReader();
  if(!reader)throw Error('빈 요청입니다.');
  const chunks=[];let length=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    length+=value.length;
    if(length>max){await reader.cancel();throw Error('파일 또는 요청이 너무 큽니다.');}
    chunks.push(value);
  }
  const bytes=new Uint8Array(length);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return bytes;
}
const bodyJson = async (request,max) => JSON.parse(new TextDecoder().decode(await bodyBytes(request,max)));
function imageMatches(bytes,type){
  const prefix=(signature)=>signature.every((x,i)=>bytes[i]===x);
  if(type==='image/png')return prefix([137,80,78,71,13,10,26,10]);
  if(type==='image/jpeg')return prefix([255,216,255]);
  return prefix([82,73,70,70])&&[87,69,66,80].every((x,i)=>bytes[8+i]===x);
}
async function admin(request,env,path){
  const secret=env.ADMIN_PASSWORD;
  if(!secret)return json({message:'관리자 비밀번호 설정이 필요합니다.'},503);
  if(path==='/admin/api/login'&&request.method==='POST'){
    if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({message:'요청 형식 오류'},400);
    const body=await bodyJson(request,2048);
    if(!equal(body.password,secret))return json({message:'비밀번호를 확인해 주세요.'},401);
    const expiry=String(Date.now()+8*60*60*1000);
    const token=expiry+'.'+await signature(expiry,secret);
    return json({},200,{'Set-Cookie':'fandom_admin='+token+'; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=28800'});
  }
  const loggedIn=await authorized(request,secret);
  if((path==='/admin'||path==='/admin/')&&request.method==='GET'){
    const response=await syntheticAsset(request,env,loggedIn?'/admin-ui/editor':'/admin-ui/login');
    return new Response(response.body,{status:response.status,headers:{...Object.fromEntries(response.headers),...privateHeaders}});
  }
  if(!loggedIn)return json({message:'관리자 로그인이 필요합니다.'},401);
  if(request.method!=='GET'&&request.headers.get('X-Fandom-Admin')!=='1')return json({message:'요청 형식 오류'},400);
  if(path==='/admin/api/logout'&&request.method==='POST')return json({},200,{'Set-Cookie':'fandom_admin=; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0'});
  if(path==='/admin/api/project'){
    const row=await env.DB.prepare('SELECT state, revision FROM projects WHERE id=1').first();
    if(request.method==='GET')return json({state:row?JSON.parse(row.state):null,revision:row?.revision??0});
    if(request.method==='POST'||request.method==='DELETE'){
      const removing=request.method==='DELETE';
      const payload=removing?{state:null,revision:Number(request.headers.get('If-Match'))}:await bodyJson(request,700_000);
      if(!Number.isInteger(payload.revision)||(!removing&&!validProject(payload.state)))return json({message:'편집 내용 형식을 확인해 주세요.'},400);
      const revision=payload.revision+1, state=JSON.stringify(payload.state);
      let result;
      if(payload.revision===0){
        result=await env.DB.prepare('INSERT OR IGNORE INTO projects VALUES (1,?,?)').bind(state,revision).run();
      }else{
        result=await env.DB.prepare('UPDATE projects SET state=?, revision=? WHERE id=1 AND revision=?').bind(state,revision,payload.revision).run();
      }
      if(!result.meta.changes)return json({message:'다른 창에서 편집본을 변경했습니다. 다시 열어 확인해 주세요.'},409);
      return json({revision});
    }
  }
  const match=path.match(/^\/admin\/api\/(images|exports)(?:\/([a-f0-9-]{36}))?$/);
  if(match){
    const [,bucket,id]=match;
    if(request.method==='GET'&&id){
      const object=await env.MEDIA.get(bucket+'/'+id);
      if(!object)return json({message:'파일을 찾을 수 없습니다.'},404);
      return new Response(object.body,{headers:{...privateHeaders,'Content-Type':object.httpMetadata.contentType}});
    }
    if(request.method==='POST'&&!id){
      const type=request.headers.get('Content-Type');
      if(!mediaTypes.has(type)||(bucket==='exports'&&type!=='image/png'))return json({message:'PNG, JPEG 또는 WebP 이미지를 올려 주세요.'},415);
      const bytes=await bodyBytes(request,12_000_000);
      if(!imageMatches(bytes,type))return json({message:'이미지 파일 형식을 확인해 주세요.'},400);
      const key=crypto.randomUUID();
      await env.MEDIA.put(bucket+'/'+key,bytes,{httpMetadata:{contentType:type}});
      return json({url:'/admin/api/'+bucket+'/'+key},201);
    }
  }
  return json({message:'페이지를 찾을 수 없습니다.'},404);
}
export default {
  async fetch(request,env){
    const {pathname:path}=new URL(request.url);
    if(path==='/admin'||path.startsWith('/admin/')){
      try{return await admin(request,env,path);}
      catch(error){console.error(error.message);return json({message:error instanceof SyntaxError?'요청 형식을 확인해 주세요.':'관리자 요청을 처리하지 못했습니다.'},error instanceof SyntaxError?400:500);}
    }
    if(/^\/admin-ui\/(editor|login)(?:\.html)?\/?$/.test(path))return Response.redirect(new URL('/admin',request.url),302);
    return env.ASSETS.fetch(request);
  }
};
