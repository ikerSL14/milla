const $ = id => document.getElementById(id);
const ui = Object.fromEntries(['account','account-email','logout','gate','gate-title','gate-message','gate-link','gate-retry','workspace','document-count','count-detail','refresh','view-folders','view-all','view-hint','folder-breadcrumbs','search','type-filter','list-feedback','document-list','empty','empty-title','empty-message','result-count','load-more','transfer','transfer-title','transfer-name','progress','transfer-feedback','close-transfer','cancel-transfer','preview-link','download-link'].map(id => [id,$(id)]));
const MAX_BYTES = 4_000_000;
const previewTypes = new Set(['application/pdf','image/png','image/jpeg','image/gif','image/webp']);
const state = { files: new Map(), view: 'folders', folder: [], next: null, tokens: new Set(), loaded: false, authorized: false, list: null, transfer: null, session: null, urls: [] };
const icons = {folder:'<path d="M3 7V5h6l2 3h10v12H3z"/>',chevron:'<path d="m9 18 6-6-6-6"/>',file:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 13h6M9 17h6"/>', image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-5 5 6"/>', excel:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6v6H9zM12 12v6M9 15h6"/>', eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>', download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>'};
function element(tag, cls, content) { const el = document.createElement(tag); if (cls) el.className=cls; if (content !== undefined) el.textContent=content; return el; }
function icon(name) { const el=document.createElementNS('http://www.w3.org/2000/svg','svg'); el.setAttribute('viewBox','0 0 24 24'); el.setAttribute('fill','none'); el.setAttribute('aria-hidden','true'); el.innerHTML=icons[name]; return el; } // solo constantes locales
function kind(file) { const m=file.mimeType; if(m==='application/pdf')return 'pdf'; if(m.startsWith('image/'))return 'image'; if(['application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(m))return 'word'; if(['application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv'].includes(m))return 'excel'; return 'other'; }
const kindLabels={pdf:'PDF',image:'Imagen',word:'Word',excel:'Excel / CSV',other:'Archivo'};
function bytes(n) { return n>=1e6?`${(n/1e6).toLocaleString('es-MX',{maximumFractionDigits:2})} MB`:n>=1000?`${(n/1000).toLocaleString('es-MX',{maximumFractionDigits:1})} KB`:`${n} B`; }
function date(value) { const d=new Date(value || NaN); return Number.isNaN(d.getTime())?'—':new Intl.DateTimeFormat('es-MX',{dateStyle:'medium'}).format(d); }
const normalized = value => value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es-MX').trim();
function validPath(path) {
    return Array.isArray(path) && path.length <= 40 && new Set(path.map(p=>p?.key)).size===path.length && path.every(p=>p && typeof p.key==='string' && /^[a-f0-9]{64}$/.test(p.key) && typeof p.name==='string' && p.name.length>0);
}
function validFile(f) { return f && validPath(f.path) && typeof f.id==='string' && /^[\w-]{1,256}$/.test(f.id) && typeof f.name==='string' && f.name.length>0 && typeof f.mimeType==='string' && !f.mimeType.startsWith('application/vnd.google-apps.') && typeof f.size==='string' && /^\d+$/.test(f.size) && Number(f.size)>0 && Number(f.size)<=MAX_BYTES; }
function tokenValid(t){return t===null || (typeof t==='string' && t.length>0 && t.length<=8192);}
function feedback(text,error=false){ui['list-feedback'].textContent=text;ui['list-feedback'].classList.toggle('error',error);}
function transferFeedback(text,error=false){ui['transfer-feedback'].textContent=text;ui['transfer-feedback'].classList.toggle('error',error);}
function hasPrefix(path, keys){return keys.every((key,i)=>path[i]?.key===key);}
function goFolder(keys){state.folder=keys;ui.search.value='';ui['type-filter'].value='all';render();ui['folder-breadcrumbs'].querySelector('[aria-current="page"]')?.focus();}
function render(){
    const search=normalized(ui.search.value), filter=ui['type-filter'].value;
    const all=[...state.files.values()];
    while(state.folder.length&&!all.some(f=>hasPrefix(f.path,state.folder)))state.folder.pop();
    const global=state.view==='all'||!!search||filter!=='all';
    ui['view-folders'].setAttribute('aria-pressed',String(state.view==='folders'));
    ui['view-all'].setAttribute('aria-pressed',String(state.view==='all'));
    ui['view-hint'].textContent=global?'Búsqueda en todos los documentos cargados':'Explora las carpetas con documentos publicados';
    const crumbs=ui['folder-breadcrumbs'];crumbs.hidden=global;crumbs.replaceChildren();
    if(!global){
        const current=all.find(f=>hasPrefix(f.path,state.folder));
        const parts=[{name:'Inicio'},...(current?.path.slice(0,state.folder.length)||[])];
        for(let i=0;i<parts.length;i++){
            if(i)crumbs.append(icon('chevron'));
            const button=element('button','crumb',parts[i].name);button.type='button';
            if(i===parts.length-1)button.setAttribute('aria-current','page');
            button.addEventListener('click',()=>goFolder(state.folder.slice(0,i)));crumbs.append(button);
        }
    }
    const scope=global?all:all.filter(f=>hasPrefix(f.path,state.folder));
    const compare=(a,b)=>a.name.localeCompare(b.name,'es',{numeric:true,sensitivity:'base'});
    const files=scope.filter(f=>(global||f.path.length===state.folder.length)&&normalized(f.name).includes(search)&&(filter==='all'||kind(f)===filter)).sort(compare);
    const folders=new Map();
    if(!global)for(const f of scope){const part=f.path[state.folder.length];if(!part)continue;const entry=folders.get(part.key)||{...part,count:0};entry.count++;folders.set(part.key,entry);}
    const fragment=document.createDocumentFragment();
    for(const folder of [...folders.values()].sort(compare)){
        const row=element('li','folder-row'), button=element('button','folder-button'), badge=element('span','file-icon folder'), copy=element('span','folder-copy');
        button.type='button';badge.append(icon('folder'));copy.append(element('span','file-name',folder.name),element('span','file-meta',`${folder.count}${state.next?'+':''} ${folder.count===1?'documento publicado':'documentos publicados'}`));
        button.append(badge,copy,icon('chevron'));button.addEventListener('click',()=>goFolder([...state.folder,folder.key]));row.append(button);fragment.append(row);
    }
    for(const f of files){
        const k=kind(f), row=element('li','document-row'), main=element('div','file-main'), badge=element('span',`file-icon ${k}`), copy=element('div');
        badge.append(icon(k==='image'?'image':k==='excel'?'excel':'file'));
        copy.append(element('p','file-name',f.name),element('p','file-meta',`${kindLabels[k]} · ${bytes(Number(f.size))}`));if(global&&f.path.length)copy.append(element('p','file-path',f.path.map(p=>p.name).join(' / ')));main.append(badge,copy);
        const actions=element('div','row-actions');
        for(const mode of previewTypes.has(f.mimeType)?['eye','download']:['download']){
            const button=element('button','icon-button');button.type='button';const label=mode==='eye'?'Visualizar':'Descargar';button.title=label;button.setAttribute('aria-label',`${label} ${f.name}`);button.append(icon(mode));button.addEventListener('click',()=>openTransfer(f,mode==='eye'));actions.append(button);
        }
        row.append(main,element('span','file-date',date(f.modifiedTime)),actions);fragment.append(row);
    }
    ui['document-list'].replaceChildren(fragment);
    ui['document-count'].textContent=state.loaded?(state.next?`${state.files.size}+`:String(state.files.size)):'—';
    ui['count-detail'].textContent=!state.loaded?'Total pendiente de consulta':state.next?'Cargados hasta ahora · hay más páginas':'Documentos del listado completo';
    ui['result-count'].textContent=state.loaded?(global?`${files.length} de ${state.files.size} documentos cargados`:`${folders.size} ${folders.size===1?'carpeta':'carpetas'} · ${files.length} ${files.length===1?'documento':'documentos'} en esta ubicación`)+(state.next?' · hay más páginas del repositorio':''):'';
    ui['load-more'].hidden=!state.next;ui['load-more'].disabled=!!state.list;ui.refresh.disabled=!!state.list;
    ui.empty.hidden=files.length>0||folders.size>0||!state.loaded;
    ui['empty-title'].textContent=state.next?'Sin coincidencias en los documentos cargados':state.files.size?'No encontramos coincidencias':'No hay documentos disponibles';
    ui['empty-message'].textContent=state.next?'Carga más documentos para continuar explorando.':state.files.size?'Prueba otro nombre o formato.':'Cuando MILLA publique documentos, aparecerán aquí.';
}
function clearData(){state.list?.abort();state.list=null;state.files.clear();state.folder=[];state.next=null;state.tokens.clear();state.loaded=false;feedback('');render();}
function closeTransfer(){if(ui.transfer.open)ui.transfer.close();cleanupTransfer();}
function cleanupTransfer(){state.transfer?.abort();state.transfer=null;for(const {url,used} of state.urls){if(used)setTimeout(()=>URL.revokeObjectURL(url),60000);else URL.revokeObjectURL(url);}state.urls=[];for(const link of [ui['preview-link'],ui['download-link']]){link.hidden=true;link.removeAttribute('href');link.removeAttribute('download');}ui['transfer-name'].textContent='';transferFeedback('');ui.progress.removeAttribute('value');}
function gate(title,message,retry=false){state.authorized=false;state.session?.abort();state.session=null;closeTransfer();clearData();ui.workspace.hidden=true;ui.account.hidden=true;ui['account-email'].textContent='';ui.gate.hidden=false;ui['gate-title'].textContent=title;ui['gate-message'].textContent=message;ui['gate-link'].hidden=false;ui['gate-retry'].hidden=!retry;}
function denied(status){if(status===401){gate('Tu sesión ha terminado','Vuelve a iniciar sesión para consultar tus documentos.');}else{gate('Acceso no disponible','Tu perfil no tiene acceso a este repositorio o la solicitud fue rechazada. Contacta al administrador.');}}
async function errorMessage(response,fallback){const body=await response.json().catch(()=>null);return typeof body?.error==='string'?body.error:fallback;}
async function initialize(){
    gate('Verificando tu sesión','Estamos comprobando tus permisos.');ui['gate-link'].hidden=true;
    const controller=new AbortController();state.session=controller;const timer=setTimeout(()=>controller.abort(),20000);
    try{const res=await fetch('/.netlify/functions/session',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},signal:controller.signal});
        if(state.session!==controller)return;
        if(res.status===401||res.status===403){denied(res.status);return;}
        if(!res.ok)throw new Error('No fue posible verificar la sesión.');const result=await res.json();
        if(state.session!==controller)return;
        if(!result.authenticated){denied(401);return;}
        const roles=Array.isArray(result.user?.roles)?result.user.roles:[];
        if(roles.includes('admin')){window.location.replace('/portal/admin/');return;}
        if(!roles.includes('member')){denied(403);return;}
        state.authorized=true;ui['account-email'].textContent=typeof result.user.email==='string'?result.user.email:'';ui.account.hidden=false;ui.gate.hidden=true;ui.workspace.hidden=false;await loadPage(true);
    }catch{if(state.session===controller)gate('No se pudo verificar tu sesión','Comprueba tu conexión e intenta nuevamente.',true);}
    finally{clearTimeout(timer);if(state.session===controller)state.session=null;}
}
async function loadPage(reset=false){
    if(!state.authorized||state.list||(!reset&&!state.next)||state.transfer)return;
    if(reset){clearData();}const pageToken=state.next;const controller=new AbortController();state.list=controller;let timedOut=false;
    const timer=setTimeout(()=>{timedOut=true;controller.abort();},65000);feedback('Consultando documentos disponibles…');render();
    try{
        const response=await fetch('/.netlify/functions/member-documents',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(pageToken?{pageToken}:{}),signal:controller.signal});
        if(state.list!==controller)return;
        if(response.status===401||response.status===403){denied(response.status);return;}
        if(!response.ok)throw new Error(await errorMessage(response,'No fue posible consultar los documentos.'));
        const result=await response.json();if(state.list!==controller)return;
        if(result.success!==true||!Array.isArray(result.files)||result.files.length>25||!result.files.every(validFile)||!tokenValid(result.nextPageToken)||(result.nextPageToken!==null&&(result.nextPageToken===pageToken||state.tokens.has(result.nextPageToken))))throw new Error('La respuesta del repositorio no es válida. Actualiza el listado.');
        for(const f of result.files)state.files.set(f.id,f);if(pageToken)state.tokens.add(pageToken);state.next=result.nextPageToken;state.loaded=true;feedback('');
    }catch(error){if(state.list===controller)feedback(timedOut?'La consulta tardó demasiado. Intenta nuevamente.':error.message||'Error de conexión.',true);}
    finally{clearTimeout(timer);if(state.list===controller){state.list=null;render();}}
}
function fileName(response,fallback){const header=response.headers.get('Content-Disposition')||'';const match=/(?:^|;)\s*filename\*=UTF-8''([^;]+)/i.exec(header);let name=fallback;try{if(match)name=decodeURIComponent(match[1]);}catch{}return String(name||'documento').replace(/[\u0000-\u001f\u007f/\\]/gu,'_').trim()||'documento';}
async function readVerifiedBlob(response,expected,hash,onProgress){
    const reader=response.body?.getReader();if(!reader)throw new Error('No se pudo leer el documento.');let received=0,ended=false;const chunks=[];
    try{while(received<expected){const {done,value}=await reader.read();if(done){ended=true;break;}received+=value.byteLength;if(received>expected||received>MAX_BYTES)throw new Error('El tamaño recibido no coincide con el documento.');chunks.push(value);onProgress(received);}if(received!==expected)throw new Error(`Transferencia incompleta: faltan ${expected-received} bytes.`);}
    finally{if(!ended)void reader.cancel().catch(()=>{});reader.releaseLock();}
    const blob=new Blob(chunks,{type:'application/octet-stream'});const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());const actual=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');if(actual!==hash)throw new Error('No fue posible verificar la integridad del archivo.');return blob;
}
function attachBlob(link,blob){const url=URL.createObjectURL(blob);state.urls.push({url,used:false});link.href=url;link.hidden=false;}
async function openTransfer(file,preview){
    if(!state.authorized||state.list||state.transfer||ui.transfer.open||state.files.get(file.id)!==file)return;
    cleanupTransfer();ui['transfer-title'].textContent=preview?'Visualizar documento':'Descargar documento';ui['transfer-name'].textContent=file.name;ui.transfer.showModal();ui['cancel-transfer'].focus();
    const controller=new AbortController();state.transfer=controller;let timedOut=false,received=0,expected=null;
    const abortTimeout=()=>{timedOut=true;controller.abort();};let idle=setTimeout(abortTimeout,65000);const total=setTimeout(abortTimeout,120000);const resetIdle=()=>{clearTimeout(idle);idle=setTimeout(abortTimeout,30000);};
    transferFeedback('Validando autorización y obteniendo documento…');
    try{const response=await fetch('/.netlify/functions/member-download',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json',Accept:'application/octet-stream, application/json'},body:JSON.stringify({fileId:file.id}),signal:controller.signal});
        if(state.transfer!==controller)return;
        if(response.status===401||response.status===403){denied(response.status);return;}
        if(!response.ok){if(response.status===404){state.files.delete(file.id);render();}throw new Error(await errorMessage(response,'No fue posible obtener el documento.'));}
        if(response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/octet-stream')throw new Error('El servidor no devolvió un documento válido.');
        const size=response.headers.get('X-Milla-File-Size'),hash=response.headers.get('X-Milla-File-SHA256');if(!/^\d+$/.test(size||'')||Number(size)<=0||Number(size)>MAX_BYTES||!/^[a-f0-9]{64}$/.test(hash||''))throw new Error('No se recibió una verificación de integridad válida.');if(!globalThis.crypto?.subtle)throw new Error('Se requiere una conexión HTTPS segura.');expected=Number(size);resetIdle();ui.progress.value=0;
        const blob=await readVerifiedBlob(response,expected,hash,n=>{received=n;resetIdle();if(state.transfer===controller){ui.progress.value=n/expected*100;transferFeedback(n===expected?'Documento recibido. Verificando integridad…':`Recibiendo ${bytes(n)} de ${bytes(expected)} (${Math.floor(n/expected*100)} %)…`);}});
        if(state.transfer!==controller||!ui.transfer.open)return;
        if(controller.signal.aborted)throw new Error('La transferencia se canceló.');
        const name=fileName(response,file.name);ui['transfer-name'].textContent=name;attachBlob(ui['download-link'],blob);ui['download-link'].download=name;ui.progress.value=100;
        const type=response.headers.get('X-Milla-Preview-Type');if(preview&&previewTypes.has(type)){attachBlob(ui['preview-link'],blob.slice(0,blob.size,type));transferFeedback('Documento verificado. Pulsa Abrir en otra pestaña para visualizarlo o Descargar para guardarlo.');}
        else if(preview){transferFeedback('Este documento no admite una vista previa segura. Puedes descargarlo.');}
        else{transferFeedback('Documento verificado. Si la descarga no comienza, pulsa Descargar.');ui['download-link'].click();}
    }catch(error){if(state.transfer===controller)transferFeedback(timedOut?`La transferencia tardó demasiado.${expected===null?'':` Se recibieron ${received} de ${expected} bytes.`} Cierra la ventana e intenta nuevamente.`:error.message||'Error de conexión.',true);}
    finally{clearTimeout(idle);clearTimeout(total);if(state.transfer===controller)state.transfer=null;}
}
ui['view-folders'].addEventListener('click',()=>{state.view='folders';ui.search.value='';ui['type-filter'].value='all';render();});ui['view-all'].addEventListener('click',()=>{state.view='all';render();});
ui.search.addEventListener('input',render);ui['type-filter'].addEventListener('change',render);ui.refresh.addEventListener('click',()=>loadPage(true));ui['load-more'].addEventListener('click',()=>loadPage());ui['gate-retry'].addEventListener('click',initialize);
ui['close-transfer'].addEventListener('click',closeTransfer);ui['cancel-transfer'].addEventListener('click',closeTransfer);ui.transfer.addEventListener('cancel',event=>{event.preventDefault();closeTransfer();});
for(const link of [ui['preview-link'],ui['download-link']])link.addEventListener('click',()=>{const entry=state.urls.find(x=>x.url===link.href);if(entry)entry.used=true;});
ui.logout.addEventListener('click',()=>gate('Cerrando sesión','Regresando al acceso privado.'));
window.addEventListener('pagehide',()=>{state.session?.abort();state.list?.abort();cleanupTransfer();});window.addEventListener('pageshow',event=>{if(event.persisted)initialize();});
initialize();
