"use strict";
// CloudDoc: GitHub Pages frontend, Amazon Cognito PKCE, HTTP API v2.
const API_BASE_URL = "https://8womr6ric4.execute-api.ap-southeast-2.amazonaws.com";
const COGNITO_DOMAIN = "https://ap-southeast-2fpcizngzm.auth.ap-southeast-2.amazoncognito.com";
const CLIENT_ID = "2cj98i95jg7gnihnhjq3beqse4";
const REDIRECT_URI = "https://prashankpandey28.github.io/clouddoc-frontend/";
const AUTH_KEY = "clouddoc.auth";
const PKCE_KEY = "clouddoc.pkce";
const UNFILED = {id:"unfiled", name:"Unfiled"};
const $ = id => document.getElementById(id);
const E = x => String(x ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid = () => crypto.randomUUID();
let state={docs:[],folders:[UNFILED],exports:[],profile:null};
let page="dashboard",folderId=null,query="",typeFilter="all",selected=new Set(),mobile=false,uploadFolder="unfiled",busy=false,currentDialog="",extraction=null;
let toastTimer, apiStatus="Checking API", loadError="", pending=new Map(), pollTimer, loading=false, foldersReady=false, expiryTimer;
let refreshGeneration=0;
function toast(msg,error=false){const el=$("toast");el.textContent=msg;el.classList.toggle("error",error);el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),5500)}
function base64url(bytes){return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}
function randomValue(){return base64url(crypto.getRandomValues(new Uint8Array(32)))}
function getSession(){try{const s=JSON.parse(sessionStorage.getItem(AUTH_KEY));return typeof s?.accessToken==="string"&&s.expiresAt>Date.now()?s:null}catch{return null}}
function readClaims(token){try{const p=token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p),c=>c.charCodeAt(0))))}catch{return {}}}
function profileFromSession(s){const claims=s.profile||{},fallback=readClaims(s.accessToken);return {name:claims.name||claims.email||fallback.username||"CloudDoc user",email:claims.email||""}}
async function signIn(){const verifier=randomValue(),stateValue=randomValue();const challenge=base64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));sessionStorage.setItem(PKCE_KEY,JSON.stringify({verifier,state:stateValue}));const params=new URLSearchParams({client_id:CLIENT_ID,response_type:"code",redirect_uri:REDIRECT_URI,scope:"openid email",state:stateValue,code_challenge:challenge,code_challenge_method:"S256"});location.assign(COGNITO_DOMAIN+"/oauth2/authorize?"+params)}
async function handleCallback(){const params=new URLSearchParams(location.search);if(!params.has("code")&&!params.has("error"))return;history.replaceState(null,"",location.pathname);const p=JSON.parse(sessionStorage.getItem(PKCE_KEY)||"null");sessionStorage.removeItem(PKCE_KEY);sessionStorage.removeItem(AUTH_KEY);if(params.has("error")||!p||p.state!==params.get("state"))throw new Error("Login verification failed. Please sign in again.");const r=await fetch(COGNITO_DOMAIN+"/oauth2/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"authorization_code",client_id:CLIENT_ID,code:params.get("code"),redirect_uri:REDIRECT_URI,code_verifier:p.verifier})});if(!r.ok)throw new Error("Cognito token exchange failed. Please sign in again.");const t=await r.json();if(!t.access_token||!Number.isFinite(Number(t.expires_in)))throw new Error("Invalid Cognito response.");const c=readClaims(t.id_token||"");sessionStorage.setItem(AUTH_KEY,JSON.stringify({accessToken:t.access_token,expiresAt:Date.now()+Number(t.expires_in)*1000,profile:{name:c.name||"",email:c.email||""}}))}
function clearPrivateState(){clearInterval(pollTimer);clearTimeout(expiryTimer);pending.clear();refreshGeneration++;state={docs:[],folders:[UNFILED],exports:[],profile:null};selected.clear();page="dashboard";query="";folderId=null;extraction=null;loadError="";foldersReady=false;busy=false;close(true)}
function expire(){sessionStorage.removeItem(AUTH_KEY);clearPrivateState();render();toast("Your session ended. Please sign in again.",true)}
function signOut(){sessionStorage.removeItem(AUTH_KEY);sessionStorage.removeItem(PKCE_KEY);clearPrivateState();render();const p=new URLSearchParams({client_id:CLIENT_ID,logout_uri:REDIRECT_URI});location.assign(COGNITO_DOMAIN+"/logout?"+p)}
async function api(path,method="GET",body){const s=getSession();if(!s){expire();throw new Error("Please sign in again.")}const headers={Authorization:"Bearer "+s.accessToken};if(body!==undefined)headers["Content-Type"]="application/json";let r;try{r=await fetch(API_BASE_URL+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)})}catch{throw new Error("Connection failed. Check internet and API CORS.")}const data=await r.json().catch(()=>({}));if(r.status===401){expire();throw new Error("Session expired. Please sign in again.")}if(!r.ok)throw new Error("HTTP "+r.status+": "+(data.message||r.statusText||"Request failed"));if(!getSession())throw new Error("Session ended.");return data}
const endpoint=(kind,id)=>"/"+kind+"/"+encodeURIComponent(id);
function byFolder(id){return state.folders.find(f=>f.id===id)}
function folderName(id){return byFolder(id)?.name||"Unfiled"}
function fmtBytes(n){return !Number.isFinite(Number(n))?"—":n<1024?n+" B":n<1048576?(n/1024).toFixed(1)+" KB":(n/1048576).toFixed(1)+" MB"}
function fmtDate(s){const d=new Date(s);return Number.isNaN(d.getTime())?"—":d.toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"})}
function safeId(id){return typeof id==="string"&&id.length>0}
function normalizeDoc(d){const text=String(d.extracted_text||"");const name=String(d.file_name||d.filename||"Unnamed PDF");const info=classify(name,text);return {...info,id:String(d.document_id),name,text,folder:String(d.folder_id||"unfiled"),added:d.last_modified||d.upload_date||"",size:Number(d.file_size||0),pages:d.page_count,status:String(d.status||"Unknown"),deleting:!!d.deletion_requested,pending:false,original:true}}
function statusLabel(d){if(d.deleting)return "Delete pending";if(d.pending)return d.timedOut?"Awaiting processing":"Processing";if(d.status.toLowerCase()==="processed"&&d.text.trim())return "Ready";return d.status||"Unknown"}
function ready(d){return !d.pending&&!d.deleting&&!!d.text.trim()}
function statusTag(d){const value=statusLabel(d);return '<span class="tag dot '+(ready(d)?"ready":"review")+'">'+E(value)+'</span>'}
function mergedDocs(remote){const ids=new Set(remote.map(d=>d.id));for(const id of ids)pending.delete(id);return [...pending.values(),...remote]}
async function checkHealth(){try{const r=await fetch(API_BASE_URL+"/health");if(!r.ok)throw new Error();apiStatus="AWS API connected"}catch{apiStatus="API unavailable"}if(state.profile)render()}
async function refreshWorkspace({quiet=false}={}){if(!getSession()||loading)return;loading=true;const generation=++refreshGeneration;try{const [f,d]=await Promise.allSettled([api("/folders"),api("/documents")]);if(generation!==refreshGeneration||!getSession())return;const errors=[];if(f.status==="fulfilled"&&Array.isArray(f.value.folders)){state.folders=[UNFILED,...f.value.folders.filter(x=>safeId(x.folder_id)&&x.folder_id!=="unfiled").map(x=>({id:x.folder_id,name:String(x.name||"Unnamed folder")}))];foldersReady=true;if(page==="folder"&&!byFolder(folderId)){page="folders";folderId=null}}else{foldersReady=false;errors.push("Folders: "+(f.reason?.message||"Unexpected response"))}if(d.status==="fulfilled"&&Array.isArray(d.value.documents)){state.docs=mergedDocs(d.value.documents.filter(x=>safeId(x.document_id)&&x.status!=="Deleted").map(normalizeDoc));const visible=new Set(state.docs.map(x=>x.id));selected=new Set([...selected].filter(id=>visible.has(id)))}else errors.push("Documents: "+(d.reason?.message||"Unexpected response"));loadError=errors.join(" · ");if(loadError&&!quiet)toast(loadError,true);if(!loadError&&!quiet)toast("Workspace refreshed.");render()}finally{loading=false}}
function startPolling(){clearInterval(pollTimer);pollTimer=setInterval(()=>{if(!getSession()){clearInterval(pollTimer);return}if(!pending.size){clearInterval(pollTimer);return}const now=Date.now();for(const d of pending.values())if(now-d.since>90000)d.timedOut=true;if([...pending.values()].every(d=>d.timedOut)){clearInterval(pollTimer);render();toast("Some uploads are still awaiting processing. Use Refresh to check again.");return}if(!busy&&!loading&&!currentDialog)refreshWorkspace({quiet:true})},5000)}
function requireFolders(){if(!foldersReady)throw new Error("Folders are unavailable. Refresh the workspace before changing folder assignments.")}

const TYPES = {cv:'CV / Resume',invoice:'Invoice',jd:'Job Description',other:'Unclassified'};
const DEFAULT_FOLDERS = [{id:'unfiled',name:'Unfiled',category:'System',color:'other'}];
const SKILL_RULES=[
{folder:'cloud',keywords:['aws','azure','gcp','cloud','devops','terraform','kubernetes','docker','ci/cd','ec2','lambda','linux']},
{folder:'data',keywords:['power bi','tableau','data analyst','data analytics','pandas','numpy','data science','machine learning','statistics','etl','excel','sql']},
{folder:'software',keywords:['software developer','software engineer','javascript','react','node.js','java','fastapi','django','html','css','python','spring boot']},
{folder:'business',keywords:['business analyst','business analysis','brd','frd','srs','requirements gathering','user stories','stakeholder','agile','uat']}
];
const STANDARD_FIELDS=['Name','Email','Phone Number','Education','Experience','Skills','Address','Company Name','Invoice Number','Total Amount','Invoice Date','Due Date','Job Title','Location','Required Skills','Job Description','Background','Projects','Certifications'];
const FIELD_PRESETS={cv:['Name','Email','Phone Number','Education','Experience','Skills'],invoice:['Invoice Number','Company Name','Invoice Date','Total Amount','Due Date'],jd:['Job Title','Company Name','Location','Required Skills','Experience'],other:['Name','Email','Phone Number']};
const norm=s=>String(s??'').toLowerCase();
const safeRegex=s=>String(s).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function hasKeyword(text,kw){const k=norm(kw).trim();return !!k&&new RegExp('(^|[^a-z0-9])'+safeRegex(k)+'(?=$|[^a-z0-9])','i').test(text)}
function matches(text,words){return words.filter(x=>hasKeyword(text,x))}
function classify(name,text){
 const raw=norm(text), file=norm(name).replace(/[_-]/g,' '), all=file+'\n'+raw;
 const signals={
 invoice:matches(all,['invoice','tax invoice','invoice number','bill to','subtotal','amount due','gstin','purchase order','payment terms']),
 jd:matches(all,['job description','job title','job opening','responsibilities','required qualifications','required skills','hiring','apply now','job summary']),
 cv:matches(all,['resume','curriculum vitae','cv','education','work experience','professional experience','certifications','technical skills','career objective','objective'])
 };
 const filenameType=matches(file,['invoice','bill']).length?'invoice':matches(file,['job description','jd','job opening']).length?'jd':matches(file,['resume','cv','curriculum vitae']).length?'cv':null;
 let type=filenameType||'other';if(!filenameType){const ranked=Object.entries(signals).sort((a,b)=>b[1].length-a[1].length);if(raw.trim()&&ranked[0][1].length>=2&&ranked[0][1].length>ranked[1][1].length)type=ranked[0][0]}
 const reason=type==='other'?'Document type not identified.':(filenameType?'Type detected from filename and available document text.':'Type detected from document text.')+(signals[type]?.length?' Signals: '+signals[type].join(', '):'');
 const skills=type==='cv'?[...new Set(SKILL_RULES.flatMap(r=>matches(raw,r.keywords)))]:[];
 return {type,folder:'unfiled',reason,skills};
}
function folderRoute(f){return f.name}
const typeInitial=t=>({cv:'CV',invoice:'INV',jd:'JD',other:'PDF'}[t]||'PDF');
const icon=(s,cls='')=>'<span class="'+cls+'" aria-hidden="true">'+s+'</span>';
function tag(t){return '<span class="tag '+E(t)+'">'+E(TYPES[t]||TYPES.other)+'</span>'}
function act(name,label,cls='btn',data=''){return '<button class="'+cls+'" data-action="'+name+'" '+data+'>'+label+'</button>'}
function dataId(id){return 'data-id="'+E(id)+'"'}
function navBtn(target,label,ico,count){const active=target===page;return '<button class="'+(active?'active':'')+'" data-action="nav" data-page="'+target+'" '+(active?'aria-current="page"':'')+'><span class="nav-icon nav-'+target+'" aria-hidden="true">'+ico+'</span><span>'+label+'</span>'+(count===undefined?'':'<span class="nav-count">'+count+'</span>')+'</button>'}
function title(name,sub,buttons=''){return '<div class="heading"><div><h1>'+E(name)+'</h1><p>'+E(sub)+'</p></div><div class="filters">'+buttons+'</div></div>'}
function sidebar(){const folders=state.folders.filter(f=>f.id!=='unfiled');return '<aside class="sidebar '+(mobile?'open':'')+'"><button class="brand" data-action="nav" data-page="dashboard"><span class="logo" aria-hidden="true"><i></i></span><span>CloudDoc<small>Document workspace</small></span></button><div class="workspace-block"><div class="workspace-label">Library</div><nav class="nav">'+navBtn('dashboard','Overview','⌂')+navBtn('documents','All documents','▤',state.docs.length)+navBtn('extract','Extract data','≡')+navBtn('exports','Exports','↓',state.exports.length)+'</nav><div class="folder-nav"><div class="workspace-label folder-heading"><span>Folders</span><button class="nav-add" data-action="new-folder" aria-label="Create folder" title="Create folder">+</button></div><nav class="nav"><button class="folder-link '+(page==='folder'&&folderId==='unfiled'?'active':'')+'" data-action="open-folder" data-id="unfiled"><span class="outline-folder" aria-hidden="true"></span><span>Unfiled</span><span class="nav-count">'+state.docs.filter(d=>d.folder==='unfiled').length+'</span></button>'+folders.map(f=>'<button class="folder-link '+(page==='folder'&&folderId===f.id?'active':'')+'" data-action="open-folder" '+dataId(f.id)+'><span class="outline-folder" aria-hidden="true"></span><span>'+E(f.name)+'</span><span class="nav-count">'+state.docs.filter(d=>d.folder===f.id).length+'</span></button>').join('')+navBtn('folders','Manage folders','◫')+'</nav></div></div><div class="side-bottom"><nav class="nav">'+navBtn('settings','Settings','⚙')+'</nav><div class="prototype"><span class="local-state '+(apiStatus==="AWS API connected"?"":"offline")+'"></span> '+E(apiStatus)+'</div><button class="account" data-action="nav" data-page="settings"><span class="avatar">'+E(initials())+'</span><span class="account-name"><strong>'+E(state.profile?.name||'Signed-in user')+'</strong><small>AWS workspace</small></span><span class="account-caret">›</span></button></div></aside>'}
function initials(){return (state.profile?.name||'CloudDoc user').trim().split(/\s+/).slice(0,2).map(s=>s[0]?.toUpperCase()).join('')}
function topbar(){const label=page==='folder'?folderName(folderId):({dashboard:'Overview',documents:'Documents',folders:'Folders',extract:'Extract data',exports:'Exports',settings:'Settings'}[page]||'Library');return '<header class="topbar"><button class="iconbtn mobile-menu" data-action="mobile" aria-label="Open navigation">☰</button><span class="breadcrumb"><span>Library</span><span class="crumb-slash">/</span>'+E(label)+'</span><label class="search"><span class="search-symbol" aria-hidden="true"></span><input id="search" placeholder="Search your workspace" value="'+E(query)+'" aria-label="Search documents"><kbd>Ctrl K</kbd></label>'+act('refresh','Refresh','btn btn-sm')+'<button class="avatar" data-action="nav" data-page="settings" aria-label="Account settings">'+E(initials())+'</button></header>'}
function filteredDocs({folder=null,limit}={}){let docs=state.docs.filter(d=>(!folder||d.folder===folder)&&(typeFilter==='all'||d.type===typeFilter));const q=query.trim().toLowerCase();if(q)docs=docs.filter(d=>[d.name,d.text,folderName(d.folder),TYPES[d.type],d.reason].some(x=>String(x??'').toLowerCase().includes(q)));return limit?docs.slice(0,limit):docs}
function documents(){return title('All documents','Find, select and manage documents across your workspace.',act('upload','+ Upload documents','btn primary'))+docsTable(filteredDocs())}
function folderPage(){const f=byFolder(folderId);if(!f){page='folders';return folders()}return title(f.name,f.id==='unfiled'?'Documents that have not been assigned to a folder.':'Documents in this folder.',act('nav','Manage folders','btn','data-page="folders"')+act('upload','+ Upload here','btn primary','data-folder="'+E(f.id)+'"'))+docsTable(filteredDocs({folder:f.id}),{title:'Documents'})}
function folders(){return title('Your folders','Create collections around the way you work.',act('new-folder','+ Create folder','btn primary'))+'<section class="card folder-register"><div class="docs-head"><h2>Folder directory</h2><span class="muted">'+(state.folders.length-1)+' custom folder'+(state.folders.length===2?'':'s')+'</span></div><div class="folder-register-head"><span>Name</span><span>Documents</span><span>Actions</span></div>'+state.folders.map(f=>'<div class="folder-register-row"><button class="folder-title" data-action="open-folder" '+dataId(f.id)+'><span class="outline-folder" aria-hidden="true"></span><span><strong>'+E(f.name)+'</strong><small>'+(f.id==='unfiled'?'Default location for unassigned files':'Created by you')+'</small></span></button><span class="folder-doc-count">'+state.docs.filter(d=>d.folder===f.id).length+'</span><div class="folder-links">'+act('open-folder','Open','btn btn-sm',dataId(f.id))+(f.id==='unfiled'?'':act('rename-folder','Rename','btn btn-sm',dataId(f.id))+act('delete-folder','Delete','btn danger btn-sm',dataId(f.id)))+'</div></div>').join('')+'</section>'+ (state.folders.length===1?'<div class="folder-empty"><strong>No custom folders yet.</strong><span> Create a folder to organize your documents.</span> '+act('new-folder','Create a folder','text-action')+'</div>':'')}
function extractionPage(){return title('Extract data','Select one or more documents, then choose exactly what information to retrieve.',act('upload','+ Upload documents','btn'))+'<div class="notice"><span>ⓘ</span><span>Use the same fields across multiple files to create a combined CSV. Up to 10 documents per extraction; review rule-based results before exporting.</span></div>'+docsTable(filteredDocs(),{title:'Select documents for extraction'})}
function exportsPage(){return title('Exports','Download or revisit results from this session. Export files before refreshing or signing out.',act('nav','New extraction','btn primary','data-page="extract"'))+'<div class="card docs-card"><div class="docs-head"><h2>Export history</h2><small>'+state.exports.length+' session results</small></div>'+(state.exports.length?'<div class="table-wrap"><table><thead><tr><th>Export</th><th>Documents</th><th>Fields</th><th>Date</th><th>Actions</th></tr></thead><tbody>'+state.exports.map(x=>'<tr><td><strong>'+E(x.name)+'</strong></td><td>'+x.rows.length+'</td><td>'+E(x.headers.slice(1).join(', '))+'</td><td>'+fmtDate(x.added)+'</td><td><div class="row-actions">'+act('view-export','View','',dataId(x.id))+act('download-export','CSV','',dataId(x.id))+act('delete-export','Delete','danger-text',dataId(x.id))+'</div></td></tr>').join('')+'</tbody></table></div>':'<div class="empty"><span class="big">⇩</span><h3>No exports yet</h3><p>Extract fields from one or more documents to create an export.</p><br>'+act('nav','Extract data','btn primary','data-page="extract"')+'</div>')+'</div>'}
function go(p){page=p;folderId=null;query='';typeFilter='all';selected.clear();mobile=false;render();window.scrollTo({top:0,behavior:'instant'})}
function openFolder(id){page='folder';folderId=id;query='';typeFilter='all';selected.clear();mobile=false;render();window.scrollTo({top:0,behavior:'instant'})}
function folderOptions(chosen){return state.folders.map(f=>'<option value="'+E(f.id)+'" '+(chosen===f.id?'selected':'')+'>'+E(folderRoute(f))+'</option>').join('')}
function modal(name,body,foot='',size=''){currentDialog=name;$('overlay').hidden=false;$('overlay').innerHTML='<section role="dialog" aria-modal="true" class="dialog '+size+'" aria-label="'+E(name)+'"><div class="dialog-head"><h2>'+E(name)+'</h2><button class="close" data-action="close" aria-label="Close">×</button></div><div class="dialog-body">'+body+'</div>'+(foot?'<div class="dialog-foot">'+foot+'</div>':'')+'</section>';setTimeout(()=>$('overlay').querySelector('input,select,textarea,button')?.focus(),20)}
const cancel=()=>act('close','Cancel','btn');
function foldersModal(renameId){const f=byFolder(renameId);modal(f?'Rename folder':'Create folder','<div class="control"><label for="folder-name" class="field-label">Folder name</label><input id="folder-name" class="field" placeholder="e.g. Salesforce CVs" maxlength="80" value="'+E(f?.name||'')+'"></div>'+(f?'':'<p class="muted">Add documents to this folder when uploading or move them here later.</p>'),cancel()+act('save-folder',f?'Save changes':'Create folder','btn primary',dataId(f?.id||'')),'small')}
function moveDialog(ids){modal('Move documents','<p class="muted" style="margin-bottom:15px">Move '+ids.length+' selected document'+(ids.length===1?'':'s')+' to a folder.</p><div class="control"><label class="field-label" for="move-folder">Destination</label><select class="select" id="move-folder">'+folderOptions('unfiled')+'</select></div>',cancel()+act('confirm-move','Move documents','btn primary','data-ids="'+E(ids.join(','))+'"'),'small')}
function download(content,name,mime){const blob=content instanceof Blob?content:new Blob([content],{type:mime});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}

// The workspace is populated exclusively through the authenticated AWS API.
function docsTable(docs,opts={}) {
  const selectable=docs.filter(d=>!d.pending&&!d.deleting), all=selectable.length>0&&selectable.every(d=>selected.has(d.id));
  const count=selectable.filter(d=>selected.has(d.id)).length;
  return '<section class="card docs-card"><div class="docs-head"><div><h2>'+E(opts.title||"Documents")+'</h2>'+(count?'<small>'+count+' selected</small>':'')+'</div><div class="filters">'+
    (count?act("extract-selected","Extract selected ("+count+")","btn primary btn-sm")+act("move-selected","Move","btn btn-sm")+act("delete-selected","Delete","btn danger btn-sm"):'')+
    '<select id="type-filter" class="select" aria-label="Document type"><option value="all">All types</option>'+Object.entries(TYPES).map(([id,label])=>'<option value="'+id+'" '+(typeFilter===id?'selected':'')+'>'+E(label)+'</option>').join('')+'</select>'+
    (opts.dashboard?act("nav","View all","btn btn-sm",'data-page="documents"'):'')+'</div></div>'+
    (docs.length?'<div class="table-wrap"><table><thead><tr><th><input type="checkbox" id="select-all" aria-label="Select visible documents" '+(all?'checked':'')+(!selectable.length?' disabled':'')+'></th><th>Document name</th><th>Type</th><th>Folder</th><th>Status</th><th>Added</th><th>Actions</th></tr></thead><tbody>'+
    docs.map(d=>'<tr><td><input type="checkbox" class="doc-select" value="'+E(d.id)+'" aria-label="Select '+E(d.name)+'" '+(selected.has(d.id)?'checked':'')+(d.pending||d.deleting?' disabled':'')+'></td><td><div class="file-cell"><span class="type-icon '+E(d.type)+'">'+typeInitial(d.type)+'</span><div><button class="file-name" data-action="detail" '+dataId(d.id)+' title="'+E(d.name)+'">'+E(d.name)+'</button><div class="file-meta">'+fmtBytes(d.size)+(d.pages?' · '+E(d.pages)+' pages':'')+'</div></div></div></td><td>'+tag(d.type)+'</td><td><button class="subtle" data-action="open-folder" '+dataId(d.folder)+'>'+E(folderName(d.folder))+'</button></td><td>'+statusTag(d)+'</td><td>'+fmtDate(d.added)+'</td><td><div class="row-actions">'+
    (d.pending?act("detail","Status","",dataId(d.id)):d.deleting?act("delete-one","Retry delete","danger-text",dataId(d.id)):act("extract-one","Extract","",dataId(d.id))+act("detail","View","",dataId(d.id))+act("move-one","Move","",dataId(d.id))+act("delete-one","Delete","danger-text",dataId(d.id)))+
    '</div></td></tr>').join('')+'</tbody></table></div>':'<div class="empty document-empty"><span class="empty-sheet" aria-hidden="true"></span><h3>'+(loading?'Loading documents…':state.docs.length?'No matching documents':loadError?'Documents unavailable':'No documents yet')+'</h3><p>'+(loadError?'Refresh to try again.':loading?'Retrieving your AWS workspace.':state.docs.length?'Try another search or filter.':'Upload a PDF to begin.')+'</p>'+act("upload","Upload documents","btn primary btn-sm",page==="folder"?'data-folder="'+E(folderId)+'"':'')+'</div>')+
    '<div class="table-footer"><span>'+docs.length+' document'+(docs.length===1?'':'s')+' shown</span><span>'+state.docs.filter(ready).length+' ready to extract</span></div></section>';
}
function dashboard(){
  const n=state.docs.length,r=state.docs.filter(ready).length,u=state.docs.filter(d=>d.folder==="unfiled").length;
  return '<div class="library-heading"><div><h1>Document library</h1><p>Keep your files organized and extract the data you need.</p></div><div class="filters">'+act("new-folder","New folder","btn")+act("upload","+ Upload documents","btn primary")+'</div></div>'+
  '<div class="ledger"><button class="ledger-item" data-action="nav" data-page="documents"><span>All documents</span><strong>'+n+'</strong></button><button class="ledger-item" data-action="nav" data-page="extract"><span>Ready to extract</span><strong>'+r+'</strong></button><button class="ledger-item" data-action="open-folder" data-id="unfiled"><span>Unfiled</span><strong>'+u+'</strong></button><button class="ledger-item" data-action="nav" data-page="exports"><span>Session exports</span><strong>'+state.exports.length+'</strong></button></div>'+
  '<section class="intake" data-drop="true"><div class="intake-mark" aria-hidden="true"><span></span></div><div class="intake-copy"><h2>Import documents</h2><p>Drop PDFs here, or choose a folder at upload. Up to 10 MB per PDF.</p></div><div class="intake-actions">'+act("upload","Choose files","btn primary")+'</div></section>'+docsTable(filteredDocs({limit:6}),{title:"Recent documents",dashboard:true});
}
function settings(){return title("Settings","Your authenticated CloudDoc workspace.")+
  '<div class="two-col"><section class="card panel"><div class="card-head"><div><h2>Account</h2><p>Signed in through Amazon Cognito.</p></div><span class="avatar">'+E(initials())+'</span></div><div class="setting-row"><div><strong>'+E(state.profile?.name||"CloudDoc user")+'</strong><p class="muted">'+E(state.profile?.email||"Authenticated account")+'</p></div>'+act("signout","Sign out","btn")+'</div></section><section class="card panel"><h2>Workspace</h2><div class="setting-row"><div><strong>Connection</strong><p class="muted">'+E(apiStatus)+'</p></div>'+act("refresh","Refresh","btn")+'</div><div class="setting-row"><div><strong>Document storage</strong><p class="muted">Amazon S3 and DynamoDB. Folder changes are stored in AWS.</p></div></div><div class="setting-row"><div><strong>Export history</strong><p class="muted">Available for this session only. Download CSV, JSON or TXT to retain your results.</p></div></div></section></div>'}
function auth(){return '<main class="auth-screen"><section class="auth-card"><div class="brand"><span class="logo" aria-hidden="true"><i></i></span><span>CloudDoc<small>Document workspace</small></span></div><h1>Welcome to CloudDoc</h1><p>Sign in to organize PDFs and extract the information you need.</p><div class="notice">Continue to Amazon Cognito to sign in, create an account, or reset your password.</div>'+act("signin","Continue to sign in","btn primary")+'<p class="muted" style="margin-top:14px">New users can create an account on the sign-in page.</p></section></main>'}
function render(){if(!state.profile){$("app").innerHTML=auth();return}const views={dashboard,documents,folders,folder:folderPage,extract:extractionPage,exports:exportsPage,settings};$("app").innerHTML='<div class="shell">'+sidebar()+'<main class="main">'+topbar()+'<div class="page">'+(loadError?'<div class="notice warn" role="alert"><span>ⓘ</span><span>'+E(loadError)+'</span>'+act("refresh","Retry","btn btn-sm")+'</div>':'')+(views[page]||dashboard)()+'</div></main></div>'}
function close(force=false){if(busy&&!force)return;currentDialog="";$("overlay").hidden=true;$("overlay").innerHTML="";extraction=null}
function uploadDialog(dest="unfiled"){
  requireFolders();uploadFolder=byFolder(dest)?dest:"unfiled";
  modal("Upload documents",'<div class="control"><label class="field-label" for="upload-folder">Destination folder</label><select class="select" id="upload-folder">'+folderOptions(uploadFolder)+'</select></div><div class="dropzone" data-drop="true"><span class="upload-symbol">↑</span><strong>Drop PDFs here or browse</strong><small>PDF only · up to 10 MB each</small>'+act("choose-files","Choose files","btn primary")+'</div><p class="muted" style="margin-top:12px">Your PDF is uploaded to S3 and processed automatically. Scanned images without selectable text require OCR, which is not enabled.</p>',cancel());
}
function detail(id){
  const d=state.docs.find(x=>x.id===id);if(!d)return;
  const text=d.text||"No readable text available.";
  modal("Document details",'<div class="file-title-line"><span class="type-icon '+E(d.type)+'">'+typeInitial(d.type)+'</span><div><h3>'+E(d.name)+'</h3><div class="status-line">'+tag(d.type)+statusTag(d)+'<span class="tag">'+E(folderName(d.folder))+'</span></div></div></div>'+
   (d.pending?'<div class="notice warn">Uploaded to S3. Processing has not yet produced a DynamoDB record. Use Refresh to check again.</div>':'<div class="section-head"><h3>Stored document text</h3><div class="filters">'+(d.text?act("copy-text","Copy text","btn btn-sm",dataId(id))+act("download-text","Download TXT","btn btn-sm",dataId(id)):'')+'</div></div><div class="preview-text">'+E(text)+'</div>'+(d.text.length>=50000?'<p class="muted">Stored text may be truncated at 50,000 characters. Custom extraction can re-read eligible original PDFs.</p>':'')),
   d.pending?cancel():act("delete-one",d.deleting?"Retry delete":"Delete","btn danger left",dataId(id))+(d.deleting?"":act("download-original","Download original PDF","btn",dataId(id))+act("move-one","Move","btn",dataId(id))+act("extract-one","Extract information","btn primary",dataId(id))),"wide");
}
function deleteDialog(kind,ids){if(!ids.length){toast("Select a document first.");return}const label=kind==="folder"?"folder":kind==="export"?"export":"document"+(ids.length===1?"":"s");const description=kind==="folder"?"Documents in this folder will return to Unfiled. No PDF will be deleted.":kind==="export"?"Remove this result from the current session. Downloaded files are unaffected.":"Delete the selected PDFs from your active workspace and remove their stored text. Older S3 versions may remain under bucket versioning. Downloaded exports are unaffected.";modal("Delete "+label+"?",'<p>'+E(description)+'</p>',cancel()+act("confirm-delete","Delete "+label,"btn danger",'data-kind="'+kind+'" data-ids="'+E(ids.join(","))+'"'),"small")}
function askExtract(ids){const docs=state.docs.filter(d=>ids.includes(d.id)&&!d.pending&&!d.deleting);if(!docs.length){toast("Select at least one processed document.",true);return}if(docs.length>10){toast("Select at most 10 documents per extraction.",true);return}const common=docs.every(d=>d.type===docs[0].type)?docs[0].type:"other";extraction={ids:docs.map(d=>d.id),mode:"fields",fields:[...FIELD_PRESETS[common]],custom:[],result:null};drawExtract()}
function drawExtract(){
  const ex=extraction,docs=state.docs.filter(d=>ex.ids.includes(d.id)),fields=[...new Set([...STANDARD_FIELDS,...ex.custom])];
  modal("Extract information",'<p class="muted" style="margin-bottom:12px">Selected: '+E(docs.map(d=>d.name).join(", "))+'</p><div class="notice">AWS extracts matching labels, headings and supported patterns. Missing values remain blank. Review all results.</div><label class="choice"><input type="radio" name="extract-mode" value="fields" '+(ex.mode==="fields"?"checked":"")+'><span><strong>Selected fields</strong><small>Extract specific information from each PDF.</small></span></label><label class="choice"><input type="radio" name="extract-mode" value="full" '+(ex.mode==="full"?"checked":"")+'><span><strong>Stored document text</strong><small>Export stored text, up to 50,000 characters per document.</small></span></label>'+
  (ex.mode==="fields"?'<div class="section-head" style="margin-top:18px"><h3>Choose fields ('+ex.fields.length+'/20)</h3>'+act("clear-fields","Clear selection","subtle")+'</div><div class="pill-list">'+fields.map(f=>'<label class="pill"><input class="field-check" type="checkbox" value="'+E(f)+'" '+(ex.fields.includes(f)?"checked":"")+'>'+E(f)+'</label>').join("")+'</div><div class="control" style="margin-top:16px"><label for="custom-field" class="field-label">Custom field</label><div class="inline-form"><input id="custom-field" class="field" placeholder="e.g. Customer ID, Academic background" maxlength="80">'+act("add-field","Add field","btn")+'</div><small style="display:block;margin-top:6px">Enter any label or section you want to find.</small></div>':""),
  cancel()+act("run-extract","Extract information","btn primary"),"wide");
}
function resultDialog(record){
  extraction={...extraction,result:record};const headers=record.headers;
  modal("Extraction results",'<div class="notice"><span>ⓘ</span><span>'+record.rows.length+' documents. Review and edit values before downloading. Missing or failed values remain blank.</span></div><div class="table-wrap" style="border:1px solid var(--line);border-radius:9px"><table class="results-table"><thead><tr>'+headers.map(h=>'<th>'+E(h)+'</th>').join("")+'</tr></thead><tbody>'+record.rows.map((r,i)=>'<tr><td>'+E(r.Document)+ '<small class="match-status">'+E(record.statuses?.[i]||"")+'</small></td>'+headers.slice(1).map((h,j)=>'<td><textarea rows="'+(h==="Stored Text"?8:3)+'" data-result-row="'+i+'" data-result-col="'+(j+1)+'" aria-label="'+E(h)+" for "+E(r.Document)+'" placeholder="Not found">'+E(r[h])+'</textarea><small class="match-status">'+E(record.matches?.[i]?.[h]?.status?.replaceAll("_"," ")||"")+'</small></td>').join("")+'</tr>').join("")+'</tbody></table></div><p class="muted" style="margin-top:12px">Exports are available during this session only. Download copies to retain them.</p>',
  (extraction.ids?.length?act("back-extract","Change fields","btn left"):cancel())+act("download-result","TXT","btn",'data-format="txt"')+act("download-result","JSON","btn",'data-format="json"')+act("download-result","Download CSV","btn primary",'data-format="csv"')+act("save-export","Save result","btn"),"wide");
}
function saveRecord(record){const pos=state.exports.findIndex(x=>x.id===record.id);if(pos>=0)state.exports[pos]=structuredClone(record);else state.exports.unshift(structuredClone(record));render()}
function csv(rows,headers){const quote=x=>{let s=String(x??"");if(/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};return "\ufeff"+[headers.map(quote).join(","),...rows.map(r=>headers.map(h=>quote(r[h])).join(","))].join("\r\n")}
function exportDownload(r,format){if(!r)return;const name=r.name;if(format==="csv")download(csv(r.rows,r.headers),name+".csv","text/csv;charset=utf-8");else if(format==="json")download(JSON.stringify(r.rows,null,2),name+".json","application/json");else download(r.rows.map(row=>r.headers.map(k=>k+": "+(row[k]||"")).join("\n")).join("\n\n---\n\n"),name+".txt","text/plain;charset=utf-8");saveRecord(r);toast(format.toUpperCase()+" download requested.")}
function activeSelection(){return filteredDocs({folder:page==="folder"?folderId:null,limit:page==="dashboard"?6:undefined}).filter(d=>selected.has(d.id)&&!d.pending&&!d.deleting).map(d=>d.id)}
function allowedS3Url(value){const u=new URL(value);const h=u.hostname;const virtual=/^clouddoc-prashank-storage\.s3(?:[.-][a-z0-9-]+)*\.amazonaws\.com$/.test(h);const path=/^s3(?:[.-][a-z0-9-]+)*\.amazonaws\.com$/.test(h)&&u.pathname.startsWith("/clouddoc-prashank-storage/");if(u.protocol!=="https:"||(!virtual&&!path))throw new Error("Unexpected S3 URL.");return u.href}
async function putPdf(url,file,progress){return new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open("PUT",allowedS3Url(url));xhr.timeout=120000;xhr.setRequestHeader("Content-Type","application/pdf");xhr.upload.onprogress=e=>{if(e.lengthComputable)progress(Math.round(100*e.loaded/e.total))};xhr.onload=()=>xhr.status>=200&&xhr.status<300?resolve():reject(new Error("S3 upload HTTP "+xhr.status));xhr.onerror=()=>reject(new Error("S3 upload failed. Check network and bucket CORS."));xhr.ontimeout=()=>reject(new Error("S3 upload timed out."));xhr.send(file)})}
async function uploadFiles(list,dest="unfiled"){
  if(busy)return;requireFolders();const files=Array.from(list||[]);if(!files.length)return;const failures=[];let added=0;busy=true;
  try{
    for(const [i,file] of files.entries()){
      if(!/\.pdf$/i.test(file.name)||file.size===0||file.size>10*1024*1024){failures.push(file.name+": choose a non-empty PDF up to 10 MB.");continue}
      modal("Uploading documents",'<div class="empty"><span class="big processing">↑</span><h3 id="upload-progress"></h3><p>Uploading to Amazon S3</p><progress id="upload-meter" max="100" value="0" style="width:100%"></progress></div>');
      $("upload-progress").textContent=(i+1)+"/"+files.length+" · "+file.name;
      try{const r=await api("/upload","POST",{filename:file.name,folder_id:dest});if(!safeId(r.document_id)||!r.upload_url)throw new Error("Missing upload details.");await putPdf(r.upload_url,file,p=>{$("upload-meter")?.setAttribute("value",p)});if(!getSession())throw new Error("Session ended.");pending.set(r.document_id,{id:r.document_id,name:r.filename||file.name,text:"",folder:r.folder_id||dest,size:file.size,added:new Date().toISOString(),type:classify(file.name,"").type,status:"Processing",pending:true,since:Date.now(),original:false});added++}catch(err){failures.push(file.name+": "+err.message);if(!getSession())break}
    }
  }finally{busy=false;close(true);if(getSession()){state.docs=mergedDocs(state.docs.filter(d=>!d.pending));render();await refreshWorkspace({quiet:true});if(pending.size)startPolling();if(failures.length)toast((added?added+" uploaded. ":"")+failures.join(" · "),true);else toast(added+" PDF"+(added===1?"":"s")+" uploaded. Processing continues in AWS.");}}
}
async function runExtraction(){
  const ex=extraction;if(!ex)return;if(ex.mode==="fields"&&(!ex.fields.length||ex.fields.length>20))throw new Error("Choose 1–20 fields.");
  const docs=state.docs.filter(d=>ex.ids.includes(d.id)),headers=["Document",...(ex.mode==="full"?["Stored Text"]:ex.fields)];
  const rows=[],statuses=[],matches=[];
  busy=true;try{
    modal("Extracting information",'<div class="empty"><span class="big processing">≡</span><h3 id="extract-progress">Preparing documents…</h3><p>Retrieving the requested information.</p></div>');
    for(const [i,d] of docs.entries()){
      $("extract-progress").textContent=(i+1)+"/"+docs.length+" · "+d.name;
      const row={Document:d.name};let status="",match={};
      if(ex.mode==="full"){row["Stored Text"]=d.text;status=d.text.length>=50000?"Stored text may be truncated":"Stored text"}
      else {
        try{const r=await api("/extract","POST",{document_ids:[d.id],fields:ex.fields});const x=r.rows?.find(z=>z.document_id===d.id);if(!x||!x.values)throw new Error("Unexpected extraction response.");for(const f of ex.fields)row[f]=Object.hasOwn(x.values,f)?String(x.values[f]??""):"";status=String(x.status||"").replaceAll("_"," ")+(x.message?" · "+x.message:"");match=x.matches||{}}
        catch(err){for(const f of ex.fields)row[f]="";status="Failed: "+err.message;if(!getSession())return}
      }
      rows.push(row);statuses.push(status);matches.push(match);
    }
    const r={id:uid(),name:"CloudDoc_Export_"+new Date().toISOString().slice(0,10)+"_"+String(state.exports.length+1).padStart(2,"0"),headers,rows,statuses,matches,added:new Date().toISOString()};
    busy=false;resultDialog(r);
  }finally{busy=false}
}
async function mutate(operation){busy=true;try{return await operation()}finally{busy=false}}
async function mutateList(ids,fn){const failures=[];let succeeded=0;await mutate(async()=>{for(const id of ids){try{await fn(id);succeeded++}catch(err){failures.push(err.message);if(!getSession())break}}});close(true);selected.clear();if(getSession())await refreshWorkspace({quiet:true});if(succeeded||failures.length)toast(succeeded+" succeeded"+(failures.length?" · "+failures.length+" failed: "+failures.join(" · "):"."),!!failures.length)}

