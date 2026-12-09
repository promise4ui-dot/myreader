const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const KIND={pdf:'PDF',image:'이미지',audio:'음성',video:'영상',youtube:'유튜브',text:'텍스트',web:'웹 글'};
const PN={gemini:'Gemini',free:'무료 AI'};

/* ---------- 설정 ---------- */
const S={claudeKey:'',geminiKey:'',claudeModel:'claude-sonnet-5-5',geminiModel:'auto',provider:'free',lang:'한국어',detail:'보통',freeUrl:'http://127.0.0.1:31415/v1',freeKey:'',freeModel:'auto',crossA:'free',crossB:'gemini',ocrEngine:'auto'};
try{Object.assign(S,JSON.parse(localStorage.getItem('mr_settings')||'{}'))}catch(e){}
const saveS=()=>{try{localStorage.setItem('mr_settings',JSON.stringify(S))}catch(e){}};
const HOSTED=location.protocol==='https:'&&!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const MOBILE=/Android|iPhone|iPad/i.test(navigator.userAgent);
if(HOSTED){delete PN.free;if(S.provider==='free')S.provider='gemini';S.crossA='gemini';S.crossB='gemini'}
if(MOBILE&&!S.ocrSet)S.ocrEngine='gemini';
if(!PN[S.provider])S.provider='free';if(S.geminiModel&&!/^gemini-\d+(\.\d+)?-(flash|pro)/.test(S.geminiModel)&&!S.gManual)S.geminiModel='auto';if(/localhost:3001/.test(S.freeUrl))S.freeUrl='http://127.0.0.1:31415/v1';if(!PN[S.crossA])S.crossA='free';if(!PN[S.crossB]||S.crossB===S.crossA)S.crossB=S.crossA==='free'?'gemini':'free';

