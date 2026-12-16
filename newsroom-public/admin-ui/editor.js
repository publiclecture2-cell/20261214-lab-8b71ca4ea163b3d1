const get = id => document.getElementById(id);
const board = get('artboard');
const fields = ['text','font','size','color','weight','align'];
const families = {sans:'system-ui, sans-serif',serif:'"Noto Serif CJK KR", serif',mono:'monospace'};
const imageCache = new Map();
let project, revision, cardIndex = 0, selected = 0, scale = 1, replacing = false;
let history = [];
const card = () => project.cards[cardIndex];
const layer = () => card().layers[selected];
const status = message => { get('status').textContent = message; };
const snapshot = () => { history.push(structuredClone(project)); if(history.length>40) history.shift(); };
const blank = () => ({title:'',source:'',cards:Array.from({length:4},()=>({background:'#201822',layers:[]}))});

async function api(path, options={}) {
  const response=await fetch('/admin/api/'+path,{...options,headers:{'X-Fandom-Admin':'1',...options.headers}});
  if(response.status===401){ location.replace('/admin'); throw Error('다시 로그인해 주세요.'); }
  if(!response.ok){ const body=await response.json().catch(()=>({})); throw Error(body.message||'처리하지 못했습니다.'); }
  return response;
}
const json = body => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
function loadImage(src){
  if(!imageCache.has(src)){
    imageCache.set(src,new Promise((resolve,reject)=>{
      const img=new Image(); img.onload=()=>resolve(img);img.onerror=()=>{imageCache.delete(src);reject(Error('이미지를 읽지 못했습니다.'));};img.src=src;
    }));
  }
  return imageCache.get(src);
}
function lines(context,text,width){
  return text.split('\n').flatMap(line=>{
    const rows=[];let current='';
    for(const char of line){
      if(current && context.measureText(current+char).width>width){rows.push(current.trimEnd());current='';}
      current+=char;
    }
    rows.push(current.trimEnd());return rows;
  });
}
function drawText(ctx,item){
  const padding=8, width=item.w-2*padding;
  let size=item.size,row;
  do {
    ctx.font=item.weight+' '+size+'px '+families[item.font];
    row=lines(ctx,item.text,width);
    if(row.length*size*1.2<=item.h-2*padding||size<=8)break;
    size--;
  }while(true);
  ctx.save();ctx.beginPath();ctx.rect(0,0,item.w,item.h);ctx.clip();
  ctx.textBaseline='top';ctx.textAlign=item.align;ctx.fillStyle=item.color;
  const x=item.align==='center'?item.w/2:item.align==='right'?item.w-padding:padding;
  row.forEach((line,i)=>ctx.fillText(line,x,padding+i*size*1.2));
  ctx.restore();
}
function drawImage(ctx,img,w,h){
  const factor=Math.min(w/img.naturalWidth,h/img.naturalHeight);
  ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
  ctx.drawImage(img,(w-img.naturalWidth*factor)/2,(h-img.naturalHeight*factor)/2,img.naturalWidth*factor,img.naturalHeight*factor);
  ctx.restore();
}
function syncFields(){
  get('background').value=card().background;
  const selector=get('layers');
  selector.replaceChildren(...card().layers.map((item,i)=>{
    const option=document.createElement('option');
    option.value=i;option.textContent=(i+1)+' · '+(item.kind==='text'?item.text.slice(0,25)||'글자':'이미지');return option;
  }));
  selector.value=selected;
  const current=layer();
  for(const id of fields){get(id).disabled=current?.kind!=='text';if(current?.kind==='text')get(id).value=current[id];}
  get('replace').disabled=current?.kind!=='image';
  get('remove').disabled=!current;
}
function sizeBoard(){scale=get('frame').clientWidth/1080;board.style.transform='scale('+scale+')';}
function select(index){
  selected=index;
  [...board.children].forEach((node,i)=>node.classList.toggle('selected',i===selected));
  syncFields();
}
function positionBox(node,item){
  Object.assign(node.style,{left:item.x+'px',top:item.y+'px',width:item.w+'px',height:item.h+'px'});
}
function paintBox(canvas,item){
  canvas.width=item.w;canvas.height=item.h;
  if(item.kind==='text')drawText(canvas.getContext('2d'),item);
  else loadImage(item.src).then(img=>drawImage(canvas.getContext('2d'),img,item.w,item.h)).catch(()=>status('이미지를 불러오지 못했습니다.'));
}
function render(){
  board.replaceChildren();
  board.style.background=card().background;
  get('title').value=project.title;get('source').value=project.source;
  get('cards').replaceChildren(...project.cards.map((_,i)=>{
    const button=document.createElement('button');
    button.textContent='카드 '+(i+1);button.setAttribute('aria-current',String(i===cardIndex));
    button.onclick=()=>{cardIndex=i;selected=0;render();};return button;
  }));
  card().layers.forEach((item,index)=>{
    const node=document.createElement('div');node.className='layer';
    const canvas=document.createElement('canvas');
    const handle=document.createElement('span');handle.className='resize';
    node.append(canvas,handle);board.append(node);
    positionBox(node,item);paintBox(canvas,item);
    node.addEventListener('pointerdown',event=>{
      if(event.button!==0)return;
      event.preventDefault();select(index);snapshot();
      const resizing=event.target===handle, startX=event.clientX,startY=event.clientY;
      const {x,y,w,h}=item;
      node.setPointerCapture(event.pointerId);
      const move=event=>{
        const dx=Math.round((event.clientX-startX)/scale),dy=Math.round((event.clientY-startY)/scale);
        if(resizing){item.w=Math.min(1080-x,Math.max(60,w+dx));item.h=Math.min(1350-y,Math.max(60,h+dy));}
        else {item.x=Math.max(0,Math.min(1080-w,x+dx));item.y=Math.max(0,Math.min(1350-h,y+dy));}
        positionBox(node,item);
      };
      node.addEventListener('pointermove',move);
      node.addEventListener('lostpointercapture',()=>{node.removeEventListener('pointermove',move);if(resizing)paintBox(canvas,item);},{once:true});
    });
  });
  select(Math.min(selected,card().layers.length-1));
  get('up').disabled=cardIndex===0;get('down').disabled=cardIndex===project.cards.length-1;
}
function action(fn){
  return async()=>{try{await fn();}catch(error){status(error.message);}};
}
async function seed(){
  const response=await fetch('/admin-ui/seed/bigbang.json');
  if(!response.ok)throw Error('기존 카드뉴스를 읽지 못했습니다.');
  return response.json();
}
get('seed').onclick=action(async()=>{const saved=await seed();snapshot();project=saved;cardIndex=selected=0;render();status('빅뱅 편집 원본을 불러왔습니다.');});
get('new').onclick=()=>{snapshot();project=blank();cardIndex=selected=0;render();status('새 카드 4장을 준비했습니다.');};
get('undo').onclick=()=>{if(history.length){project=history.pop();render();}};
get('layers').onchange=event=>select(Number(event.target.value));
for(const key of ['title','source'])get(key).oninput=event=>{snapshot();project[key]=event.target.value;};
get('background').onchange=event=>{snapshot();card().background=event.target.value;board.style.background=card().background;};
for(const key of fields)get(key).oninput=event=>{
  if(layer()?.kind!=='text')return;
  const value=event.target.value;
  if(key==='size'&&(Number(value)<16||Number(value)>160))return;
  snapshot();layer()[key]=key==='size'||key==='weight'?Number(value):value;
  paintBox(board.children[selected].querySelector('canvas'),layer());
};
get('add-text').onclick=()=>{
  snapshot();
  card().layers.push({kind:'text',text:'새 문구',x:90,y:160,w:900,h:185,size:64,color:'#ffffff',weight:800,align:'left',font:'sans'});
  selected=card().layers.length-1;render();get('text').focus();
};
get('add-image').onclick=()=>{replacing=false;get('upload').click();};
get('replace').onclick=()=>{replacing=true;get('upload').click();};
get('upload').onchange=action(async()=>{
  const [file]=get('upload').files;get('upload').value='';
  if(!file)return;
  const target=card(), targetLayer=replacing?layer():null;
  const result=await api('images',{method:'POST',body:file,headers:{'Content-Type':file.type}});
  const data=await result.json();
  const img=await loadImage(data.url);
  if(!project.cards.includes(target))return;
  snapshot();
  if(targetLayer)targetLayer.src=data.url;
  else {
    const ratio=Math.min(900/img.naturalWidth,1120/img.naturalHeight);
    const w=Math.max(60,Math.round(img.naturalWidth*ratio)),h=Math.max(60,Math.round(img.naturalHeight*ratio));
    target.layers.push({kind:'image',src:data.url,x:Math.floor((1080-w)/2),y:Math.floor((1350-h)/2),w,h});
    if(target===card())selected=target.layers.length-1;
  }
  render();status('이미지를 올렸습니다.');
});
get('remove').onclick=()=>{if(layer()){snapshot();card().layers.splice(selected,1);render();}};
function moveCard(delta){
  const next=cardIndex+delta;
  if(next<0||next>=project.cards.length)return;
  snapshot();[project.cards[cardIndex],project.cards[next]]=[project.cards[next],project.cards[cardIndex]];
  cardIndex=next;render();
}
get('up').onclick=()=>moveCard(-1);
get('down').onclick=()=>moveCard(1);
get('save').onclick=action(async()=>{
  if(project.source&&!/^https?:\/\//i.test(project.source))throw Error('원문 주소는 http:// 또는 https://로 시작해야 합니다.');
  const response=await api('project',json({state:project,revision}));
  revision=(await response.json()).revision;status('편집 내용을 저장했습니다.');
});
get('delete').onclick=action(async()=>{
  if(!confirm('저장된 편집본을 삭제할까요?'))return;
  const response=await api('project',{method:'DELETE',headers:{'If-Match':String(revision)}});
  revision=(await response.json()).revision;snapshot();project=blank();cardIndex=selected=0;render();status('저장본을 삭제했습니다.');
});
get('export').onclick=action(async()=>{
  const current=structuredClone(card()), number=cardIndex+1;
  const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1350;
  const ctx=canvas.getContext('2d');ctx.fillStyle=current.background;ctx.fillRect(0,0,1080,1350);
  for(const item of current.layers){
    const img=item.kind==='image'?await loadImage(item.src):null;
    ctx.save();ctx.translate(item.x,item.y);
    if(img)drawImage(ctx,img,item.w,item.h);else drawText(ctx,item);
    ctx.restore();
  }
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  await api('exports',{method:'POST',body:blob,headers:{'Content-Type':'image/png'}});
  const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='fandomnews-card-'+number+'.png';link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  status('카드 '+number+' PNG를 저장했습니다.');
});
get('logout').onclick=action(async()=>{await api('logout',{method:'POST'});location.replace('/admin');});
async function start(){
  const response=await api('project');
  const data=await response.json();
  revision=data.revision;project=data.state||await seed();
  new ResizeObserver(sizeBoard).observe(get('frame'));sizeBoard();render();
  get('editor-content').inert=false;
}
start().catch(error=>status(error.message));
