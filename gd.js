// Acceso a Google Drive con la misma interfaz que una carpeta local.
const GD=(()=>{
const API='https://www.googleapis.com/drive/v3/files',UP='https://www.googleapis.com/upload/drive/v3/files',FOLDER='application/vnd.google-apps.folder';
const CLIENT='206438494679-bhikjn620rj4l5n52qsh2a3g6m1tn42q.apps.googleusercontent.com';
const ls=localStorage,redirect=location.origin+location.pathname.replace(/index\.html$/,'');

// Google no da sesiones largas a una web sin servidor: el permiso dura 1 hora.
function login(){
  // Antes de salir, guarda lo que se estuviera escribiendo.
  const ed=document.getElementById('ed');
  if(ed&&dirty&&current)ls.draft=JSON.stringify({id:current.handle.id,path:current.path,time:current.time,text:ed.value});
  dirty=false;
  const s=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16)).join('');ls.state=s;
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:ls.cid,redirect_uri:redirect,response_type:'token',scope:'https://www.googleapis.com/auth/drive',state:s}))}

async function api(url,opt={},tries=0){
  const t=ls.tok&&JSON.parse(ls.tok);
  if(!t||Date.now()>=t.x){login();return new Promise(()=>{})}
  const r=await fetch(url,{...opt,headers:{...opt.headers,Authorization:'Bearer '+t.a}});
  if(r.status===401){delete ls.tok;return api(url,opt,tries)}
  if((r.status===429||r.status===503)&&tries<3){await new Promise(z=>setTimeout(z,2000));return api(url,opt,tries+1)}
  if(!r.ok)throw new Error(r.status===404?'No existe en Google Drive':'Error de Google Drive '+r.status);
  return r}
const json=async(url,opt)=>(await api(url,opt)).json();

// Como mucho 6 descargas a la vez.
let busy=0;const queue=[];
async function limit(fn){if(busy>=6)await new Promise(z=>queue.push(z));else busy++;
  try{return await fn()}finally{const n=queue.shift();n?n():busy--}}

const upload=(id,text)=>api(UP+'/'+id+'?uploadType=media',{method:'PATCH',headers:{'Content-Type':'text/markdown'},body:text});
function file(id){return{kind:'file',id,
  getFile:()=>limit(async()=>{const m=await json(API+'/'+id+'?fields=size,modifiedTime');
    return{size:+m.size||0,lastModified:Date.parse(m.modifiedTime),text:async()=>(await api(API+'/'+id+'?alt=media')).text()}}),
  createWritable:async()=>{let data='';return{write:async x=>data=x,close:async()=>{await upload(id,data)}}}}}

const quote=s=>"'"+s.replace(/\\/g,'\\\\').replace(/'/g,"\\'")+"'";
async function list(parent,extra=''){let page='',out=[];
  do{const j=await json(API+'?'+new URLSearchParams({q:quote(parent)+' in parents and trashed=false'+extra,fields:'nextPageToken,files(id,name,mimeType)',pageSize:'1000',...(page&&{pageToken:page})}));
    out.push(...j.files);page=j.nextPageToken}while(page);
  return out}
const make=(parent,name,mimeType)=>json(API+'?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,mimeType,parents:[parent]})});
const find=async(parent,name,isDir)=>(await list(parent)).find(c=>(c.mimeType===FOLDER)===isDir&&c.name.toLowerCase()===name.toLowerCase());

function dir(id){return{kind:'directory',
  queryPermission:async()=>'granted',
  entries:async function*(){for(const c of await list(id)){
    if(c.mimeType===FOLDER)yield[c.name,dir(c.id)];
    else if(!c.mimeType.startsWith('application/vnd.google-apps'))yield[c.name,file(c.id)]}},
  getDirectoryHandle:async(name,o={})=>{const f=await find(id,name,true);if(f)return dir(f.id);
    if(!o.create)throw new Error('No existe la carpeta');return dir((await make(id,name,FOLDER)).id)},
  getFileHandle:async(name,o={})=>{const f=await find(id,name,false);if(f)return file(f.id);
    if(!o.create)throw new Error('No existe el archivo');return file((await make(id,name,'text/markdown')).id)}}}

async function folder(path){let id='root';
  for(const part of path.split('/')){
    const f=(await list(id,' and name='+quote(part)+' and mimeType='+quote(FOLDER)))[0];
    if(!f)throw new Error('No existe la carpeta «'+part+'» en tu Google Drive');id=f.id}
  return dir(id)}

async function restore(){if(!ls.draft)return;const d=JSON.parse(ls.draft);
  if(!confirm('Quedaron cambios sin guardar en «'+d.path+'». ¿Guardarlos ahora?')){delete ls.draft;return}
  const f=await file(d.id).getFile();
  if(f.lastModified===d.time||confirm('El archivo ha cambiado desde entonces. ¿Sobrescribirlo?'))await upload(d.id,d.text);
  delete ls.draft}

window.showDirectoryPicker=async()=>{
  const cid=CLIENT;
  const path=cid&&(prompt('Carpeta de tu Google Drive (por ejemplo: cerebro)',ls.path||'cerebro')||'').trim().replace(/^\/+|\/+$/g,'');
  if(!path)throw new DOMException('cancelado','AbortError');
  if(cid!==ls.cid)delete ls.tok;
  ls.cid=cid;ls.path=path;
  return folder(path)};

return{async resume(){
  const h=new URLSearchParams(location.hash.slice(1));
  if(h.has('access_token')||h.has('error')){
    history.replaceState(null,'',redirect);
    if(h.has('error'))alert('Google ha rechazado el acceso: '+h.get('error'));
    else if(h.get('state')===ls.state)ls.tok=JSON.stringify({a:h.get('access_token'),x:Date.now()+(+h.get('expires_in')-60)*1000});
    delete ls.state}
  ls.cid=CLIENT;
  if(!(ls.cid&&ls.path&&ls.tok))return null;
  const d=await folder(ls.path);await restore();return d}}
})();
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js');