document.addEventListener("click",async ev=>{
 const b=ev.target.closest("[data-action]");if(!b||b.disabled)return;
 const a=b.dataset.action,id=b.dataset.id,ids=(b.dataset.ids||"").split(",").filter(Boolean);
 if(busy)return;
 if(a!=="signin"&&!getSession()){if(state.profile)expire();return}
 try{
  switch(a){
   case "signin":await signIn();break;
   case "signout":signOut();break;
   case "nav":go(b.dataset.page);break;
   case "mobile":mobile=!mobile;render();break;
   case "open-folder":if(byFolder(id))openFolder(id);else toast("Folder unavailable. Refresh the workspace.",true);break;
   case "refresh":await refreshWorkspace();break;
   case "upload":uploadDialog(b.dataset.folder||"unfiled");break;
   case "choose-files":uploadFolder=$("upload-folder")?.value||"unfiled";$("files").value="";$("files").click();break;
   case "close":close();break;
   case "new-folder":requireFolders();foldersModal();break;
   case "rename-folder":requireFolders();if(id!=="unfiled")foldersModal(id);break;
   case "save-folder":{
    requireFolders();const name=$("folder-name").value.trim();if(!name)throw new Error("Enter a folder name.");
    if(state.folders.some(f=>f.id!==id&&f.name.toLowerCase()===name.toLowerCase()))throw new Error("That folder already exists.");
    if(loading)throw new Error("Workspace is refreshing. Try again shortly.");
    await mutate(()=>id?api(endpoint("folders",id),"PATCH",{name}):api("/folders","POST",{name}));close(true);await refreshWorkspace({quiet:true});toast(id?"Folder renamed.":"Folder created.");break;
   }
   case "detail":detail(id);break;
   case "copy-text":{const d=state.docs.find(x=>x.id===id);if(d?.text){await navigator.clipboard.writeText(d.text);toast("Text copied.")}break}
   case "download-text":{const d=state.docs.find(x=>x.id===id);if(d?.text)download(d.text,d.name.replace(/\.pdf$/i,"")+".txt","text/plain;charset=utf-8");break}
   case "move-one":requireFolders();moveDialog([id]);break;
   case "move-selected":requireFolders();{const selectedIds=activeSelection();if(selectedIds.length)moveDialog(selectedIds);break}
   case "confirm-move":{requireFolders();if(loading)throw new Error("Workspace is refreshing. Try again shortly.");const folder_id=$("move-folder").value;if(!byFolder(folder_id))throw new Error("Destination folder is unavailable.");await mutateList(ids,x=>api(endpoint("documents",x),"PATCH",{folder_id}));break}
   case "delete-one":deleteDialog("doc",[id]);break;
   case "delete-selected":deleteDialog("doc",activeSelection());break;
   case "delete-folder":requireFolders();if(id!=="unfiled")deleteDialog("folder",[id]);break;
   case "delete-export":deleteDialog("export",[id]);break;
   case "confirm-delete":{
    const kind=b.dataset.kind;if(kind==="export"){state.exports=state.exports.filter(x=>!ids.includes(x.id));close(true);render();toast("Session result removed.");break}
    if(loading)throw new Error("Workspace is refreshing. Try again shortly.");
    if(kind==="folder")requireFolders();
    await mutateList(ids,x=>api(endpoint(kind==="folder"?"folders":"documents",x),"DELETE"));break;
   }
   case "download-original":{
    const r=await mutate(()=>api(endpoint("documents",id)+"/download"));const u=allowedS3Url(r.download_url);const link=document.createElement("a");link.href=u;link.rel="noreferrer";link.download=r.file_name||"document.pdf";document.body.appendChild(link);link.click();link.remove();toast("Original PDF download requested.");break;
   }
   case "extract-selected":askExtract(activeSelection());break;
   case "extract-one":askExtract([id]);break;
   case "clear-fields":extraction.fields=[];drawExtract();break;
   case "add-field":{
    const f=$("custom-field").value.trim();if(!f||f.length>80)throw new Error("Enter a field name of 1–80 characters.");
    if(["document","stored text","__proto__","constructor","prototype"].includes(f.toLowerCase()))throw new Error("Choose a different field name.");
    const same=[...STANDARD_FIELDS,...extraction.custom].find(x=>x.toLowerCase()===f.toLowerCase());
    if(!extraction.fields.includes(same||f)){if(extraction.fields.length>=20)throw new Error("Choose up to 20 fields.");extraction.fields.push(same||f)}
    if(!same)extraction.custom.push(f);drawExtract();break;
   }
   case "run-extract":await runExtraction();break;
   case "back-extract":if(extraction?.ids?.length)drawExtract();else close();break;
   case "download-result":exportDownload(extraction?.result,b.dataset.format);break;
   case "save-export":if(extraction?.result){saveRecord(extraction.result);toast("Result saved for this session.")}break;
   case "view-export":{const r=state.exports.find(x=>x.id===id);if(r){extraction={ids:[],fields:[],custom:[],mode:"fields",result:structuredClone(r)};resultDialog(extraction.result)}break}
   case "download-export":exportDownload(state.exports.find(x=>x.id===id),"csv");break;
  }
 }catch(err){toast(err.message||"Something went wrong.",true)}
});
$("overlay").addEventListener("click",ev=>{if(ev.target===$("overlay"))close()});
document.addEventListener("keydown",ev=>{if(ev.key==="Escape"&&!$("overlay").hidden)close();if((ev.ctrlKey||ev.metaKey)&&ev.key==="k"){ev.preventDefault();if(!currentDialog)$("search")?.focus()}if(ev.key==="Enter"&&ev.target.id==="custom-field"){ev.preventDefault();$("overlay").querySelector('[data-action="add-field"]')?.click()}});
document.addEventListener("input",ev=>{
 if(ev.target.id==="search"&&!busy){const val=ev.target.value;query=val;page="documents";folderId=null;selected.clear();render();const el=$("search");el.focus();el.setSelectionRange(val.length,val.length)}
 if(ev.target.matches("[data-result-row]")&&extraction?.result){const r=extraction.result;const row=Number(ev.target.dataset.resultRow),field=r.headers[Number(ev.target.dataset.resultCol)];if(r.rows[row]&&field){r.rows[row][field]=ev.target.value;if(r.matches[row]?.[field])r.matches[row][field]={status:"edited"};const info=ev.target.nextElementSibling;if(info)info.textContent="edited"}}
});
document.addEventListener("change",ev=>{
 const t=ev.target;
 if(t.id==="files"){uploadFiles(t.files,uploadFolder).catch(e=>toast(e.message,true));return}
 if(busy)return;
 if(t.id==="type-filter"){typeFilter=t.value;selected.clear();render()}
 else if(t.id==="select-all"){for(const d of filteredDocs({folder:page==="folder"?folderId:null,limit:page==="dashboard"?6:undefined}).filter(x=>!x.pending&&!x.deleting)){if(t.checked)selected.add(d.id);else selected.delete(d.id)}render()}
 else if(t.classList.contains("doc-select")){if(t.checked)selected.add(t.value);else selected.delete(t.value);render()}
 else if(t.name==="extract-mode"&&extraction){extraction.mode=t.value;drawExtract()}
 else if(t.classList.contains("field-check")&&extraction){
  if(t.checked&&!extraction.fields.includes(t.value)){if(extraction.fields.length>=20){t.checked=false;toast("Choose up to 20 fields.",true);return}extraction.fields.push(t.value)}
  else if(!t.checked)extraction.fields=extraction.fields.filter(f=>f!==t.value);
  const counter=$("overlay").querySelector(".section-head h3");if(counter)counter.textContent="Choose fields ("+extraction.fields.length+"/20)";
 }
});
document.addEventListener("dragover",ev=>{if(ev.dataTransfer?.types?.includes("Files"))ev.preventDefault();const z=ev.target.closest("[data-drop]");if(z&&!busy)z.classList.add("drag")});
document.addEventListener("dragleave",ev=>{const z=ev.target.closest("[data-drop]");if(z&&!z.contains(ev.relatedTarget))z.classList.remove("drag")});
document.addEventListener("drop",ev=>{if(ev.dataTransfer?.files?.length)ev.preventDefault();const z=ev.target.closest("[data-drop]");if(z&&!busy&&getSession()){z.classList.remove("drag");const dest=$("upload-folder")?.value||(page==="folder"?folderId:"unfiled");uploadFiles(ev.dataTransfer.files,dest).catch(e=>toast(e.message,true))}});
async function initialize(){let loginError="";try{await handleCallback()}catch(e){loginError=e.message}const s=getSession();if(!s){sessionStorage.removeItem(AUTH_KEY);render();if(loginError)toast(loginError,true);return}state.profile=profileFromSession(s);render();expiryTimer=setTimeout(expire,Math.max(0,Math.min(2147483647,s.expiresAt-Date.now())));await Promise.all([refreshWorkspace({quiet:true}),checkHealth()]);}
initialize().catch(e=>{render();toast(e.message||"Unable to open CloudDoc.",true)});
