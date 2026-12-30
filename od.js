// Acceso a OneDrive (Microsoft Graph) con la misma interfaz que una carpeta local.
const OD=(()=>{
const AUTH='https://login.microsoftonline.com/consumers/oauth2/v2.0/',API='https://graph.microsoft.com/v1.0/me/drive',SCOPE='Files.ReadWrite offline_access';
const ls=localStorage,redirect=location.origin+location.pathname.replace(/index\.html$/,'');
const b64=a=>btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const rnd=()=>b64(crypto.getRandomValues(new Uint8Array(32)));

async function token(params){
  const r=await fetch(AUTH+'token',{method:'POST',body:new URLSearchParams({client_id:ls.cid,...params})});
  const j=await r.json();
  if(!r.ok){delete ls.tok;throw new Error('Sesión caducada o rechazada. Vuelve a conectar.')}
  ls.tok=JSON.stringify({a:j.access_token,r:j.refresh_token,x:Date.now()+(j.expires_in-60)*1000});
  return j.access_token}

async function login(){
  const v=rnd(),s=rnd();sessionStorage.v=v;sessionStorage.s=s;
  const c=b64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));
  location.assign(AUTH+'authorize?'+new URLSearchParams({client_id:ls.cid,response_type:'code',redirect_uri:redirect,scope:SCOPE,state:s,code_challenge:c,code_challenge_method:'S256'}))}

async function access(){
  const t=ls.tok&&JSON.parse(ls.tok);
  if(t&&Date.now()<t.x)return t.a;
  if(t&&t.r)try{return await token({grant_type:'refresh_token',refresh_token:t.r,scope:SCOPE})}catch(e){}
  await login();return new Promise(()=>{})}

async function api(url,opt={},tries=0){
  const r=await fetch(url.startsWith('http')?url:API+url,{...opt,headers:{...opt.headers,Authorization:'Bearer '+await access()}});
  if((r.status===429||r.status===503)&&tries<3){await new Promise(z=>setTimeout(z,1000*(+r.headers.get('Retry-After')||2)));return api(url,opt,tries+1)}
  if(!r.ok){const e=new Error(r.status===404?'No existe en OneDrive':r.status===412?'El archivo ha cambiado en OneDrive':'Error de OneDrive '+r.status);e.status=r.status;throw e}
  return r.json()}

// Como mucho 6 descargas a la vez.
let busy=0;const queue=[];
async function limit(fn){if(busy>=6)await new Promise(z=>queue.push(z));else busy++;
  try{return await fn()}finally{const n=queue.shift();n?n():busy--}}

function file(id){let etag;return{kind:'file',
  getFile:()=>limit(async()=>{const m=await api('/items/'+id);etag=m.eTag;
    return{size:m.size,lastModified:Date.parse(m.lastModifiedDateTime),
      text:async()=>{const r=await fetch(m['@microsoft.graph.downloadUrl']);if(!r.ok)throw new Error('No se pudo descargar');return r.text()}}}),
  createWritable:async()=>{let data='';return{write:async x=>data=x,close:async()=>{
    const m=await api('/items/'+id+'/content',{method:'PUT',headers:{'Content-Type':'text/plain',...(etag&&{'If-Match':etag})},body:data});etag=m.eTag}}}}}

async function children(id){let url='/items/'+id+'/children?$top=200',out=[];
  while(url){const j=await api(url);out.push(...j.value);url=j['@odata.nextLink']}return out}

function dir(id){return{kind:'directory',
  queryPermission:async()=>'granted',
  entries:async function*(){for(const c of await children(id))yield[c.name,c.folder?dir(c.id):file(c.id)]},
  getDirectoryHandle:async(name,o={})=>{const f=(await children(id)).find(c=>c.folder&&c.name.toLowerCase()===name.toLowerCase());
    if(f)return dir(f.id);if(!o.create)throw new Error('No existe la carpeta');
    const n=await api('/items/'+id+'/children',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,folder:{},'@microsoft.graph.conflictBehavior':'fail'})});return dir(n.id)},
  getFileHandle:async(name,o={})=>{const f=(await children(id)).find(c=>c.file&&c.name.toLowerCase()===name.toLowerCase());
    if(f)return file(f.id);if(!o.create)throw new Error('No existe el archivo');
    const n=await api('/items/'+id+':/'+encodeURIComponent(name)+':/content?@microsoft.graph.conflictBehavior=fail',{method:'PUT',headers:{'Content-Type':'text/plain'},body:''});return file(n.id)}}}

async function folder(path){
  const m=await api('/root:/'+path.split('/').map(encodeURIComponent).join('/'));
  if(!m.folder)throw new Error('Eso no es una carpeta');return dir(m.id)}

window.showDirectoryPicker=async()=>{
  const cid=(prompt('Id. de aplicación (cliente) de Microsoft',ls.cid||'')||'').trim();
  const path=cid&&(prompt('Carpeta de tu OneDrive (por ejemplo: cerebro)',ls.path||'cerebro')||'').trim().replace(/^\/+|\/+$/g,'');
  if(!path)throw new DOMException('cancelado','AbortError');
  if(cid!==ls.cid)delete ls.tok;
  ls.cid=cid;ls.path=path;
  return folder(path)};

return{async resume(){
  const q=new URLSearchParams(location.search);
  if(q.has('code')||q.has('error')){
    history.replaceState(null,'',redirect);
    if(q.has('error'))alert('Microsoft ha rechazado el acceso: '+q.get('error'));
    else if(q.get('state')===sessionStorage.s)await token({grant_type:'authorization_code',code:q.get('code'),redirect_uri:redirect,code_verifier:sessionStorage.v})}
  return ls.cid&&ls.path&&ls.tok?folder(ls.path):null}}
})();
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js');