/* ---------- 저장소 (IndexedDB) ---------- */
let dbp=null;
function db(){return dbp??=new Promise((res,rej)=>{const r=indexedDB.open('myreader',2);r.onupgradeneeded=()=>{const d=r.result;for(const [n,k] of [['items','id'],['outputs','key'],['projects','id']])if(!d.objectStoreNames.contains(n))d.createObjectStore(n,{keyPath:k})};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function tx(st,mode,fn){const d=await db();return new Promise((res,rej)=>{const t=d.transaction(st,mode);const r=fn(t.objectStore(st));t.oncomplete=()=>res(r?r.result:undefined);t.onerror=()=>rej(t.error)})}
const dbAll=st=>tx(st,'readonly',s=>s.getAll());
const dbPut=(st,v)=>tx(st,'readwrite',s=>s.put(v));
const dbDel=(st,k)=>tx(st,'readwrite',s=>s.delete(k));
const dbGet=(st,k)=>tx(st,'readonly',s=>s.get(k));

/* ---------- 상태 ---------- */
let items=[],projects=[],sel=new Set(),out=null,tab='summary',ctl=null,deck=null;
const pidOf=it=>it.projectId||'default';
const visItems=()=>S.curProj&&S.curProj!=='all'?items.filter(i=>pidOf(i)===S.curProj):items;
const projName=id=>{if(!id||id==='all')return '전체 프로젝트';const p=projects.find(x=>x.id===id);return p?p.name:'기본 프로젝트'};
function renderProj(){
  const cnt=id=>items.filter(i=>pidOf(i)===id).length;
  $('#projSel').innerHTML=`<option value="all">전체 보기 (${items.length})</option>`+projects.map(p=>`<option value="${esc(p.id)}">${esc(p.name)} (${cnt(p.id)})</option>`).join('');
  $('#projSel').value=S.curProj||'all';
}
const selItems=()=>items.filter(i=>sel.has(i.id));
const selKey=()=>[...sel].sort().map(id=>{const it=items.find(i=>i.id===id);return id+(it&&it.range?'@'+it.range.replace(/\s+/g,''):'')}).join('|');
const saveOut=o=>o&&o.key?dbPut('outputs',o):null;

function status(msg,busy){$('#status').textContent=msg||'';$('#stopBtn').hidden=!busy;$('#dot').className=busy?'dot':''}
function md(t){let h;try{h=DOMPurify.sanitize(marked.parse(t||''))}catch(e){h='<pre>'+esc(t)+'</pre>'}return linkTs(h)}
function linkTs(h){
  let itemsList;try{itemsList=selItems()}catch(e){itemsList=[]}
  let vl=itemsList.filter(i=>i.kind==='youtube'||i.kind==='video');
  let hasPdf=itemsList.some(i=>i.kind==='pdf');
  if(!vl.length&&!hasPdf)return h;
  return h.replace(/\[(?:영상\s*(\d+)\s*[,·]?\s*)?((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\s*[~\-–]\s*(?:\d{1,2}:)?\d{1,2}:\d{2})?\]|\[p\.(\d+)\]/g,(m0,n,ts,pg)=>{
    // Handle [p.XX] PDF page references
    if(pg){
      const pn=+pg;
      if(hasPdf)return `<a class="ts" href="#" data-act="pg" data-page="${pn}" target="_blank" rel="noopener" title="PDF 페이지 ${pn}">p.${pn}</a>`;
      return `p.${pn}`;
    }
    // Handle [영상N mm:ss] video references
    const k=n?+n:(vl.length===1?1:0);const it=vl[k-1];if(!it)return m0;
    const sec=ts.split(':').reduce((a,x)=>a*60+(+x),0);
    if(it.kind!=='youtube')return `<b class="ts-l">${esc(m0)}</b>`;
    const y=ytNorm(it.url);if(!y)return m0;
    return `<a class="ts" href="https://www.youtube.com/watch?v=${y[1]}&t=${sec}s" target="_blank" rel="noopener" title="${esc(it.title)} ${ts}">▶ 영상${k} ${ts}</a>`});
}
const pend=new Map();
function paint(el,t){const had=pend.has(el);pend.set(el,t);if(!had)requestAnimationFrame(()=>{el.innerHTML=md(pend.get(el));pend.delete(el)})}
const empty=(h,p,btn)=>`<div class="empty"><h2>${h}</h2><p>${p}</p>${btn||''}</div>`;

/* ---------- AI 호출 ---------- */
async function sse(resp,onData){
  if(!resp.ok){const t=await resp.text();let m=t;try{const j=JSON.parse(t);m=(j.error&&j.error.message)||(j[0]&&j[0].error&&j[0].error.message)||t}catch(e){}if(/API key not valid|API_KEY_INVALID/i.test(m))m='Gemini API 키가 올바르지 않아요. 설정의 Gemini 키 칸에 aistudio.google.com에서 받은 AIza로 시작하는 키를 앞뒤 공백 없이 넣어 주세요. (FreeLLMAPI 키는 무료 칸에 넣어야 해요)';
  else if(/invalid x-api-key|authentication_error/i.test(m))m='Claude API 키가 올바르지 않아요. console.anthropic.com에서 받은 sk-ant-로 시작하는 키인지 확인해 주세요.';
  throw new Error(`HTTP ${resp.status} — ${m}`)}
  const rd=resp.body.getReader(),dec=new TextDecoder();let buf='';
  for(;;){const {value,done}=await rd.read();if(done)break;buf+=dec.decode(value,{stream:true});let i;
    while((i=buf.indexOf('\n'))>=0){const line=buf.slice(0,i).trim();buf=buf.slice(i+1);
      if(!line.startsWith('data:'))continue;const d=line.slice(5).trim();if(!d||d==='[DONE]')continue;
      let j;try{j=JSON.parse(d)}catch(e){continue}onData(j)}}
}
/* 서버가 붐빌 때 자동 재시도 */
const BUSY=[429,500,502,503,504,529];
const sleep=(ms,signal)=>new Promise((ok,no)=>{const t=setTimeout(ok,ms);signal&&signal.addEventListener('abort',()=>{clearTimeout(t);no(new DOMException('중지','AbortError'))})});
async function withRetry(go,signal,label,tries=3){
  let r;
  for(let i=0;i<=tries;i++){
    r=await go();if(!BUSY.includes(r.status))return r;
    if(i<tries){const w=[3,8,15,25][i];status(`${label} 서버가 붐벼요. ${w}초 뒤 다시 시도할게요 (${i+1}/${tries})…`,true);await sleep(w*1000,signal)}
  }
  return r;
}
function toClaude(p){
  if(p.text!=null)return {type:'text',text:p.text};
  if(p.mime==='application/pdf')return {type:'document',source:{type:'base64',media_type:p.mime,data:p.data}};
  if(/^image\//.test(p.mime))return {type:'image',source:{type:'base64',media_type:p.mime,data:p.data}};
  throw new Error('Claude가 직접 읽을 수 없는 형식이에요.');
}
function toGemini(p){
  if(p.text!=null)return {text:p.text};
  if(p.fileUri)return {file_data:p.mime?{file_uri:p.fileUri,mime_type:p.mime}:{file_uri:p.fileUri}};
  return {inline_data:{mime_type:p.mime,data:p.data}};
}
async function callClaude({system,turns,onText,signal}){
  if(!S.claudeKey)throw new Error('설정에서 Claude API 키를 넣어 주세요.');
  const r=await withRetry(()=>fetch('https://api.anthropic.com/v1/messages',{method:'POST',signal,headers:{'content-type':'application/json','x-api-key':S.claudeKey,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true'},
    body:JSON.stringify({model:S.claudeModel,max_tokens:12000,system,stream:true,messages:turns.map(t=>({role:t.role,content:t.parts.map(toClaude)}))})}),signal,'Claude');
  let full='',err=null;
  await sse(r,j=>{if(j.type==='content_block_delta'&&j.delta&&j.delta.text){full+=j.delta.text;onText&&onText(full)}else if(j.type==='error')err=j.error&&j.error.message});
  if(err)throw new Error(err);return full;
}
async function callGemini({system,turns,onText,signal,tools,maxTokens}){
  if(!S.geminiKey)throw new Error('설정에서 Gemini API 키를 넣어 주세요.');
  if(!S.geminiModel||S.geminiModel==='auto')await pickGemini(signal);
  const body={contents:turns.map(t=>({role:t.role==='assistant'?'model':'user',parts:t.parts.map(toGemini)})),generationConfig:{maxOutputTokens:maxTokens||16000}};
  if(system)body.systemInstruction={parts:[{text:system}]};
  if(tools)body.tools=tools;
  const go=(m=S.geminiModel)=>fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m.replace(/^models\//,''))}:streamGenerateContent?alt=sse&key=${encodeURIComponent(S.geminiKey)}`,{method:'POST',signal,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  let r=await withRetry(()=>go(),signal,'Gemini',2);
  const isModelErr=async x=>x.status===404||x.status===400&&/model/i.test(await x.clone().text());
  if(await isModelErr(r)){
    const first=S.geminiModel,msg=await r.clone().text();
    const named=(msg.match(/This model models\/([\w.-]+)/)||[])[1],sug=(msg.match(/use models\/([\w.-]+)/)||[])[1];
    S.gBad=[...new Set([...(S.gBad||[]),first,named].filter(Boolean))];
    const list=await geminiList(signal);
    const cands=[...new Set([...list,sug])].filter(m=>m&&!S.gBad.includes(m)).slice(0,10);
    let okM=null;
    for(const m of cands){
      status(`${first}을(를) 쓸 수 없어서 ${m}(으)로 시도해요…`,true);
      r=await withRetry(()=>go(m),signal,'Gemini',1);
      if(r.ok){okM=m;break}
      if(!(await isModelErr(r)))break;
      S.gBad.push(m);
    }
    saveS();
    if(okM){S.geminiModel=okM;saveS();status(`Gemini 모델을 ${okM}(으)로 바꿨어요.`,true)}
    else if(await isModelErr(r))throw new Error('내 Gemini 키로 쓸 수 있는 모델을 찾지 못했어요. 설정 → Gemini 모델 → 목록 불러오기에서 gemini-…-flash 모델을 직접 골라 주세요.');
  }
  if(BUSY.includes(r.status)){
    const alts=(await geminiList(signal)).filter(m=>m!==S.geminiModel).slice(0,3);
    for(const m of alts){
      status(`${S.geminiModel}이(가) 붐벼서 ${m}(으)로 대신 시도할게요…`,true);
      r=await withRetry(()=>go(m),signal,'Gemini',1);
      if(!BUSY.includes(r.status)&&r.status!==404)break;
    }
    if(BUSY.includes(r.status))throw new Error('Gemini 서버가 지금 많이 붐벼요. 잠시 뒤 다시 누르거나, 위쪽에서 무료 AI로 바꿔 보세요.');
  }
  let full='';
  await sse(r,j=>{const c=j.candidates&&j.candidates[0];const ps=(c&&c.content&&c.content.parts)||[];for(const p of ps){if(p.text&&!p.thought){full+=p.text;onText&&onText(full)}}
    if(j.promptFeedback&&j.promptFeedback.blockReason)throw new Error('Gemini가 요청을 거절했어요: '+j.promptFeedback.blockReason)});
  return full;
}
/* 사용 가능한 Gemini 모델 중 가장 새로운 flash를 고름 */
const ver=n=>{const m=n.match(/gemini-(\d+(?:\.\d+)?)/);return m?+m[1]:0};
let gListCache=null;
async function geminiList(signal){
  if(gListCache&&gListCache.key===S.geminiKey)return gListCache.list.filter(i=>!(S.gBad||[]).includes(i));
  let ids=[];
  try{const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key='+encodeURIComponent(S.geminiKey),{signal});
    if(r.ok)ids=(await r.json()).models.filter(m=>(m.supportedGenerationMethods||[]).includes('generateContent')).map(m=>m.name.replace('models/',''))}catch(e){if(e.name==='AbortError')throw e}
  const ok=i=>/^gemini-/.test(i)&&!/image|tts|live|audio|embed|robotics|computer/.test(i);
  // 정식 이름(gemini-3.6-flash 같은)을 코드명·별칭·미리보기보다 먼저 고름
  const rank=i=>(/^gemini-\d+(\.\d+)?-(flash|pro)(-lite)?(-\d+)?$/.test(i)?1000:0)+(/flash/.test(i)?300:0)+ver(i)*10-(/lite/.test(i)?50:0)-(/preview|exp/.test(i)?100:0)-(/latest/.test(i)?200:0);
  const bad=S.gBad||[];const list=ids.filter(i=>ok(i)&&!bad.includes(i)).sort((a,b)=>rank(b)-rank(a));
  if(list.length)gListCache={key:S.geminiKey,list};
  return list;
}
async function pickGemini(signal,suggested){
  const pick=(await geminiList(signal))[0]||suggested;
  if(!pick)throw new Error('쓸 수 있는 Gemini 모델을 찾지 못했어요. 설정에서 모델 이름을 직접 넣어 주세요.');
  S.geminiModel=pick;saveS();
}
const freeBase=()=>(S.freeUrl||'http://127.0.0.1:31415/v1').replace(/\/+$/,'');
const freeHint=location.protocol==='file:'?'FreeLLMAPI에 연결하지 못했어요. 파일을 더블클릭해서 열면 FreeLLMAPI가 접속을 막아요. MyReader.html과 같은 폴더의 MyReader-start.bat를 실행해서 열어 주세요 (주소가 http://localhost:5173 으로 열려요).':'FreeLLMAPI에 연결하지 못했어요. FreeLLMAPI가 켜져 있는지(트레이 아이콘), 설정의 주소가 http://127.0.0.1:31415/v1 인지 확인해 주세요.';
async function freeFetch(path,opt){
  const cands=[...new Set([freeBase(),'http://127.0.0.1:31415/v1','http://localhost:3001/v1'])];
  for(const base of cands){
    try{const r=await fetch(base+path,opt);if(base!==freeBase()){S.freeUrl=base;saveS();status('FreeLLMAPI 주소를 '+base+' 로 찾아서 저장했어요.',true)}return r}
    catch(e){if(e.name==='AbortError')throw e}
  }
  throw new Error(freeHint);
}
function toFree(p){
  if(p.text!=null)return {type:'text',text:p.text};
  if(/^image\//.test(p.mime))return {type:'image_url',image_url:{url:`data:${p.mime};base64,${p.data}`}};
  throw new Error('무료 AI가 직접 읽을 수 없는 형식이에요.');
}
async function callFree({system,turns,onText,signal}){
  if(!S.freeKey)throw new Error('설정에서 FreeLLMAPI 통합 키를 넣어 주세요.');
  const messages=[{role:'system',content:system}].concat(turns.map(t=>{const c=t.parts.map(toFree);return {role:t.role,content:c.every(x=>x.type==='text')?c.map(x=>x.text).join('\n'):c}}));
  const go=m=>withRetry(()=>freeFetch('/chat/completions',{method:'POST',signal,headers:{'content-type':'application/json',authorization:'Bearer '+S.freeKey},body:JSON.stringify({model:m,messages,stream:true,max_tokens:8192})}),signal,'무료 AI',2);
  let r=await go(S.freeModel||'auto');
  if(!r.ok&&[400,404,410,422].includes(r.status)&&/model|available|not found|deprecat/i.test(await r.clone().text())){
    // FreeLLMAPI가 막힌 모델(예: 구글 'latest' 별칭)로 보냈을 때: 목록에서 다른 모델을 골라 다시 시도
    const msg=await r.clone().text();const badName=(msg.match(/models\/([\w.-]+)/)||[])[1];
    let ids=[];try{const m=await freeFetch('/models',{signal,headers:{authorization:'Bearer '+S.freeKey}});if(m.ok)ids=(await m.json()).data.map(x=>x.id)}catch(e){if(e.name==='AbortError')throw e}
    const score=i=>(/flash/i.test(i)?3:0)+(/gemini/i.test(i)?2:0)-(/lite|nano|mini/i.test(i)?1:0);
    const cands=ids.filter(i=>!/latest|^auto|embed|whisper|tts|image|search/i.test(i)&&i!==S.freeModel&&!(badName&&i.includes(badName))).sort((a,b)=>score(b)-score(a)).slice(0,4);
    for(const m of cands){status(`무료 AI가 막힌 모델로 보내서 ${m}(으)로 다시 시도할게요…`,true);r=await go(m);if(r.ok){S.freeModel=m;saveS();status(`무료 AI 모델을 ${m}(으)로 고정했어요. 설정에서 auto로 되돌릴 수 있어요.`,true);break}}
  }
  const via=r.headers.get('x-routed-via');if(via)status(`무료 AI 작업 중… (실제 모델: ${via})`,true);
  let full='';
  await sse(r,j=>{const d=j.choices&&j.choices[0]&&j.choices[0].delta;if(d&&d.content){full+=d.content;onText&&onText(full)}if(j.error)throw new Error(j.error.message||'무료 AI 오류')});
  if(!full)throw new Error('무료 AI가 빈 답을 보냈어요. 모델을 바꾸거나 다시 시도해 주세요.');
  return full;
}
async function freeTranscribe(it,signal){
  const blob=await getBlob(it);
  if(blob.size>25*1048576)throw new Error('무료 받아쓰기는 25MB까지예요. 더 큰 음성은 Gemini 키를 넣어 주세요.');
  status(`무료 AI가 "${it.title}" 받아쓰는 중…`,true);
  const send=async model=>{const f=new FormData();f.append('file',blob,(it.title||'audio')+'.'+(it.mime.split('/')[1]||'mp3'));f.append('response_format','json');if(model)f.append('model',model);
    return freeFetch('/audio/transcriptions',{method:'POST',signal,headers:{authorization:'Bearer '+S.freeKey},body:f})};
  let r=await send();if(r.status===400)r=await send('auto');
  if(!r.ok)throw new Error(`무료 받아쓰기 실패: HTTP ${r.status} ${(await r.text()).slice(0,200)}`);
  return (await r.json()).text||'';
}
/* ---------- 큰 파일 처리 ---------- */
const MB=1048576,INLINE_MAX=8*MB,FILE_MAX=2000*MB;
const fsize=it=>it.blob?it.blob.size:(it.data?Math.floor(it.data.length*3/4):0);
const human=n=>n>=1024*MB?(n/1024/MB).toFixed(1)+'GB':n>=MB?(n/MB).toFixed(1)+'MB':Math.max(1,Math.ceil(n/1024))+'KB';
const b64ToBlob=(d,m)=>fetch(`data:${m};base64,${d}`).then(r=>r.blob());
const getBlob=it=>it.blob?Promise.resolve(it.blob):b64ToBlob(it.data,it.mime);
const getB64=async it=>it.data||await b64(it.blob);
const abortErr=()=>new DOMException('중지','AbortError');
async function uploadGemini(blob,mime,name,signal){
  if(!S.geminiKey)throw new Error('큰 파일은 Gemini 파일 업로드로 보내요. 설정에서 Gemini 키를 넣어 주세요.');
  const key=encodeURIComponent(S.geminiKey);
  status(`Gemini에 "${name}" 올리는 중… 0%`,true);
  const st=await fetch(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${key}`,{method:'POST',signal,headers:{'X-Goog-Upload-Protocol':'resumable','X-Goog-Upload-Command':'start','X-Goog-Upload-Header-Content-Length':String(blob.size),'X-Goog-Upload-Header-Content-Type':mime,'Content-Type':'application/json'},body:JSON.stringify({file:{display_name:name.slice(0,100)}})});
  if(!st.ok)throw new Error(`Gemini 업로드 시작 실패: HTTP ${st.status} ${(await st.text()).slice(0,200)}`);
  const url=st.headers.get('x-goog-upload-url');
  if(!url)throw new Error('브라우저가 Gemini 업로드 주소를 받지 못했어요.');
  const res=await new Promise((ok,no)=>{const x=new XMLHttpRequest();x.open('POST',url);
    x.setRequestHeader('X-Goog-Upload-Offset','0');x.setRequestHeader('X-Goog-Upload-Command','upload, finalize');
    x.upload.onprogress=e=>{if(e.lengthComputable)status(`Gemini에 "${name}" 올리는 중… ${Math.round(e.loaded/e.total*100)}% (${human(e.loaded)} / ${human(e.total)})`,true)};
    x.onload=()=>x.status<300?ok(JSON.parse(x.responseText)):no(new Error(`업로드 실패: HTTP ${x.status} ${x.responseText.slice(0,200)}`));
    x.onerror=()=>no(new Error('업로드 중 네트워크가 끊겼어요.'));
    signal.addEventListener('abort',()=>{x.abort();no(abortErr())});x.send(blob)});
  let f=res.file;
  while(f.state==='PROCESSING'){status(`Gemini가 "${name}" 처리 중… (긴 영상은 몇 분 걸려요)`,true);
    await sleep(4000,signal);
    f=await (await fetch(`https://generativelanguage.googleapis.com/v1beta/${f.name}?key=${key}`,{signal})).json()}
  if(f.state==='FAILED')throw new Error('Gemini가 이 파일을 처리하지 못했어요. 형식을 확인해 주세요.');
  return f;
}
async function ensureGeminiFile(it,signal){
  const tag=(S.geminiKey||'').slice(-6);
  if(it.gfile&&it.gfile.tag===tag&&Date.now()-it.gfile.at<46*3600e3)return it.gfile;
  const f=await uploadGemini(await getBlob(it),it.mime,it.title,signal);
  it.gfile={uri:f.uri,name:f.name,at:Date.now(),tag};await dbPut('items',it);return it.gfile;
}
async function geminiSrc(it,signal){
  if(it.kind==='youtube')return {fileUri:it.url};
  if(fsize(it)<=INLINE_MAX)return {data:await getB64(it),mime:it.mime};
  const f=await ensureGeminiFile(it,signal);return {fileUri:f.uri,mime:it.mime};
}
/* ---------- PDF 글자층 + 사진 PDF 글자 인식(OCR) ---------- */
let pdfjs=null,tessW=null;
const loadScript=src=>new Promise((ok,no)=>{if([...document.scripts].some(x=>x.src===src))return ok();const e=document.createElement('script');e.src=src;e.onload=ok;e.onerror=()=>no(new Error('라이브러리를 받지 못했어요(인터넷 연결 확인): '+src));document.head.appendChild(e)});
async function openPdf(it){
  pdfjs=pdfjs||await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs';
  return pdfjs.getDocument({data:new Uint8Array(await (await getBlob(it)).arrayBuffer())}).promise;
}
const MIN_CHARS=40;
function chunkRuns(arr,per){const g=[];let cur=[];for(const p of arr){if(cur.length&&(p!==cur[cur.length-1]+1||cur.length>=per)){g.push(cur);cur=[]}cur.push(p)}if(cur.length)g.push(cur);return g}
function splitPages(t,g){
  const out={},re=/\[p\.\s*(\d+)\]/g;let m,last=null,lastIdx=0;const hits=[];
  while((m=re.exec(t)))hits.push([+m[1],m.index,m.index+m[0].length]);
  if(!hits.length){out[g[0]]=t.trim();return out}
  hits.forEach((h,i)=>{const end=i+1<hits.length?hits[i+1][1]:t.length;if(g.includes(h[0]))out[h[0]]=((out[h[0]]||'')+' '+t.slice(h[2],end)).trim()});
  return out;
}
async function renderPage(doc,p){
  const page=await doc.getPage(p);const v0=page.getViewport({scale:1});
  const sc=Math.min(2.5,2200/Math.max(v0.width,v0.height));const vp=page.getViewport({scale:sc});
  const c=document.createElement('canvas');c.width=Math.round(vp.width);c.height=Math.round(vp.height);
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
  await page.render({canvasContext:ctx,viewport:vp}).promise;return c;
}
async function tess(){
  if(tessW)return tessW;
  status('내 PC 글자 인식 엔진 준비 중… (처음 한 번 약 20MB 받아요)',true);
  await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
  tessW=await Tesseract.createWorker(['kor','eng'],1,{logger:m=>{if(m.status&&/loading|initializ/.test(m.status))status(`인식 엔진 준비 중… ${m.status} ${Math.round((m.progress||0)*100)}%`,true)}});
  return tessW;
}
async function ensurePages(it,signal){
  if(it.pagesDone&&it.pages)return it.pages;
  status(`"${it.title}" 여는 중…`,true);
  const doc=await openPdf(it);const n=doc.numPages;
  it.pages=it.pages||{};it.numPages=n;
  if(!it.textLayerDone){
    for(let i=1;i<=n;i++){
      if(it.pages[i]==null){const tc=await (await doc.getPage(i)).getTextContent();const t=tc.items.map(x=>x.str).join(' ').replace(/\s+/g,' ').trim();if(t.length>=MIN_CHARS)it.pages[i]=t}
      if(i%20===0){status(`"${it.title}" 글자층 확인 중… ${i}/${n}쪽`,true);if(signal.aborted)throw abortErr()}
    }
    it.textLayerDone=true;await dbPut('items',it);
  }
  const need=[];for(let i=1;i<=n;i++)if(it.pages[i]==null)need.push(i);
  if(need.length)await ocrPages(it,doc,need,signal);
  it.pagesDone=true;await dbPut('items',it);renderList();
  return it.pages;
}
async function ocrPages(it,doc,need,signal){
  const eng=S.ocrEngine||'auto';
  if(eng==='gemini'&&!S.geminiKey)throw new Error('글자 인식 방식이 "Gemini만"인데 Gemini 키가 없어요. 설정에서 키를 넣거나 방식을 바꿔 주세요.');
  const total=need.length;let done=0;
  const prog=how=>status(`"${it.title}" 글자 인식 중 (${how})… ${done}/${total}쪽 — 사진 PDF라 시간이 걸려요. 멈춰도 이어서 할 수 있어요.`,true);
  if(eng!=='local'&&S.geminiKey){
    const per=Math.max(1,Math.min(8,Math.floor(14*MB/Math.max(1,fsize(it)/it.numPages))));
    let src=null;
    for(const g of chunkRuns(need,per)){
      if(signal.aborted)throw abortErr();
      try{
        prog('Gemini');
        if(!src){await loadScript('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js');src=await PDFLib.PDFDocument.load(await (await getBlob(it)).arrayBuffer(),{ignoreEncryption:true})}
        const o=await PDFLib.PDFDocument.create();(await o.copyPages(src,g.map(p=>p-1))).forEach(pg=>o.addPage(pg));
        const blob=new Blob([await o.save()],{type:'application/pdf'});
        const part=blob.size<=INLINE_MAX?{data:await b64(blob),mime:'application/pdf'}:{fileUri:(await uploadGemini(blob,'application/pdf',`${it.title} p${g[0]}-${g[g.length-1]}`,signal)).uri,mime:'application/pdf'};
        const t=await callGemini({signal,maxTokens:32000,turns:[{role:'user',parts:[part,{text:P.ocr(g)}]}]});
        const got=splitPages(t,g);
        for(const p of g){it.pages[p]=got[p]||'';done++}
        await dbPut('items',it);
      }catch(e){
        if(e.name==='AbortError')throw e;
        if(eng==='gemini')throw e;
        console.warn('Gemini OCR 실패 → 내 PC로 전환',e);status('Gemini 인식이 막혀서 내 PC 인식으로 이어서 할게요 ('+e.message.slice(0,80)+')',true);await sleep(1500,signal);break;
      }
    }
  }
  const rest=need.filter(p=>it.pages[p]==null);
  if(rest.length){
    const w=await tess();
    for(const p of rest){
      if(signal.aborted)throw abortErr();
      prog('내 PC');
      const r=await w.recognize(await renderPage(doc,p));
      it.pages[p]=(r.data.text||'').replace(/[ \t]+/g,' ').trim();done++;
      if(done%3===0)await dbPut('items',it);
    }
    await dbPut('items',it);
  }
}
function parseRange(str,n){
  if(!str||!str.trim())return null;const set=new Set();
  for(const part of str.split(/[,\s]+/)){const m=part.match(/^(\d+)(?:-(\d+))?$/);if(!m)continue;const a=+m[1],b=+(m[2]||m[1]);for(let i=Math.max(1,Math.min(a,b));i<=Math.min(n||1e5,Math.max(a,b));i++)set.add(i)}
  return set.size?[...set].sort((a,b)=>a-b):null;
}
function pagesText(it){
  const n=it.numPages||0,want=parseRange(it.range,n)||Array.from({length:n},(_,i)=>i+1);
  return want.map(p=>`[p.${p}] ${it.pages[p]||''}`).join('\n');
}
async function pdfText(it,signal){await ensurePages(it,signal||(ctl&&ctl.signal)||new AbortController().signal);return pagesText(it)}
async function shrinkImage(it){
  const bm=await createImageBitmap(await getBlob(it));const s=Math.min(1,2000/Math.max(bm.width,bm.height));
  const c=document.createElement('canvas');c.width=Math.round(bm.width*s);c.height=Math.round(bm.height*s);c.getContext('2d').drawImage(bm,0,0,c.width,c.height);
  return {data:c.toDataURL('image/jpeg',.85).split(',')[1],mime:'image/jpeg'};
}
async function claudeSrc(it){
  if(it.kind==='pdf')return fsize(it)<=30*MB?{data:await getB64(it),mime:it.mime}:{text:'[PDF에서 뽑은 글자, p.는 쪽 번호]\n'+await pdfText(it)};
  return fsize(it)<=3.5*MB?{data:await getB64(it),mime:it.mime}:await shrinkImage(it);
}
async function ensureTranscript(it,signal){
  if(it.transcript)return it.transcript;
  if(!S.geminiKey&&it.kind==='audio'&&S.freeKey){it.transcript=await freeTranscribe(it,signal);await dbPut('items',it);return it.transcript}
  if(!S.geminiKey)throw new Error(`${KIND[it.kind]}을 이 AI로 분석하려면 먼저 Gemini가 받아써야 해요. 설정에서 Gemini 키(무료 등급 있음)를 넣거나 AI를 Gemini로 바꿔 주세요.`);
  const src=await geminiSrc(it,signal);
  status(`Gemini가 "${it.title}" 받아쓰는 중…`,true);
  const t=await callGemini({signal,maxTokens:32000,turns:[{role:'user',parts:[src,{text:P.transcript(it.kind)}]}]});
  const m=t.match(/^\s*제목:\s*(.+)/);if(m&&/^유튜브 /.test(it.title))it.title=m[1].trim().slice(0,80);
  it.transcript=t;await dbPut('items',it);renderList();return t;
}
const vids=()=>selItems().filter(i=>i.kind==='youtube'||i.kind==='video');
const FREE_MAX=90000;
async function docParts(list,prov,signal){
  const parts=[],vl=vids();
  for(const it of list){
    const vn=vl.indexOf(it)+1;
    const rg=it.kind==='pdf'&&it.range?`, 범위 p.${it.range}`:'';
    parts.push({text:`\n===== 자료: ${vn?'영상'+vn+' ':''}"${it.title}" (${KIND[it.kind]}${it.url?', '+it.url:''}${rg}) =====`});
    if(it.kind==='text'||it.kind==='web')parts.push({text:it.text});
    else if(it.kind==='pdf'){
      if(prov==='gemini'&&!it.range&&!it.pagesDone&&fsize(it)<=40*MB)parts.push(await geminiSrc(it,signal));
      else parts.push({text:'[PDF 글자, p.는 원본 쪽 번호]\n'+await pdfText(it,signal)});
    }
    else if(it.kind==='image')parts.push(prov==='gemini'?await geminiSrc(it,signal):await claudeSrc(it));
    else if(prov==='gemini')parts.push(await geminiSrc(it,signal));
    else parts.push({text:`[${vn?'영상'+vn+' ':''}장면 기록: [mm:ss]는 영상 시간]\n`+await ensureTranscript(it,signal)});
  }
  if(prov==='free'){const n=parts.reduce((a,p)=>a+(p.text?p.text.length:0),0);
    if(n>FREE_MAX)throw new Error(`자료가 너무 길어요(약 ${Math.round(n/1000)}천 자). 무료 AI는 한 번에 약 ${FREE_MAX/1000}천 자까지 읽어요. 위쪽 '쪽 범위'에 학습 단원 쪽(예: 12-60)을 넣거나 AI를 Gemini로 바꿔 주세요.`)}
  return parts;
}
const SYS=()=>`당신은 NCS(국가직무능력표준) 기반 직업교육 교재로 공부하는 학생을 돕는 실습·이론 도우미입니다.
- 사용자가 준 자료(NCS 학습모듈·교재, 실습 영상)에 근거해서만 답하고, 자료에 없는 내용은 "자료에 없음"이라고 밝힌 뒤 일반 지식으로 보충할 때는 [일반 지식]이라고 표시하세요.
- 자료에 능력단위, 능력단위요소, 수행준거, 학습 번호(학습 1, 학습 2…)가 있으면 반드시 그 체계와 교재의 용어를 그대로 따르세요. 없는 분류를 지어내지 마세요.
- 교재 근거는 (p.쪽번호)로 표시하세요. p.는 PDF 원본의 쪽 번호입니다.
- 실습 영상 장면을 말할 때는 반드시 [영상N mm:ss] 형식으로 쓰세요(예: [영상1 03:25]). 영상이 하나뿐이어도 번호를 붙이세요.
- 안전·유의사항은 빠뜨리지 말고, 영상의 방법이 교재 기준과 다르면 교재 기준을 우선하라고 표시하세요.
- 답은 ${S.lang}로, 마크다운으로 쓰세요.`;
async function ask(prov,{prompt,history=[],onText,list}){
  const signal=ctl.signal;
  const docs=await docParts(list||selItems(),prov,signal);
  status(`${PN[prov]}가 작업 중…`,true);
  const msgs=[...history,{role:'user',text:prompt}];
  const turns=msgs.map((m,i)=>({role:m.role,parts:(i===0?docs:[]).concat({text:m.text})}));
  try{return await ({claude:callClaude,gemini:callGemini,free:callFree})[prov]({system:SYS(),turns,onText,signal})}
  catch(e){if(e.name!=='AbortError'&&!/^\[/.test(e.message))e.message=`[${PN[prov]}] `+e.message;throw e}
}
async function job(label,fn,needSel=true){
  if(ctl){status('다른 작업이 진행 중이에요. 끝나거나 중지한 뒤 다시 눌러 주세요.',true);return}
  if(needSel&&!sel.size){status('왼쪽에서 자료를 먼저 체크해 주세요.');return}
  ctl=new AbortController();status(label+' 중…',true);
  try{await fn();status(label+' 완료')}
  catch(e){console.error(e);status(e.name==='AbortError'?'중지했어요.':'오류: '+e.message)}
  finally{ctl=null;$('#stopBtn').hidden=true;$('#dot').className=''}
}
function parseJSON(t){const s=t.replace(/```(?:json)?/g,'');const a=s.indexOf('{'),b=s.lastIndexOf('}');if(a<0||b<a)throw new Error('AI 응답을 읽지 못했어요. 다시 시도해 주세요.');return JSON.parse(s.slice(a,b+1))}

/* ---------- 프롬프트 ---------- */
const P={
  ocr:g=>`이 PDF에는 원본 문서의 ${g.length}쪽이 순서대로 들어 있고, 원본 쪽 번호는 차례로 ${g.join(', ')}입니다. 사진으로 찍은 페이지일 수 있습니다.
각 쪽을 반드시 "[p.원본쪽번호]" 한 줄로 시작한 뒤, 그 쪽의 글자를 빠짐없이 원문 그대로 옮겨 주세요.
- 요약·해설·번역 금지, 읽은 그대로.
- 표는 마크다운 표로, 그림·사진·도면은 [그림: 무엇인지와 그림 속 부품 이름·수치] 로 적기.
- 머리말·쪽번호 같은 반복 문구는 생략해도 됨. 읽을 수 없는 글자는 [판독불가].`,
  transcript:k=>`이 ${k==='youtube'?'유튜브 ':''}${k==='audio'?'음성':'영상'}을 실습 교육 자료로 쓰려고 합니다. 첫 줄에 "제목: (영상 제목 또는 내용에 맞는 제목)"을 쓰고, 그 아래에 처음부터 끝까지 시간 순서로 기록해 주세요.
- 말한 내용은 빠짐없이 원래 언어 그대로 받아쓰고, 문단마다 [mm:ss] 타임스탬프(1시간 넘으면 [h:mm:ss])를 붙이세요.
- 화면에서 일어나는 실습 동작은 [화면: …]으로 구체적으로 적으세요: 어떤 부품을, 어떤 공구·장비로, 어떤 순서로, 측정값·규정값·체결 토크, 화면 자막, 안전 장비 착용 여부.
- 요약하지 마세요.`,
  ncs:()=>`이 NCS 교재 자료를 NCS 학습모듈 체계로 정리해 주세요. 자료에 없는 항목은 "자료에 없음"으로 두고 지어내지 마세요. 분량: ${S.detail}.
## 능력단위 개요
(| 항목 | 내용 | 표: 능력단위명, 분류번호, 능력단위 정의, 학습모듈의 목표, 선수학습 — 자료에 있는 것만)
## 학습 구성 한눈에
(| 학습 | 능력단위요소 | 학습내용 | 교재 쪽 | 표)
## 학습별 정리
(학습마다 ### 학습 N. 제목 → **학습목표**, **필요 지식** 핵심 불릿(정의·원리·규정값·공식, 쪽), **수행 내용**: 재료·자료 / 기기(장비·공구) / 안전·유의사항 / 수행 순서 표 | 순서 | 작업 내용 | 기준·규정값 | 쪽 |${''} — 실습 영상이 함께 있으면 표에 | 영상 장면 | 칸을 추가해 [영상N mm:ss]로)
## 수행준거 체크리스트
(| 능력단위요소 | 수행준거 | 내가 할 수 있는지 확인 질문 | 표)
## 평가 대비
(### 서술형 예상 문제: 문제와 모범답안 핵심 3~5개 / ### 평가자 체크리스트: | 평가 항목 | 상 | 중 | 하 | 표, 각 칸에 그 수준의 행동 기준)
## 핵심 용어
(| 용어 | 뜻 | 쪽 |)`,
  lab:hasBook=>hasBook?`교재(NCS 학습모듈)의 수행 내용과 실습 영상을 서로 연결해 실습 준비 자료를 만들어 주세요. 영상 장면은 반드시 [영상N mm:ss] 형식으로 쓰세요.
## 연결 요약
(각 영상이 교재의 어느 학습·능력단위요소·수행 순서를 보여주는지, 영상마다 한두 문장)
## 수행 순서 ↔ 영상 장면
(| 순서 | 교재 수행 내용 (쪽) | 영상 장면 | 사용 공구·장비 | 기준·규정값 | 안전·유의사항 | 표. 교재 순서를 기준으로, 영상에 해당 장면이 없으면 "영상에 없음")
## 영상에서 더 알 수 있는 요령
(교재에는 없지만 영상에서 보이는 작업 요령, [영상N mm:ss]와 함께)
## 교재와 다른 점·주의
(영상의 방법·값이 교재 기준과 다르면 둘 다 적고 "교재 기준을 따를 것"이라고 표시. 없으면 "차이 없음")
## 실습 전 준비 체크리스트
(- [ ] 형식: 공구·장비, 보호구, 확인할 규정값)
## 실습 평가 체크리스트
(| 평가 항목(수행준거) | 상 | 중 | 하 | 확인할 영상 장면 | 표)`
  :`이 실습 영상만으로 실습 준비 자료를 만들어 주세요(교재가 선택되지 않았어요). 영상 장면은 반드시 [영상N mm:ss] 형식으로 쓰세요.
## 영상 개요
## 실습 단계
(| 단계 | 작업 내용 | 영상 장면 | 사용 공구·장비 | 기준값·측정값 | 안전·유의사항 | 표)
## 핵심 요령
## 실습 전 준비 체크리스트
(- [ ] 형식)
## 스스로 확인할 질문
(3개)
마지막 줄에 "교재(NCS 학습모듈) PDF를 함께 선택하면 교재 쪽 번호와 연결해 드려요."라고 적으세요.`,
  summary:()=>`자료를 아래 형식의 마크다운으로 정리해 주세요. 분량: ${S.detail}.
## 한 줄 결론
## NCS 위치
(자료에 보이는 능력단위 / 능력단위요소 / 학습 번호만 한 줄씩. 없으면 "자료에 표시 없음")
## 핵심 포인트
(5~8개 불릿, 가장 중요한 말은 **굵게**, 각 불릿 끝에 근거 (p.쪽) 또는 [영상N mm:ss])
## 상세 요약
(자료 흐름대로 ### 학습·소제목별로. 규정값·공식·순서는 빠뜨리지 말 것)
## 핵심 용어
(| 용어 | 뜻 | 근거 | 표)
## 스스로 확인할 질문
(3개, 답은 쓰지 말 것)
자료가 2개 이상이면 마지막에 "## 자료 비교" 섹션을 넣어 공통점, 차이점, 서로 충돌하는 주장을 표로 정리하세요.`,
  quiz:n=>`자료 내용으로 4지선다 문제 ${n}개를 만들어 JSON만 출력하세요(코드블록 없이).
형식: {"questions":[{"q":"문제","options":["보기1","보기2","보기3","보기4"],"answer":0,"explain":"정답 해설과 근거 (p.쪽) 또는 [영상N mm:ss]","ncs":"관련 학습·능력단위요소·수행준거 (자료에 있을 때만)"}]}
필기 시험처럼 규정값·순서·원리·안전 문제를 고르게 섞고, 실습 영상이 있으면 그 장면에 대한 문제도 내세요.
answer는 0부터 세는 정답 번호. 쉬움·보통·어려움을 섞고, 정답 위치를 고르게 섞으세요. 문제와 해설은 ${S.lang}로.`,
  cards:n=>`자료에서 꼭 외워야 할 개념 ${n}개로 플래시카드를 만들어 JSON만 출력하세요(코드블록 없이).
형식: {"cards":[{"front":"질문 또는 용어","back":"답 또는 설명 (2~3문장)"}]} 언어는 ${S.lang}.`,
  mind:()=>`자료 전체 구조를 Mermaid mindmap 문법으로만 출력하세요(코드블록·설명 없이).
첫 줄은 mindmap, 둘째 줄은 두 칸 들여쓰기 후 root((자료 주제)).
그 아래로 두 칸씩 들여써서 3~4단계까지. 노드 문구는 15자 이내, 괄호·따옴표·콜론·대괄호 같은 특수문자는 쓰지 마세요. 언어는 ${S.lang}.`,
  verdict:(c,g,na,nb)=>`아래는 같은 자료를 두 AI(${na}, ${nb})가 각각 요약한 결과입니다. 자료 원문과 하나하나 대조해 주세요.
## 판정 한 줄
## 일치하는 핵심
## 서로 다른 부분
(| 항목 | ${na} | ${nb} | 자료상 맞는 쪽과 근거 | 표)
## 한쪽만 놓친 내용
## 오류 가능성
## 최종 통합 요약
(두 요약의 좋은 점만 합쳐 다시 쓴 요약)

[${na} 요약]
${c}

[${nb} 요약]
${g}`
};

/* ---------- 렌더링 ---------- */
function renderList(){
  renderProj();
  $('#list').innerHTML=visItems().map(it=>`<li data-id="${esc(it.id)}" class="${sel.has(it.id)?'on':''}"><input type="checkbox" aria-label="선택" ${sel.has(it.id)?'checked':''}><div><span class="t">${esc(it.title)}</span><span class="k">${KIND[it.kind]}${fsize(it)?' · '+human(fsize(it)):''}${it.transcript?' · 장면 기록 있음':''}${it.kind==='pdf'?(it.pagesDone?` · 글자 ${it.numPages}쪽 준비됨`:(it.pages?' · 인식 중단(이어하기)':'')):''}</span></div><span>${it.kind==='pdf'?`<button class="x" data-act="ocr" title="사진 PDF 글자 인식">${it.pagesDone?'다시인식':'글자인식'}</button>${it.pagesDone?'<button class="x" data-act="ocrTxt" title="인식한 글자 저장">txt</button>':''}`:''}<button class="x" data-act="move" title="다른 프로젝트로 옮기기">이동</button><button class="x" data-act="ren" title="이름 바꾸기">이름</button><button class="x" data-act="del" title="삭제">삭제</button></span></li>`).join('');
  $('#selInfo').textContent=`자료 ${visItems().length}개 · ${sel.size}개 선택`;
}
function renderHead(){
  const l=selItems();
  $('#selTitle').textContent=l.length===0?projName(S.curProj):l.length===1?l[0].title:`자료 ${l.length}개 함께 보기`;
  $('#selSub').textContent=l.length===0?`자료 ${visItems().length}개 — 카드를 누르거나 왼쪽에서 여러 개를 체크하면 함께 분석해요.`:`[${projName(S.curProj==='all'&&l[0]?pidOf(l[0]):S.curProj)}] `+l.map(i=>KIND[i.kind]).join(' · ')+(l.length>1?' — 요약에 자료 비교가 들어가요':'');
  $$('#prov button').forEach(b=>b.classList.toggle('on',b.dataset.p===S.provider));
  $('#ranges').innerHTML=l.filter(i=>i.kind==='pdf').map(i=>`<label title="비우면 전체">${esc(i.title.slice(0,14))} 쪽 범위<input data-rg="${esc(i.id)}" value="${esc(i.range||'')}" placeholder="전체 (예: 12-45, 50)"></label>`).join('');
}
function renderView(){
  $$('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.t===tab));
  $$('.view').forEach(v=>v.hidden=v.id!=='v-'+tab);
  if(!items.length){$('#v-'+tab).innerHTML=welcome();return}
  if(!sel.size){$('#v-'+tab).innerHTML=overview();return}
  if(!out)return;
  ({summary:rSummary,ncs:rNcs,lab:rLab,chat:rChat,quiz:rQuiz,cards:rCards,mind:rMind,cross:rCross})[tab]();
}
function overview(){
  const l=visItems();
  if(!l.length)return empty(`${esc(projName(S.curProj))}에 자료가 없어요`,'왼쪽 + 자료 추가로 교재 PDF나 실습 영상을 넣으면 이 프로젝트에 들어가요.');
  const st=it=>it.kind==='pdf'?(it.pagesDone?`글자 ${it.numPages}쪽 준비됨`:'글자인식 전'):it.transcript?'장면 기록 있음':'';
  return `<div class="ov"><h2>${esc(projName(S.curProj))}</h2><p>자료 ${l.length}개 · 카드를 누르면 그 자료를 열어요. 교재와 영상을 함께 보려면 왼쪽에서 여러 개를 체크하세요.</p>
  <div class="ovg">${l.map(it=>`<button class="ovc" data-act="pick" data-id="${esc(it.id)}"><span class="kd">${KIND[it.kind]}</span><b>${esc(it.title)}</b><small>${[S.curProj==='all'?esc(projName(pidOf(it))):'',fsize(it)?human(fsize(it)):''].filter(Boolean).join(' · ')}</small>${st(it)?`<span class="dn">${st(it)}</span>`:''}</button>`).join('')}</div></div>`;
}
function welcome(){
  const keys=S.geminiKey||S.freeKey;
  return `<div class="empty"><h2>NCS 교재를 무료 AI로 공부하기</h2><p>사진으로 찍은 교재 PDF도 글자를 인식해서 읽고, 유튜브 실습 영상의 장면을 교재의 수행 순서와 연결해요.</p>
  <ol class="steps"><li>${keys?'키가 저장돼 있어요.':(HOSTED?'설정에서 Gemini 키(aistudio.google.com 무료 등급)를 넣으세요.':'설정에서 Gemini 키(무료 등급)와 FreeLLMAPI 키를 넣으세요. 하나만 있어도 돼요.')} <button class="link" data-act="openSet">설정 열기</button></li><li><b>+ 자료 추가</b>로 교재 PDF와 실습 유튜브 주소를 넣으세요. 사진 PDF는 목록의 <b>글자인식</b>을 먼저 눌러 두면 빨라요.</li><li>교재와 영상을 함께 체크하고 <b>NCS 정리</b>나 <b>실습 영상 연동</b> 탭을 누르세요. 책이 두꺼우면 위쪽 <b>쪽 범위</b>에 단원 쪽을 넣으세요.</li></ol></div>`;
}
const pbadge=p=>`<span class="badge ${p}">${PN[p]}</span>`;
function rSummary(){
  const s=out.summary,v=$('#v-summary');
  v.innerHTML=`<div class="bar"><button class="btn pri" data-act="genSum">${s?'다시 요약':'요약 만들기'} (${PN[S.provider]})</button>${s?`${pbadge(s.prov)}<button class="btn" data-act="copy" data-src="summary">복사</button><button class="btn" data-act="dl" data-src="summary">.md 저장</button><button class="btn" data-act="speak">소리로 듣기</button>`:''}</div>
  <article class="paper md" id="sumBody">${s?md(s.text):'<p style="color:var(--mu)">아직 요약이 없어요. 위 버튼을 눌러 주세요.</p>'}</article>`;
}
function rDoc(key,{btn,title,desc,need}){
  const d=out[key],v=$('#v-'+key);
  if(need){v.innerHTML=empty(need[0],need[1]);return}
  v.innerHTML=`<div class="bar"><button class="btn pri" data-act="genDoc" data-k="${key}">${d?'다시 만들기':btn} (${PN[S.provider]})</button>${d?`${pbadge(d.prov)}<button class="btn" data-act="copy" data-src="${key}">복사</button><button class="btn" data-act="dl" data-src="${key}">.md 저장</button>`:''}</div>
  <article class="paper md" id="body-${key}">${d?md(d.text):`<h2>${title}</h2><p>${desc}</p>`}</article>`;
}
const rNcs=()=>rDoc('ncs',{btn:'NCS 정리 만들기',title:'NCS 학습모듈 체계로 정리',desc:'능력단위 개요, 학습별 필요 지식·수행 순서·안전 유의사항, 수행준거 체크리스트, 서술형 예상 문제와 평가자 체크리스트를 만들어요. 실습 영상을 함께 선택하면 수행 순서 표에 영상 장면 링크가 붙어요.'});
const rLab=()=>{const v=vids().length;rDoc('lab',{btn:'실습 연동 만들기',title:'교재 ↔ 실습 영상 연결',desc:'교재의 수행 순서마다 해당하는 영상 장면을 찾아 빨간 ▶ 버튼(누르면 그 시간부터 재생)으로 연결하고, 공구·규정값·안전 유의사항, 교재와 다른 점, 실습 평가 체크리스트를 만들어요.',need:v?null:['실습 영상을 함께 선택해 주세요','왼쪽에서 교재 PDF와 유튜브 실습 영상을 같이 체크하세요. 영상은 + 자료 추가 → 유튜브에서 넣을 수 있어요.']})};
function rChat(){
  const c=out.chat||[];
  $('#v-chat').innerHTML=`<div class="bar"><span style="color:var(--mu);font-size:14px">선택한 자료 전체를 근거로 답해요. 답할 AI: ${pbadge(S.provider)}</span>${c.length?'<button class="link" data-act="clearChat">대화 지우기</button>':''}</div>
  <div class="chat" id="chatBox">${c.map(m=>`<div class="msg ${m.role}">${m.role==='assistant'?`<div class="who">${pbadge(m.prov)}</div><div class="md">${md(m.text)}</div>`:esc(m.text)}</div>`).join('')}</div>
  ${c.length?'':`<div class="chips">${['이 단원의 수행 순서를 단계별로 알려줘','규정값·측정값만 표로 모아줘','안전·유의사항만 모아줘','영상에서 이 작업 장면 찾아줘','필기 시험에 나올 내용 정리해줘'].map(q=>`<button class="chip" data-act="chip">${q}</button>`).join('')}</div>`}
  <form class="ask" id="askForm"><textarea id="askIn" placeholder="자료에 대해 물어보세요 (Enter 보내기, Shift+Enter 줄바꿈)"></textarea><button class="btn pri">보내기</button></form>`;
}
function rQuiz(){
  const q=out.quiz,v=$('#v-quiz');
  const head=`<div class="bar"><button class="btn pri" data-act="genQuiz">${q?'새 문제':'문제 만들기'} (${PN[S.provider]})</button><select id="qN" aria-label="문항 수">${[5,10,15,20].map(n=>`<option ${n===10?'selected':''}>${n}</option>`).join('')}</select>${q?`<span class="score" id="qScore"></span><button class="btn" data-act="resetQuiz">다시 풀기</button>`:''}</div>`;
  if(!q){v.innerHTML=head+empty('자료로 문제 풀기','4지선다 문제를 만들고 바로 채점해요. 해설에 근거 위치가 붙어요.');return}
  v.innerHTML=head+q.questions.map((x,i)=>`<div class="qc" data-i="${i}"><p>${i+1}. ${esc(x.q)}</p><div class="opts">${(x.options||[]).map((o,j)=>`<button class="opt" data-j="${j}">${'①②③④⑤⑥'[j]} ${esc(o)}</button>`).join('')}</div><div class="exp" hidden>${linkTs(esc(x.explain))}${x.ncs?`<br><small>NCS: ${esc(x.ncs)}</small>`:''}</div></div>`).join('');
  score();
}
function score(){const all=$$('.qc'),done=all.filter(c=>c.dataset.done),ok=done.filter(c=>c.dataset.done==='ok');const e=$('#qScore');if(e)e.textContent=`${ok.length} / ${done.length} 정답 (전체 ${all.length})`}
function rCards(){
  const c=out.cards,v=$('#v-cards');
  const head=`<div class="bar"><button class="btn pri" data-act="genCards">${c?'새 카드':'카드 만들기'} (${PN[S.provider]})</button></div>`;
  if(!c){v.innerHTML=head+empty('암기 카드','핵심 개념을 앞뒤 카드로 만들어요. 모르는 카드는 뒤로 다시 돌아와요.');return}
  if(!deck||deck.key!==out.key)deck={key:out.key,order:c.cards.map((_,i)=>i),pos:0,back:false,known:0};
  if(deck.pos>=deck.order.length){v.innerHTML=head+empty('다 외웠어요!',`카드 ${c.cards.length}장을 모두 넘겼어요.`,'<button class="btn" data-act="cardRestart">처음부터</button>');return}
  const cd=c.cards[deck.order[deck.pos]];
  v.innerHTML=head+`<p style="color:var(--mu)">남은 카드 ${deck.order.length-deck.pos}장 · 아는 카드 ${deck.known}장 · 카드를 누르면 뒤집혀요</p>
  <div class="card ${deck.back?'back':''}" data-act="flip" tabindex="0"><div><small>${deck.back?'답':'질문'}</small>${linkTs(esc(deck.back?cd.back:cd.front))}</div></div>
  <div class="bar" style="margin-top:16px"><button class="btn" data-act="cardNo">모르겠어요 (다시 보기)</button><button class="btn pri" data-act="cardYes">알아요</button></div>`;
}
async function rMind(){
  const m=out.mind,v=$('#v-mind');
  v.innerHTML=`<div class="bar"><button class="btn pri" data-act="genMind">${m?'다시 그리기':'마인드맵 만들기'} (${PN[S.provider]})</button>${m?pbadge(m.prov)+'<button class="btn" data-act="dlSvg">SVG 저장</button>':''}</div><div id="mindBox">${m?'':'<p style="color:var(--mu)">자료 구조를 한눈에 보는 지도를 그려요.</p>'}</div>${m?`<details style="margin-top:10px"><summary>Mermaid 코드</summary><pre>${esc(m.code)}</pre></details>`:''}`;
  if(m)await drawMind(m.code);
}
async function drawMind(code){
  const box=$('#mindBox');if(!box)return;
  try{if(!window.mermaid)throw new Error('mermaid 라이브러리를 불러오지 못했어요 (인터넷 연결 확인).');
    mermaid.initialize({startOnLoad:false,theme:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'default'});
    const {svg}=await mermaid.render('mm'+uid(),code);box.innerHTML=svg}
  catch(e){box.innerHTML=`<p style="color:var(--bad)">그림으로 바꾸지 못했어요. '다시 그리기'를 눌러 주세요. (${esc(e.message||e)})</p>`}
}
function cleanMind(t){let s=t.replace(/```(?:mermaid)?/g,'').trim();const i=s.indexOf('mindmap');if(i>0)s=s.slice(i);return s.split('\n').map(l=>l.replace(/^(\s*)(.*)$/,(_,a,b)=>a+(/^root\(\(/.test(b)?b:b.replace(/[()[\]{}:"]/g,' '))) ).join('\n')}
function rCross(){
  const x=(out.cross&&out.cross.pa)?out.cross:{},v=$('#v-cross');
  const opt=sel=>Object.keys(PN).map(k=>`<option value="${k}" ${k===sel?'selected':''}>${PN[k]}</option>`).join('');
  v.innerHTML=`<div class="bar"><select id="cxA" aria-label="첫째 AI">${opt(S.crossA)}</select><span>vs</span><select id="cxB" aria-label="둘째 AI">${opt(S.crossB)}</select><button class="btn pri" data-act="genCross">둘 다 요약</button>${x.a&&x.b?`<button class="btn" data-act="genVerdict">차이 판정 (${PN[S.provider]})</button>`:''}</div>
  <p class="note" style="margin:-6px 0 14px">같은 자료를 두 AI가 따로 요약한 뒤, 서로 다른 부분을 원문과 대조해 틀린 쪽을 찾아요. 무료 AI와 Gemini 무료 등급끼리 비교하면 비용이 들지 않아요.</p>
  <div class="two"><div class="paper"><p id="xAh">${x.pa?pbadge(x.pa):pbadge(S.crossA)}</p><div class="md" id="xA">${x.a?md(x.a):''}</div></div><div class="paper"><p id="xBh">${x.pb?pbadge(x.pb):pbadge(S.crossB)}</p><div class="md" id="xB">${x.b?md(x.b):''}</div></div></div>
  <div class="paper md" id="xV" style="margin-top:14px;max-width:none${x.verdict?'':';display:none'}">${x.verdict?md(x.verdict):''}</div>`;
}

/* ---------- 생성 작업 ---------- */
const genDoc=key=>{const o=out,p=S.provider;const hasBook=selItems().some(i=>!['youtube','video','audio'].includes(i.kind));return job(key==='ncs'?'NCS 정리':'실습 연동',async()=>{
  const t=await ask(p,{prompt:key==='ncs'?P.ncs():P.lab(hasBook),onText:x=>{const b=$('#body-'+key);if(o===out&&b)paint(b,x)}});
  o[key]={text:t,prov:p};await saveOut(o);if(o===out&&tab===key)renderView()})};
const genSum=()=>{const o=out,p=S.provider;return job('요약',async()=>{
  const t=await ask(p,{prompt:P.summary(),onText:x=>{const b=$('#sumBody');if(o===out&&b)paint(b,x)}});
  o.summary={text:t,prov:p};await saveOut(o);if(o===out&&tab==='summary')rSummary()})};
const genQuiz=()=>{const o=out,p=S.provider,n=+($('#qN')||{value:10}).value;return job('문제 만들기',async()=>{
  const t=await ask(p,{prompt:P.quiz(n),onText:x=>status(`문제 쓰는 중… ${x.length}자`,true)});
  const j=parseJSON(t);if(!j.questions||!j.questions.length)throw new Error('문제가 비어 있어요.');o.quiz=j;await saveOut(o);if(o===out&&tab==='quiz')rQuiz()})};
const genCards=()=>{const o=out,p=S.provider;return job('카드 만들기',async()=>{
  const t=await ask(p,{prompt:P.cards(20),onText:x=>status(`카드 쓰는 중… ${x.length}자`,true)});
  const j=parseJSON(t);if(!j.cards||!j.cards.length)throw new Error('카드가 비어 있어요.');o.cards=j;deck=null;await saveOut(o);if(o===out&&tab==='cards')rCards()})};
const genMind=()=>{const o=out,p=S.provider;return job('마인드맵',async()=>{
  const t=await ask(p,{prompt:P.mind(),onText:x=>status(`지도 그리는 중… ${x.length}자`,true)});
  o.mind={code:cleanMind(t),prov:p};await saveOut(o);if(o===out&&tab==='mind')await rMind()})};
const genCross=()=>{const o=out;S.crossA=$('#cxA').value;S.crossB=$('#cxB').value;saveS();const pa=S.crossA,pb=S.crossB;
  if(pa===pb){status('서로 다른 AI 두 개를 골라 주세요.');return}
  return job('교차검증',async()=>{
  o.cross={pa,pb};$('#xA').innerHTML='';$('#xB').innerHTML='';$('#xAh').innerHTML=pbadge(pa);$('#xBh').innerHTML=pbadge(pb);
  const run=(p,k)=>ask(p,{prompt:P.summary(),onText:x=>{const b=$(k==='a'?'#xA':'#xB');if(o===out&&b)paint(b,x)}}).then(t=>{o.cross[k]=t});
  const r=await Promise.allSettled([run(pa,'a'),run(pb,'b')]);await saveOut(o);if(o===out&&tab==='cross')rCross();
  const bad=r.map((x,i)=>x.status==='rejected'?`${PN[[pa,pb][i]]}: ${x.reason.message}`:null).filter(Boolean);
  if(bad.length)throw new Error(bad.join(' / '))})};
const genVerdict=()=>{const o=out,p=S.provider;return job('차이 판정',async()=>{
  const b=$('#xV');b.style.display='';
  const t=await ask(p,{prompt:P.verdict(o.cross.a,o.cross.b,PN[o.cross.pa],PN[o.cross.pb]),onText:x=>{if(o===out)paint($('#xV'),x)}});
  o.cross.verdict=t;await saveOut(o);if(o===out&&tab==='cross')rCross()})};
async function sendChat(q){
  q=(q||'').trim();if(!q)return;const o=out,p=S.provider;o.chat=o.chat||[];
  const history=o.chat.map(m=>({role:m.role,text:m.text}));
  o.chat.push({role:'user',text:q});rChat();
  const box=$('#chatBox');const el=document.createElement('div');el.className='msg assistant';el.innerHTML=`<div class="who">${pbadge(p)}</div><div class="md">…</div>`;box.appendChild(el);el.scrollIntoView({block:'end'});
  await job('답변',async()=>{
    const t=await ask(p,{prompt:q,history,onText:x=>paint(el.querySelector('.md'),x)});
    o.chat.push({role:'assistant',text:t,prov:p});await saveOut(o)});
  if(o.chat[o.chat.length-1].role==='user')o.chat.pop();
  if(o===out&&tab==='chat'){rChat();const b=$('#chatBox');b.lastElementChild&&b.lastElementChild.scrollIntoView({block:'end'})}
}

/* ---------- 자료 추가 ---------- */
const EXT={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',mp3:'audio/mp3',wav:'audio/wav',m4a:'audio/aac',aac:'audio/aac',ogg:'audio/ogg',flac:'audio/flac',mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm'};
function kindOf(f){
  const ext=(f.name.split('.').pop()||'').toLowerCase();
  if(['txt','md','csv','srt','vtt','json'].includes(ext))return ['text','text/plain'];
  let m=EXT[ext]||f.type||'';if(m==='audio/x-m4a'||m==='audio/mp4')m='audio/aac';
  if(m==='application/pdf')return ['pdf',m];
  if(/^image\/(png|jpeg|gif|webp)$/.test(m))return ['image',m];
  if(/^audio\//.test(m))return ['audio',m];
  if(/^video\//.test(m))return ['video',m];
  return [null];
}
const b64=f=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=()=>rej(r.error);r.readAsDataURL(f)});
async function addItem(it){it.projectId=S.curProj&&S.curProj!=='all'?S.curProj:'default';it.id=uid();it.createdAt=Date.now();await dbPut('items',it);items.unshift(it);return it}
async function addFiles(files){
  const added=[],skip=[];
  for(const f of files){
    const [kind,mime]=kindOf(f);
    if(!kind){skip.push(`${f.name}(지원 안 하는 형식)`);continue}
    if(f.size>FILE_MAX){skip.push(`${f.name}(2GB 초과)`);continue}
    const it={title:f.name.replace(/\.[^.]+$/,''),kind,mime};
    if(kind==='text')it.text=await f.text();else it.blob=f;
    added.push(await addItem(it));
  }
  if(added.length)sel=new Set(added.map(i=>i.id));
  await refresh();
  status(`${added.length}개 추가했어요.`+(skip.length?' 건너뜀: '+skip.join(', '):''));
}
function ytNorm(u){const m=u.match(/(?:youtu\.be\/|v=|shorts\/|embed\/|live\/)([\w-]{11})/);return m?['https://www.youtube.com/watch?v='+m[1],m[1]]:null}
async function doAdd(){
  const a=$('#addTabs .on').dataset.a;
  if(a==='file'){const f=[...$('#fileIn').files];if(!f.length)return;$('#addDlg').close();$('#fileIn').value='';return addFiles(f)}
  if(a==='yt'){const y=ytNorm($('#ytIn').value.trim());if(!y){alert('유튜브 주소를 확인해 주세요.');return}
    $('#addDlg').close();$('#ytIn').value='';const it=await addItem({title:'유튜브 '+y[1],kind:'youtube',url:y[0]});sel=new Set([it.id]);await refresh();status('유튜브를 추가했어요. 이름 버튼으로 제목을 바꿀 수 있어요.');return}
  if(a==='text'){const t=$('#txBody').value.trim();if(!t)return;$('#addDlg').close();
    const it=await addItem({title:$('#txTitle').value.trim()||t.slice(0,30),kind:'text',text:t});$('#txBody').value='';$('#txTitle').value='';sel=new Set([it.id]);await refresh();return}
  if(a==='web'){const u=$('#webIn').value.trim();if(!/^https?:\/\//.test(u)){alert('http로 시작하는 주소를 넣어 주세요.');return}
    $('#addDlg').close();
    await job('웹 글 가져오기',async()=>{
      const t=await callGemini({signal:ctl.signal,tools:[{url_context:{}}],turns:[{role:'user',parts:[{text:`다음 URL의 본문을 가져와 주세요: ${u}\n첫 줄에 "제목: (글 제목)"을 쓰고, 그 아래에 메뉴·광고를 뺀 본문 전체를 원문 언어 그대로 옮겨 주세요. 요약하지 마세요.`}]}],onText:x=>status(`본문 받는 중… ${x.length}자`,true)});
      const m=t.match(/^\s*제목:\s*(.+)/);
      const it=await addItem({title:m?m[1].trim().slice(0,80):u,kind:'web',url:u,text:m?t.slice(t.indexOf('\n')+1).trim():t});
      sel=new Set([it.id]);$('#webIn').value='';await refresh()},false);
  }
}

/* ---------- 공통 ---------- */
async function refresh(){
  renderList();renderHead();
  out=sel.size?((await dbGet('outputs',selKey()))||{key:selKey()}):null;
  renderView();
}
function download(name,text,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}
const fname=()=>(selItems().map(i=>i.title).join('_')||'MyReader').replace(/[^\w가-힣 .-]+/g,' ').trim().slice(0,60);
function openSet(){
  $('#sGeminiKey').value=S.geminiKey;$('#sOcr').value=S.ocrEngine||'auto';$('#sGeminiModel').value=S.geminiModel;$('#sLang').value=S.lang;$('#sDetail').value=S.detail;$('#sFreeUrl').value=S.freeUrl;$('#sFreeKey').value=S.freeKey;$('#sFreeModel').value=S.freeModel;
  const dlg=$('#setDlg');if(dlg.showModal)dlg.showModal();else dlg.style.display='block';
}
async function loadModels(p){
  const key=$({claude:'#sClaudeKey',gemini:'#sGeminiKey',free:'#sFreeKey'}[p]).value.trim();
  if(!key){alert('먼저 키를 넣어 주세요.');return}
  try{let ids;
    if(p==='claude'){const r=await fetch('https://api.anthropic.com/v1/models?limit=100',{headers:{'x-api-key':key,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true'}});if(!r.ok)throw new Error('HTTP '+r.status);ids=(await r.json()).data.map(m=>m.id)}
    else if(p==='free'){const base=($('#sFreeUrl').value.trim()||'http://127.0.0.1:31415/v1').replace(/\/+$/,'');let r;S.freeUrl=base;r=await freeFetch('/models',{headers:{authorization:'Bearer '+key}});$('#sFreeUrl').value=S.freeUrl;if(!r.ok)throw new Error('HTTP '+r.status);ids=['auto','auto:smart','auto:fast'].concat((await r.json()).data.map(m=>m.id))}
    else{const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key='+encodeURIComponent(key));if(!r.ok)throw new Error('HTTP '+r.status);ids=(await r.json()).models.filter(m=>(m.supportedGenerationMethods||[]).includes('generateContent')).map(m=>m.name.replace('models/',''))}
    $({claude:'#cModels',gemini:'#gModels',free:'#fModels'}[p]).innerHTML=ids.map(i=>`<option value="${esc(i)}">`).join('');
    const inp=$({claude:'#sClaudeModel',gemini:'#sGeminiModel',free:'#sFreeModel'}[p]);
    if(!ids.includes(inp.value)&&ids.length){inp.value=p==='gemini'?(ids.find(i=>/flash/.test(i)&&!/lite|image|tts|live/.test(i))||ids[0]):ids[0]}
    alert(`${PN[p]} 모델 ${ids.length}개를 불러왔어요. 입력칸을 눌러 고를 수 있어요.`);
  }catch(e){alert(`${PN[p]} 모델 목록을 못 불러왔어요 (${e.message}). 키가 맞는지 확인해 주세요.`)}
}
function speak(){
  const ss=window.speechSynthesis;if(!ss){status('이 브라우저는 읽어주기를 지원하지 않아요.');return}
  if(ss.speaking){ss.cancel();return}
  const t=(out.summary&&out.summary.text||'').replace(/[#*|>`_-]+/g,' ').replace(/\s+/g,' ');
  const u=new SpeechSynthesisUtterance(t);u.lang=S.lang==='English'?'en-US':S.lang==='日本語'?'ja-JP':'ko-KR';ss.speak(u);status('읽는 중 — 다시 누르면 멈춰요.');
}

/* ---------- 이벤트 ---------- */
document.addEventListener('click',async e=>{
  const li=e.target.closest('#list li');
  const actEl=e.target.closest('[data-act]');const act=actEl&&actEl.dataset.act;
  if(li&&!act){const id=li.dataset.id;
    if(e.target.matches('input')){sel.has(id)?sel.delete(id):sel.add(id)}else{sel=new Set([id])}
    deck=null;return refresh()}
  const tb=e.target.closest('#tabs button');if(tb){tab=tb.dataset.t;return renderView()}
  const pb=e.target.closest('#prov button');if(pb){S.provider=pb.dataset.p;saveS();renderHead();return renderView()}
  const at=e.target.closest('#addTabs button');if(at){$$('#addTabs button').forEach(b=>b.classList.toggle('on',b===at));$$('#addDlg [data-p]').forEach(d=>d.hidden=d.dataset.p!==at.dataset.a);return}
  const op=e.target.closest('.opt');
  if(op){const c=op.closest('.qc');if(c.dataset.done)return;const q=out.quiz.questions[+c.dataset.i];const j=+op.dataset.j;
    c.querySelectorAll('.opt').forEach((b,k)=>{if(k===q.answer)b.classList.add('ok')});if(j!==q.answer)op.classList.add('no');
    c.dataset.done=j===q.answer?'ok':'no';c.querySelector('.exp').hidden=false;return score()}
  if(!act)return;
  const id=li&&li.dataset.id,it=id&&items.find(i=>i.id===id);
  switch(act){
    case 'openAdd':$('#addDlg').showModal();break;
    case 'openSet':openSet();break;
    case 'closeDlg':{const d=actEl.closest('dialog');d.close();if(d.style.display==='block')d.style.display='none';}break;
    case 'saveSet':{const gk=$('#sGeminiKey').value.trim(),ck='',fk=$('#sFreeKey').value.trim();const warn=[];
      if(gk&&!/^AIza/.test(gk))warn.push(gk.startsWith('freellmapi')?'Gemini 칸에 FreeLLMAPI 키가 들어 있어요. 무료 칸으로 옮겨 주세요.':'Gemini 키는 보통 AIza로 시작해요.');
      if(ck&&!/^sk-ant-/.test(ck))warn.push(ck.startsWith('freellmapi')?'Claude 칸에 FreeLLMAPI 키가 들어 있어요. 무료 칸으로 옮겨 주세요.':'Claude 키는 보통 sk-ant-로 시작해요.');
      if(fk&&!/^freellmapi/.test(fk))warn.push('FreeLLMAPI 키는 보통 freellmapi-로 시작해요.');
      if(warn.length&&!confirm('키를 확인해 주세요:\n- '+warn.join('\n- ')+'\n\n그래도 저장할까요?'))break}
      Object.assign(S,{ocrSet:true,ocrEngine:$('#sOcr').value,geminiKey:$('#sGeminiKey').value.trim(),geminiModel:$('#sGeminiModel').value.trim()||'auto',gManual:(v=>v==='auto'?false:(v!==S.geminiModel?true:!!S.gManual))($('#sGeminiModel').value.trim()||'auto'),lang:$('#sLang').value,detail:$('#sDetail').value,freeUrl:$('#sFreeUrl').value.trim()||'http://127.0.0.1:31415/v1',freeKey:$('#sFreeKey').value.trim(),freeModel:$('#sFreeModel').value.trim()||'auto'});saveS();$('#setDlg').close();status('설정을 저장했어요.');renderView();break;
    case 'loadModels':loadModels(actEl.dataset.p);break;
    case 'doAdd':doAdd();break;
    case 'stop':if(ctl)ctl.abort();break;
    case 'selAll':{const v=visItems();sel=sel.size===v.length?new Set():new Set(v.map(i=>i.id));refresh()}break;
    case 'pick':sel=new Set([actEl.dataset.id]);deck=null;refresh();break;
    case 'pg':const pg=+actEl.dataset.page;if(pg)window.open(`#page=${pg}`,'_blank');break;
    case 'projNew':{const n=prompt('새 프로젝트 이름\n예: 자동차정비 NCS, 이륜차 필기, 전기·전자 실습');if(!n||!n.trim())break;
      const p={id:uid(),name:n.trim().slice(0,40),createdAt:Date.now()};await dbPut('projects',p);projects.push(p);S.curProj=p.id;saveS();sel=new Set();refresh();status(`"${p.name}" 프로젝트를 만들었어요. 이제 추가하는 자료는 여기에 들어가요.`)}break;
    case 'projRen':{if(!S.curProj||S.curProj==='all'){status('이름을 바꿀 프로젝트를 먼저 골라 주세요.');break}const p=projects.find(x=>x.id===S.curProj);const n=p&&prompt('프로젝트 이름',p.name);if(n&&n.trim()){p.name=n.trim().slice(0,40);await dbPut('projects',p);refresh()}}break;
    case 'projDel':{const id=S.curProj;if(!id||id==='all'||id==='default'){status(id==='default'?'기본 프로젝트는 지울 수 없어요.':'지울 프로젝트를 먼저 골라 주세요.');break}
      const l=items.filter(i=>pidOf(i)===id);if(!confirm(`"${projName(id)}" 프로젝트를 지울까요?\n안의 자료 ${l.length}개는 지우지 않고 '기본 프로젝트'로 옮겨요.`))break;
      for(const i of l){i.projectId='default';await dbPut('items',i)}await dbDel('projects',id);projects=projects.filter(p=>p.id!==id);S.curProj='default';saveS();sel=new Set();refresh()}break;
    case 'move':if(it){const list=projects.map((p,i)=>`${i+1}. ${p.name}`).join('\n');const n=prompt(`"${it.title}"을(를) 어느 프로젝트로 옮길까요? 번호를 적어 주세요.\n${list}`);const p=projects[(+n||0)-1];
      if(p){it.projectId=p.id;await dbPut('items',it);if(S.curProj!=='all')sel.delete(it.id);refresh();status(`"${p.name}"(으)로 옮겼어요.`)}else if(n)status('번호를 확인해 주세요.')}break;
    case 'del':if(it&&confirm(`"${it.title}"을 지울까요? 되돌릴 수 없어요.`)){await dbDel('items',it.id);items=items.filter(i=>i!==it);sel.delete(it.id);refresh()}break;
    case 'ren':if(it){const n=prompt('새 이름',it.title);if(n&&n.trim()){it.title=n.trim();await dbPut('items',it);refresh()}}break;
    case 'genSum':genSum();break;
    case 'genQuiz':genQuiz();break;
    case 'resetQuiz':rQuiz();break;
    case 'genCards':genCards();break;
    case 'genMind':genMind();break;
    case 'genCross':genCross();break;
    case 'genVerdict':genVerdict();break;
    case 'chip':sendChat(actEl.textContent);break;
    case 'clearChat':out.chat=[];await saveOut(out);rChat();break;
    case 'genDoc':genDoc(actEl.dataset.k);break;
    case 'ocr':if(it){if(it.pagesDone){if(!confirm('이미 글자 인식을 했어요. 처음부터 다시 할까요?'))break;delete it.pages;delete it.pagesDone;delete it.textLayerDone;await dbPut('items',it)}job('글자 인식',async()=>{await ensurePages(it,ctl.signal);status(`"${it.title}" ${it.numPages}쪽 글자 준비 완료`)},false)}break;
    case 'ocrAll':{const pdfs=selItems().filter(i=>i.kind==='pdf'&&!i.pagesDone);if(!pdfs.length){status('글자 인식할 PDF가 없어요. 왼쪽에서 PDF를 체크해 주세요(이미 인식한 것은 빠져요).');break}job('글자 인식',async()=>{for(const p of pdfs)await ensurePages(p,ctl.signal)},false)}break;
    case 'ocrTxt':if(it&&it.pagesDone)download(it.title+' 글자.txt',Object.keys(it.pages).sort((a,b)=>a-b).map(p=>`[p.${p}]\n${it.pages[p]}`).join('\n\n'),'text/plain');break;
    case 'copy':try{await navigator.clipboard.writeText(out[actEl.dataset.src].text);status('복사했어요.')}catch(err){status('복사하지 못했어요.')}break;
    case 'dl':{const k=actEl.dataset.src;download(fname()+' '+({summary:'요약',ncs:'NCS정리',lab:'실습연동'}[k]||k)+'.md',out[k].text,'text/markdown')}break;
    case 'dlSvg':{const s=$('#mindBox svg');if(s)download(fname()+' 마인드맵.svg',s.outerHTML,'image/svg+xml')}break;
    case 'speak':speak();break;
    case 'flip':deck.back=!deck.back;rCards();break;
    case 'cardYes':deck.known++;deck.pos++;deck.back=false;rCards();break;
    case 'cardNo':deck.order.push(deck.order[deck.pos]);deck.pos++;deck.back=false;rCards();break;
    case 'cardRestart':deck=null;rCards();break;
    case 'backup':{status('백업 파일 만드는 중…',true);const skip=[],its=[];
      for(const i of await dbAll('items')){const c=Object.assign({},i);delete c.gfile;
        if(c.blob){if(c.blob.size>50*MB){skip.push(c.title);continue}c.data=await b64(c.blob);delete c.blob}its.push(c)}
      download('MyReader 백업.json',JSON.stringify({app:'MyReader',v:3,projects:await dbAll('projects'),items:its,outputs:await dbAll('outputs')}),'application/json');
      status('백업 파일을 저장했어요 (API 키는 들어가지 않아요).'+(skip.length?` 50MB 넘는 파일 ${skip.length}개는 원본 파일을 따로 보관해 주세요: ${skip.join(', ')}`:''))}break;
  }
});
document.addEventListener('change',e=>{if(e.target.id!=='projSel')return;S.curProj=e.target.value;saveS();const v=new Set(visItems().map(i=>i.id));sel=new Set([...sel].filter(id=>v.has(id)));deck=null;refresh()});
document.addEventListener('change',async e=>{const id=e.target.dataset&&e.target.dataset.rg;if(!id)return;const it=items.find(i=>i.id===id);if(!it)return;
  const v=e.target.value.trim();if(v&&!parseRange(v,it.numPages)){status('쪽 범위는 12-45, 50 처럼 적어 주세요.');return}
  it.range=v;await dbPut('items',it);await refresh();status(v?`"${it.title}"은(는) ${v}쪽만 읽어요.`:`"${it.title}" 전체를 읽어요.`)});
document.addEventListener('submit',e=>{if(e.target.id==='askForm'){e.preventDefault();const t=$('#askIn');const q=t.value;t.value='';sendChat(q)}});
document.addEventListener('keydown',e=>{
  if(e.target.id==='askIn'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#askForm').requestSubmit()}
  if(tab==='cards'&&deck&&!/INPUT|TEXTAREA/.test(e.target.tagName)){if(e.key===' '){e.preventDefault();deck.back=!deck.back;rCards()}else if(e.key==='ArrowRight'){deck.known++;deck.pos++;deck.back=false;rCards()}else if(e.key==='ArrowLeft'){deck.order.push(deck.order[deck.pos]);deck.pos++;deck.back=false;rCards()}}
});
const drop=$('#drop');
['dragenter','dragover'].forEach(t=>document.addEventListener(t,e=>{e.preventDefault();drop.classList.add('on')}));
['dragleave','drop'].forEach(t=>document.addEventListener(t,e=>{e.preventDefault();if(t==='drop'||!e.relatedTarget)drop.classList.remove('on')}));
document.addEventListener('drop',e=>{const f=[...(e.dataTransfer&&e.dataTransfer.files||[])];if(f.length)addFiles(f)});
drop.addEventListener('click',()=>$('#fileIn').click());
$('#camIn').addEventListener('change',e=>{const f=[...e.target.files];if(!f.length)return;$('#addDlg').close();
  const stamp=new Date();const named=f.map((x,i)=>new File([x],`교재사진 ${stamp.getMonth()+1}-${stamp.getDate()} ${stamp.getHours()}${String(stamp.getMinutes()).padStart(2,'0')}${f.length>1?' ('+(i+1)+')':''}.jpg`,{type:x.type||'image/jpeg'}));
  addFiles(named);e.target.value=''});
$('#fileIn').addEventListener('change',()=>{if(!$('#addDlg').open&&$('#fileIn').files.length){addFiles([...$('#fileIn').files]);$('#fileIn').value=''}});
$('#restore').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;
  try{const d=JSON.parse(await f.text());if(d.app!=='MyReader')throw new Error('MyReader 백업 파일이 아니에요.');
    for(const p of d.projects||[])await dbPut('projects',p);projects=await dbAll('projects');
    for(const i of d.items||[])await dbPut('items',i);for(const o of d.outputs||[])await dbPut('outputs',o);
    items=(await dbAll('items')).sort((a,b)=>b.createdAt-a.createdAt);await refresh();status(`자료 ${(d.items||[]).length}개를 불러왔어요.`)}
  catch(err){status('불러오기 실패: '+err.message)}e.target.value=''});

/* ---------- 시작 ---------- */
(async()=>{
  if(HOSTED){const fb=$('#prov [data-p=free]');if(fb)fb.remove();$('#prov').style.display='none';const fs=$('#setDlg fieldset');if(fs)fs.innerHTML='<legend style="padding:0 6px;font-weight:700">무료 · FreeLLMAPI</legend><p class="note">웹 주소로 연 MyReader에서는 PC의 FreeLLMAPI에 연결할 수 없어요. 무료 AI는 PC에서 MyReader-start.bat으로 열어서 쓰고, 여기서는 Gemini 무료 등급을 쓰세요.</p>'}
  if('serviceWorker' in navigator&&location.protocol==='https:'){navigator.serviceWorker.register('sw.js').catch(()=>{})}
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();const b=document.createElement('button');b.className='link';b.textContent='앱으로 설치';b.onclick=()=>{e.prompt();b.remove()};$('.sf').prepend(b)});
  try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist()}catch(e){}
  try{items=(await dbAll('items')).sort((a,b)=>b.createdAt-a.createdAt);projects=(await dbAll('projects')).sort((a,b)=>a.createdAt-b.createdAt)}catch(e){status('브라우저 저장소를 쓸 수 없어요. 자료가 저장되지 않아요.')}
  if(!projects.some(p=>p.id==='default')){const p={id:'default',name:'기본 프로젝트',createdAt:0};projects.unshift(p);try{await dbPut('projects',p)}catch(e){}}
  if(!S.curProj||(S.curProj!=='all'&&!projects.some(p=>p.id===S.curProj)))S.curProj='all';
  await refresh();
  if(!S.claudeKey&&!S.geminiKey&&!S.freeKey)status('시작하려면 설정에서 API 키를 넣어 주세요.');
})();
