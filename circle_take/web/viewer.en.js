/* The screening room. 100% compatible with the card pages, the inbox service and the decision history. */
(async function () {
'use strict';
const one=(q,n=document)=>n.querySelector(q), all=(q,n=document)=>Array.from(n.querySelectorAll(q));
const wrap=document.body.dataset.screening==='read';
const live=true;
if(!live || new URLSearchParams(location.search).has('classic')) {
  if(wrap) location.replace(live?"cards.html?classic":"cards.html");
  return;
}
const make=(tag,cls='',str='')=>{const e=document.createElement(tag);if(cls)e.className=cls;if(str)e.textContent=str;return e};
const btn=(str,run,cls='minor')=>{const b=make('button',cls,str);b.type='button';b.onclick=run;return b};
const read=async(path)=>{
  const r=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(9000)});
  if(!r.ok) throw Error("Couldn't read the cards");
  return await r.text();
};
// ?look=_candidate_….html opens an old page read-only: no drafts, no submit, no checking for new cards
const look=(v=>wrap&&/^_候选_[^\/\\]+\.html$/.test(v||'')?v:'')(new URLSearchParams(location.search).get('look'));

const study='';
const source=async()=>{
  const text=await read(look?encodeURIComponent(look):"cards.html"),page=new DOMParser().parseFromString(text,'text/html');
  page.said=text;return page; 
};


function stand(root){
  const cards=all('.card[data-id]',root),times=new Map(),good=[],bad=[];
  for(const c of cards)times.set(c.dataset.id,(times.get(c.dataset.id)||0)+1);
  for(const c of cards){
    const boxes=all('textarea',c).length,why=!c.dataset.id.trim()?"it has no ID":times.get(c.dataset.id)>1?"its ID is used twice":one('.card[data-id]',c)?"another card is nested inside":boxes!==1?boxes?"it has more than one notes box":"it has no notes box":'';
    if(why)bad.push({c,why});else good.push(c);
  }
  return {good,bad};
}
const cardsOf=root=>stand(root).good;
const valid=root=>{
  const {good,bad}=stand(root);
  return !!one('h1',root)&&!!(good.length||bad.length||
    !one('.card,main video,main audio,main img',root)&&/Nothing to review|暂无|没有待|无未决|全部[已]?定|无待|开机拍摄中|都定了|已全部|待命|没有需要/.test(root.body.textContent.slice(0,600)));
};
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(v=>v.toString(16).padStart(2,'0')).join('');
const digest=async s=>(await sha(s)).slice(0,32);
const clean=n=>{
  all('script,iframe,object,embed,link,base,form[action]',n).forEach(e=>e.remove());
  [n,...all('*',n)].forEach(el=>{
    if(el.tagName==='VIDEO')el.setAttribute('preload','none'); // Don't let dozens of clips load at once; read each one when it's about to be watched
    for(const k of el.getAttributeNames()){
      if(k.startsWith('on')||['autoplay','srcset'].includes(k)) el.removeAttribute(k);
      if(['href','poster','src'].includes(k) && new URL(el.getAttribute(k),location.href).origin!==location.origin) el.removeAttribute(k);
    }
  });
  return n;
};
const copyNode=n=>clean(n.cloneNode(true));
const fingerprint=c=>[c.dataset.id,c.dataset.title,c.dataset.version,c.textContent.replace(/\s+/g,' ').trim(),
  ...all('[src],[href],[data-fill]',c).map(e=>[e.getAttribute('src'),e.getAttribute('href'),e.dataset.fill])];
const fpStr=c=>JSON.stringify(fingerprint(c));
const sig=doc=>JSON.stringify(cardsOf(doc).map(fingerprint));
const nameOf=c=>c.dataset.title||one('h2,h3',c)?.textContent.trim()||c.dataset.id;
const shortId=(id,ttl='')=>{
  const s=String(id||''), t=String(ttl||'');
  const m=s.match(/S(\d+)_(\d+[A-Za-z]?)/i)||s.match(/(?:^|_)(\d+-\d+[A-Za-z]?)(?:_|$)/)||t.match(/(\d+-\d+[A-Za-z]?)/);
  if(m) return m[2]?`${m[1]}-${m[2]}`:m[1];
  const seg=s.match(/s(\d+)/i)?.[1]||t.match(/第\s*(\d+)\s*段/)?.[1]||'';
  if(/plan|方案/i.test(s+' '+t)) return seg?`Act ${seg} plan`:"Act plan";
  if(/close|complete|连看|rough|粗剪/i.test(s+' '+t)) return seg?`Act ${seg} assembly`:"Assembly";
  const cleanT=t.replace(/^.*?[·｜：:]\s*/,'').trim();
  return cleanT?cleanT.slice(0,8):"Last one";
};
const prefix='circletake.v1.';
const get=k=>{try{return localStorage.getItem(k)}catch(e){return null}};
const set=(k,v)=>{try{if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);return true}catch(e){return false}};
const parse=s=>{try{return JSON.parse(s)}catch(e){return null}};
const pad=x=>String(x).padStart(2,'0');
const clock=t=>{const x=Math.round((t||0)*100);return pad(Math.floor(x/6000))+':'+pad(Math.floor(x/100)%60)+'.'+pad(x%100)};

/* ---------- Layout: only the copied card is restyled. The fingerprint comes from the original, so drafts and receipts are unaffected ---------- */
const LOCAL=/^\/(?:Users|private|Volumes|tmp)\//;
const tail=p=>{const t=p.split(/[?#]/)[0].replace(/\/+$/,'').split('/').pop();try{return decodeURIComponent(t)}catch(e){return t}};
const isPic=u=>/\.(?:png|jpe?g|webp|gif|avif|bmp)(?:[?#]|$)/i.test(u||'');
const flat=t=>(t||'').replace(/\s+/g,' ').trim();
const fileTag=(p,t)=>{const e=make('span','file',t||tail(p));e.title=p;return e};
const INLINE=/\*\*(.+?)\*\*|`([^`]+)`|(!?)\[([^\]]*)\]\(([^)\s]+)\)|(\/(?:Users|private|Volumes|tmp)\/[^\s`"'”」）)，。；|]+)/;
function ink(box,s){
  for(let m;(m=INLINE.exec(s));s=s.slice(m.index+m[0].length)){
    if(m.index)box.append(s.slice(0,m.index));
    if(m[1]!==undefined)box.append(ink(make('b'),m[1]));
    else if(m[2]!==undefined)box.append(LOCAL.test(m[2])?fileTag(m[2]):make('code','',m[2]));
    else if(m[5]!==undefined)box.append(fileTag(m[5],(m[3]?"(image) ":'')+(m[4]||tail(m[5]))));
    else box.append(fileTag(m[6]));
  }
  if(s)box.append(s);
  return box;
}
// Prompts: label on the left, text on the right; shot headers, tags and "Sound:" each get their own row
const SHOT=/^((?:镜头|Shot)\s*\d+[A-Za-z]?)\s*(?:[\[［（(]([^\]］）)]{1,24})[\]］）)])?\s*[：:]\s*(.*)$/;
const TAG=/^【([^】]{1,16})】\s*(.*)$/, LAB=/^([^\s，。；：:、！？!?"“”'{}<>@\[\]（）()|]{1,10})[：:]\s*(.*)$/;
const CUT=/^(?:硬切|叠化|淡入|淡出|闪黑|黑场|Cut|Hard cut|Dissolve|Fade in|Fade out|Cut to black)[。.]?$/, REF=/^@(?:图片|视频|音频|图)\d/;
function lines2(box,text){
  let v=null, tagged=false;
  const row=(cls,k,sub)=>{const r=make('div','row '+cls),key=make('div','k',k);v=make('div','v');if(sub)key.append(make('small','',sub));r.append(key,v);box.append(r)};
  const refs=(to,s)=>{for(const x of s.replace(/([。；;])\s*(?=@(?:图片|视频|音频|图)\d)/g,'$1\n').split('\n')){
    const m=/^(@(?:图片|视频|音频|图)\d+)\s*(.*)$/.exec(x);const p=make('p','ref');if(m){p.append(make('span','chip',m[1]));ink(p,' '+m[2])}else ink(p,x);to.append(p)}};
  for(const l of text.split('\n')){
    const s=l.trim();let m;
    if(!s){v=null;tagged=false;continue}
    if(CUT.test(s)){box.append(make('div','cut',s.replace(/[。.]$/,'')));v=null;continue}
    if((m=SHOT.exec(s))){row('shot',m[1],m[2]);tagged=false;if(m[3])v.append(ink(make('p'),m[3]));continue}
    if((m=TAG.exec(s))){row('tag',m[1]);tagged=true;if(m[2])REF.test(m[2])?refs(v,m[2]):v.append(ink(make('p'),m[2]));continue}
    if(REF.test(s)){const to=v||box;refs(to,s);continue}
    if((m=LAB.exec(s))&&!(m[1].length===1&&/\d/.test(m[1]))){
      if(tagged){const p=make('p');p.append(make('b','',m[1]+": "));v.append(ink(p,m[2]));continue}
      row('lab',m[1]);
      if(/^\{.*\}$/.test(m[2]))v.append(make('p','',m[2].slice(1,-1).split(/\}\s*\{/).join(" / ")));
      else if(m[2])v.append(ink(make('p'),m[2]));
      continue;
    }
    (v||box).append(ink(make('p'),s));
  }
  return box;
}
const units=t=>{let n=0;for(const c of t)n+=c.charCodeAt(0)>255?2:1;return n};
// Tables are laid out by real width: fits → a table; doesn't fit → wide cells wrap; still not → each row becomes a card
const fitTable=box=>{
  const t=box.firstElementChild, w=box.clientWidth, over=()=>box.scrollWidth>box.clientWidth+1;
  if(!w||box.fitW===w)return;
  box.fitW=w;box.classList.remove('fits');t.classList.remove('tight','snug','cards');
  if(over())t.classList.add('tight');                 // Wide cells wrap
  if(t.matches('.tight')&&over())t.classList.add('snug'); // Header wraps too
  if(t.dataset.card&&t.matches('.snug')&&over()){t.classList.remove('tight','snug');t.classList.add('cards')}
  box.classList.toggle('fits',!over()); // A long table that fits keeps its header in view
};
const fitter=new ResizeObserver(list=>requestAnimationFrame(()=>{for(const e of list)fitTable(e.target)}));
function dressTable(t){
  if(t.closest('.tbl'))return t;
  const rows=[...t.rows];if(!rows.length)return t;
  const head=[...rows[0].cells].map(c=>flat(c.textContent)), n=Math.max(...rows.map(r=>r.cells.length));
  const plain=rows.every(r=>[...r.cells].every(c=>c.colSpan===1&&c.rowSpan===1));
  const isHead=!!one('thead',t)||[...rows[0].cells].every(c=>c.tagName==='TH');
  const size=c=>Math.max(...(c.innerHTML.includes('<br')?c.innerHTML.split(/<br[^>]*>/).map(x=>x.replace(/<[^>]+>/g,'')):[c.textContent]).map(x=>units(flat(x))));
  const W=rows.map(r=>[...r.cells].map(size));
  for(let i=0;i<n;i++){
    const a=W.map(r=>r[i]||0).sort((x,y)=>x-y), usual=a[Math.floor((a.length-1)*.8)];
    rows.forEach((r,k)=>{
      const c=r.cells[i], w=W[k][i];if(!c)return;
      c.removeAttribute('width');c.style.removeProperty('width');c.style.removeProperty('white-space');c.dataset.h=head[i]||'';
      if(w<=22)c.classList.add('s');
      if(w<=12)c.classList.add('xs');
      if(plain&&w>30&&w>usual*1.6){const d=make('div','odd');d.append(...c.childNodes);d.style.maxWidth=Math.max(8,usual/2+1)+'em';c.append(d)} // An unusually long cell wraps on its own instead of widening the whole column
    });
  }
  t.classList.add('sheet');
  if(n>7)t.classList.add('dense');
  if(n===2&&/^(?:项目|字段|参数|项|Item|Field)$/.test(head[0]))t.classList.add('kv');
  if(plain&&isHead&&n>4)t.dataset.card='1';
  const box=make('div','tbl');t.replaceWith(box);box.append(t);fitter.observe(box);
  t.dataset.rows=rows.length-(isHead?1:0);
  return box;
}
function sheet(rows){
  const cut=r=>r.trim().replace(/^\||\|$/g,'').replace(/\\\|/g,'\u0001').split('|').map(x=>x.replace(/\u0001/g,'|').trim());
  const sep=rows.length>1&&/^\|?[\s:|-]+\|?$/.test(rows[1].trim())&&rows[1].includes('-');
  const t=make('table'), tb=make('tbody');
  if(sep){const h=make('thead'),r=make('tr');for(const c of cut(rows[0]))r.append(ink(make('th'),c));h.append(r);t.append(h)}
  for(const l of rows.slice(sep?2:0)){const r=make('tr');for(const c of cut(l))r.append(ink(make('td'),c));tb.append(r)}
  t.append(tb);const hold=make('div');hold.append(t);dressTable(t);return hold.firstChild;
}
const isMd=t=>/^\s*\|.+\|\s*$/m.test(t)&&/^\s*\|[\s:|-]*-{2,}/m.test(t)||/^#{1,6}\s/m.test(t)||/^```/m.test(t)||(t.match(/\*\*[^*\n]+\*\*/g)||[]).length>1;
const isArt=t=>/[│┌└├─┼╭╰]/.test(t)||(t.match(/\S {4,}\S/g)||[]).length>4;
function slip(raw){
  const box=make('div','slip'), copyBtn=btn("Copy text",async()=>{
    try{await navigator.clipboard.writeText(raw.trim());copyBtn.textContent="Copied"}catch(e){copyBtn.textContent="Copy failed"}
    setTimeout(()=>{copyBtn.textContent="Copy text"},1400)},'plain copy');
  if(isArt(raw)&&!isMd(raw))box.append(make('pre','art',raw));else lines2(box,raw);
  box.prepend(copyBtn);
  return box;
}
// Markdown: tables become real tables, sections fold to one line (with a line of story) until clicked
function paper(raw){
  const L=raw.replace(/\r/g,'').split('\n'), box=make('div','paper');
  const count=k=>{let f=false,c=0;for(const l of L){if(/^\s*```/.test(l))f=!f;else if(!f&&new RegExp('^#{'+k+'}\\s').test(l))c++}return c};
  const foldAt=count(3)>=3?3:count(2)>=4&&!count(3)?2:99;
  let into=box, list=null, i=0;
  const level=l=>/^(#{1,6})\s/.exec(l)?.[1].length||0;
  while(i<L.length){
    const s=L[i].trim();let m;
    if((m=/^(`{3,}|~{3,})/.exec(s))){
      const f=m[1],buf=[];i++;while(i<L.length&&!L[i].trim().startsWith(f))buf.push(L[i++]);i++;
      into.append(slip(buf.join('\n')));list=null;continue;
    }
    if(!s||/^(?:-{3,}|\*{3,}|_{3,})$/.test(s)){list=null;i++;continue}
    if((m=/^(#{1,6})\s+(.*)$/.exec(s))){
      const lv=m[1].length;list=null;
      if(lv===foldAt){
        const d=make('details','part'),q=make('summary');ink(q,m[2]);
        let e=i+1;while(e<L.length&&!(level(L[e])&&level(L[e])<=lv))e++;
        const g=/【这一段讲什么】\s*([^\n]+)/.exec(L.slice(i+1,e).join('\n'));if(g)q.append(make('span','gist',g[1]));
        d.append(q);box.append(d);into=d;
      }else{
        if(lv<foldAt)into=box;
        into.append(ink(make(lv<=2?'h4':'h5'),m[2]));
      }
      i++;continue;
    }
    if(s.startsWith('|')&&s.length>2){const buf=[];while(i<L.length&&L[i].trim().startsWith('|'))buf.push(L[i++]);into.append(sheet(buf));list=null;continue}
    if((m=/^(?:[-*+]|(\d+)[.、)])\s+(.*)$/.exec(s))){
      const tag=m[1]?'ol':'ul';
      if(!list||list.tagName!==tag.toUpperCase()){list=make(tag);if(m[1])list.start=Number(m[1]);into.append(list)}
      list.append(ink(make('li'),m[2]));i++;continue;
    }
    if((m=/^>\s?(.*)$/.exec(s))){into.append(ink(make('blockquote'),m[1]));list=null;i++;continue}
    into.append(ink(make('p'),s));list=null;i++;
  }
  return box;
}
// Scripts: scenes, action, dialogue (with translation) and shooting notes each get their own look. Every word is kept, only laid out
const SCENE=/^(S\d+[A-Z]?|第\s*[一二三四五六七八九十百\d]+\s*[场幕]|场\s*\d+|Scene\s*\d+[A-Z]?|INT(?=\.)|EXT(?=\.))(?=[\s·：:、.．—-]|$)[\s·：:、.．—-]*(.*)$/;
const SAID=/^(?:\*\*)?((?:[A-Z][A-Za-z'.-]*)(?: [A-Z][A-Za-z'.-]*){0,2}|[^\s：:（(,，。！？；、“”\"'|#*>\-]{1,8})(?:\*\*)?\s*(（[^）]{1,40}）|\([^)]{1,40}\))?(?:\*\*)?\s*[：:]\s*(?:\*\*)?\s*(.+)$/;
const ASIDE=/^(?:怎么拍|拍法|机位|镜头|声音|音效|音乐|画面|字幕|转场|备注|说明|道具|光|How to shoot|Camera|Shot|Sound|SFX|Music|Transition|Note|Notes|Lighting|Props)$/, YOURS=/拍板|待你|要你|请你|你来定|你定|替你|不同意|行不行|二选一|选哪|[Yy]our call|[Yy]ou decide|[Ww]hich one/;
const roman=s=>/[A-Za-z]/.test(s)&&!/[\u3400-\u9fff]/.test(s);

const TALE=/^(?:剧情|故事|正文|这一场|Story|Action|Scene)$/i, SCRIPTY=/剧情|剧本|故事|plot|screenplay|script|story/i;
function scriptOf(t,title=''){
  const n={}, cast={}, L=t.split('\n');
  for(const l of L){const m=/^(#{1,4})\s+(.+)$/.exec(l.trim());if(m&&SCENE.test(m[2]))n[m[1].length]=(n[m[1].length]||0)+1}
  const lv=Number(Object.keys(n).sort((a,b)=>n[b]-n[a])[0]||0);if(!lv||n[lv]<2)return null;
  L.forEach((l,i)=>{const m=SAID.exec(l.trim());if(m&&!ASIDE.test(m[1]))cast[m[1]]=(cast[m[1]]||0)+(roman(L[i+1]||'')?2:1)});
  const names=new Set(Object.keys(cast).filter(k=>cast[k]>1));
  const tales=L.filter(l=>TALE.test(/^#{2,6}\s+(.+)$/.exec(l.trim())?.[1]||'')).length;
  return [...names].reduce((a,k)=>a+cast[k],0)>3||tales>1||SCRIPTY.test(title)?{lv,names}:null;
}
// Text before the first scene: each heading folds with half a line of content; anything asking for your call stays open
const naked=t=>t.replace(/[^\p{L}\p{N}]/gu,'');
function fore(raw,title){
  const box=make('section','fore'), L=raw.split('\n');box.dataset.name="Before scene one";
  const heads=L.map((l,i)=>/^#{1,6}\s/.test(l.trim())?i:-1).filter(i=>i>=0), put=(to,a,b)=>{const t=L.slice(a,b).join('\n');if(t.trim())to.append(...paper(t).childNodes)};
  put(box,0,heads[0]??L.length);
  heads.forEach((h,k)=>{
    const name=L[h].trim().replace(/^#+\s+/,'');let end=heads[k+1]??L.length;
    if(!k&&(flat(title).includes(flat(name))||/^#\s/.test(L[h].trim())&&naked(name).includes(naked(title.split(' · ')[0])))){const same=ink(make('h4'),name);same.hidden=true;box.append(same);put(box,h+1,end);return}
    if(/^(?:一句话|题记|logline|epigraph)/i.test(name)&&flat(L.slice(h+1,end).join('')).length<200){const same=make('h4','',name);same.hidden=true;box.append(same);const was=box.children.length;put(box,h+1,end);for(const e of [...box.children].slice(was))e.classList.add('pitch');return}
    if(YOURS.test(name)){const was=box.children.length;box.append(ink(make('h4'),name));put(box,h+1,end);for(const e of [...box.children].slice(was))e.classList.add('ask');return}
    let ask=end;for(let i=end-1;i>h;i--){const s=L[i].trim();if(!s)continue;if(YOURS.test(s))ask=i;else break}
    const d=make('details','part'), q=make('summary'), body=L.slice(h+1,ask).join('\n');d.dataset.name=name;ink(q,name);d.open=/^先[看读]|^Read first/i.test(name)||flat(body).length<110&&!/^\s*[|`]/m.test(body);
    const first=flat(L.slice(h+1,ask).find(s=>s.trim())||'').replace(/[*`#>]/g,'');if(first)q.append(make('span','gist',first));
    d.append(q);put(d,h+1,ask);if(d.children.length>1)box.append(d);else box.append(ink(make('h5'),name));
    const was=box.children.length;put(box,ask,end);for(const e of [...box.children].slice(was))e.classList.add('ask');
  });
  return box;
}

function factsOf(L){
  const f={}, cut=l=>l.trim().replace(/^\||\|$/g,'').split('|').map(x=>flat(x.replace(/[*`]/g,'')));let head=null;
  for(const l of L){
    if(!/^\s*\|/.test(l)){head=null;continue}
    const c=cut(l);if(!head){head=c;continue}
    const m=SCENE.exec(c[0]);if(!m)continue;
    const no=m[1].replace(/\s+/g,''), at=re=>c[head.findIndex(h=>re.test(h))]||'', t=/(?:(\d+)\s*(?:分|min))?\s*(?:(\d+(?:\.\d+)?)\s*(?:秒|sec|s))?/i.exec(at(/时长|多长|秒|duration|seconds/i)), secs=t?(Number(t[1])||0)*60+(Number(t[2])||0):0;
    if(f[no]||!secs&&!at(/讲什么|剧情|内容|story|summary/i))continue;
    f[no]={secs,shots:parseInt(at(/镜数|几镜|shots/i))||0,what:at(/讲什么|剧情|内容|story|summary/i)};
  }
  return f;
}
function play(raw,{lv,names},title){
  const box=make('div','book'), toc=make('nav','scenes'), body=make('div','script'), L=raw.replace(/\r/g,'').split('\n');
  toc.setAttribute('aria-label',"Scenes");box.append(toc,body);
  const head=l=>{const m=/^(#{1,6})\s+(.*)$/.exec(l.trim());return m&&m[1].length<=lv?m[2].trim():''};
  let i=L.findIndex(l=>SCENE.test(head(l)));const facts=factsOf(L.slice(0,i));
  if(L.slice(0,i).join('').trim())body.append(fore(L.slice(0,i).join('\n'),title));
  while(i<L.length){
    const h=head(L[i]), m=SCENE.exec(h), sec=make('section','scene'), slug=make('h3','slug'), plate=make('div','stuck'), slate=make('div','slate');slate.append(plate);i++;
    if(m){sec.dataset.no=m[1].replace(/\s+/g,/[\u3400-\u9fff]/.test(m[1])?'':' ');sec.dataset.name=m[2];slug.append(make('b','',m[1]));if(m[2])slug.append(ink(make('span'),' '+m[2]))}
    else{sec.dataset.name=h;ink(slug,h)}
    plate.append(slug);sec.append(slate);body.append(sec);let to=sec, plain=0; 
    while(i<L.length&&!head(L[i])){
      if(!L[i].trim()){i++;continue}
      const g=[], fence=/^(`{3,}|~{3,})/.exec(L[i].trim())?.[1];
      if(fence){do g.push(L[i++]);while(i<L.length&&!L[i].trim().startsWith(fence));if(i<L.length)g.push(L[i++])}
      else while(i<L.length&&L[i].trim()&&!head(L[i]))g.push(L[i++]);
      const h2=/^#{2,6}\s+(.+)$/.exec(g[0].trim())?.[1];
      if(h2){ 
        g.shift();
        if(TALE.test(h2)){const t=make('h5','tale',h2);t.hidden=true;sec.append(t);to=sec}
        else if(ASIDE.test(h2)||/^(?:怎么拍|拍法|镜头|分镜|声音|camera|shots|sound)/i.test(h2)){to=make('details','how');to.append(make('summary','',h2));sec.append(to)}
        else{to=sec;sec.append(ink(make('h5'),h2))}
        if(!g.length)continue;
      }
      if(fence||/^(?:\||>|[-*+]\s|\d+[.、)]\s|-{3,}$)/.test(g[0].trim())){to.append(...paper(g.join('\n')).childNodes);continue}
      if(to!==sec){for(const l of g)to.append(ink(make('p'),l.trim()));continue}
      let into=null;
      for(const l of g){
        const s=l.trim(), q=SAID.exec(s);
        if(q&&ASIDE.test(q[1])){const d=make('details','how');d.append(make('summary','',q[1]),ink(make('p'),q[3]));sec.append(d);into=d;continue}
        if(q&&names.has(q[1])){const row=make('div','line'),who=make('span','who',q[1]);into=make('div','talk');if(q[2])who.append(make('small','',q[2]));into.append(ink(make('p'),q[3]));row.append(who,into);sec.append(row);continue}
        const p=ink(make('p'),s);if(roman(s)&&/[\u3400-\u9fff]/.test(raw)&&(into||sec.children.length>1))p.className='en';
        else if(!plain++&&/^(?:（.*）|\(.*\))$/.test(s))p.className='where';
        (into||sec).append(p);
      }
    }
    if(m){
      const f=facts[sec.dataset.no]||{}, w=flat(one('.where',sec)?.textContent), t=/约?\s*(?:(\d+)\s*(?:分|min))?\s*(\d+(?:\.\d+)?)\s*(?:秒|sec|s)/i.exec(w), n=/(\d+)\s*(?:(?:个)?镜|shots?)/i.exec(w);
      const secs=f.secs||(t?(Number(t[1])||0)*60+Number(t[2]):0), shots=f.shots||(n?Number(n[1]):0);
      if(secs)sec.dataset.secs=secs;if(shots)sec.dataset.shots=shots;if(f.what)sec.dataset.what=f.what;
      const len=[secs?(secs>=60?Math.floor(secs/60)+" min "+(secs%60?String(secs%60).padStart(2,'0')+" sec":''):secs+" sec").trim():'',shots?shots+" shots":''].filter(Boolean).join(" ");
      if(len)slug.after(make('small','',len));if(f.what)plate.append(make('em','',f.what));
    }
  }
  return box;
}
const MEDIA='img,video,audio', hasMedia=n=>n.matches(MEDIA)||!!one(MEDIA,n);
// Story = starts with "Story:" or sits under a short heading such as "Story"
const STORY=/^(?:[一二三四五六七八九十\d]+[、.．]\s*)?(?:剧情|故事|梗概|一口气顺下来|这一?[段场集]讲|Story|Synopsis|Logline)[^，。；：:]{0,12}[：:]/, STORYHEAD=/剧情|故事|剧本|台词|梗概|讲什么|Story|Script|Synopsis|Logline/, ASK=/拍板|待你|要你|请你|你来定|你定|行不行|二选一|选哪|[Yy]our call|[Yy]ou decide|[Ww]hich one/;
const CONTROL='.decision-box,.quick-row,.clip-picks,textarea,button';
function dress(card){
  const rich=!!one(MEDIA,card);card.classList.add(rich?'rich':'read');
  for(const im of all('img',card)){im.loading='lazy';im.decoding='async'}
  const title=crews.bare(nameOf(card),flat(card.dataset.crewName||'')), typeset=t=>{const k=scriptOf(t,title);return k?play(t,k,title):isMd(t)?paper(t):null};
  for(const p of all('pre',card)){const t=p.textContent;if(t.trim())p.replaceWith(typeset(t)||slip(t))}
  for(const e of all('[style*="pre-wrap"]',card)){if(e.matches('textarea')||e.children.length||!e.textContent.trim())continue;const n=typeset(e.textContent);if(n)e.replaceWith(n)} // A whole script pasted in as one block gets typeset too
  for(const t of all('table',card))dressTable(t);
  for(const p of all('.desc',card))if(!p.children.length&&(p.textContent.match(/[①-⑳]/g)||[]).length>1){const x=p.textContent.split(/(?=[①-⑳])/);p.replaceChildren(x[0],...x.slice(1).map(t=>make('span','nth',t)))} 
  for(const c of all('code',card)){const t=c.textContent.trim();if(LOCAL.test(t))c.replaceWith(fileTag(t))}

  // An image with its caption is one unit; two or more side by side become a grid; click for the original
  const unitOf=im=>{let n=im;for(let p;(p=n.parentElement)&&!(n.matches('figure')&&flat(p.textContent)===flat(n.textContent))&&p!==card&&!p.matches('details,main')&&all(MEDIA,p).length===1&&flat(p.textContent).length<700&&!one('h1,h2,h3,.decision-box',p);)n=p;return n};
  for(const im of all('img,video',card))unitOf(im).classList.add('unit');
  const loose=(p,us)=>us.length>=2&&!p.matches('.card,details')&&us.length>=p.children.length*.6&&!one(':scope>h1,:scope>h2,:scope>h3,:scope>.slip,:scope>.paper',p);
  for(const p of new Set(all('.unit',card).map(u=>u.parentElement))){
    const us=[...p.children].filter(e=>e.matches('.unit')), pics=us.filter(u=>one('img',u)||u.matches('img'));
    if(loose(p,us)&&pics.length===us.length){p.classList.add('pics');p.classList.toggle('many',us.length>3);p.style.setProperty('--n',Math.min(3,us.length))}
    else if(loose(p,us)&&!pics.length)p.classList.add('vids');
    else for(let k=0;k<us.length;){ // Three or more images in a row inside the text are gridded as well
      const run=[us[k]];while(run.at(-1).nextElementSibling&&us.includes(run.at(-1).nextElementSibling))run.push(run.at(-1).nextElementSibling);
      if(run.length>2&&run.every(u=>pics.includes(u))){const g=make('div','pics'+(run.length>3?' many':''));g.style.setProperty('--n',3);run[0].before(g);g.append(...run)}
      k+=run.length;
    }
  }

  // Text: story and questions stay open, other long notes show two lines; "picture only" folds them all
  let wordy=0;
  const more=(el,label)=>{const b=btn(label||"More",()=>{const on=el.classList.toggle('open');b.textContent=on?"Less":label||"More"},'more');b.dataset.kind='txt';el.after(b)};
  const walk=(n,head)=>{
    for(const e of [...n.children]){
      if(e.matches(CONTROL)||e.matches('summary,br,hr,.more,.copy')||one(CONTROL,e)&&!hasMedia(e)&&!one('.slip',e)&&!e.matches('.slip,.paper'))continue;
      if(/^H[1-6]$/.test(e.tagName)){head=e.textContent;e.classList.add('head');continue}
      if(e.matches('.unit')){
        for(const c of all('p,div,figcaption,span,b',e))if(!hasMedia(c)&&c.parentElement.closest('.unit')===e&&!c.closest('details,.slip,.paper,.tbl')&&flat(c.textContent).length>64&&!c.parentElement.closest('.cap')&&!one(CONTROL,c)){c.classList.add('cap');c.title="Click to open or close";c.onclick=ev=>{if(!ev.target.closest('a'))c.classList.toggle('open')}}
        for(const d of all('details',e))if(!hasMedia(d)){d.dataset.kind='txt';wordy++}
        [...e.children].filter(c=>!hasMedia(c)&&!c.matches('details,.more,'+CONTROL)&&!one(CONTROL,c)&&flat(c.textContent)).forEach((c,k)=>{if(k){c.dataset.kind='txt';wordy++}else c.classList.add('lead')});
        continue;
      }
      if(hasMedia(e)){walk(e,e.matches('details')?one('summary',e)?.textContent||head:head);continue}
      const t=flat(e.textContent);if(!t)continue;
      e.dataset.kind='txt';if(t.length>60)wordy++;
      if(!rich||e.matches('details,.brief'))continue;
      if(e.matches('.tbl')){
        const rows=Number(one('table',e)?.dataset.rows)||0;
        if(rows>3){const d=make('details','drawer sheetbox'),q=make('summary','',(/分镜|镜头|怎么拍/.test(head||'')?"Shot list":"Table")+' · '+rows+" rows");d.dataset.kind='txt';e.before(d);d.append(q,e);delete e.dataset.kind}
        continue;
      }
      if(e.matches('.slip,.paper')){
        if(t.length>400){const d=make('details','drawer'),q=make('summary','',(/提示词/.test(head||'')?"Prompts":"Full text")+' · '+(t.length>999?(t.length/1000).toFixed(1)+"k characters":t.length+" characters"));d.dataset.kind='txt';e.before(d);d.append(q,e);delete e.dataset.kind}
        continue;
      }
      if(STORY.test(t)||flat(head).length<=18&&STORYHEAD.test(head||'')){e.classList.add('story');continue}
      if(t.length>130&&!ASK.test(t)){e.classList.add('brief');more(e)}
    }
  };
  if(rich)walk(card,'');else all('h2,h3:not(.slug)',card).forEach(h=>h.classList.add('head'));
  // A heading with nothing but text under it folds with the text in "picture only"
  for(const h of all('.head',card)){if(!rich)break;let e=h,pic=false;while((e=e.nextElementSibling)&&!e.matches('.head'))if(hasMedia(e)){pic=true;break}if(!pic)h.dataset.kind='txt'}
  card.dataset.wordy=wordy;
  return card;
}


/* ==========================================================================
   Light, pen, curtain
   The UI has no colour of its own: background and highlights come from the frame on screen. The only red is the director's pen.
   ========================================================================== */
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const calm=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
const NS='http://www.w3.org/2000/svg';
const sv=(tag,at={},...kids)=>{const e=document.createElementNS(NS,tag);for(const k in at)e.setAttribute(k,at[k]);e.append(...kids);return e};
const icon=(...d)=>{const s=sv('svg',{viewBox:'0 0 20 20',class:'ic','aria-hidden':'true'});for(const x of d)s.append(sv('path',{d:x}));return s};


let glow=make('canvas','glow');const veil=make('div','veil');
const spot=make('canvas');spot.width=64;spot.height=36;const sp=spot.getContext('2d');
const eye=make('canvas');eye.width=24;eye.height=14;
const ey=eye.getContext('2d',{willReadFrequently:true});
const oklab=(r,g,b)=>{
  const f=x=>(x/=255)<=.04045?x/12.92:((x+.055)/1.055)**2.4, R=f(r),G=f(g),B=f(b);
  const l=Math.cbrt(.4122214708*R+.5363325363*G+.0514459929*B), m=Math.cbrt(.2119034982*R+.6806995451*G+.1073969566*B), s=Math.cbrt(.0883024619*R+.2817188376*G+.6299787005*B);
  return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s];
};
const fromLch=(L,C,h)=>{ 
  const a=C*Math.cos(h*Math.PI/180),b=C*Math.sin(h*Math.PI/180),l=(L+.3963377774*a+.2158037573*b)**3,m=(L-.1055613458*a-.0638541728*b)**3,s=(L-.0894841775*a-1.291485548*b)**3;
  return [4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s].map(v=>Math.max(0,v)); 
};
// Read a frame: brightness, contrast, dominant hue, chroma. The more colourful an area, the more it counts
function meter(src){
  ey.drawImage(src,0,0,24,14);
  const d=ey.getImageData(0,0,24,14).data;let L=0,L2=0,a=0,b=0,w=0,C=0;
  for(let i=0;i<d.length;i+=4){const [l,x,y]=oklab(d[i],d[i+1],d[i+2]),c=Math.hypot(x,y),k=c*c+.0004;L+=l;L2+=l*l;a+=x*k;b+=y*k;w+=k;C+=c}
  const n=d.length/4;L/=n;a/=w;b/=w;
  return {l:L,dev:Math.sqrt(Math.max(0,L2/n-L*L)),c:Math.hypot(a,b),h:(Math.atan2(b,a)*180/Math.PI+360)%360,mean:C/n};
}

const hue={h:70,c:.02};
const neutralLight=document.documentElement.dataset.ambient==='off';
const tint=src=>{if(neutralLight)return;try{
  const m=meter(src), c=clamp(m.c*1.2,.014,.115), turn=Math.abs((m.h-hue.h+540)%360-180);if(m.l<.02||turn*Math.max(c,hue.c)<.45&&Math.abs(c-hue.c)<.012)return;
  hue.h=m.h;hue.c=c;const s=document.body.style;s.setProperty('--h',m.h.toFixed(1));s.setProperty('--c',c.toFixed(4));
}catch(e){}};

const lamp=(()=>{
  if(neutralLight)return {gl:false,kick(){},power(){}};
  const V=`#version 300 es
in vec2 a;out vec2 u;void main(){u=a*.5+.5;gl_Position=vec4(a,0,1);}`, H=`#version 300 es
precision highp float;precision highp int;in vec2 u;out vec4 o;`;
  
  const MIX=H+`uniform sampler2D was,now;uniform float slow,fast;void main(){vec3 a=texture(was,u).rgb,b=texture(now,vec2(u.x,1.-u.y)).rgb;b*=b;
    float d=smoothstep(.05,.28,distance(sqrt(a),sqrt(b)));o=vec4(mix(a,b,mix(slow,fast,d)),1);}`;
  const BLUR=H+`uniform sampler2D t;uniform vec2 d;void main(){vec3 c=texture(t,u).rgb*.1633;float w=.1633;
    for(int i=1;i<5;i++){float f=float(i),k=.1633*exp(-f*f*.14);c+=(texture(t,u+d*f).rgb+texture(t,u-d*f).rgb)*k;w+=2.*k;}o=vec4(c/w,1);}`;
  
  const OUT=H+`uniform sampler2D near_,far_;uniform vec4 box;uniform vec3 room;uniform vec2 size;uniform float open,gain,seed;
    uvec3 pcg(uvec3 v){v=v*1664525u+1013904223u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;v^=v>>16u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;return v;}
    void main(){
      vec2 p=vec2(u.x,1.-u.y),lo=box.xy,hi=box.xy+box.zw,q=clamp(p,lo,hi),px=2./size;
      if(open<.004&&all(greaterThan(p,lo+px))&&all(lessThan(p,hi-px))){o=vec4(0,0,0,1);return;}
      float dist=length((p-q)*vec2(size.x/size.y,1.));vec2 e=(q-lo)/box.zw;
      vec2 at=mix(e,vec2(.5),min(.42,dist*.8));at.y=1.-at.y;
      vec3 leak=mix(texture(near_,at).rgb,texture(far_,at).rgb,smoothstep(0.,.16,dist))*(.055+.62*exp(-dist*7.5)+.2*exp(-dist*2.2));
      vec2 w=vec2(p.x-.5,p.y);vec3 calm=texture(far_,vec2(.5+w.x*.45,.62-p.y*.2)).rgb*(.05+.2*exp(-dot(w,w)*2.4));
      vec3 c=max(room+mix(leak,calm,open)*gain,0.);c=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));
      vec3 r=vec3(pcg(uvec3(gl_FragCoord.xy,uint(seed))))/4294967295.;
      float g=r.x+r.y-1.;
      c+=g*(.007+.030*dot(c,vec3(.3,.5,.2)))+(r.yzx-r.zxy)/255.;
      o=vec4(c,1);
    }`;
  let g=null,P={},T={},buf=0,dead=false,raf=0,last=0,till=0,slow=.35,fast=.07,open=1,power=1,seed=1,fresh_=false,box=[.1,.1,.8,.7],first=true;
  const prog=f=>{const p=g.createProgram();for(const [k,s] of [[g.VERTEX_SHADER,V],[g.FRAGMENT_SHADER,f]]){const x=g.createShader(k);g.shaderSource(x,s);g.compileShader(x);g.attachShader(p,x)}
    g.bindAttribLocation(p,0,'a');g.linkProgram(p);if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(p)||"Could not compile the shader");
    const u={};for(let i=g.getProgramParameter(p,g.ACTIVE_UNIFORMS);i--;){const n=g.getActiveUniform(p,i).name;u[n]=g.getUniformLocation(p,n)}return {p,u}};
  const tex=float=>{const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);if(float!==null)float?g.texImage2D(g.TEXTURE_2D,0,g.RGBA16F,64,36,0,g.RGBA,g.HALF_FLOAT,null):g.texImage2D(g.TEXTURE_2D,0,g.RGBA8,64,36,0,g.RGBA,g.UNSIGNED_BYTE,null);
    for(const [k,v] of [[g.TEXTURE_MIN_FILTER,g.LINEAR],[g.TEXTURE_MAG_FILTER,g.LINEAR],[g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE]])g.texParameteri(g.TEXTURE_2D,k,v);
    if(float===null)return {t};const f=g.createFramebuffer();g.bindFramebuffer(g.FRAMEBUFFER,f);g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,t,0);return {t,f}};
  function init(){
    const fl=!!(g.getExtension('EXT_color_buffer_float')||g.getExtension('EXT_color_buffer_half_float'));
    P={mix:prog(MIX),blur:prog(BLUR),out:prog(OUT)};T={now:tex(null),a:tex(fl),b:tex(fl),x:tex(fl),near:tex(fl),far:tex(fl)};
    const v=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,v);g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),g.STATIC_DRAW);g.enableVertexAttribArray(0);g.vertexAttribPointer(0,2,g.FLOAT,false,0,0);
    g.disable(g.DITHER);first=true;dead=false;
  }
  try{g=glow.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,failIfMajorPerformanceCaveat:true});const x=g?.getExtension('WEBGL_debug_renderer_info');if(x&&/swiftshader|llvmpipe|software|basic render/i.test(g.getParameter(x.UNMASKED_RENDERER_WEBGL))){g.getExtension('WEBGL_lose_context')?.loseContext();g=null;glow=make('canvas','glow')}if(g)init()}catch(e){console.warn("Switched to the canvas light",e.message);g=null}
  if(g){
    glow.addEventListener('webglcontextlost',e=>{e.preventDefault();dead=true;cancelAnimationFrame(raf);raf=0});
    glow.addEventListener('webglcontextrestored',()=>{try{init();fresh_=true;kick(600)}catch(e){}});
  }
  const flat2=!g&&(()=>{glow.width=48;glow.height=27;return glow.getContext('2d')})();
  const pass=(p,to,tx)=>{g.useProgram(p.p);g.bindFramebuffer(g.FRAMEBUFFER,to?to.f:null);g.viewport(0,0,to?64:glow.width,to?36:glow.height);let i=0;for(const [n,t] of tx){g.activeTexture(g.TEXTURE0+i);g.bindTexture(g.TEXTURE_2D,t.t);g.uniform1i(p.u[n],i++)}};
  const paint=()=>g.drawArrays(g.TRIANGLES,0,3);
  const soft=(from,to,r)=>{const p=P.blur;pass(p,T.x,[['t',from]]);g.uniform2f(p.u.d,r/64,0);paint();pass(p,to,[['t',T.x]]);g.uniform2f(p.u.d,0,r/36);paint()};
  function render(dt){
    if(fresh_){g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,T.now.t);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,spot);fresh_=false}
    const [was,to]=buf?[T.b,T.a]:[T.a,T.b];buf^=1;
    pass(P.mix,to,[['was',was],['now',T.now]]);g.uniform1f(P.mix.u.slow,first?1:1-Math.exp(-dt/slow));g.uniform1f(P.mix.u.fast,first?1:1-Math.exp(-dt/fast));paint();first=false;
    soft(to,T.near,1);soft(T.near,T.far,1.7);soft(T.far,T.far,2.6);
    const r=aim(), want=r?0:1, k=calm()?1:1-Math.exp(-dt/.11);open+=(want-open)*k;if(Math.abs(open-want)<.004)open=want;else till=Math.max(till,last+90);
    if(r)box=[r[0]/innerWidth,r[1]/innerHeight,Math.max(.001,r[2]/innerWidth),Math.max(.001,r[3]/innerHeight)];
    const u=P.out.u;pass(P.out,null,[['near_',T.near],['far_',T.far]]);
    g.uniform4fv(u.box,box);g.uniform3fv(u.room,fromLch(.142,hue.c*.3,hue.h));g.uniform2f(u.size,glow.width,glow.height);g.uniform1f(u.open,open);
    g.uniform1f(u.gain,(1-Number(getComputedStyle(veil).opacity))*2.1*power);g.uniform1f(u.seed,seed=calm()?1:seed%997+1);paint();
  }
  function loop(now){
    raf=0;if(dead)return;
    const dt=Math.min(.1,(now-last)/1000||.016);
    if(now-last>(now<till?14:38)){last=now;render(dt)} 
    if(now<till)raf=requestAnimationFrame(loop);
  }
  const kick=ms=>{if(!g||dead)return;till=Math.max(till,performance.now()+ms);if(!raf)raf=requestAnimationFrame(loop)};
  return {gl:!!g,kick,flat:flat2,
    
    feed(ms){fresh_=true;[slow,fast]=ms?[ms/3600,ms/3600]:[.3,.055];kick(ms?ms*1.5+80:260)},
    power(v){power=v;kick(60)},
    fit(){if(!g)return;const w=innerWidth,h=innerHeight;if(glow.width!==w||glow.height!==h){glow.width=w;glow.height=h}kick(80)}};
})();

let aim=()=>null;
const dim=(()=>{const c=make('canvas');c.width=12;c.height=7;const x=c.getContext('2d');x.imageSmoothingQuality='high';return x})(); 

const shine=(src,mix=.35)=>{if(neutralLight)return;try{
  if(typeof src==='function')src(sp,64,36);else sp.drawImage(src,0,0,64,36);
  if(lamp.gl)lamp.feed();else{dim.drawImage(spot,0,0,12,7);const f=lamp.flat;f.globalAlpha=mix;f.drawImage(dim.canvas,0,0,12,7,-2,-1,52,29);f.globalAlpha=1}
}catch(e){}};
let fading=0;const snap=make('canvas');snap.width=96;snap.height=54;
// New picture: the light crossfades, no flash. For video, wait until the frame is painted, grab it once and reuse the grab
function shineTo(src,ms=700){
  if(neutralLight)return;
  const id=++fading;
  if(src.tagName==='VIDEO'){setTimeout(()=>{if(id!==fading)return;try{snap.getContext('2d').drawImage(src,0,0,96,54);shineTo(snap,ms)}catch(e){}},120);return}
  if(lamp.gl){try{sp.drawImage(src,0,0,64,36);lamp.feed(calm()?1:ms)}catch(e){}}
  else{const n=calm()?1:Math.round(ms/16), step=k=>{if(id!==fading)return;shine(src,k>=n?1:3.2/n);if(k<n)requestAnimationFrame(()=>step(k+1))};step(1)}
  tint(src);
}
const fitGlow=()=>{if(neutralLight)return;if(lamp.gl)return lamp.fit();const k=Math.max(innerWidth/96,innerHeight/54)*1.12;glow.style.transform=`translate(-50%,-50%) scale(${k.toFixed(2)})`};
glow.classList.toggle('gl',lamp.gl);veil.classList.toggle('gl',lamp.gl);
{ 
  const c=make('canvas');c.width=c.height=128;const x=c.getContext('2d'),d=x.createImageData(128,128);let s=20261231;
  for(let i=0;i<d.data.length;i+=4){s=Math.imul(s^s>>>15,2246822519)+i|0;const v=(s>>>24)>127?255:0;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=(s>>>8&255)*.04}
  x.putImageData(d,0,0);document.documentElement.style.setProperty('--grain',`url(${c.toDataURL()})`);
}
// The glow follows the pointer: a button is lit right under it
document.addEventListener('pointermove',e=>{
  const b=e.target.closest?.('button,.actionlink');if(!b||e.pointerType==='touch')return;
  const r=b.getBoundingClientRect();b.style.setProperty('--x',(e.clientX-r.left).toFixed(0)+'px');b.style.setProperty('--y',(e.clientY-r.top).toFixed(0)+'px');
},{passive:true});

/* ---------- Pen: grease pencil, thick when slow, thin when fast ---------- */
function brush(pts,w=4,wet=false){
  if(pts.length<2)return '';
  const P=pts.map((p,i)=>{const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)];return [(a[0]+p[0]*2+b[0])/4,(a[1]+p[1]*2+b[1])/4]});
  const L=[],R=[];let k=w;
  P.forEach((p,i)=>{
    const a=P[Math.max(0,i-1)],b=P[Math.min(P.length-1,i+1)],dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy)||1;
    k+=(w*clamp(1.32-d*.02/(w/4),.66,1.22)-k)*.3;
    const taper=Math.min(1,(i+2.2)/3,wet?1:((P.length-i+.3)/6.5)**.8)*(1+.3*Math.exp(-i/2.4)), nx=-dy/d*k/2*taper, ny=dx/d*k/2*taper;
    L.push([p[0]+nx,p[1]+ny]);R.push([p[0]-nx,p[1]-ny]);
  });
  return 'M'+[...L,...R.reverse()].map(p=>p[0].toFixed(1)+' '+p[1].toFixed(1)).join('L')+'Z';
}
const along=(...pts)=>{const out=[];for(let i=1;i<pts.length;i++){const [a,b]=[pts[i-1],pts[i]],n=Math.max(3,Math.round(Math.hypot(b[0]-a[0],b[1]-a[1])/3));for(let k=i>1?1:0;k<=n;k++)out.push([a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n])}return out};
// ○ keep  △ fine for now  × retake: each drawn stroke by stroke, not an icon
function sign(kind,x,y,rx,ry=rx,s=1){
  if(kind==='no')return [along([x-rx*.86,y-ry*.9],[x+rx*.08,y+ry*.1],[x+rx*.94,y+ry*.82]),along([x+rx*.88,y-ry*.94],[x-rx*.02,y-ry*.02],[x-rx*.92,y+ry*.9])];
  if(kind==='so')return [along([x+rx*.06,y-ry*1.02],[x-rx*.98,y+ry*.78],[x+rx*1.02,y+ry*.74],[x-rx*.1,y-ry*1.1])];
  const out=[];for(let i=0;i<=56;i++){const u=i/56,t=-2.3+u*7.2,k=1.04+.03*Math.sin(2*t+s)+.018*Math.sin(5*t+s*2)-.1*u;out.push([x+rx*k*Math.cos(t),y+ry*k*Math.sin(t)])}
  return [out];
}

function scrawl(g,strokes,w=4,ms=420){
  g.replaceChildren();const id=g.pen=(g.pen||0)+1;
  const ps=strokes.map(s=>{const p=sv('path');g.append(p);return [p,s]});
  if(!ms||calm()||document.hidden){for(const [p,s] of ps)p.setAttribute('d',brush(s,w));return}
  const n=ps.length, up=n>1?.14:0, one_=(1-up*(n-1))/n;let t0=0;
  const go=t=>{
    if(g.pen!==id)return;t0=t0||t-16;const u=clamp((t-t0)/ms,0,1);
    ps.forEach(([p,s],i)=>{const k=clamp((u-i*(one_+up))/one_,0,1);if(!k)return;const m=Math.max(2,Math.ceil(s.length*(1-(1-k)**2.6)));if(p.m===m)return;p.m=m;p.setAttribute('d',brush(s.slice(0,m),w,m<s.length))});
    if(u<1&&g.isConnected)requestAnimationFrame(go);
  };
  requestAnimationFrame(go);
}

const thump=(e,k=.92,ms=200)=>{if(e&&!calm()&&!document.hidden)e.animate([{scale:1},{scale:k,offset:.34,easing:'cubic-bezier(.2,.8,.2,1)'},{scale:1}],{duration:ms,easing:'cubic-bezier(.4,0,.9,.6)'})};
// Wax: a little grain leaking through the paper texture
const wax=sv('svg',{width:0,height:0,class:'wax','aria-hidden':'true'});
wax.innerHTML='<filter id="wax" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.6" result="d"/><feColorMatrix in="n" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -2.6 2.35" result="g"/><feComposite in="d" in2="g" operator="in"/></filter>';
// Where the circle is: one plain sentence for the crew, with coordinates
function whereOf(s){
  const X=s.map(p=>p[0]),Y=s.map(p=>p[1]),x0=Math.min(...X),x1=Math.max(...X),y0=Math.min(...Y),y1=Math.max(...Y),pc=v=>Math.round(clamp(v,0,1)*100);
  let len=0;for(let i=1;i<s.length;i++)len+=Math.hypot(s[i][0]-s[i-1][0],s[i][1]-s[i-1][1]);
  const a=s[0],b=s.at(-1),gap=Math.hypot(b[0]-a[0],b[1]-a[1]),diag=Math.hypot(x1-x0,y1-y0);
  if(gap>diag*.55&&len<diag*1.7)return `line: from x ${pc(a[0])}%, y ${pc(a[1])}% to x ${pc(b[0])}%, y ${pc(b[1])}%`;
  const cx=(x0+x1)/2,cy=(y0+y1)/2,h=cx<.36?"left":cx>.64?"right":'',v=cy<.36?"upper":cy>.64?"lower":'';
  return `circle: ${h+v?[v,h].filter(Boolean).join(' '):'center'}, x ${pc(x0)}–${pc(x1)}%, y ${pc(y0)}–${pc(y1)}%`;
}
const thin=(s,n=64)=>{const k=Math.max(1,Math.ceil(s.length/n));return s.filter((p,i)=>i%k===0||i===s.length-1).map(p=>p.map(v=>+v.toFixed(4)))};


const curtain=make('div','curtain'), leaves=[make('i'),make('i')], slit=make('b');curtain.append(...leaves,slit);curtain.setAttribute('aria-hidden','true');
let acts=[];const hurry=()=>{for(const a of acts)try{a.finish()}catch(e){}};
const play_=(e,k,o)=>{const a=e.animate(k,{fill:'both',...o,duration:calm()?1:o.duration,delay:calm()?0:o.delay||0});acts.push(a);return a.finished};
const slide=(from,to,ms,ease,late=0)=>Promise.race([Promise.all(leaves.map((e,i)=>play_(e,[{transform:`translateY(${(i?1:-1)*from}%)`},{transform:`translateY(${(i?1:-1)*to}%)`}],{duration:ms,easing:ease,delay:late}))),wait(ms+late+300)]).catch(()=>{});

const raise=async(ms=820)=>{
  acts=[];const b=document.body, late=ms>600?90:0;b.classList.add('opening');let lit_=false;const up=()=>{if(lit_)return;lit_=true;b.classList.remove('opening')};
  setTimeout(up,calm()?0:late+ms*.2);
  if(late)void play_(slit,[{transform:'scaleX(0)',opacity:1},{transform:'scaleX(1)',opacity:1,offset:.45},{transform:'scaleX(1)',opacity:0}],{duration:260,easing:'cubic-bezier(.3,0,.1,1)'}).catch(()=>{});
  if(lamp.gl&&!calm()){const t0=performance.now()+late,go=()=>{const u=clamp((performance.now()-t0)/(ms*.95),0,1);lamp.power(u<1?1.9*u*(1-u)**.6+u**3:1);if(u<1)requestAnimationFrame(go)};go()}
  await slide(0,101,ms-late,'cubic-bezier(.66,0,.12,1)',late);up();curtain.hidden=true;acts=[];
};
const drop2=async(ms=400)=>{acts=[];curtain.hidden=false;slit.getAnimations().forEach(a=>a.cancel());await slide(101,0,ms,'cubic-bezier(.6,0,.75,.9)');void play_(slit,[{transform:'scaleX(1)',opacity:.9},{transform:'scaleX(0)',opacity:1}],{duration:170,easing:'cubic-bezier(.5,0,.1,1)'}).catch(()=>{})};

/* ==========================================================================
   Motion: springs, flying frames, rooms, plugs
   Every big move shares these. Rule: continue from where things are, always reversible, never in the way.
   ========================================================================== */
// Spring: starts from the current position and velocity; retarget or grab at any time. response ≈ seconds to arrive, damping 1 = no bounce
function spring(x=0,{v=0,response=.34,damping=1,eps=.2,on,done}={}){
  let to=x,raf=0,last=0;const w=2*Math.PI/response;
  const s={get x(){return x},get v(){return v},get to(){return to},get busy(){return !!raf},
    go(t,k={}){to=t;if(k.v!==undefined)v=k.v;if(k.response)s.w=2*Math.PI/k.response;
      if(calm()||document.hidden||k.jump){s.stop();x=t;v=0;on?.(x,0);done?.(x);return s}
      if(!raf){last=0;raf=requestAnimationFrame(step)}return s},
    set(t){s.stop();x=to=t;v=0;on?.(x,0);return s},stop(){cancelAnimationFrame(raf);raf=0;return s},w};
  const step=now=>{
    const dt=last?Math.min(.05,(now-last)/1000):1/60;last=now;
    for(let n=Math.max(1,Math.ceil(dt/.004)),h=dt/n;n--;){v+=(-s.w*s.w*(x-to)-2*damping*s.w*v)*h;x+=v*h}
    if(Math.abs(x-to)<eps&&Math.abs(v)<eps*14){x=to;v=0;raf=0;on?.(x,0);done?.(x);return}
    raf=requestAnimationFrame(step);on?.(x,v);
  };
  return s;
}
// Over-pull: heavier the further you go, not a wall
const rubber=(over,size,k=.55)=>over*size*k/(size+k*Math.abs(over));
// Where a flick would coast to (velocity per second, pixels)
const coast=(v,rate=.994)=>v/1000*rate/(1-rate);

/* Flying frames: a batch of pictures flies from one box to another, the crop changing with it, never distorted. All drawn on one canvas, reversible midway.
   list: [{src, a:{r:[x,y,w,h], c:[x,y,w,h]}, b:{r,c}, wait:0–.5, fade:[from,to]}]  r is in window coordinates, c is the crop (0–1); omit for the whole frame */
function fly(list,{response=.46,host=document.body,done,from=0}={}){
  const cv=make('canvas','flight'),k=Math.min(2,devicePixelRatio||1),W=innerWidth,H=innerHeight;cv.width=W*k;cv.height=H*k;host.append(cv);
  const g=cv.getContext('2d');g.scale(k,k);g.imageSmoothingQuality='high';
  const all_=[0,0,1,1],whole=(r,c)=>{const w=r[2]/c[2],h=r[3]/c[3];return [r[0]-c[0]*w,r[1]-c[1]*h,w,h]};
  const L=list.map(o=>({...o,A:whole(o.a.r,o.a.c||all_),B:whole(o.b.r,o.b.c||all_),sw:o.src.videoWidth||o.src.naturalWidth||o.src.width,sh:o.src.videoHeight||o.src.naturalHeight||o.src.height})).filter(o=>o.sw);
  const mid=(a,b,p)=>a.map((v,i)=>v+(b[i]-v)*p);
  const draw=p=>{
    g.clearRect(0,0,W,H);
    for(const o of L){
      const w=o.wait||0,q=clamp((p-w)/(1-w),0,1),r=mid(o.a.r,o.b.r,q),f=mid(o.A,o.B,q),fa=o.fade?o.fade[0]+(o.fade[1]-o.fade[0])*q:1;
      if(fa<=.004||r[2]<.5||r[3]<.5)continue;
      const sx=(r[0]-f[0])/f[2]*o.sw,sy=(r[1]-f[1])/f[3]*o.sh,sw=r[2]/f[2]*o.sw,sh=r[3]/f[3]*o.sh;
      g.globalAlpha=Math.min(1,fa);try{g.drawImage(o.src,sx,sy,sw,sh,r[0],r[1],r[2],r[3])}catch(e){}
    }
  };
  let over=false;const end=x=>{if(over)return;over=true;const gone=()=>cv.remove();const r=done?.(x>.5);r?.then?r.then(gone,gone):gone()};
  const s=spring(from,{response,eps:.0012,on:draw,done:end});draw(from);s.go(1);
  return {get p(){return s.x},back(){if(!over)s.go(0)},on(){if(!over)s.go(1)},stop(){s.stop();over=true;cv.remove()}};
}

/* Rooms: full-screen places. The light follows you in and out; while one is open the screen's keys are off */
let room=null;
function enter(d,{leave:out}={}){
  if(room===d)return;if(room)leave();
  current?.pause?.();room=d;d.out=out;d.prepend(glow,veil);if(!d.isConnected)document.body.append(d);if(!d.open)d.showModal();document.body.classList.add('inroom');
}
function leave(){
  const d=room;if(!d)return;room=null;document.body.classList.remove('inroom');if(d.open)d.close();document.body.prepend(glow,veil);
  document.activeElement?.blur?.();d.out?.();update();const s=current?.now?.();if(s)shineTo(s);
}

/* Plugs: new features attach here without touching the screen or flow code. All are optional:
   card(o) once per card  show(o)/hide(o) onto and off the stage  keys(o) extra rows for the "?" sheet  key(e,o) return true when handled
   pack(rows,data) add fields before submit (may be async, 2.5s max, errors never block)  sent(rows,data,res) after submit  dirty() anything unsaved */
const extras=[], plug=x=>(extras.push(x),x);
const each=(f,...a)=>{for(const x of extras)try{x[f]?.(...a)}catch(e){console.error(x.name,f,e)}};
// Ask the local service. With a body it's a submission
const ask=async(path,body,ms=12000)=>{
  const raw_=body instanceof Blob;
  const r=await fetch('api/'+path,body===undefined?{cache:'no-store',signal:AbortSignal.timeout(ms)}:{method:'POST',headers:{'Content-Type':raw_?body.type:'application/json'},body:raw_?body:JSON.stringify(body),signal:AbortSignal.timeout(ms)});
  if(!r.ok)throw Error('api/'+path+' '+r.status);return r.json();
};
const can=ask('can',undefined,3000).catch(()=>({})); // What this machine can do: {lineup, hear, rounds, frames, clip}

const crews={many:false,scope:null,table:null,load:async()=>false,settle(){},of:()=>({id:'',said:'',owner:{}}),idOf:()=>'',name:()=>'',
  bare:title=>title,lined:queue=>queue,list:()=>[],sees:()=>true,marks:()=>false,tag:()=>make('em')};

/* ==========================================================================
   Cards: read the incoming page and turn each card into picture + notes + a row of keys
   Fingerprints, drafts and receipts come from the original card
   ========================================================================== */
const BRAND='Circle Take';
const link=make('link');link.rel='stylesheet';link.href="viewer.en.css";
const styled=new Promise((ok,bad)=>{link.onload=ok;link.onerror=bad});document.head.append(link);
const staff=crews.load(), doc=wrap?await source():document;

const garbled=!valid(doc);
if(garbled) {
  if(wrap) location.replace(look?encodeURIComponent(look):"cards.html?classic");
  return;
}
await staff;
const signature=sig(doc);
const {good:raw,bad:flawed}=stand(doc);

const sheetKey=c=>JSON.stringify([fpStr(c),c.dataset.creditQuote,c.dataset.audit,c.dataset.crewId,c.dataset.workId]);
const wasMap=new Map(raw.map(c=>[c.dataset.id,sheetKey(c)]));
const sameCards=(d,rows)=>{
  const now=new Map(cardsOf(d).map(c=>[c.dataset.id,sheetKey(c)]));
  return rows.every(o=>now.get(o.id)===wasMap.get(o.id));
};

const labels=c=>JSON.stringify(all('video,audio,img',c).map(e=>[e.getAttribute('src'),e.dataset.label||''])), labelMap=new Map(raw.map(c=>[c.dataset.id,labels(c)]));
const sameLabels=(d,rows)=>{const now=new Map(cardsOf(d).map(c=>[c.dataset.id,labels(c)]));return rows.every(o=>!/[【\[]/.test(o.ta.value)||now.get(o.id)===labelMap.get(o.id))};
const initial=one('.sub',doc)?.textContent||'';
const info=[...all('header .sub,header .banner',doc)].map(copyNode);


const past=[];
function ledger(rawText){
  const out=[];
  for(const line of rawText.split('\n')){
    if(!line.trim())continue;
    const rec=parse(line);
    if(!Array.isArray(rec?.items))continue;
    for(const it of rec.items){
      const id=String(it?.id||'').trim(),text=String(it?.decision||'').trim(),said=flat(String(it?.crew_name||''));
      if(id&&text)out.push({id,title:crews.bare(String(it.title||''),said),text,at:String(rec.submitted_at||''),crew:crews.idOf(it.crew_id),work:String(it.work_id||''),said,
        version:it.review_version||'',receipt:rec.receipt||'',frames:it.frames,marks:it.marks,clips:it.clips,credit:it.credit_approval,audit:it.audit_review});
    }
  }
  return out;
}
let ledgerFailed=false;
if(!study)try{for(const x of ledger(await read("history.jsonl")))past.push(x)}catch{ledgerFailed=true}
const priorOf=(id,crew='')=>past.findLast?.(x=>x.id===id&&x.crew===crew);

// ○ keep  △ close, needs changes  × no. Long sentences: only the opening counts
const signOf=s=>/^(?:都不行|不顺|不行|全不行|重拍|重抽|退回|全退|不通过|No\b|None\b|Retake|Redo|Go again|Needs another)/.test(s)||s.length<=12&&/都不行|不顺|重拍|重抽|退回|[Rr]etake|[Rr]edo/.test(s)?'no':/^回改|将就|勉强|凑合|先用着|微调|按我.{0,6}(?:意见|说的)|(?:几处|几条).{0,8}(?:改|调|重拍)|还要改|还需要|[Tt]weak|[Ff]ine for now|[Ff]ix|[Cc]hange/.test(s)?'so':'ok';
const TONE={no:'qbtn-reject',so:'qbtn-warn',ok:'qbtn-ok'};
// Marks for past notes: opens with no → ×; opens with a yes and no complaints → ○; any complaint → △
const verdictOf=s=>{
  const t=s.slice(0,160);
  if(/^(?:我觉得)?(?:都不行|不顺|全不行|不行|重拍|退回|全退|No\b|None\b|Retake|Redo)/.test(t)||/拍不好|都不行/.test(t.slice(0,24)))return 'no';
  if(/^.{0,16}(?:就按|按推荐|批最多|批 ?\d|可以开拍|用 ?\d+ ?号)/.test(t)&&!/但是|问题|要改/.test(t))return 'ok';
  return /^回改|但是|问题|要改|改一|改进|调整|穿帮|勉强|将就|微调|接不上|不自然|不够|弱了|先改|还要|需要处理|再(?:抓|改|调)|按我.{0,4}意见|[Tt]weak|[Ff]ix|[Cc]hange|[Ff]or now|\bbut\b/.test(t)?'so':'ok';
};

const picked=o=>o.fills.find(s=>{const v=o.ta.value,n=v[s.length];return v.startsWith(s)&&(!n||/[\s\p{P}]/u.test(n)||/\p{P}$/u.test(s))})||'';
// Split long titles: what to look at goes big, series and specs go on the small line
const unquote=s=>/^《([^《》]+)》$/.exec(s)?.[1]||s; 
function nameplate(t){
  const keep=t.replace(/^\s*(?:\d+|[A-Z一二三四五六七八九十]+)\s*[、.．]\s*/,'').replace(/[（(][^（()）]*[）)]/g,s=>s.replace(/·/g,'\u0001')); // Don't split on separators inside brackets
  const parts=keep.split(/\s*[·｜|]\s*/).filter(Boolean).map(s=>s.replace(/\s*\u0001\s*/g," "));
  if(parts.length<2){const m=/^(.{2,18}?)\s*[（(](.+)[）)]\s*$/.exec(t);return m?[unquote(m[1]),m[2]]:[unquote(t.trim()),'']}
  
  const weight=p=>{
    if(/^(?:第?[\d一二三四五六七八九十百零两点.]+[版稿]|v\d+(?:\.\d+)*|(?:全片|整片)?[\d一二三四五六七八九十百零两]+镜(?:连看)?|完整剧情|修订剧情|整片预演|预演|拟投关键帧|关键帧|本场连看|整片连看|整片|全片|成片|定稿|主线|初版|初剪|精剪|导演稿|导演台|(?:full)?\d+shots?|(?:rough|fine|first|final|latest)cut|(?:first|final|revised)?draft\d*|previs|keyframes?|storyboard|animatic|fullfilm|version\d+(?:\.\d+)*)$/i.test(p.replace(/\s/g,'')))return -8;
    if(/^(?:《[^》]+》)(?:\s*第.{1,3}集)?$/.test(p))return -1;
    if(/\bS\d+|\b(?:Shot|Scene|Take|Part)\s*#?\d+|第.{1,4}[段场镜条]|\d+-\d+/i.test(p))return 6;
    return 0-(p.replace(/《[^》]*》|第.{1,3}集|[\s\d]/g,'').length<3?3:0)-(p.length<4&&!/\d/.test(p)?2:0)-(p.length<14&&/\d+[pP]\b|\d+:\d+|直出|积分/.test(p)?1:0);
  };
  const i=parts.reduce((b,p,j)=>weight(p)>weight(parts[b])?j:b,0);
  let main=parts[i],tail='';const m=/^(.{2,}?)\s*[（(]([^（()）]+)[）)]\s*(.*)$/.exec(main);
  if(m&&m[1].length>1){main=m[1];tail=[m[2],m[3]].filter(Boolean).join(" ")}
  return [unquote(main),[tail,...parts.filter((p,j)=>j!==i)].filter(Boolean).join(" ")];
}

// Big letters rise one by one. Latin words and punctuation stick to the previous glyph

function rise(h,s){
  h.setAttribute('aria-label',s);let i=0;const list=s.match(/[“「『《（(]*(?:[A-Za-z0-9.:+%–—-]+|\S)[”」』》）)，。！？、：；]*\s*/gu)||[s], la=w=>/^[“「『《（(]*[A-Za-z0-9]/.test(w);
  list.forEach((w,k)=>{
    const c=make('span','ch'+(la(w)?' la':'')), next=list[k+1];c.setAttribute('aria-hidden','true');c.style.setProperty('--i',i++);c.append(make('i','',w.trimEnd()));
    if(next&&(/\s$/.test(w)||la(w)!==la(next))&&!/[，。！？、：；）》」』”)]\s*$/.test(w)&&!/^[（《「『“(]/.test(next))c.classList.add(la(w)&&la(next)?'sp':'hair');
    h.append(c);
  });
  return h;
}

const items=await Promise.all(raw.map(async(c,index)=>{
  const id=c.dataset.id, version=await digest(fpStr(c)), key=prefix+'d.'+(doc.body.dataset.folder||'')+'.'+id+'.'+version;
  const draft=key+'.draft', receipt=key+'.sent', legacy=key+'.old';
  const copy=copyNode(c);
  
  for(const n of all('.credit-summary',copy))n.removeAttribute('style');
  const card=dress(copy), ta=one('textarea',card), full=nameOf(c), {id:crew,said,owner}=crews.of(c), title=crews.bare(full,said);
  if(said)for(const h of all('h2,h3',card))if(!h.children.length&&crews.bare(h.textContent.trim(),said)!==h.textContent.trim())h.textContent=crews.bare(h.textContent.trim(),said); 
  if(c.dataset.answered&&!get(receipt))set(receipt,JSON.stringify({at:c.dataset.answered,decision:priorOf(id)?.text||''}));
  const sent=look?null:parse(get(receipt)), left=get(prefix+'last.'+id), leftText=!look&&left&&left!==draft?get(left):'', oldText=look?null:leftText||get(legacy); 
  ta.value=look?'':get(draft)??'';ta.rows=1;ta.removeAttribute('style');
  ta.setAttribute('aria-label',"Review notes");

  const el=make('section','layout'), aside=make('aside','response');
  // Quick picks above the note box and under each clip all gather into the bottom row; one button per sentence
  const picks=[];
  for(const b of all('button.qbtn[data-fill]',card)){
    const fill=b.dataset.fill.trim();if(!fill||picks.some(p=>p.fill===fill))continue;
    picks.push({fill,text:flat(b.textContent)||fill,kind:signOf(flat(b.textContent)||fill),clip:b.closest('.clip-picks')&&one('video',b.closest('.unit,.vbox')||make('i'))||null,num:b.dataset.num||''});
  }
  if(picks.some(p=>p.fill==="Good, cut it in")&&!picks.some(p=>/将就|for now/.test(p.fill)))
    picks.splice(1+picks.findIndex(p=>p.fill==="Good, cut it in"),0,{fill:"Fine for now",text:"Fine for now",kind:'so',clip:null,num:''});
  ta.remove();for(const n of all('.quick-row,.clip-picks,.decision-box',card))n.remove();

  // Retake cards quote last round's words under the title (added after fingerprinting, so drafts are unaffected)
  const prior=sent?null:priorOf(id,crew);
  if(prior){
    const s=flat(prior.text), pq=make('div','prior-quote'), h=one('h2,h3',card);
    pq.append(make('strong','',"You said last time"),make('span','',s.length>140?s.slice(0,140)+'…':s));
    if(h)h.after(pq);else card.prepend(pq);
  }

  const row=make('div','quick-row'), say=make('div','say'), quick=make('div','shortcuts'), note=make('div','note');
  note.setAttribute('role','status');
  const stampBtn=btn('',()=>obj.mark?.(),'tc'), ticker=make('span','readout','00:00.00');
  stampBtn.append(ticker,make('small','',"Stamp this frame M"));stampBtn.title="Stamp this frame into your notes (M)";stampBtn.hidden=true;
  // Several different shots on one card: mark each ○△×, written as one line "[S07 …] Retake"
  const signs=make('div','signs');signs.hidden=true;signs.setAttribute('role','group');signs.setAttribute('aria-label',"This take");
  say.append(stampBtn,signs,ta,quick,note);
  const send=make('button','prime'), sendLabel=make('span','lb',"Send"), sendHint=make('small','hint',"⌘ Return");
  send.type='button';send.append(sendLabel,sendHint);send.onclick=()=>submit([obj]);
  const next=btn("Next",()=>step(obj),'skip'), buttons=make('div','buttons');buttons.append(next,send);
  aside.append(row,say,buttons);el.append(card,aside);

  const obj={rich:card.matches('.rich'),wordy:Number(card.dataset.wordy)>0,pics:[],takes:[],id,title,titled:full,crew,said,owner,work:owner.work_id||'',key,version,draft,receipt,legacy,card,ta,el,send,sendLabel,sendHint,next,note,quick,aside,row,ticker,stampBtn,signs,index,sent,prior,editing:false,dirty:false,option:'',fromOld:false,picks,fills:[],duck:false,inks:[]};
  if(oldText&&!sent&&!ta.value&&!c.hasAttribute('data-audit')){
    const restore=btn(leftText?"Recover notes from the previous cut":"Recover draft",()=>{if(!ta.value.trim()||confirm("Replace what you've typed with the old draft?")){obj.fromOld=true;write(obj,oldText);restore.remove()}},'plain');restore.title=oldText.slice(0,200);
    quick.append(restore);
  }
  obj.fills=picks.map(p=>p.fill).sort((a,b)=>b.length-a.length); // Longest first, so "take 1" doesn't swallow "take 12"
  for(const p of picks){
    const b=make('button','qbtn '+TONE[p.kind]), g=sv('svg',{viewBox:'0 0 28 28',class:'mk','aria-hidden':'true'});
    b.type='button';b.dataset.fill=p.fill;b.append(g,make('span','',p.text));if(p.text!==p.fill)b.title=p.fill;
    for(const s of sign(p.kind,14,14,8.6,8.6,index+p.fill.length))g.append(sv('path',{d:brush(s,1.9)}));
    p.b=b;p.g=g;row.append(b);
    b.onclick=()=>{
      const had=picked(obj), rest=ta.value.slice(had.length).replace(/^[\s，,。；;、！!]+/,'');
      obj.option=had===p.fill?'':p.fill;
      write(obj,obj.option?(rest?obj.option+'\n'+rest:obj.option):rest);
    };
  }
  // A long quick pick gets its own line, shown in full: it may state a cost
  obj.longRow=()=>{const on=picks.filter(p=>!p.b.hidden);row.hidden=!on.length;aside.classList.toggle('long',on.some(p=>units(p.text)>26)||on.reduce((n,p)=>n+units(p.text),0)>70)};obj.longRow();
  obj.option=picked(obj);
  if(!look)obj.inks=parse(get(key+'.ink'))||[];

  ta.addEventListener('input',()=>{obj.option=picked(obj);persist(obj)});
  ta.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&!e.isComposing&&e.keyCode!==229){e.preventDefault();submit([obj])}
    else if(e.key==='Escape'&&!e.isComposing){e.preventDefault();ta.blur()}
  });
  return obj;
}));
crews.settle();
await styled;

/* ==========================================================================
   Screen: the picture as large as it goes, one film strip below. Takes share the strip; number keys hard-cut between them
   ========================================================================== */
const TC=/[【\[]([^【】\[\]\n]+) (\d+):(\d\d)\.(\d\d)[】\]]/g;
const isJoin=(m,n)=>/join_|lead-?in|接片|接起来|接在/.test((m.getAttribute('src')||'')+' '+n);
const trackName=(m,i)=>m.dataset.label||m.getAttribute('aria-label')||m.getAttribute('title')||
  one('b,figcaption,.audio-title,.video-title',m.closest('.vbox,figure,.audio-track,.video-track')||m.parentElement)?.textContent.trim().slice(0,42)||
  decodeURIComponent((m.getAttribute('src')||one('source',m)?.getAttribute('src')||'').split('/').pop()).split('?')[0].replace(/\.\w+$/,'').slice(0,38)||("Clip "+(i+1));
// Short tag on the strip: take 1 → 1, S05_… → S05; otherwise numbered in order
const tagOf=(n,i)=>(/^(?:接起来看\s*)?(\d{1,2})\s*号/.exec(n)||/^(S\d+(?:[-_]\d+)?[A-Z]?)(?![A-Za-z0-9])/.exec(n.replace(/_/g,' '))||/^(\d+-\d+[A-Z]?)/.exec(n)||/^(对比\d+)/.exec(n)||[])[1]||String(i+1);
const until=(el,ev,ms=5000)=>new Promise((ok,bad)=>{
  const end=f=>()=>{clearTimeout(t);el.removeEventListener(ev,a);el.removeEventListener('error',b);f(Error("Can't open"))}, a=end(ok), b=end(bad), t=setTimeout(b,ms);
  el.addEventListener(ev,a);el.addEventListener('error',b);
});
async function meta(v){if(v.readyState>0)return;if(!v.warm){v.warm=true;v.preload='auto';v.load()}await until(v,'loadedmetadata',9000)}
const jumpTo=(v,t)=>{bound(v,t);v.currentTime=t}; 

const secOf=v=>(v.paused?(v.repainting?v.want:shownAt(v)):undefined)??(v.currentTime||0);
async function cue(v,at,valid){
  if(v.readyState<1)await meta(v);else if(v.preload!=='auto')v.preload='auto';
  if(valid&&!valid())return;
  const t=clamp(at,0,Math.max(0,(v.duration||0)-.04));
  if(Math.abs(v.currentTime-t)>.002){jumpTo(v,t);await until(v,'seeked')}
  else if(v.seeking)await until(v,'seeked');
  else if(v.readyState<2)await until(v,'canplay');
}

// Wait until this clip has really painted that moment (a fifth of a second at most)
function painted(v,at){
  if(!v.requestVideoFrameCallback||document.hidden)return ()=>wait(40);
  let ok=false;const ask=()=>v.requestVideoFrameCallback((n,m)=>{if(m.mediaTime>at-.09&&m.mediaTime<at+1)ok=true;else ask()});ask();
  return async()=>{for(const end=performance.now()+220;!ok&&performance.now()<end;)await wait(8)};
}

/* ---------- Developing: two extra muted players grab thumbnails frame by frame without touching the one being watched ---------- */
const landed=v=>{ // Wait for the clip to report the frame is painted, a quarter second at most
  if(!v.requestVideoFrameCallback)return ()=>{};
  let ok=false;v.requestVideoFrameCallback(()=>{ok=true});
  return async()=>{for(const end=performance.now()+250;!ok&&performance.now()<end;)await wait(4)};
};
const jobs=[], labs=[0,1].map(()=>{const v=make('video');v.muted=true;v.playsInline=true;v.preload='auto';return {v,busy:false}});
const develop=(src,at,rank,done)=>{jobs.push({src,at,rank,done});for(const l of labs)void wash(l)};
const forget=test=>{for(let i=jobs.length-1;i>=0;i--)if(test(jobs[i]))jobs.splice(i,1)};
async function wash(lab){
  if(lab.busy)return;lab.busy=true;await null;const dark=lab.v;let on=''; // Let the whole batch queue up, then pick the most urgent
  while(jobs.length){
    let k=0;for(let i=1;i<jobs.length;i++)if(jobs[i].rank<jobs[k].rank)k=i;
    const j=jobs.splice(k,1)[0];
    try{
      let first=false;if(on!==j.src){on=j.src;first=true;dark.src=j.src;await until(dark,'loadedmetadata',9000)}
      const d=dark.duration,t=clamp(j.at(d),.001,Math.max(.002,d-.06));
      const here=first&&landed(dark);
      if(Math.abs(dark.currentTime-t)>.004){dark.currentTime=t;await until(dark,'seeked',6000)}
      if(dark.readyState<2)await until(dark,'loadeddata',3000);
      if(here)await here(); // Safari, first grab after switching clips: grabbing before the frame arrives stalls the page for a second and returns black
      j.done(dark,d,t);
    }catch(e){on='';j.done(null)}
  }
  dark.removeAttribute('src');dark.load();lab.busy=false;
}
const rough=(i,n)=>{let k=0;for(let w=n;w>1;w/=2,k++)if(Math.abs((i+.5)%w-w/2)<=.5)return k+i/n/9;return k+1+i/n/9};
const print=(v,h)=>{const c=make('canvas'),r=v.videoWidth/v.videoHeight||16/9;c.height=h;c.width=Math.max(2,Math.round(h*r));c.getContext('2d').drawImage(v,0,0,c.width,c.height);return c};
const vol={v:1,m:false};

const word=(n,s)=>{const t=n.firstChild;if(t&&t.nodeType===3&&!t.nextSibling){if(t.data!==s)t.data=s}else n.textContent=s};
const cover=(g,src,x,y,w,h)=>{const r=src.width/src.height,q=w/h,sw=r>q?src.height*q:src.width,sh=r>q?src.height:src.width/q;g.drawImage(src,(src.width-sw)/2,(src.height-sh)/2,sw,sh,x,y,w,h)};
const mini=c=>{const g=make('canvas');g.width=Math.max(2,Math.round(c.width/c.height*11));g.height=11;g.getContext('2d').drawImage(c,0,0,g.width,11);return g};

const pace=log=>({add(t,...p){log.push([t,...p]);if(log.length>12)log.shift()},at(t){const z=log.at(-1),a=log.find(p=>p!==z&&z[0]-p[0]<=80)||log.at(-2)||z,d=z?z[0]-a[0]:0;return !z||t-z[0]>90||d<4?z?z.slice(1).map(()=>0):[0,0]:z.slice(1).map((v,i)=>(v-a[i+1])/d*1000)}});


function camera(size,draw,{max=()=>8,limit=()=>1,windowOf=()=>null}={}){
  const c={z:1,x:0,y:0}, put=()=>draw(c);let A=null,B=null,idle=0,hold=null;
  const box=z=>{
    const {W,H,w,h}=size(),r=windowOf(),x=(r?.x||0)*w*z,y=(r?.y||0)*h*z,a=w*z*(r?.w||1),b=h*z*(r?.h||1);
    return {x0:(a<=W+1?(W-a)/2:W-a)-x,x1:(a<=W+1?(W-a)/2:0)-x,
      y0:(b<=H+1?(H-b)/2:H-b)-y,y1:(b<=H+1?(H-b)/2:0)-y,W,H};
  };
  const sag=(v,a,b,s)=>v<a?a-rubber(a-v,s):v>b?b+rubber(v-b,s):v, unsag=(v,a,b,s)=>{const f=d=>d*s/(.55*Math.max(1,s-d));return v<a?a-f(a-v):v>b?b+f(v-b):v};
  const air=spring(0,{response:.36,eps:.0006,on:p=>{const z=A.z*(B.z/A.z)**p, k=Math.abs(B.z-A.z)>.002*A.z?(z-A.z)/(B.z-A.z):p;c.z=z;c.x=A.x+(B.x-A.x)*k;c.y=A.y+(B.y-A.y)*k;put()}}); 
  const axis=k=>[1,.84].map(damping=>spring(0,{response:.5,damping,eps:.3,on:v=>{c[k]=v;put()}})), X=axis('x'),Y=axis('y');
  const stop=()=>{air.stop();for(const s of [...X,...Y])s.stop();clearTimeout(idle)};
  const glide=(s,k,v,a,b)=>{const to=clamp(c[k]+(Math.abs(v)>120?coast(v):0),a,b),q=s[(to===a||to===b)&&Math.abs(v)>120?1:0];if(Math.abs(c[k]-to)<.5&&Math.abs(v)<60){c[k]=to;put();return}q.set(c[k]);q.go(to,{v})};
  const at=(z,x,y)=>{const b=box(z);return {z,x:clamp(x,b.x0,b.x1),y:clamp(y,b.y0,b.y1)}};
  const go=(b,k)=>{stop();A={z:c.z,x:c.x,y:c.y};B=b;if(Math.abs(A.z-B.z)<1e-4&&Math.hypot(A.x-B.x,A.y-B.y)<.3)return Object.assign(c,b),put();air.set(0);air.go(1,k)};
  const api={get z(){return c.z},get x(){return c.x},get y(){return c.y},get to_(){return air.busy?B.z:c.z},get sliding(){return [...X,...Y].some(s=>s.busy)},stop,box,
    set(z,x,y){stop();Object.assign(c,at(z,x,y));put()},
    
    zoom(f,px,py){if(air.busy)stop();const min=limit(),z=clamp(c.z*(c.z*f<min?f**.32:f),min*.6,max()),k=z/c.z,b=box(z);c.x=clamp(px-(px-c.x)*k,b.x0,b.x1);c.y=clamp(py-(py-c.y)*k,b.y0,b.y1);c.z=z;put();clearTimeout(idle);if(z<min)idle=setTimeout(()=>api.to(min,px,py),130)},
    to(z,px,py,response){const {W,H}=size(),k=z/c.z;px=px??W/2;py=py??H/2;go(at(z,px-(px-c.x)*k,py-(py-c.y)*k),{response:response||.36})},
    frame(z,cx,cy){const {W,H,w,h}=size();go(at(z,W/2-cx*w*z,H/2-cy*h*z),{response:.34})},
    nudge(dx,dy){stop();Object.assign(c,at(c.z,c.x+dx,c.y+dy));put()},
    grab(){stop();const b=box(c.z);hold=[unsag(c.x,b.x0,b.x1,b.W*.6),unsag(c.y,b.y0,b.y1,b.H*.6)]},
    drag(dx,dy){const b=box(c.z);c.x=b.x0===b.x1?b.x0:sag(hold[0]+dx,b.x0,b.x1,b.W*.6);c.y=b.y0===b.y1?b.y0:sag(hold[1]+dy,b.y0,b.y1,b.H*.6);put()},
    fling(vx,vy){if(c.z<limit())return api.to(limit());const b=box(c.z);glide(X,'x',b.x0===b.x1?0:vx,b.x0,b.x1);glide(Y,'y',b.y0===b.y1?0:vy,b.y0,b.y1)}};
  return api;
}

function buildStage(o){
  const {card,ta}=o, both=all('video,audio',card), seen=new Map(), names=o.names=both.map((m,i)=>{const n=trackName(m,i).replace(/[【】\[\]\n]/g,' '),k=(seen.get(n)||0)+1;seen.set(n,k);return k>1?n+" ("+k+")":n}); 
  o.sounds=both.filter(m=>m.tagName==='AUDIO').map(m=>({v:m,name:names[both.indexOf(m)]}));
  const clips=both.map((v,i)=>({v,name:names[i],join:isJoin(v,names[i]),num:v.dataset.take||'',fold:!!v.closest('details:not([open])'),unit:v.closest('.unit')||v})).filter(c=>c.v.tagName==='VIDEO');
  if(!clips.length){if(o.sounds.length)o.mark=target=>{const s=o.sounds.find(x=>x.v===target)||o.sounds.find(x=>!x.v.paused)||o.sounds[0],cur=ta.value;write(o,cur+(cur&&!cur.endsWith('\n')?'\n':'')+"["+s.name+' '+clock(s.v.currentTime)+"] ")};return}
  const numbered=clips.filter(c=>c.num&&!c.join).length, takes=o.takes=[];
  // The screen can play takes side by side itself, so a pre-stitched "side by side" clip needs no slot
  const spare=clips.filter(c=>numbered>1&&c.name==="Side by side");
  for(const c of clips)if(!c.join&&!spare.includes(c))takes.push({solo:c,join:null});
  for(const c of clips)if(c.join){
    const alone=takes.filter(t=>!t.solo.fold&&!t.solo.join), t=c.num?takes.find(t=>t.solo.num===c.num&&!t.join):alone.length===1&&!alone[0].join?alone[0]:null;
    if(t)t.join=c;else takes.push({solo:c,join:null});
  }
  takes.sort((a,b)=>a.solo.fold-b.solo.fold);
  takes.forEach((t,k)=>{
    const c=t.solo, near=c.v.parentElement.closest('.unit,.vbox,figure'), cap=near&&one('.vcap,figcaption,b,strong,h3,h4',near), said=flat(cap?.textContent||'').split(/\s*[｜|]\s*/)[0];
    t.k=k;t.tag=c.v.dataset.tag||tagOf(c.name,k);t.fold=c.fold;t.name=c.name;t.fresh=true;t.seen=new Set();t.dur=0;
    const bare=s=>s.replace(/^(?:S\d+(?:[-_]\d+)?[A-Z]?|\d+-\d+[A-Z]?|\d+\s*号)\s*[·_、：:\s]*/,'').replace(/_/g,' ').trim();
    t.title=c.v.dataset.title??bare(said&&said.length<80?said:c.name).replace(/(.)\s*[（(][^（）()]*[）)]\s*$/,'$1');
  });
  const same_=takes.map(t=>t.title);for(const t of takes)if(same_.filter(x=>x===t.title).length>2)t.title=''; // If several share one name, show none
  const S=o.S={k:0,joined:takes.length===1&&!!takes[0].join&&clips[0]===takes[0].join,mode:'one',b:-1,cutAt:.5,loop:'auto',rate:1,z:1,x:0,y:0,pen:null,started:false};
  const clip=(t=takes[S.k])=>S.joined&&t.join||t.solo, vid=t=>clip(t).v, main=()=>vid(takes[S.k]);
  const cuts=takes.filter(t=>!t.fold), few=cuts.length>1&&cuts.length<=4, slim=takes.length>12;
  // Takes of one shot, or versions of one long film: keep the same timestamp when switching; different shots keep their own
  const same=(a,b)=>a===b||!!(a.solo.num&&b.solo.num)||a.dur>30&&Math.abs(a.dur-b.dur)<.2;
  const shift=(a,b)=>{ // A lead-in clip is padded with about 3s of the previous shot
    if(a.join===b.join||!isFinite(a.v.duration)||!isFinite(b.v.duration))return 0;
    const d=b.v.duration-a.v.duration;return Math.abs(Math.abs(d)-3)<=1.2?d:0;
  };

  /* ---------- Build the stage ---------- */
  const stage=make('section','stage'), screen=make('div','screen'), lens=make('div','lens'), hud=make('div','hud'), reel=make('div','reel'), film=make('div','film');
  const [big,small]=nameplate(o.title), plate=make('div','bill'), words=rise(make('h1'),big);
  plate.style.setProperty('--len',Math.max(4,units(big)/2));plate.append(words);
  if(small)plate.append(make('p','',small));
  const bug=btn('',()=>o.goto?.(takes[S.k]),'bug'), bugNum=make('b'), bugName=make('span'), bugMk=sv('svg',{class:'mark',viewBox:'0 0 60 60',preserveAspectRatio:'none','aria-hidden':'true'});bug.append(bugName,bugNum);bug.title="Jump to this take's notes";
  const tools=make('div','knobs'), tip=make('div','tip');tip.hidden=true;
  const kSpeed=btn('1×',()=>speed(),'knob'), kLoop=btn('',()=>loopNext(),'knob'), kPen=btn('',()=>{S.pen=!drawing();knobs()},'knob'), kFit=btn("Full frame",()=>{S.pen=null;cam.to(1)},'knob'), kVol=btn('',()=>{vol.m=!vol.m;tune();knobs()},'knob'), kFull=btn('',()=>full(),'knob');
  kPen.append(icon('M13.8 3.2l3 3L7 16l-3.9.9L4 13z'));kPen.title="Zoomed in: pick up the pencil to circle (C)";
  kLoop.classList.add('clip-playback');kFull.append(icon('M3 7.5V3h4.5M12.5 3H17v4.5M17 12.5V17h-4.5M7.5 17H3v-4.5'));kFull.title="Full screen (F)";
  kSpeed.title="Speed";kFit.title="Back to full frame";
  tools.append(kPen,kFit,kSpeed,kLoop,kVol,kFull);hud.append(bug,tools);
  const curtainBar=make('div','wipe');curtainBar.hidden=true;curtainBar.append(make('i'));
  screen.append(lens,curtainBar,plate,tip,hud);
  const play=btn('',()=>toggle(),'cell play');play.setAttribute('aria-label',"Play / stop (Space)");play.title="Play / stop (Space)";
  play.append(icon('M5 3l12 7-12 7z'),icon('M5 3h3.5v14H5zM11.5 3H15v14h-3.5z'));
  const side=make('div','modes');
  const bAll=btn('',()=>setMode(S.mode==='split'?'one':'split'),'cell'), bWipe=btn('',()=>setMode(S.mode==='wipe'?'one':'wipe'),'cell'), bJoin=btn('',()=>setJoin(!S.joined),'cell');
  bAll.append(icon('M2.5 4.5h6.5v11H2.5zM11 4.5h6.5v11H11z'),make('small','',"Side by side"));bAll.title="Play takes together; click one to hear it (G)";
  bWipe.append(icon('M2.5 4.5h15v11h-15zM10 2v16'),make('small','',"Wipe"));bWipe.title="Stack two takes and drag the line to compare (W)";
  bJoin.append(icon('M2.5 6h6v8h-6zM11.5 6h6v8h-6zM8.5 10h3'),make('small','',"With lead-in"));bJoin.title="Play from the end of the previous shot to check the cut (J)";
  if(takes.length>1)side.append(bAll,bWipe);
  if(takes.some(t=>t.join))side.append(bJoin);
  reel.append(play,film,side);stage.append(screen,reel);o.el.prepend(stage);o.el.classList.add('has-stage');o.stage=stage;
  o.stampBtn.hidden=false;
  film.setAttribute('role','group');film.setAttribute('aria-label',"Film strip");
  film.classList.toggle('slim',slim);stage.classList.toggle('single',takes.length<2);

  
  const peek=make('div','peek'), peekC=make('canvas'), peekT=make('span','','00:00.00');peek.append(peekC,peekT);peek.hidden=true;reel.append(peek);
  const capt=make('div','capt'), captB=make('b'), captT=make('span');capt.append(captB,captT);capt.setAttribute('aria-hidden','true');
  const SWELL=2.1, wave=d=>Math.max(0,1/(1+d*d)-.04)/.96; 
  const lane={W:0,H:60,w:0,a:0,x:0,pull:0,L:0,R:0};let fullW=0,press=null;
  for(const t of takes){
    const s=t.seg=make('div','seg'+(t.fold?' fold':''));s.tabIndex=0;s.title=slim?'':t.name;s.setAttribute('role','button');s.setAttribute('aria-label',t.name);
    t.o=0;t.ov=0;t.x=0;t.w=0;t.m=0;t.bw=0;t.gap=t.k?slim?1:2:0;t.grid=[];
    t.strip=make('div','frames');t.roll=make('canvas');t.strip.append(t.roll);t.thumb=make('canvas','thumb');t.shade=make('i','shade');t.head=make('i','needle');t.ticks=make('div','ticks');t.num=make('b','tag',t.tag);t.len=make('span','len');
    t.mk=sv('svg',{class:'mark',viewBox:'0 0 60 60',preserveAspectRatio:'none','aria-hidden':'true'});
    t.num.append(t.mk);s.append(t.thumb,t.strip,t.shade,t.ticks,t.head,t.num,t.len);film.append(s);
    s.onclick=()=>{if(t.k!==S.k)void cut(t.k)};
    s.onkeydown=e=>{if((e.key==='Enter'||e.key===' ')&&t.k!==S.k){e.preventDefault();e.stopPropagation();void cut(t.k)}};
    s.onfocus=()=>{if(t.k!==S.k&&s.matches(':focus-visible')){lane.x=t.x+t.w/2;swellTo(1);place()}};s.onblur=()=>{if(!film.matches(':hover'))swellTo(0)};
  }
  film.append(capt);
  if(takes.some(t=>t.fold)&&cuts.length&&takes[cuts.length])takes[cuts.length].gap=14;
  function layReel(){
    const W=film.clientWidth,H=film.clientHeight;if(!W)return;
    const n=takes.length-1, w=n<1?0:n<=3?Math.min(112,W*.11):n<=11?Math.min(72,W*.5/n):clamp(W*.6/n,7,44), first=!lane.W, gaps=takes.reduce((g,t)=>g+t.gap,0);
    const full=Math.max(120,W-w*n-gaps), same=lane.W===W&&lane.H===H&&Math.abs(full-fullW)<.05;
    Object.assign(lane,{W,H,w,L:play.offsetWidth,R:side.offsetWidth});fullW=full;film.style.setProperty('--full',full.toFixed(1)+'px');film.classList.toggle('fine',w<24);film.classList.toggle('tight',w<40);
    for(const t of takes){const bw=Math.max(w,Math.round(H*(t.ratio||16/9)));if(t.bw!==bw){t.bw=bw;t.thumb.style.width=bw+'px';t.thumb.style.marginLeft=-bw/2+'px'}}
    unroll(takes[S.k]);
    if(!same||first){for(const t of takes){t.o=+(t.k===S.k);t.ov=0}boxes();place()}else{boxes();if(!rolling)place()}
    paint();
  }
  
  let rolling=0,rolled=0,asked=0;
  const boxes=()=>{for(const t of takes){const b=t.k===S.k||t.o>.003?fullW:t.bw;if(t.box!==b){t.box=b;t.seg.style.width=b.toFixed(1)+'px'}}};
  function unfold(){
    if(!lane.W)return;boxes();
    if(calm()||document.hidden){for(const t of takes){t.o=+(t.k===S.k);t.ov=0}boxes();place();return}
    if(!rolling){rolled=0;rolling=requestAnimationFrame(rollOn)}
  }
  function rollOn(now){
    const dt=rolled?Math.min(.05,(now-rolled)/1000):1/60, w=2*Math.PI/.42;rolled=now;let live=false;
    for(const t of takes){const to=+(t.k===S.k),d=t.o-to;if(!d&&!t.ov)continue;const e=Math.exp(-w*dt),c=t.ov+w*d;t.o=to+(d+c*dt)*e;t.ov=(t.ov-w*c*dt)*e;if(Math.abs(t.o-to)<.0008&&Math.abs(t.ov)<.02){t.o=to;t.ov=0}else live=true}
    if(!live)boxes();place();rolling=live?requestAnimationFrame(rollOn):0;
  }
  
  const hasten=k=>{for(const j of jobs)if(j.rank>10&&!j.done.strip){const i=takes.findIndex(t=>t.solo.v.getAttribute('src')===j.src);if(i>=0&&Math.abs(i-k)<4)j.rank=.6+Math.abs(i-k)*.01}};
  const askPlace=()=>{if(!asked)asked=requestAnimationFrame(()=>{asked=0;if(!rolling)place()})};
  const swelling=spring(0,{response:.24,eps:.004,on:v=>{lane.a=v;if(!rolling)place()},done:v=>{if(!v)film.classList.remove('ebb')}});
  const swellTo=v=>{if(swelling.to===v)return;film.classList.toggle('swell',!!v);film.classList.toggle('ebb',!v);if(!v)capt.classList.remove('on');swelling.go(v)};
  function place(){
    if(!lane.W)return;let x=0;
    for(const t of takes){x+=t.gap;t.w=lane.w+(fullW-lane.w)*t.o;t.x=x;x+=t.w;t.m=0;t.tx=t.x;t.tw=t.w}
    const f=lane.a>.003&&takes.length>1&&!scrub?swell():null;
    for(const t of takes){
      const s=1+(SWELL-1)*t.m*(press?.94:1), l=Math.max(0,(t.box-t.tw/s)/2), a=`translate3d(${(t.tx+lane.pull+(t.tw-(t.box-2*l)*s)/2-l*s).toFixed(2)}px,0,0) scale(${s.toFixed(4)})`, c=`inset(0 ${l.toFixed(2)}px)`;
      if(t.pa!==a)t.seg.style.transform=t.pa=a;if(t.pc!==c)t.seg.style.clipPath=t.pc=c;if(!slim){const n=l>.5?`translateX(${l.toFixed(1)}px)`:'';if(t.pn!==n)t.num.style.transform=t.pn=n}
      const dim=(t.watched?.96:.6)+(t.watched?.04:.4)*Math.min(1,t.m*1.5), d=dim.toFixed(2);if(t.pd!==d)t.thumb.style.opacity=t.pd=d;
      const q=t.m>.3;if(t.pt!==q)t.seg.classList.toggle('near',t.pt=q);
    }
    if(f){
      if(capt.k!==f.k){capt.k=f.k;hasten(f.k);word(captB,f.tag);word(captT,f.title&&f.title!==f.tag?f.title:'')}
      capt.classList.toggle('on',f.m>.55);capt.style.transform=`translate3d(${f.tx.toFixed(1)}px,0,0)`;capt.style.width=f.tw.toFixed(0)+'px';
    }
  }
  
  function swell(){
    const p=lane.x,w=lane.w,n=takes.length;
    for(const t of takes){const m=lane.a*wave((p-t.x-t.w/2)/w)*(1-clamp(t.o*3,0,1));if(m<.004)continue;t.m=m;t.tw=t.w+(Math.max(t.w,t.bw*(1+(SWELL-1)*m))-t.w)*m}
    let f=takes.findIndex(t=>p<t.x+t.w+.5);if(f<0)f=n-1;
    const F=takes[f], lone=F.o>.5, part=lone?0:clamp((p-F.x)/F.w,0,1);
    const lay=dir=>{
      const list=[];let edge=dir>0?lane.W:0,spare=dir>0?lane.R:lane.L;
      for(let i=f+dir;i>=0&&i<n;i+=dir){const t=takes[i];if(t.o>.5){edge=dir>0?t.x-t.gap:t.x+t.w+takes[i+1].gap;spare=t.w*.5;break}list.push([t,dir>0?t.gap:takes[i+1].gap])}
      const from=lone?(dir>0?F.x+F.w:F.x):p, mine=lone?0:(dir>0?1-part:part)*F.tw, room=Math.abs(edge-from);
      let need=mine;for(const [t,g] of list)need+=t.tw+g;
      let over=need-room;
      if(over>0){let give=0;for(const [t] of list)give+=t.tw*(1-t.m)**3*.45;const c=give?Math.min(1,over/give):0;for(const [t] of list)t.tw*=1-(1-t.m)**3*.45*c;over-=give*c;need-=give*c}
      const k=over>spare?(room+spare)/need:1;let x=from+dir*mine*k;
      for(const [t,g] of list){t.tw*=k;x+=dir*g*k;if(dir>0){t.tx=x;x+=t.tw}else{x-=t.tw;t.tx=x}}
      return mine*k;
    };
    const right=lay(1),left=lay(-1);if(lone)return null;
    F.tx=p-left;F.tw=left+right;return F;
  }
  
  
  function stripCells(t){
    const d=t.dur||1,cw=lane.H*Math.max(.8,t.ratio||16/9),cut_=t.cuts?.length?t.cuts.map(c=>[c.a/d,Math.min(1,c.b/d)]):[[0,1]],gap=t.cuts?.length?2:0,out=[];
    for(const [a,b] of cut_){const w=(b-a)*fullW-gap,n=clamp(Math.ceil(w/cw),1,22);for(let i=0;i<n;i++)out.push({u:a+(b-a)*(i+.5)/n,x0:a*fullW+w*i/n,x1:a*fullW+w*(i+1)/n})}
    return out;
  }
  function unroll(t){
    if(!fullW)return;
    const key=[fullW|0,lane.H,(t.ratio||0).toFixed(2),clip(t).name,t.cuts?.length||0].join();
    if(t.key_!==key){const old=t.grid;t.key_=key;t.grid=stripCells(t);if(t.from_===clip(t).name)for(const q of t.grid){const o=old.find(o=>o.pic&&Math.abs(o.u-q.u)<.002);if(o)Object.assign(q,{pic:o.pic,tiny:o.tiny,born:0})}t.from_=clip(t).name;develop_(t)}
    const lack=t.grid.filter(q=>!q.pic&&!q.wait);if(!lack.length)return;
    clearTimeout(t.later);t.later=setTimeout(()=>{ 
      if(takes[S.k]!==t||t.key_!==key)return;const n=lack.length, h=Math.round(Math.max(lane.H,48)*Math.min(2,devicePixelRatio||1)*1.2), src=clip(t).v.getAttribute('src');
      lack.map((q,i)=>[rough(i,n),q]).sort((a,b)=>a[0]-b[0]).forEach(([,q],turn)=>{
        const done=(v,d)=>{q.wait=false;if(!v||t.key_!==key)return;t.dur=t.dur||d;q.pic=print(v,h);q.tiny=mini(q.pic);q.born=performance.now();develop_(t)};done.strip=t;q.wait=true;develop(src,d=>q.u*d,10+turn*.01,done)});
    },t.grid.some(q=>q.pic)||!S.started?0:170);
  }
  const letBe=to=>forget(j=>{const t=j.done.strip;if(!t||t===to)return false;for(const q of t.grid)q.wait=false;return true}); 
  function develop_(t){
    const c=t.roll,k=Math.min(2,devicePixelRatio||1),w=Math.round(fullW*k),h=Math.round(lane.H*k);if(c.width!==w||c.height!==h){c.width=w;c.height=h}
    const g=c.getContext('2d'),now=performance.now(),got=t.grid.filter(q=>q.pic);let more=false;g.clearRect(0,0,w,h);
    for(const q of t.grid){
      const x=Math.round(q.x0*k),X=Math.round(q.x1*k)-x,a=q.pic?clamp((now-q.born)/240,0,1):0;
      if(a<1){const b=got.filter(o=>o!==q&&now-o.born>120).reduce((m,o)=>!m||Math.abs(o.u-q.u)<Math.abs(m.u-q.u)?o:m,null)?.tiny||t.tiny;if(b){g.globalAlpha=.75;cover(g,b,x,0,X,h)}}
      if(a){g.globalAlpha=a;cover(g,q.pic,x,0,X,h);if(a<1)more=true}
    }
    g.globalAlpha=1;if(more){cancelAnimationFrame(t.ink_);t.ink_=requestAnimationFrame(()=>develop_(t))}
  }
  const print1=t=>develop(t.solo.v.getAttribute('src'),d=>d*.4,t.k===S.k?1:takes.length<=12?10.025+t.k*1e-4:10.045+t.k*1e-4,(v,d)=>{
    if(!v){t.seg.classList.add('bad');if(t.k===S.k)void meta(vid(t)).catch(()=>{});return} 
    const known=t.ratio;t.dur=d;t.ratio=v.videoWidth/v.videoHeight;const c=print(v,Math.round(126*Math.min(2,devicePixelRatio||1)));t.thumb.width=c.width;t.thumb.height=c.height;t.thumb.getContext('2d').drawImage(c,0,0);t.tiny=mini(c);t.seg.classList.add('shot');
    if(!calm())t.thumb.animate([{opacity:0},{opacity:t.k===S.k?0:Number(t.pd)||.6}],{duration:260,easing:'ease-out'});
    if(!known||Math.abs(lane.H*t.ratio-t.bw)>1&&t.bw>lane.w)requestAnimationFrame(frame);
    t.len.textContent=span(d);if(t.slot){const s=one('canvas',t.slot);s.width=c.width;s.height=c.height;s.getContext('2d').drawImage(c,0,0);one('small',t.slot).textContent=span(d)}
    if(t.k===S.k)develop_(t);
  });
  for(const t of takes)print1(t);
  o.slits=(t,list)=>{t.cuts=list;t.roll.style.background=list?.length?'#000':'';unroll(t)}; 
  const span=d=>d>=60?Math.floor(d/60)+" min "+Math.round(d%60)+" sec":d.toFixed(d<10?1:0).replace(/\.0$/,'')+" sec";

  /* ---------- One pane of glass per clip: picture, freeze frame and ink stacked ---------- */
  function glass(t){
    if(t.pane)return t.pane;
    const p=t.pane=make('div','pane'), z=t.zoom=make('div','zoomer');
    t.still=make('canvas','still');t.ink=sv('svg',{class:'ink'});
    for(const c of [t.solo,t.join])if(c){
      const v=c.v;v.controls=false;v.removeAttribute('controls');v.removeAttribute('style');v.className='pic'+(c.join?' alt':'');v.preload='none';v.playsInline=true;v.tabIndex=-1;v.disablePictureInPicture=true;z.append(v);
      v.onplay=()=>{for(const m of o.sounds)m.v.pause();if(v===main()){S.started=true;fresh(t,false)}state()};
      v.onpause=()=>{state();setTimeout(()=>{if(v===main()&&v.paused&&!scrub)paint(true)},70)}; 
      v.onseeked=()=>paint(true);
      v.ontimeupdate=()=>{if(v===main())paint()};
      v.onloadedmetadata=()=>{t.ratio=v.videoWidth/v.videoHeight||t.ratio;if(!c.join)t.dur=v.duration;loops();knobs();fitInk(t);if(t.k===S.k)frame()};
      v.onerror=()=>{if(p.dataset.err||!v.getAttribute('src'))return;p.dataset.err='1';const b=make('div','broken');b.append(make('strong','',(takes.length<2?"Clip":/^\d+$/.test(t.tag)?t.tag+" ":t.tag+' ')+" could not load"),make('p','',"Check the file"+(takes.length>1?" or press ↓ for the next clip":'')),btn("Reload",()=>{delete p.dataset.err;b.remove();v.warm=true;v.preload='auto';v.load();t.seg.classList.remove('bad');t.key_='';print1(t);unroll(t)},'cell'));p.append(b)};
      v.onended=()=>{
        if(S.mode!=='one'){if(v.ended&&v===lead()&&will===null&&loopMode()==='one')void sync(0,true);return}
        if(v===main()&&v!==customLoop&&S.loop==='next')void cut((S.k+1)%takes.length,{play:true,at:0});
      };
    }
    z.append(t.still,t.ink);p.append(z,make('b','pname',t.tag));p.classList.toggle('alt',S.joined&&!!t.join);
    p.classList.add('fresh');lens.append(p);
    // Open on the most representative freeze frame, not the black first frame
    t.best=-1;
    [.4,.2,.68].forEach((u,i)=>develop(vid(t).getAttribute('src'),d=>d*(o.stillAt||u),t.k===S.k?2+i*.1:20+i*.1+t.k*.01,(v,d,at)=>{
      if(!v||!t.fresh||o.stillAt&&i)return;
      const m=meter(v), score=m.dev*2+m.mean*3-(m.l<.2?1:0)-(m.l>.86?.5:0);
      if(score<=t.best)return;t.best=score;if(!t.ratio){t.ratio=v.videoWidth/v.videoHeight;if(t.k===S.k)frame()}hold(t,v,at);
      if(t.k===S.k&&current===o&&!S.started){shineTo(t.still)}o.first?.();
    }));
    seer.observe(p);return p;
  }
  const pad=t=>{glass(t);if(t.fresh&&!t.still.matches('.ready')&&t.thumb.width>300){const s=t.still;s.width=t.thumb.width;s.height=t.thumb.height;s.getContext('2d').drawImage(t.thumb,0,0);t.stillT=t.dur*.4;s.classList.add('ready')}}; 
  const hold=(t,v,at)=>{const s=t.still;t.stillT=at;s.width=v.videoWidth;s.height=v.videoHeight;s.getContext('2d').drawImage(v,0,0);s.classList.add('ready')};
  
  const mates=()=>{const L=takes[S.k];if(S.mode==='one'||!L.fresh||L.stillT===undefined)return;for(const t of shown())if(t!==L&&t.fresh&&same(L,t)){t.best=Infinity;const at=L.stillT+shift(clip(L),clip(t));if(t.stillT!==at)develop(vid(t).getAttribute('src'),()=>at,.2+t.k*.01,v=>{if(v&&t.fresh)hold(t,v,at)})}};
  const fresh=(t,on)=>{t.fresh=on;t.pane?.classList.toggle('fresh',on);if(!on)stage.classList.add('started')};
  const rectOf=t=>{ // Where the picture really sits in the pane (letterbox removed)
    const W=t.pane.clientWidth,H=t.pane.clientHeight,v=clip(t).v,r=v.videoWidth?v.videoWidth/v.videoHeight:t.ratio||16/9,w=Math.min(W,H*r),h=w/r;return {x:(W-w)/2,y:(H-h)/2,w,h,W,H};
  };
  const seer=new ResizeObserver(()=>requestAnimationFrame(()=>{for(const t of takes)if(t.pane)fitInk(t);frame()}));
  seer.observe(film);seer.observe(screen);
  function frame(){ // Title and corner tag follow the picture's edges, not the window's
    layReel();const size=lens.clientWidth+'x'+lens.clientHeight;if(flock&&lens.was!==size)land();lens.was=size;const t=takes[S.k];if(!t.pane)return;
    const r=rectOf(t), slimPic=r.w<r.W*.62, split=S.mode==='split'&&wallBox, free=!split&&slimPic, st=screen.style; // Vertical video leaves empty sides, so the text goes there
    if(split)arrange();st.setProperty('--pl',(free?0:Math.round(split?wallBox[0]:r.x))+'px');st.setProperty('--pb',(free?0:Math.round(split?lens.clientHeight-wallBox[1]-wallBox[3]:r.y))+'px');st.setProperty('--ph',Math.round(r.h)+'px');st.setProperty('--pw',Math.round(slimPic?(r.W-r.w)/2:r.w)+'px');stage.classList.toggle('slender',slimPic);
    stage.classList.toggle('letterbox',!free&&!split&&r.y>=102);
    if(S.mode==='wipe')hang();if(cam.z>1.001)cam.set(cam.z,cam.x,cam.y);
    lamp.kick(200);
  }

  /* ---------- Play, stop, cut ---------- */
  const shown=()=>S.mode==='one'?[takes[S.k]]:S.mode==='wipe'?[takes[S.k],takes[S.b]]:few?cuts.includes(takes[S.k])?cuts:[...cuts.slice(0,3),takes[S.k]]:[takes[S.b],takes[S.k]].sort((a,b)=>a.k-b.k);
  const longest=()=>shown().reduce((a,b)=>(vid(b).duration||0)>(vid(a).duration||0)?b:a,takes[S.k]);
  const lead=()=>vid(longest());
  const finished=v=>v.ended||v.paused&&v.duration&&v.currentTime>=v.duration-.002;
  
  const anchor=()=>finished(main())?longest():takes[S.k];
  const loopMode=()=>S.loop==='auto'?(lead().duration<=15.5?'one':'off'):S.mode!=='one'&&S.loop==='next'?'off':S.loop;
  const playing=()=>shown().some(t=>!vid(t).paused);
  const tune=()=>{const m=vol.m||o.duck,mine=clip(),g=vol.v*(o.hearGain??1);for(const t of takes)for(const c of [t.solo,t.join])if(c){const q=m||c!==mine;if(c.v.volume!==g)c.v.volume=g;if(c.v.muted!==q)c.v.muted=q}};
  let customLoop=null; // Suspend native looping and auto-advance while an extension loops one clip. Keep the original mode.
  const loops=()=>{for(const t of takes)for(const c of [t.solo,t.join])if(c){const q=S.mode==='one'&&c.v!==customLoop&&(S.loop==='one'||S.loop==='auto'&&c.v.duration<=15.5);if(c.v.loop!==q)c.v.loop=q}};
  o.useCustomLoop=v=>{customLoop=v;kLoop.hidden=!!v;loops()};
  let beat=0,will=null; 
  const start=v=>{if(current===o&&shown().some(t=>vid(t)===v))return v.play().catch(e=>{if(e?.name==='NotAllowedError')say("Click the picture to play")})};
  async function sync(at,run){ // Bring the clips to the same instant, then start together
    const list=shown(), base=clip(), my=++beat, rest=new Set();will=run;even();
    for(const t of list)vid(t).pause();
    await Promise.all(list.map(async t=>{
      const v=vid(t);try{
        if(v.readyState<1)await meta(v);
        if(my!==beat)return;
        const x=same(takes[S.k],t)?at+shift(base,clip(t)):at;
        if(v.duration&&x>=v.duration){
          rest.add(v);
          if(!finished(v))jumpTo(v,v.duration);
        }else await cue(v,x);
      }catch{}
    }));
    if(my!==beat)return;will=null;
    for(const t of list)if(run||S.started)fresh(t,false);
    if(!run)return;
    const first=main(),listen=!!first.audioTracks?.length&&!first.muted&&!rest.has(first)&&first.readyState>=2&&!document.hidden;
    if(listen){
      
      
      const at=first.currentTime;
      start(first);
      const moved=await new Promise(ok=>{
        let id,timer;
        const done=x=>{
          clearTimeout(timer);if(id!=null)first.cancelVideoFrameCallback?.(id);
          first.removeEventListener('pause',stop);ok(x);
        };
        const stop=()=>done(at),next=(_,m)=>{
          if(my!==beat||first.paused)return stop();
          if(m.mediaTime>at+.001&&m.mediaTime<at+1)return done(m.mediaTime);
          id=first.requestVideoFrameCallback(next);
        };
        first.addEventListener('pause',stop);
        timer=setTimeout(stop,first.requestVideoFrameCallback?550:0);
        if(first.requestVideoFrameCallback)id=first.requestVideoFrameCallback(next);
      });
      if(my!==beat||first.paused&&!first.ended)return;
      first.soundStartUntil=performance.now()+360;
      const lost=moved-at;
      if(lost>.014&&lost<.5)for(const t of list){
        const v=vid(t);
        if(v!==first&&same(t,takes[S.k])&&!rest.has(v)&&v.duration)jumpTo(v,Math.min(v.duration,v.currentTime+lost+.025));
      }
    }
    for(const t of list){const v=vid(t);if((!listen||v!==first)&&!rest.has(v))start(v)}
  }
  
  async function joinIn(){
    const L=main(),base=clip(),my=++beat,mode=S.mode,rest=shown().filter(t=>vid(t)!==L);even();for(const t of rest)vid(t).pause();
    
    const at=()=>L.currentTime+(L.audioTracks ? .024 : .095)*S.rate;
    const goalOf=t=>same(takes[S.k],t)?at()+shift(base,clip(t)):Math.min(at(),Math.max(0,(vid(t).duration||at())-.05));
    await Promise.all(rest.map(t=>cue(vid(t),goalOf(t),()=>my===beat).catch(()=>{})));
    if(my!==beat||S.mode!==mode)return;
    for(const t of rest)if(shown().includes(t)){
      const v=vid(t),x=goalOf(t);
      fresh(t,false);
      if(!L.paused){
        if(same(takes[S.k],t)&&x>=v.duration){if(!finished(v))jumpTo(v,v.duration);continue}
        if(x-v.currentTime>.145&&v.readyState>=1)jumpTo(v,x);
        start(v);
      }
    }
  }
  // Side by side: the one you're listening to leads; the others drift back quietly, jumping only when far off; on stop, snap to the same frame
  function freezeTogether(){
    
    const a=anchor(),L=vid(a),b=clip(a),g=gridOf(b),seen=shownAt(L);
    const i=seen===undefined?g.n(L.currentTime):g.near(seen);
    const at=finished(L)?L.duration:g.at(i)+Math.min(.006,.35*g.gap(i));
    even();
    for(const t of shown()){
      const v=vid(t);if(!v.duration||!same(a,t))continue;
      const want=clamp(at+shift(b,clip(t)),0,v.duration);
      if(want>=v.duration){if(!finished(v))jumpTo(v,v.duration)}
      else landAt(v,want,clip(t));
    }
  }
  function level(){
    const a=anchor(),L=vid(a),b=clip(a);if(L.playbackRate!==S.rate)L.playbackRate=S.rate;
    const pts=shownAt(L),lag=pts===undefined?0:L.currentTime-pts;
    const at=performance.now()<L.soundStartUntil&&lag>.095?pts+.03:L.currentTime;
    
    const tol=L.audioTracks?.length ? .055 : .02;
    for(const t of shown()){
      const v=vid(t);if(v===L||!v.duration||v.paused||v.seeking||finished(v)||!same(a,t))continue;
      const want=at+shift(b,clip(t)),d=want-v.currentTime;
      if(want>v.duration-.1)continue;
      if(Math.abs(d)>.6)jumpTo(v,want);
      const r=S.rate*(Math.abs(d)>tol&&Math.abs(d)<=.6?1+clamp(d*3,-.6,.8):1);if(Math.abs(v.playbackRate-r)>.004)v.playbackRate=r;
    }
  }
  const even=()=>{for(const t of takes)for(const c of [t.solo,t.join])if(c&&c.v.playbackRate!==S.rate)c.v.playbackRate=S.rate};
  function toggle(){
    
    if(o.audit?.pauseJump())return;
    goal=null;const slid=scrub?.run;rest_(true);beat++;const on=slid??will??playing();will=null; 
    if(on){
      for(const t of shown())vid(t).pause();
      if(S.mode!=='one')freezeTogether();
      paint(true);o.onViewerPause?.();return;
    }
    S.started=true;setTimeout(warm,300);
    lastGlow=performance.now()+160;
    if(S.mode==='one'){const v=main();v.preload='auto';if(v.ended||v.duration&&v.currentTime>v.duration-.06)jumpTo(v,0);start(v)}
    else void sync(finished(lead())?0:vid(anchor()).currentTime,true);
  }
  let turn=0;
  const turnTo=(t,flash)=>{S.k=t.k;glass(t);letBe(t);unroll(t);unfold();badge(flash);o.cues();arrange();tune();state()};
  const drop=()=>{goal=null;if(hand){hand.path?.remove();hand.t.ink?.classList.remove('wet');hand=null;screen.classList.remove('grab')}if(scrub){peek.hidden=true;rest_(true)}}; 
  async function cut(k,{play:run,at,quiet}={}){
    if(!takes[k]||k===S.k&&at===undefined)return;
    if(flock&&S.mode!=='split')land();if(closing)drawn();
    const from=takes[S.k], to=takes[k], a=vid(from), base=clip(from), was=run??(scrub?scrub.run:S.hold?S.was:will??playing());drop();const my=++turn, t0=a.currentTime, b=vid(to);
    const want=at??(same(from,to)?t0+shift(base,clip(to)):b.ended||b.duration&&b.currentTime>b.duration-.2?0:b.currentTime), bare=S.started&&(want>.05||was);
    if(S.mode==='wipe'&&k===S.b)S.b=S.k;
    if(S.mode==='split'&&!few&&k!==S.k)S.b=S.k;
    // Keep the old picture until the new one arrives: cut frame to frame, no freeze flash, no empty room
    S.hold=S.mode!=='one'||(bare?b.readyState>1&&!b.seeking&&Math.abs(b.currentTime-want)<.03&&!to.fresh:to.still?.matches('.ready')||b.readyState>1)?null:S.hold||from;S.want=want;S.was=was;
    turnTo(to,!quiet);
    if(S.mode!=='one'){if(!few||S.mode==='wipe')await sync(t0,was);paint(true);return}
    const seen=painted(b,want);
    try{await cue(b,want,()=>my===turn)}catch(e){}
    if(my!==turn)return;
    for(const t of takes)for(const c of [t.solo,t.join])if(c&&c.v!==b&&!c.v.paused)c.v.pause(); 
    if(bare&&to.fresh){to.still.style.transition='none';fresh(to,false);void to.still.offsetWidth;to.still.style.transition=''}
    tune();loops();knobs();if(was)start(b);lastGlow=performance.now()+160; // The glow follows a beat later so the cut itself isn't delayed
    if(S.hold){await seen();if(my!==turn)return}
    S.hold=null;arrange();state();paint(true);
    if(!was&&!to.fresh)shineTo(b);else if(to.fresh&&to.still.matches('.ready'))shineTo(to.still);
    warm();
  }
  // Warm up the neighbours so a key press lands at once
  const warm=()=>{for(const t of few?cuts:[takes[S.k+1],takes[S.k-1]])if(t&&t.k!==S.k&&!(t.dur>90)){glass(t);const v=vid(t);if(!v.warm&&v.readyState<1){v.warm=true;v.preload='auto';v.load()}}};
  async function setJoin(on){
    goal=null;
    const a=main(), base=clip(), was=will??playing(), t0=a.currentTime,my=++turn;beat++;will=null;S.joined=on;
    for(const t of takes)t.pane?.classList.toggle('alt',on&&!!t.join);
    letBe(null);
    const b=main();await meta(b).catch(()=>{});if(my!==turn)return;
    await cue(b,Math.max(0,t0+shift(base,clip())),()=>my===turn).catch(()=>{});if(my!==turn)return; // Read the duration first to know how many seconds were padded
    for(const t of takes)for(const c of [t.solo,t.join])if(c&&c!==clip(t))c.v.pause();
    tune();loops();unroll(takes[S.k]);marks();state();paint(true);if(was)S.mode==='one'?start(b):void sync(b.currentTime,true);
  }
  function setMode(m){
    if(m!=='one'&&takes.length<2)return;
    tip.hidden=true;
    const from=S.mode, before=shown(), was=scrub?scrub.run:will??playing(), at=scrub?.t??main().currentTime;drop();beat++;will=null;if(closing)drawn();
    const mine=main();for(const t of takes)if(t.pane)for(const c of [t.solo,t.join])if(c&&c.v!==mine)c.v.pause();
    even();S.hold=null;S.mode=m;if(m!=='one'&&(S.b<0||S.b===S.k))S.b=S.k+1<takes.length?S.k+1:S.k-1;
    if(m==='wipe'||m==='split'&&!few)S.b=S.b===S.k?(S.k+1)%takes.length:S.b;
    const list=shown();for(const t of list)pad(t);
    if(m==='split'){
      if(flock&&flock.list.length===list.length&&flock.list.every(b=>list.includes(b.t))){arrange();wall.go(1)} 
      else{if(flock)land();lift_(from,list)}
    }else if(from==='split')back_(m,before);
    else{if(flock)land();if(m==='wipe'){arrange();drape.set(1);drape.go(S.cutAt)}else if(from==='wipe'){closing=before.find(t=>t.k!==S.k);arrange();drape.go(1)}else arrange()}
    cam.set(1,0,0);loops();knobs();tune();state();badge(false);mates();
    if(m!=='one')was&&!mine.paused?void joinIn():void sync(at,was);else if(was&&mine.paused)start(mine);
    if(m==='wipe')teach('wipe',"Drag to compare the two takes");
  }
  
  function cells(list){
    const W=lens.clientWidth,H=lens.clientHeight,n=list.length,r=list[0].ratio||16/9,g=2;let best=null;
    for(let c=1;c<=n;c++){const q=Math.ceil(n/c),w=Math.min((W-g*(c-1))/c,(H-g*(q-1))/q*r);if(!best||w>best.w+.5)best={c,q,w}}
    const {c,q,w}=best,h=w/r;return list.map((t,i)=>{const row=Math.floor(i/c),inRow=row===q-1?n-c*(q-1):c;return [(W-inRow*w-(inRow-1)*g)/2+(i%c)*(w+g),(H-q*h-(q-1)*g)/2+row*(h+g),w,h].map(v=>+v.toFixed(1))});
  }
  const seatIn=(p,[x,y,w,h])=>{p.style.cssText=`left:${x}px;top:${y}px;width:${w}px;height:${h}px`};
  
  function seat(t,mode){
    const W=lens.clientWidth,H=lens.clientHeight,r=t.ratio||16/9,w=Math.min(W,H*r),h=w/r,x=(W-w)/2,y=(H-h)/2;
    if(t.k===S.k||mode==='wipe'&&t.k===S.b){
      const z=cam.z,F=z>1.001?[cam.x,cam.y,w*z,h*z]:[x,y,w,h],a=mode==='wipe'&&t.k===S.b?x+w*S.cutAt:0,b=mode==='wipe'&&t.k===S.k?x+w*S.cutAt:W,X=Math.max(F[0],a),Y=Math.max(F[1],0);
      return {F,V:[X,Y,Math.max(1,Math.min(F[0]+F[2],b)-X),Math.min(F[1]+F[3],H)-Y]};
    }
    const f=film.getBoundingClientRect(),l=lens.getBoundingClientRect(),fw=lane.H*r,vw=Math.min(fw,t.w),mid=f.left-l.left+t.x+t.w/2,top=f.top-l.top;
    return {F:[mid-fw/2,top,fw,lane.H],V:[mid-vw/2,top,vw,lane.H]};
  }
  
  let flock=null, closing=null, wallBox=null;
  const mid=(a,b,p)=>a.map((v,i)=>v+(b[i]-v)*p);
  const wall=spring(0,{response:.44,eps:.0012,on:p=>{for(const b of flock?.list||[]){
    const q=clamp((p-b.late)/(1-b.late),0,1),F=mid(b.F,b.C,q),V=mid(b.V,b.C,q),k=F[2]/b.C[2],e=[V[1]-F[1],F[0]+F[2]-V[0]-V[2],F[1]+F[3]-V[1]-V[3],V[0]-F[0]].map(v=>Math.max(0,v/k)),st=b.t.pane.style;
    st.transform=`translate3d(${(F[0]-b.C[0]).toFixed(2)}px,${(F[1]-b.C[1]).toFixed(2)}px,0) scale(${k.toFixed(5)})`;st.clipPath=e.some(v=>v>.2)?`inset(${e.map(v=>v.toFixed(1)+'px').join(' ')})`:'none';
  }lamp.kick(80)},done:v=>touch(v)});
  function touch(v){
    const f=flock;flock=null;stage.classList.remove('flying');if(!f)return;
    for(const b of f.list){b.t.pane.classList.remove('guest','leaving');b.t.pane.style.transform=b.t.pane.style.clipPath=''}
    arrange();if(!v)for(const t of shown())fitInk(t);
  }
  const land=()=>{if(!flock)return;const v=wall.to;wall.set(v);touch(v)};
  function lift_(from,list){
    const C=cells(list);let n=0;flock={list:list.map((t,i)=>({t,C:C[i],...seat(t,from),late:t.k===S.k||from==='wipe'&&t.k===S.b?0:Math.min(.2,.06*++n)}))};
    for(const b of flock.list){seatIn(b.t.pane,b.C);b.t.pane.classList.toggle('guest',b.t.k!==S.k)}
    stage.classList.add('flying');arrange();wall.set(0);wall.go(1);
  }
  function back_(to,list){
    const rest=!flock;if(rest){const C=cells(list);let n=0;flock={list:list.map((t,i)=>({t,C:C[i],late:t.k===S.k?0:Math.min(.16,.05*++n)}))}}
    for(const b of flock.list){Object.assign(b,seat(b.t,to));const p=b.t.pane.classList;p.toggle('guest',b.t.k!==S.k);p.toggle('leaving',!shown().includes(b.t))}
    stage.classList.add('flying');if(rest)wall.set(1);drape.set(S.cutAt);arrange();wall.go(0);
  }
  
  function arrange(){
    const list=shown();stage.dataset.mode=S.mode;curtainBar.hidden=!(S.mode==='wipe'&&!flock||closing);
    bAll.setAttribute('aria-pressed',String(S.mode==='split'));bWipe.setAttribute('aria-pressed',String(S.mode==='wipe'));bJoin.setAttribute('aria-pressed',String(S.joined));
    for(const t of takes)if(t.pane){
      const on=t===S.hold||list.includes(t),p=t.pane.classList;p.toggle('on',on);p.toggle('held',t===S.hold);p.toggle('ear',on&&t.k===S.k&&S.mode==='split');
      if(!flock){p.toggle('leaving',t===closing);p.toggle('over',t===closing||S.mode==='wipe'&&t.k===S.b);if(S.mode!=='split')t.pane.style.cssText=''}
    }
    if(S.mode==='split'){const C=cells(list),x0=Math.min(...C.map(c=>c[0])),y0=Math.min(...C.map(c=>c[1]));wallBox=[x0,y0,Math.max(...C.map(c=>c[0]+c[2]))-x0,Math.max(...C.map(c=>c[1]+c[3]))-y0,C];if(!flock)list.forEach((t,i)=>seatIn(t.pane,C[i]))}
    if(!flock&&(S.mode==='wipe'||closing))hang();
  }
  
  const drape=spring(1,{response:.4,eps:.0015,on:()=>hang(),done:()=>{if(closing)drawn()}});
  function drawn(){const t=closing;closing=null;drape.set(1);if(t){t.pane.classList.remove('leaving','over');t.pane.style.clipPath=''}arrange()}
  function hang(){
    const L=takes[S.k],R=closing||takes[S.b];if(!L?.pane||!R?.pane||flock)return;
    const r=rectOf(L),x=r.x+r.w*drape.x;R.pane.style.clipPath=`inset(0 0 0 ${x.toFixed(1)}px)`;L.pane.style.clipPath=!closing&&Math.abs((L.ratio||0)-(R.ratio||0))>.02?`inset(0 ${(r.W-x).toFixed(1)}px 0 0)`:'';
    const h=Math.round(r.h)+'px',st=curtainBar.style;if(st.height!==h)st.height=h;st.transform=`translate3d(${x.toFixed(1)}px,${r.y.toFixed(1)}px,0)`;if(curtainBar.dataset.l!==L.tag)curtainBar.dataset.l=L.tag;if(curtainBar.dataset.r!==R.tag)curtainBar.dataset.r=R.tag;
    const n=Math.round(drape.x*100);if(curtainBar.now!==n){curtainBar.now=n;curtainBar.setAttribute('aria-valuenow',n);curtainBar.setAttribute('aria-valuetext',"Left "+L.tag+", right "+R.tag)}
    if(!tip.hidden&&tip.dataset.k==='wipe')tip.style.transform=`translate(${clamp(x+26,12,r.W-tip.offsetWidth-12).toFixed(0)}px,${(r.y+Math.max(68,r.h*.16)-tip.offsetHeight/2).toFixed(0)}px)`;
  }
  curtainBar.onpointerdown=e=>{
    if(closing||e.button)return;e.preventDefault();e.stopPropagation();learned('wipe');curtainBar.setPointerCapture(e.pointerId);drape.stop();curtainBar.classList.add('held');
    const r=rectOf(takes[S.k]),off=e.clientX-screen.getBoundingClientRect().left-r.x-r.w*drape.x;let was=drape.x;S.cutAt=was;
    curtainBar.onpointermove=m=>{S.cutAt=clamp((m.clientX-screen.getBoundingClientRect().left-r.x-off)/r.w,.01,.99);drape.set(S.cutAt)};
    curtainBar.onpointerup=curtainBar.onpointercancel=()=>{curtainBar.onpointermove=curtainBar.onpointerup=curtainBar.onpointercancel=null;curtainBar.classList.remove('held')}};
  curtainBar.tabIndex=0;curtainBar.setAttribute('role','slider');curtainBar.setAttribute('aria-label',"Position of the wipe");
  curtainBar.onkeydown=e=>{const d={ArrowLeft:-1,ArrowRight:1}[e.key];if(!d||e.metaKey||e.ctrlKey||e.altKey||closing)return;e.preventDefault();e.stopPropagation();learned('wipe');S.cutAt=clamp(S.cutAt+d*(e.shiftKey?.1:.02),.01,.99);drape.set(S.cutAt)};
  const hop=d=>void cut((S.k+d+takes.length)%takes.length);
  let goal=null;
  
  const position=()=>goal?.v===main()?goal.at:scrub?.t??secOf(main());
  const queue=(v,c,at,n)=>{
    if(n&&goal?.v===v){goal.moves.push(n);goal.at=stepFrom(goal.at,n,c);return}
    const q=goal={v,at:n?stepFrom(at,n,c):at,moves:n?[n]:[]};
    void (async()=>{
      try{
        if(v.readyState<1)await meta(v);
        if(q.moves.length&&!c.rateReady)await Promise.race([clipInfo(c),wait(1800)]);
        if(goal!==q||v!==main()||current!==o)return;
        const t=q.moves.reduce((x,d)=>stepFrom(x,d,c),at);goal=null;seek(t);
      }catch{if(goal===q)goal=null}
    })();
  };
  const step=n=>{
    rest_(true);const v=main(),c=clip();for(const t of shown())vid(t).pause();
    if(goal?.v===v||v.readyState<1||!c.rateReady&&!c.fps){
      v.preload='auto';queue(v,c,secOf(v),n);return;
    }
    seek(frameTime(v,n,c));
  };
  const seek=t=>{const slid=scrub?.run;rest_(true);const v=main(),f=clip().fps;fresh(takes[S.k],false);S.started=true;v.preload='auto';
    goal=null;if(v.readyState<1){queue(v,clip(),Math.max(0,t),0);return}
    const x=clamp(t,0,Math.max(0,(v.duration||0)-Math.min(.03,.65/(f||24))));if(S.mode!=='one'){bound(v,x);void sync(x,slid??will??playing())}else if(slid){jumpTo(v,x);start(v)}else landAt(v,x,clip())};
  function speed(){S.rate={1:.5,.5:.25,.25:2,2:1}[S.rate]||1;even();knobs()}
  function loopNext(){S.loop={one:'next',next:'off',off:'one'}[loopMode()];if((takes.length<2||S.mode!=='one')&&S.loop==='next')S.loop='off';loops();knobs()}
  function knobs(){
    const L=loopMode();
    kSpeed.textContent=(S.rate===.25?'¼':S.rate===.5?'½':S.rate)+'×';kSpeed.classList.toggle('lit',S.rate!==1);
    kLoop.replaceChildren(icon(...(L==='one'?['M4 9V7.5A2.5 2.5 0 016.5 5H15M12.5 2.5L15 5l-2.5 2.5M16 11v1.5a2.5 2.5 0 01-2.5 2.5H5M7.5 17.5L5 15l2.5-2.5']:L==='next'?['M3 5h9M3 10h9M3 15h6M13 12.5l4 2.5-4 2.5z']:['M3 10h11M11 6.5l3.5 3.5-3.5 3.5M17 4.5v11'])));
    kLoop.title=L==='one'?(S.mode!=='one'?"Loop the reel. Click to stop after the last clip.":takes.length<2?"Loop this take. Click to stop at the end.":"Looping this take. Click to play straight through."):L==='next'?"Playing straight through. Click to stop at the end.":"Stops at the end. Click to loop.";kLoop.setAttribute('aria-label',kLoop.title);
    kVol.replaceChildren(icon('M3 7.5h3L10 4v12l-4-3.5H3z',...(vol.m?['M13 8l4 4M17 8l-4 4']:['M13 7.5c1.3 1.5 1.3 3.5 0 5M15.5 5.5c2.3 2.7 2.3 6.3 0 9'])));kVol.title=vol.m?"Sound on":"Mute";kVol.setAttribute('aria-label',kVol.title);
    kPen.hidden=kFit.hidden=S.z<=1.01;kPen.setAttribute('aria-pressed',String(drawing()));screen.classList.toggle('pen',drawing());
  }
  // Full screen takes the whole page: the picture fills it, the note box rises when you want to talk, no need to exit to circle
  const full=()=>{const d=document,e=d.documentElement;if(d.fullscreenElement||d.webkitFullscreenElement)(d.exitFullscreen||d.webkitExitFullscreen).call(d);else void (e.requestFullscreen||e.webkitRequestFullscreen)?.call(e)};

  /* ---------- Text on picture: title, take number, timecode ---------- */
  function badge(flash){
    const t=takes[S.k];bugNum.textContent=t.tag;bugNum.append(bugMk);seal(t,0);bugNum.classList.toggle('word',/[^\d]/.test(t.tag)&&/[\u4e00-\u9fff]/.test(t.tag));bugName.textContent=t.title&&t.title!==t.tag?t.title:'';bug.hidden=takes.length<2&&!bugName.textContent;
    for(const x of takes){const on=x===t;if(x.lit===on)continue;x.lit=on;x.seg.classList.toggle('on',on);x.seg.setAttribute('aria-current',String(on));x.seg.setAttribute('role',on?'slider':'button')}
    o.row.dataset.k=S.k;for(const p of o.picks)p.b.hidden=p.at!==undefined&&p.at!==S.k;o.longRow();
    
    if(flash&&!calm()&&!document.hidden){for(const a of bug.getAnimations({subtree:true}))if(a.id)a.cancel();bugNum.animate([{transform:'translateX(-4px) scale(.96)',opacity:.45},{transform:'none',opacity:1}],{duration:190,easing:'cubic-bezier(.18,.77,.19,1)',id:'stamp'});bugName.animate([{opacity:0,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:195,delay:25,fill:'backwards',easing:'cubic-bezier(.2,.8,.2,1)',id:'stamp'})}
    o.docsNow?.(t);
  }
  const seal=(t,ms)=>t.sign?scrawl(bugMk,sign(t.sign,30,30,t.sign==='ok'?25:21,t.sign==='ok'?24:21,t.k+2),3.7,ms):bugMk.replaceChildren();
  let raf=0,lastGlow=0,lastTint=0,lastFix=0,lit=null;
  function state(){
    const on=S.hold?S.was:playing();if(lit!==on){lit=on;stage.classList.toggle('playing',on);play.setAttribute('aria-pressed',String(on))}
    if(current===o&&document.body.classList.contains('playing')!==on){document.body.classList.toggle('playing',on);lamp.kick(1000)}
    if(on&&!raf)raf=requestAnimationFrame(tick);if(!on)paint(true);
  }
  
  const mural=(g,w,h)=>{const [,,W,H,C]=wallBox,[x0,y0]=wallBox;g.fillStyle='#000';g.fillRect(0,0,w,h);shown().forEach((t,i)=>{const c=C[i],v=vid(t),s=!t.fresh&&v.readyState>1?v:t.still;if(c&&(s!==t.still||s.matches('.ready')))g.drawImage(s,(c[0]-x0)/W*w,(c[1]-y0)/H*h,c[2]/W*w,c[3]/H*h)})};
  function tick(now){
    if(!(S.hold?S.was:playing())||current!==o){raf=0;return}
    raf=requestAnimationFrame(tick);paint();
    if(now-lastGlow>(lamp.gl?48:90)&&!S.hold&&scrollY<innerHeight){lastGlow=now;shine(S.mode==='split'?mural:main(),.3)}
    if(now-lastTint>1600&&S.mode==='one'){lastTint=now;tint(spot)}
    if(S.mode!=='one'&&now-lastFix>200){lastFix=now;level()}
  }
  function paint(hard){
    const t=takes[S.k],v=main(),d=v.duration||t.dur||0,at=scrub?scrub.t:S.hold?S.want:secOf(v); // While swapping clips the timecode doesn't jump to zero
    word(o.ticker,clock(at));o.shotNow?.(t,at);
    if(d){const x=at/d,a=`translate3d(${(x*fullW).toFixed(1)}px,0,0)`,far=x*fullW>fullW-74;
      if(t.px!==a)t.head.style.transform=t.shade.style.transform=t.px=a;if(t.far!==far)t.len.classList.toggle('off',t.far=far);
      if(!v.paused)t.seen.add(Math.floor(x*20));if(!t.watched&&t.seen.size>=14){t.watched=true;t.seg.classList.add('watched')}
      const n=hard||v.paused||scrub?at.toFixed(2):String(Math.floor(at));if(t.now!==n||t.max!==d){t.now=n;t.max=d;t.seg.setAttribute('aria-valuenow',n);t.seg.setAttribute('aria-valuemax',d.toFixed(2));t.seg.setAttribute('aria-valuetext',clock(at))}}
    for(const x of S.mode==='one'?[t]:shown()){const q=vid(x),now=x===t?at:secOf(q);for(const g of x.ink?.children||[]){const s=Number(g.dataset.t),on=q.paused?Math.abs(now-s)<.045:now>s-.05&&now<s+.9;if(g.on!==on)g.classList.toggle('show',g.on=on)}}
    if(hard&&current===o&&!scrub&&!t.fresh&&v.readyState>=2)shineTo(v,300);
  }

  
  let scrub=null; 
  const lengthOf=()=>main().duration||takes[S.k].dur||0;
  const headTo=x=>{
    if(!scrub)return;const c=clamp(x,0,fullW),d=lengthOf(),pull_=Math.abs(x-c)<.05?0:rubber(x-c,150);scrub.x=x;scrub.t=Math.min(c/fullW*d,Math.max(0,d-.03));
    if(pull_!==lane.pull){lane.pull=pull_;if(!rolling)place()}paint();chase();
  };
  const slip=spring(0,{response:.5,eps:.35,on:x=>{headTo(x);if(!peek.hidden)glance()},done:()=>{if(scrub&&!scrub.held){peek.hidden=true;settle()}}}); 
  
  function chase(){
    if(!scrub||scrub.wait)return;const v=main(),s=scrub,t=s.t;if(s.got===t)return;
    fresh(takes[S.k],false);S.started=true;v.preload='auto';s.wait=true;
    const go=()=>{if(scrub!==s)return;s.got=s.t;const end=()=>{clearTimeout(late);v.removeEventListener('seeked',end);s.wait=false;if(scrub===s){shine(v,.5);chase();if(s.over&&s.got===s.t)release()}},late=setTimeout(end,1500);v.addEventListener('seeked',end);jumpTo(v,s.t);
      if(S.mode!=='one')for(const x of shown())if(vid(x)!==v&&vid(x).readyState){fresh(x,false);jumpTo(vid(x),Math.min(s.t+shift(clip(),clip(x)),(vid(x).duration||0)-.03))}};
    if(v.readyState<1){v.addEventListener('loadedmetadata',go,{once:true});v.load()}else go();
  }
  const settle=()=>{if(!scrub)return;scrub.over=true;film.classList.remove('drag');chase();if(!scrub.wait)release()};
  function release(){const s=scrub;scrub=null;if(!s)return;if(lane.pull){lane.pull=0;place()}if(s.run)S.mode==='one'?start(main()):void sync(main().currentTime,true);else{if(S.mode!=='one')void sync(main().currentTime,false);paint(true)}state()}
  
  function rest_(now){if(!scrub)return;slip.stop();clearTimeout(scrub.idle);film.classList.remove('drag');if(now){const v=main();if(scrub.got!==scrub.t&&v.readyState)jumpTo(v,scrub.t);scrub=null;lane.pull=0;place()}else settle()}
  const take=()=>{ 
    goal=null;
    if(scrub){slip.stop();clearTimeout(scrub.idle);scrub.over=false;return}
    const run=playing();for(const x of shown())vid(x).pause();const t=secOf(main());scrub={run,t,got:t,x:t/(lengthOf()||1)*fullW};
  };
  const inFilm=e=>e.clientX-film.getBoundingClientRect().left;
  const under=x=>{const k=takes.findIndex(t=>x<t.x+t.w+.5);return takes[k<0?takes.length-1:k]};
  let upAt=0;
  film.addEventListener('pointerdown',e=>{
    if(e.button||e.target.closest('.tick'))return;const x=inFilm(e),t=under(x);
    e.preventDefault();film.setPointerCapture(e.pointerId);document.activeElement?.blur?.(); 
    if(t.k!==S.k){lane.x=x;press=t;swellTo(1);askPlace();return}
    const s0=scrub&&scrub.x;take();const at=x-t.x;scrub.held=true;scrub.off=s0!==null&&s0!==undefined||Math.abs(at-scrub.x)<12?at-scrub.x:0;scrub.log=pace([]);scrub.log.add(e.timeStamp,e.clientX);
    film.classList.add('drag');swellTo(0);headTo(at-scrub.off);glance(e);
  });
  film.addEventListener('pointermove',e=>{
    const x=inFilm(e);
    if(scrub?.held){for(const c of e.getCoalescedEvents?.()||[e])scrub.log.add(c.timeStamp,c.clientX);headTo(x-takes[S.k].x-scrub.off);glance(e);return}
    if(e.pointerType==='touch'&&!press)return;
    lane.x=x;swellTo(1);askPlace();glance(e);
  });
  const letGo=e=>{
    if(press||scrub?.held)upAt=performance.now();
    if(press){const t=under(inFilm(e));press=null;askPlace();if(e.type==='pointerup'&&t.k!==S.k)void cut(t.k);return}
    if(!scrub?.held)return;const s=scrub,v=e.type==='pointerup'?s.log.at(e.timeStamp)[0]:0;s.held=false;if(S.started&&!film.matches(':hover'))peek.hidden=true;
    const edge=s.x<0?0:s.x>fullW?fullW:null;
    if(edge===null&&Math.abs(v)<220||calm())return edge===null?settle():headTo(edge),settle();
    slip.set(s.x);scrub=s;slip.go(edge??clamp(s.x+coast(v),0,fullW),{v});
  };
  film.addEventListener('pointerup',letGo);film.addEventListener('pointercancel',letGo);
  film.addEventListener('pointerleave',()=>{if(scrub?.held||press)return;peek.hidden=true;swellTo(0)});
  film.addEventListener('click',e=>{if(performance.now()-upAt<80&&e.detail)e.stopPropagation()},true); 
  
  film.addEventListener('wheel',e=>{
    if(Math.abs(e.deltaX)<=Math.abs(e.deltaY)||e.ctrlKey||scrub?.held)return;e.preventDefault();take();swellTo(0);peek.hidden=true;
    headTo(clamp(scrub.x+(e.deltaMode===1?e.deltaX*16:e.deltaX),0,fullW));clearTimeout(scrub.idle);scrub.idle=setTimeout(settle,140);
  },{passive:false});
  
  let fine_=0;
  function glance(e){
    const t=takes[S.k],x=(scrub?scrub.x:inFilm(e)-t.x),d=t.dur||lengthOf();if(!d||!scrub&&under(inFilm(e))!==t){peek.hidden=true;clearTimeout(fine_);peek.src=null;return}
    const u=clamp(x/fullW,0,1),q=t.grid.filter(q=>q.pic).reduce((m,q)=>!m||Math.abs(q.u-u)<Math.abs(m.u-u)?q:m,null),pic=q?.pic||(t.thumb.width>300?t.thumb:null);
    const put=(c,key)=>{peek.src=key;if(peekC.width!==c.width||peekC.height!==c.height){peekC.width=c.width;peekC.height=c.height}peekC.getContext('2d').drawImage(c,0,0)};
    peek.classList.toggle('bare',!!scrub||!pic);if(pic&&!scrub&&peek.src!==pic&&!(peek.src&&Math.abs(peek.src.u-u)*fullW<3))put(pic,pic);
    word(peekT,clock(scrub?scrub.t:u*d));if(peek.hidden){peek.hidden=false;peek.w=0}
    const w=peek.wide!==(peek.className+peekC.width+peekC.height)?(peek.wide=peek.className+peekC.width+peekC.height,peek.w=peek.offsetWidth):peek.w||(peek.w=peek.offsetWidth);
    peek.style.transform=`translate3d(${clamp(film.offsetLeft+t.x+lane.pull+clamp(x,0,fullW)-w/2,8,reel.clientWidth-w-8).toFixed(1)}px,0,0)`;
    clearTimeout(fine_);if(!scrub&&t.fine!==u)fine_=setTimeout(()=>{forget(j=>j.done.peek);const done=v=>{if(!v||peek.hidden||scrub||takes[S.k]!==t)return;put(print(v,Math.round(112*Math.min(2,devicePixelRatio||1))),{u})};done.peek=true;develop(clip(t).v.getAttribute('src'),()=>u*d,.5,done)},55);
  }

  
  const drawing=()=>S.pen??S.z<=1.01;
  const cam=camera(()=>{const p=takes[S.k].pane;if(!p)return {W:1,H:1,w:1,h:1};const r=rectOf(takes[S.k]);return {W:r.W,H:r.H,w:r.w,h:r.h}},c=>{
    const p=takes[S.k].pane;if(!p)return;const r=rectOf(takes[S.k]),wide=c.z>1.01;S.z=c.z;S.x=(c.x-r.x*c.z)/r.W;S.y=(c.y-r.y*c.z)/r.H;move();
    if(S.wide!==wide){S.wide=wide;if(!wide)S.pen=null;knobs()}
  });
  function move(){const a=S.z>1.001||S.z<.999?`translate(${(S.x*100).toFixed(3)}%,${(S.y*100).toFixed(3)}%) scale(${S.z.toFixed(4)})`:'';for(const t of takes)if(t.zoom&&t.za!==a)t.zoom.style.transform=t.za=a}
  const paneAt=e=>takes.find(t=>t.pane?.classList.contains('on')&&(S.mode!=='wipe'||t.k===(e.clientX<curtainBar.getBoundingClientRect().left?S.k:S.b))&&(r=>e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)(t.pane.getBoundingClientRect()))||takes[S.k];
  screen.addEventListener('wheel',e=>{ // Pinch to zoom; when zoomed, two-finger scroll pans; otherwise the page scrolls as usual
    const pinch=e.ctrlKey||e.metaKey;if(!pinch&&S.z<=1.01)return;e.preventDefault();if(flock)land();
    const r=paneAt(e).pane.getBoundingClientRect(),d=e.deltaMode===1?e.deltaY*16:e.deltaY;
    if(pinch)cam.zoom(Math.exp(-clamp(d,-40,40)*.012),e.clientX-r.left,e.clientY-r.top);else cam.nudge(-e.deltaX,-d);
  },{passive:false});
  let gz=1;screen.addEventListener('gesturestart',e=>{e.preventDefault();if(flock)land();gz=1});
  screen.addEventListener('gesturechange',e=>{e.preventDefault();const r=paneAt(e).pane.getBoundingClientRect();cam.zoom(e.scale/gz,e.clientX-r.left,e.clientY-r.top);gz=e.scale});
  let hand=null;
  const norm=(t,e)=>{const b=t.pane.getBoundingClientRect(),r=rectOf(t);return [((e.clientX-b.left)/b.width-S.x)/S.z*r.W-r.x,((e.clientY-b.top)/b.height-S.y)/S.z*r.H-r.y].map((v,i)=>v/(i?r.h:r.w))};
  screen.addEventListener('pointerdown',e=>{
    if(e.button||e.target.closest('button,.wipe,a'))return;
    if(flock)land();const t=paneAt(e),x0=cam.x,y0=cam.y;hand={t,x:e.clientX,y:e.clientY,pts:[norm(t,e)],on:false,draw:drawing(),log:pace([])};hand.log.add(e.timeStamp,e.clientX,e.clientY);if(!hand.draw){hand.caught=cam.sliding;cam.grab()}
    try{screen.setPointerCapture(e.pointerId)}catch(_){}
    if(document.activeElement===ta&&ta.value.trim()===''||document.activeElement!==ta)document.activeElement?.blur?.();e.preventDefault();
  });
  screen.addEventListener('pointermove',e=>{
    if(!hand){if(!tip.hidden&&tip.dataset.k==='ink')beside(e);return}const {t}=hand;
    for(const c of e.getCoalescedEvents?.()||[e])hand.log.add(c.timeStamp,c.clientX,c.clientY);
    if(!hand.on){if(Math.hypot(e.clientX-hand.x,e.clientY-hand.y)<6)return;hand.on=true;if(hand.draw)rest_(true);
      if(hand.draw){if(!o.hearCircle)for(const x of shown())vid(x).pause();t.faced=t.fresh?facing(t):undefined;if(t.fresh&&t.faced===v0(t))fresh(t,false);S.started=true;hand.path=sv('path',{class:'live'});t.ink.classList.add('wet');t.ink.append(hand.path);learned('ink')}else screen.classList.add('grab')}
    if(hand.draw){const list=e.getCoalescedEvents?.()||[];for(const c of list.length?list:[e])hand.pts.push(norm(t,c).map(v=>clamp(v,0,1)));const r=rectOf(t);hand.path.setAttribute('d',brush(hand.pts.map(p=>[p[0]*r.w,p[1]*r.h]),nib(r),true))}
    else cam.drag(e.clientX-hand.x,e.clientY-hand.y)
  });
  const lift=e=>{
    if(!hand)return;const h=hand;hand=null;screen.classList.remove('grab');
    if(!h.on){if(h.caught)cam.fling(0,0);else if(e.type==='pointerup'){if(S.mode==='split'&&h.t.k!==S.k)void cut(h.t.k);else toggle()}return}
    if(!h.draw){const [vx,vy]=e.type==='pointerup'?h.log.at(e.timeStamp):[0,0];cam.fling(vx,vy);return}h.path.remove();h.t.ink.classList.remove('wet');if(e.type!=='pointerup'||h.pts.length<4)return;
    circle(h.t,thin(h.pts));
  };
  screen.addEventListener('pointerup',lift);screen.addEventListener('pointercancel',lift);

  /* ---------- Circles: written into the notes with the timecode; delete the sentence and the ink goes too ---------- */
  const nib=r=>clamp(r.w/230,2.6,6.5);
  const stampOf=(c,t)=>c.name+' '+clock(t);
  const v0=t=>secOf(vid(t));
  
  const facing=t=>{const v=vid(t);if(o.audit&&t===takes[S.k]&&!scrub&&(goal?.v===v||S.hold))return goal?.at??S.want;if(!t.fresh||t.stillT===undefined||!t.still?.matches('.ready'))return secOf(v);S.started=true;const at=t.stillT;void cue(v,at).then(()=>{fresh(t,false);paint(true);fitInk(t)},()=>fresh(t,false));return at};
  function circle(t,pts){
    if(look||busy)return;
    if(o.hearCircle?.(t,pts))return;
    const c=clip(t),at=t.faced??facing(t),w=stampOf(c,at);t.faced=undefined;if(o.inkSink)return o.inkSink(at,pts);if(t.k!==S.k&&S.mode!=='wipe'){if(S.mode==='split'&&!few)S.b=S.k;turnTo(t,false)} 
    let k=o.inks.find(i=>i.w===w);const old=k?.say;if(!k)o.inks.push(k={w,n:c.name,t:at,s:[]});
    k.s.push(pts);k.say="{"+k.s.map(whereOf).join("; ")+"}";
    const cur=ta.value, i=old?inkAt(cur,w,old):-1, line=i>=0?cur.slice(0,i)+k.say+cur.slice(i+old.length):cur+(cur&&!cur.endsWith('\n')?'\n':'')+"["+w+"] "+k.say+' ';
    keepInk();write(o,line);fitInk(t,k);paint();
  }
  
  const inkAt=(s,w,say)=>{for(let a=s.indexOf("["+w+"]");a>=0;a=s.indexOf("["+w+"]",a+1)){const e=s.indexOf("\n[",a),i=s.indexOf(say,a);if(i>=0&&(e<0||i<e))return i}return -1};
  const keepInk=()=>{if(!look)set(o.key+'.ink',o.inks.length?JSON.stringify(o.inks):null)};
  
  function fitInk(t,just){
    if(!t.ink)return;const r=rectOf(t);if(!r.w)return;
    Object.assign(t.ink.style,{left:r.x+'px',top:r.y+'px',width:r.w+'px',height:r.h+'px'});t.ink.setAttribute('viewBox',`0 0 ${r.w.toFixed(1)} ${r.h.toFixed(1)}`);
    t.ink.replaceChildren();
    for(const k of [...o.inks,...(o.echo||[])])if(k.n===clip(t).name){const g=sv('g');g.dataset.t=k.t;t.ink.append(g);for(const s of k.s)g.append(sv('path',{d:brush(s.map(p=>[p[0]*r.w,p[1]*r.h]),nib(r))}))}
    paint();
  }
  o.mark=target=>{
    const slid=scrub?.run;rest_(true);if(slid)start(main()); 
    const m=o.sounds.find(x=>x.v===target)||(o.sounds.find(x=>!x.v.paused)), c=m||clip(), cur=ta.value;
    write(o,cur+(cur&&!cur.endsWith('\n')?'\n':'')+"["+c.name+' '+clock(m?c.v.currentTime:facing(takes[S.k]))+"] ");
  };
  // Several shots on one card: mark the one in hand and a line "[S07 …] Retake" appears; click again to take it back
  const MARK={ok:"Keep",so:"Tweak",no:"Retake"}, MARKED=/^(通过|微调|重拍|Keep|Tweak|Retake)(?=$|[\s，,。；;：:！!.])[\s，,。；;：:！!.]*/;
  const said=t=>{const s=noteAt(o,t.solo.name)?.text||'',m=MARKED.exec(s);return {kind:m?Object.keys(MARK).find(k=>MARK[k]===m[1]):'',rest:m?s.slice(m[0].length):s}};
  function judge(kind){
    if(!perShot||busy)return;const t=takes[S.k], was=said(t), on=was.kind===kind?'':kind;
    putNote(o,t.solo.name,(on==='ok'?MARK.ok+(was.rest&&", "):on?MARK[on]+": ":'')+was.rest);
    if(on&&on!=='ok'){const n=noteAt(o,t.solo.name);ta.focus({preventScroll:true});ta.setSelectionRange(n.b,n.b)} // For tweak or retake, leave the cursor after this line so you can say why
  }
  // Notes changed: red circles, crosses and timeline ticks follow
  function marks(){
    const kept=o.inks.filter(k=>k.p?ta.value.includes(k.say):inkAt(ta.value,k.w,k.say)>=0);
    if(kept.length!==o.inks.length&&!busy){o.inks=kept;keepInk();for(const t of takes)if(t.pane)fitInk(t)}
    const p=o.picks.find(x=>x.fill===o.option), all_=p&&p.at===undefined&&p.kind==='no'&&cuts.length>1&&cuts.every(t=>t.solo.num);
    for(const t of takes){
      const want=p&&p.at===t.k?p.kind:all_&&!t.fold?'no':perShot?said(t).kind:'', ms=t.sign===undefined?0:want==='no'?300:460;
      if(t.sign!==want){t.sign=want;t.seg.dataset.sign=want;if(want){scrawl(t.mk,sign(want,30,30,want==='ok'?23:19,want==='ok'?21:19,t.k+1),4.4,ms);if(ms&&t.k===S.k)setTimeout(()=>thump(bugNum,.94,220),ms*.72)}else t.mk.replaceChildren();if(t.k===S.k)seal(t,ms)}
      const own=[t.solo.name,t.join?.name], list=[...ta.value.matchAll(TC)].filter(m=>own.includes(m[1])), dur=c=>c.v.duration||t.dur;
      const call=m=>{const words=flat(ta.value.slice(m.index+m[0].length).split(/\n|【|\[/)[0]).replace(/(?:［[^］]*］|\{(?:circle|line)[^}]*\})\s*/g,'');return "Back to "+m[2]+':'+m[3]+'.'+m[4]+(words?" "+words:'')};
      const key=list.map(m=>m[0]).join()+(S.joined?'j':'')+(t.dur|0);if(t.tk===key){list.forEach((m,i)=>{const b=t.ticks.children[i],s=call(m);if(b&&b.title!==s){b.title=s;b.setAttribute('aria-label',s)}});continue}t.tk=key;t.ticks.replaceChildren();t.seg.classList.toggle('noted',!!list.length);
      for(const m of list){const [,n,mm,ss,ff]=m;
        const at=Number(mm)*60+Number(ss)+Number(ff)/100, c=n===t.solo.name?t.solo:t.join, d=dur(c)||at+1;
        const b=btn('',()=>void jump(t,c,at),'tick');b.style.left=clamp(at/d*100,0,100)+'%';b.title=call(m);b.setAttribute('aria-label',b.title);t.ticks.append(b);
      }
    }
  }
  async function jump(t,c,at){
    if(t.join&&(c===t.join)!==S.joined)await setJoin(c===t.join);
    const inked=o.inks.find(k=>k.n===c.name&&Math.abs(k.t-at)<.02), to=inked?inked.t+.001:Math.max(0,at-.6);
    if(t.k!==S.k)await cut(t.k,{play:false,at:to});
    for(const x of shown())vid(x).pause();fresh(t,false);S.started=true;
    await cue(vid(t),to).catch(()=>{});paint(true);if(!inked)start(vid(t));
  }
  const lamps=()=>{if(!perShot)return;const k=takes[S.k].sign;for(const b of o.signs.children){const on=b.dataset.kind===k;if(b.on===on)continue;b.on=on;b.setAttribute('aria-pressed',String(on));scrawl(b.g,sign(b.dataset.kind,14,14,on?10.5:8.6,on?10.5:8.6,b.dataset.kind.length+(on?2:4)),on?2.7:1.9,on?380:0)}};
  o.cues=()=>{marks();lamps()};

  // Focusing the note box mutes, the picture keeps playing; leaving restores sound
  ta.addEventListener('focus',()=>{const on=playing()||o.sounds.some(s=>!s.v.paused);o.duck=true;tune();for(const s of o.sounds)s.v.muted=true;if(on)update()});
  ta.addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement!==ta){o.duck=false;tune();for(const s of o.sounds)s.v.muted=vol.m;update()}},220));

  /* ---------- Where clips sat in the card text: a thumbnail that sends the clip to the screen ---------- */
  for(const p of o.picks){ // "Use take 2" shows only while watching take 2
    const t=takes.find(t=>p.clip&&(t.solo.v===p.clip||t.join?.v===p.clip))||(p.num&&cuts.length>1?takes.find(t=>t.solo.num===p.num):null);
    if(t&&cuts.length>1)p.at=t.k;
  }
  const perShot=cuts.length>1&&!o.picks.some(p=>p.at!==undefined)&&!cuts.every(t=>t.solo.num);
  if(perShot){
    o.signs.hidden=false;
    for(const [kind,key] of [['ok','A'],['so','S'],['no','D']]){
      const b=btn('',()=>judge(kind),'sg'), g=sv('svg',{viewBox:'0 0 28 28',class:'mk','aria-hidden':'true'});for(const s of sign(kind,14,14,8.6,8.6,kind.length+4))g.append(sv('path',{d:brush(s,1.9)}));
      b.append(g,make('small','',MARK[kind]));b.title=`${MARK[kind]} this one (${key})`;b.dataset.kind=kind;b.g=g;o.signs.append(b);
    }
  }
  const keepSlots=takes.length>4;
  for(const t of takes)for(const c of [t.solo,t.join])if(c){
    const u=c.unit, was=c.v.parentElement, words=u===c.v?'':flat(u.textContent).replace(/\s/g,''), bare=!words||words===c.name.replace(/\s/g,'')||/^(?:\d+号(?:（连看）)?|本条单看|接上一条连看)$/.test(words);
    if(c===t.solo){
      const s=t.slot=btn('',()=>{void cut(t.k,{play:true,at:0});scrollTo({top:0,behavior:calm()?'auto':'smooth'})},'slot');s.append(make('canvas'),make('b','',t.tag),make('small'));s.title="Play this take";c.v.replaceWith(s);
      t.home=u===c.v?s:u;if(!keepSlots&&bare)t.home.remove();
    }else if(bare&&u!==c.v)u.remove();else c.v.remove();
    for(let p=was;p&&p!==card&&!p.isConnected&&!flat(p.textContent)&&!one('img,canvas,audio',p);){const q=p.parentElement;p.remove();p=q}
  }
  for(const c of spare)(c.v.closest('.sync-box')||c.unit).remove();
  for(const g of all('.vgrid,.grid2,.vids',card))if(g.children.length){if(!one('.slot,img,audio,canvas',g)){g.classList.add('words');for(const b of all('.brief',g))if(flat(b.textContent).length<=260){b.classList.remove('brief');if(b.nextElementSibling?.matches('.more'))b.nextElementSibling.remove()}}}else{const h=g.previousElementSibling;if(h?.matches('p')&&flat(h.textContent).length<16)h.remove();g.remove()}
  o.goto=t=>{if(!t.home?.isConnected||card.hidden)return;t.home.scrollIntoView({block:'center',behavior:calm()?'auto':'smooth'})};
  o.docsNow=t=>{for(const x of takes)x.home?.classList?.toggle('now',x===t&&takes.length>1)};

  
  const learned=k=>{clearTimeout(teach.t);tip.hidden=true;if(!look)set(prefix+'tip-'+k,'2')};
  const teach=(k,s,e)=>{
    const n=Number(get(prefix+'tip-'+k))||0;
    if(n>1||look&&n||!tip.hidden)return;
    if(!look)set(prefix+'tip-'+k,String(n+1));
    tip.textContent=s;tip.dataset.k=k;tip.w=0;tip.hidden=false;
    if(e)beside(e);else hang();clearTimeout(teach.t);teach.t=setTimeout(()=>{tip.hidden=true},3200)
  };
  const beside=e=>{const b=screen.getBoundingClientRect(),w=tip.w||(tip.w=tip.offsetWidth),h=tip.offsetHeight,x=e.clientX-b.left,y=e.clientY-b.top;tip.style.transform=`translate(${(x+w+34>b.width?x-w-18:x+20).toFixed(0)}px,${clamp(y+18,64,b.height*.76-h).toFixed(0)}px)`};
  screen.addEventListener('pointerenter',e=>{if(S.started&&e.pointerType!=='touch'&&S.mode==='one')teach('ink',"Drag to circle something, then type your note",e)});
  Object.assign(o,{toggle,judge,cut,hop,seek,setMode,setJoin,full,tune,knobs,frame,state,side,tools,screen,film,clip,vid,jump,circle,fitInk,nib,
    // Where this clip's picture is in the window right now: [x,y,w,h], letterbox removed
    frameRect:(t=takes[S.k])=>{glass(t);const b=t.pane.getBoundingClientRect(),r=rectOf(t);return [b.left+r.x,b.top+r.y,r.w,r.h]},
    
    segRect:t=>{const f=film.getBoundingClientRect();return [f.left+t.x+lane.pull,f.top,t.w,lane.H]},
    step,time:position,playing,
    pen:()=>{if(S.z>1.01){S.pen=!drawing();knobs()}},
    prepareInk:()=>{o.pause();S.started=true;S.pen=true;state();knobs()},
    sight:()=>{ 
      const b=lens.getBoundingClientRect();if(S.mode==='split'&&wallBox)return [b.left+wallBox[0],b.top+wallBox[1],wallBox[2],wallBox[3]];const t=takes[S.k];if(!t.pane)return [b.left,b.top,b.width,b.height];const r=rectOf(t);return [b.left+r.x,b.top+r.y,r.w,r.h]},
    face:()=>{rest_(true);return facing(takes[S.k])}, 
    pause:()=>{goal=null;beat++;turn++;will=null;rest_(true);
      for(const t of takes)for(const c of [t.solo,t.join])c?.v.pause();
      if(S.hold){S.hold=null;arrange();state()}},
    now:()=>{const t=takes[S.k];return !t.fresh&&main().readyState>=2?main():t.still?.matches('.ready')?t.still:null},
    show:()=>{glass(takes[S.k]).classList.add('on');arrange();badge(false);knobs();tune();frame();marks();state();const s=o.now();if(s)shineTo(s)}});
}

/* ==========================================================================
   Lightbox: fills this page. Two modes, Circle and Zoom; the pointer shows which. Wheel and pinch zoom in both. Arrows flip, two images side by side in sync
   ========================================================================== */
const dialog=make('dialog','viewer'), vBar=make('div','v-bar'), vStage=make('div','v-stage'), vFoot=make('div','v-foot');
const vName=make('div','v-name'), vNum=make('span','meta'), vPct=make('span','meta v-pct'), vStrip=make('div','v-strip');
const panes=['left','right'].map(k=>{const p=make('div','v-pane '+k),im=make('img'),cap=make('span','v-cap'),ink=sv('svg',{class:'ink'});im.draggable=false;p.append(im,ink,cap);vStage.append(p);return {p,im,cap,ink,nw:0,nh:0}});
const vTip=make('div','v-tip');vTip.hidden=true;let tipTimer=0;
const vPrev=btn('',()=>go(-1),'v-arrow prev'), vNext=btn('',()=>go(1),'v-arrow next');vPrev.title="Previous ←";vNext.title="Next →";
vPrev.append(icon('M12.5 3.5L6 10l6.5 6.5'));vNext.append(icon('M7.5 3.5L14 10l-6.5 6.5'));vPrev.setAttribute('aria-label',"Previous");vNext.setAttribute('aria-label',"Next");
const vFit=btn("Fit",()=>{zoomTo(1)},'plain'), vIn=btn("+",()=>zoomBy(1.4),'plain'), vOut=btn("−",()=>zoomBy(1/1.4),'plain');vIn.title="Zoom in";vOut.title="Zoom out";
const vPair=btn("Compare",()=>pin(),'plain'), vClose=btn("Close",()=>endNote(),'plain');vClose.title='Esc';
const vTool=make('div','v-tool'), vPen=btn('',()=>hold(true),'plain v-pen'), vLoupe=btn('',()=>hold(false),'plain v-loupe');
vPen.append(sv('svg',{viewBox:'0 0 20 20',class:'ic','aria-hidden':'true'},sv('circle',{cx:10,cy:10,r:5})),"Circle");vPen.title="Drag to circle, at any zoom";
vLoupe.append(icon('M8.7 3.4a5.3 5.3 0 1 0 0 10.6a5.3 5.3 0 0 0 0-10.6z','M12.6 12.6l4 4','M8.7 6.5v4.4M6.5 8.7h4.4'),"Zoom");vLoupe.title="Click to zoom in there, click again to fit, drag to pan";
vTool.append(vPen,vLoupe);vTool.setAttribute('role','group');vTool.setAttribute('aria-label',"Pointer");
vPair.title="Pin this one left, flip through the rest, zoom and pan both together";
const vNote=make('section','clip-note'), vInput=make('textarea'), vDone=btn("Done",()=>endNote(),'prime');
vInput.rows=1;vInput.placeholder="Type a note or circle a detail";vInput.setAttribute('aria-label',"Note on this image");
vNote.append(vTool,vInput,vDone);
vBar.append(vNum,vName,vPct,vOut,vIn,vFit,vPair,vClose);vStage.append(vPrev,vNext,vTip);vFoot.append(vStrip,vNote);
dialog.append(vBar,vStage,vFoot);dialog.setAttribute('aria-label',"Image viewer");
dialog.onclose=()=>{if(activeNote&&!dialog.open)endNote()};
let V=null; // {o,list,i,pin,z,cx,cy,pen}

const gauge=()=>{for(const q of panes){q.W=q.p.clientWidth;q.H=q.p.clientHeight;q.f=q.nw?Math.min(q.W/q.nw,q.H/q.nh):1}};
const fit=q=>q.f||1;
// Pencil or magnifier. Until one is picked: a single image gets the pencil, a contact sheet gets the magnifier so panels can be opened. Once picked it sticks, through flipping and zooming
const penFirst=()=>!V.board||!!V.cell, vDraw=()=>!look&&V.pin<0&&(V.pen??penFirst());
const hold=pen=>{if(!V)return;V.pen=pen===penFirst()?null:pen;pens();refocus()};
const pens=()=>{const on=vDraw();vTool.hidden=!!look||V.pin>=0;vPen.setAttribute('aria-pressed',String(on));vLoupe.setAttribute('aria-pressed',String(!on));vStage.classList.toggle('pen',on)};
// Tall strips and flowcharts fill the width and scroll; single vertical frames (9:16, 2:3, 3:4…) show whole like landscape ones
const tall=q=>q.nh/q.nw>1.05&&q.nh/q.nw>1.25*q.H/q.W&&![9/16,9/21,9/19.5,2/3,3/4,4/5].some(r=>Math.abs(q.nw/q.nh/r-1)<.025);
const cellFit=()=>{const t=V?.cell,q=panes[1];return t&&q.nw?Math.min(q.W/(q.nw*t.w),q.H/(q.nh*t.h))/fit(q):1};
const zMax=q=>Math.max(6,5/fit(q),V?.cell?cellFit()*2:0);

function lay(q,x,y){
  if(!q.nw)return;const f=q.f,w=q.nw*f,h=q.nh*f,a=`translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${V.z.toFixed(4)})`;
  if(q.base!==f){q.base=f;q.at=0;for(const e of [q.im,q.ink]){e.style.width=w+'px';e.style.height=h+'px'}}
  if(q.at!==V.z){q.at=V.z;inkPic(q)}
  q.x=x;q.y=y;q.w=w*V.z;q.h=h*V.z;q.im.style.transform=q.ink.style.transform=a;
  const big=q.w*(V.cell?.w||1)>q.W+1||q.h*(V.cell?.h||1)>q.H+1;if(q.big!==big)q.p.classList.toggle('big',q.big=big);
}
const vc=camera(()=>{const q=panes[1];return {W:q.W||1,H:q.H||1,w:(q.nw||1)*q.f,h:(q.nh||1)*q.f}},c=>{
  const q=panes[1],l=panes[0];if(!V||!q.nw)return;
  V.z=c.z;lay(q,c.x+swipe.x,c.y);V.cx=q.w>q.W+1?(q.W/2-c.x)/q.w:.5;V.cy=q.h>q.H+1?(q.H/2-c.y)/q.h:.5;
  if(V.pin>=0&&l.nw){const w=l.nw*l.f*V.z,h=l.nh*l.f*V.z;Math.abs(w-q.w)<1&&Math.abs(h-q.h)<1?lay(l,c.x,c.y):lay(l,w<=l.W+1?(l.W-w)/2:clamp(l.W/2-V.cx*w,l.W-w,0),h<=l.H+1?(l.H-h)/2:clamp(l.H/2-V.cy*h,l.H-h,0))}
  word(vPct,Math.round(q.f*V.z*100)+"%   "+(V.cell?Math.round(q.nw*V.cell.w)+'×'+Math.round(q.nh*V.cell.h):"Original "+q.nw+'×'+q.nh));
},{max:()=>zMax(panes[1]),limit:cellFit,windowOf:()=>V?.cell});

function drawBig(){
  if(!V)return;const old=cellFit();gauge();const q=panes[1];if(V.cell&&old)V.z=cellFit()*Math.max(1,V.z/old);if(q.nw){const w=q.nw*q.f*V.z,h=q.nh*q.f*V.z;vc.set(V.z,q.W/2-V.cx*w,q.H/2-V.cy*h)}else if(V.pin>=0&&panes[0].nw)lay(panes[0],(panes[0].W-panes[0].nw*panes[0].f)/2,(panes[0].H-panes[0].nh*panes[0].f)/2);
}

new ResizeObserver(()=>{
  const q=panes[1];if(!V||!q.nw||!q.p.clientWidth||!q.p.clientHeight)return;
  if(q.W!==q.p.clientWidth||q.H!==q.p.clientHeight)drawBig();
}).observe(vStage);
const zoomBy=f=>{arrive();vc.to(clamp(vc.to_*f,cellFit(),zMax(panes[1])));refocus()};
const zoomTo=z=>{arrive();if(z===1&&V.cell)boardView.leave(true);else vc.to(z);refocus()};

const refocus=()=>(V?.o.hear?.viewFocus?.()||vInput).focus({preventScroll:true});

const inksOf=(o,label)=>{const t=noteAt(o,label)?.text||'';return o.inks.filter(k=>(k.p===label||k.face&&k.w===label)&&t.includes(k.say)).flatMap(k=>k.s)};
// Ink on images: stored at the image's own proportions, follows zoom. The line stays the same width on screen, so circling something small doesn't cover it
const nibOf=w=>clamp(w/230,2.6,6.5)/V.z;
function inkPic(q){
  q.ink.replaceChildren();if(!V||!q.pic||!q.nw)return;
  const w=q.nw*fit(q),h=q.nh*fit(q);q.ink.setAttribute('viewBox',`0 0 ${w.toFixed(1)} ${h.toFixed(1)}`);
  for(const s of inksOf(V.o,q.pic.label))q.ink.append(sv('path',{d:brush(s.map(p=>[p[0]*w,p[1]*h]),nibOf(w))}));
}
function put(q,pic,keep){
  const job=q.job=(q.job||0)+1;q.nw=0;q.base=0;q.pic=pic;q.im.style.visibility='hidden';q.ink.replaceChildren();q.im.alt=pic.label;q.cap.textContent=pic.label;
  const ready=()=>{
    if(!V||q.job!==job||q.pic!==pic||!q.im.naturalWidth)return;
    q.nw=q.im.naturalWidth;q.nh=q.im.naturalHeight;q.base=0;
    // Tall strips and flowcharts: fill the width, start at the top, scroll down
    gauge();if(!keep&&!q.swap&&q===panes[1]){V.z=1;V.cx=V.cy=.5;if(tall(q)&&V.pin<0){V.z=clamp(Math.min(q.W/q.nw,1.5)/fit(q),1,zMax(q));V.cy=0}}
    q.im.style.visibility='';drawBig();if(q===panes[1]){shineTo(q.im,500);boardView.scan(job)}
  };
  q.im.onload=ready;
  q.im.onerror=()=>{if(!V||q.job!==job||q.pic!==pic)return;if(q.im.getAttribute('src')!==pic.src)q.im.src=pic.src;else{q.cap.textContent="This image wouldn't load. Check the file.";q.p.classList.add('bad')}};
  q.p.classList.remove('bad');q.swap=false;q.loadingFull=false;
  if(pic.full!==pic.src&&pic.im.complete&&pic.im.naturalWidth){ // Show the thumbnail first and swap in the original when it arrives, no gap
    q.loadingFull=true;q.im.src=pic.src;
    const big=new Image();big.onload=()=>{if(V&&q.job===job&&q.pic===pic){q.loadingFull=false;q.swap=true;q.im.src=pic.full}};
    big.onerror=()=>{if(V&&q.job===job&&q.pic===pic){q.loadingFull=false;if(q.nw&&q===panes[1])boardView.scan(job)}};
    big.src=pic.full;
  }else q.im.src=pic.full;
  if(q.im.complete&&q.im.naturalWidth)ready();
}
function stopPicture(){
  vc.stop();slip_.stop();clearTimeout(swipe.idle);swipe.x=0;ghost.hidden=true;
  lastTap=0;tapIn=false;
  if(drag){drag.path?.remove();drag.q.ink.classList.remove('wet');drag=null;vStage.classList.remove('drag')}
}
function showPic(i,keep,route){
  arrive();stopPicture();boardView.reset(route);V.i=i;const pic=V.list[i];
  put(panes[1],pic,keep);
  vNum.textContent=V.list.length>1?(i+1)+' / '+V.list.length:'';
  vName.replaceChildren(make('strong','',pic.name));if(pic.more)vName.append(make('span','',pic.more));vName.title=pic.name+(pic.more?" "+pic.more:'');
  vInput.value=noteAt(V.o,pic.label)?.text||'';growNote();
  [...vStrip.children].forEach((b,k)=>{b.setAttribute('aria-current',String(k===i));b.classList.toggle('pinned',k===V.pin)});
  const b=vStrip.children[i];if(b)vStrip.scrollTo({left:b.offsetLeft-vStrip.clientWidth/2+b.offsetWidth/2,behavior:calm()||!vStrip.scrollLeft&&!i?'auto':'smooth'});
  refocus();
}
function go(d){arrive();if(V?.cell)return boardView.move(d);if(V?.back||V?.restore)return boardView.browse(d);if(V&&V.list.length>1)showPic((V.i+d+V.list.length)%V.list.length,V.pin>=0)}
function pin(){
  if(V.pin>=0){V.pin=-1;dialog.classList.remove('pair');vPair.textContent="Compare";showPic(V.i);return}
  V.pin=V.i;dialog.classList.add('pair');vPair.textContent="Stop comparing";V.z=1;V.cx=V.cy=.5;gauge();
  put(panes[0],V.list[V.pin],true);showPic((V.i+1)%V.list.length,true);
}
function growNote(){vInput.style.height='auto';vInput.style.height=Math.min(150,vInput.scrollHeight+2)+'px'}
// Each image's note is its own line in the main box; come back and keep editing
const isHead=(o,s)=>o.pics.some(p=>p.label===s)||(o.names||[]).some(n=>s===n||s.startsWith(n)&&/^ \d+:\d\d\.\d\d$/.test(s.slice(n.length)))||(o.secs||[]).some(n=>s.startsWith(n+' · '));
function noteAt(o,label){
  const h="["+label+"]", t=o.ta.value;let a=t.startsWith(h)?0:t.indexOf('\n'+h);
  if(a<0)return null;if(a||!t.startsWith(h))a+=1;
  let b=a+h.length;do b=t.indexOf("\n[",b+1);while(b>=0&&!isHead(o,t.slice(b+2,t.indexOf("]",b+2))));if(b<0)b=t.length;
  return {a,b,text:t.slice(a+h.length,b).trim()};
}
function putNote(o,label,text){
  if(busy)return;
  const n=noteAt(o,label), t=o.ta.value, line=text?"["+label+"] "+text:'';
  o.ta.value=n?[t.slice(0,n.a).replace(/\n$/,''),line,t.slice(n.b).replace(/^\n/,'')].filter(Boolean).join('\n')
    :line?(t.trim()?t.trimEnd()+'\n':'')+line:t;
  o.option=picked(o);persist(o);
}

let trip=null; 
const arrive=()=>{if(!trip)return;trip.stop();trip=null;panes[1].im.style.opacity=''}; 
const inThumb=im=>{const r=im.getBoundingClientRect(),a=im.naturalWidth/im.naturalHeight,w=Math.min(r.width,r.height*a);return [r.left,r.top,w,w/a]};
const inBig=()=>{const q=panes[1],b=q.p.getBoundingClientRect(),F=[b.left+q.x,b.top+q.y,q.w,q.h],x=Math.max(F[0],b.left),y=Math.max(F[1],b.top),w=Math.min(F[0]+F[2],b.right)-x,h=Math.min(F[1]+F[3],b.bottom)-y;return {r:[x,y,w,h],c:[(x-F[0])/F[2],(y-F[1])/F[3],w/F[2],h/F[3]]}};
const canFly=im=>im&&!calm()&&!document.hidden&&im.isConnected&&im.complete&&im.naturalWidth&&im.getClientRects().length&&(r=>r.bottom>0&&r.top<innerHeight)(im.getBoundingClientRect());
let homeTo=null; 
function openPic(o,i,quiet){
  if(busy||current!==o||!o.pics[i])return;
  endNote(true);o.pause?.();for(const s of o.sounds||[])s.v.pause();
  const im=o.pics[i].im, go_=!quiet&&canFly(im), from=go_&&inThumb(im), big=panes[1].im;
  const selected=o.pics[i];
  const list=o.pics.filter(p=>p===selected||!p.supplement||p.supplement.open);
  i=list.indexOf(selected);
  V={o,list,i,pin:-1,z:1,cx:.5,cy:.5,pen:null};activeNote={o};
  dialog.classList.remove('pair');dialog.classList.toggle('alone',list.length<2);vPair.textContent="Compare";
  vStrip.replaceChildren(...(list.length<2?[]:list.map((p,k)=>{const b=btn('',()=>showPic(k,V.pin>=0),''),im=make('img');im.src=p.src;im.alt='';im.loading='lazy';b.title=p.label;b.setAttribute('aria-label',p.label);b.append(im);b.classList.toggle('noted',!!noteAt(o,p.label));return b})));
  dialog.prepend(glow,veil);dialog.showModal();document.documentElement.classList.add('still');showPic(i);update();
  if(go_&&panes[1].nw){big.style.opacity=0;const land_=()=>{big.style.opacity='';trip=null};
    trip=fly([{src:im,a:{r:from},b:inBig()}],{host:dialog,response:.4,done:there=>{land_();if(!there)shut_()}})}
}
function shut_(){
  if(!activeNote)return;const o=activeNote.o;o.hear?.viewClosed?.();stopPicture();boardView.reset();activeNote=homeTo=null;V=null;spin.at=-1e4;swipe.lock=0;
  if(dialog.open)dialog.close();document.documentElement.classList.remove('still');
  document.body.prepend(glow,veil);
  for(const q of panes){q.job++;q.im.onload=q.im.onerror=null;q.im.removeAttribute('src');q.ink.replaceChildren();q.nw=0;q.pic=null}
  document.activeElement?.blur?.();   // Don't leave focus on that image, so ⌘+Return submits instead of reopening it
  update();noted(o);const s=o.now?.();if(s&&scrollY<innerHeight*.5)shineTo(s);
}
function endNote(now){
  if(!activeNote)return;
  if(trip&&now!==true)return trip.back();
  arrive();
  if(homeTo&&now!==true&&panes[1].nw)return homeTo();
  const back=V?.list[V.i]?.im, q=panes[1];
  if(now===true||!dialog.open||!q.nw||!canFly(back))return shut_();
  const a=inBig(), pic=make('canvas'), k=Math.min(1,2200/q.nw);pic.width=Math.round(q.nw*k);pic.height=Math.round(q.nh*k);pic.getContext('2d').drawImage(q.im,0,0,pic.width,pic.height);
  shut_();const to=inThumb(back);back.style.opacity=0;
  fly([{src:pic,a,b:{r:to}}],{response:.36,done:()=>{back.style.opacity=''}});
}
vInput.oninput=()=>{if(!V)return;const p=V.list[V.i],text=boardView.merge(vInput.value.trim());putNote(V.o,p.label,text);vStrip.children[V.i]?.classList.toggle('noted',!!text);
  const left_=V.o.inks.filter(k=>!((k.p===p.label||k.face&&k.w===p.label)&&!text.includes(k.say)));if(left_.length!==V.o.inks.length){V.o.inks=left_;if(!look)set(V.o.key+'.ink',left_.length?JSON.stringify(left_):null);inkPic(panes[1])}
  growNote()};
function circlePic(q,pts){
  const o=V.o,p=q.pic.label;if(look)return;
  const cell=V.cell?.i;let k=o.inks.find(i=>i.p===p&&i.cell===cell);const old=k?.say;if(!k)o.inks.push(k={p,w:p,s:[],cell});
  k.s.push(pts);k.say="{"+k.s.map(whereOf).join("; ")+"}";
  const t=vInput.value;vInput.value=old&&t.includes(old)?t.replace(old,k.say):k.say+' '+t;
  set(o.key+'.ink',JSON.stringify(o.inks));vInput.oninput();inkPic(q);refocus();vInput.setSelectionRange(vInput.value.length,vInput.value.length);
}
dialog.addEventListener('keydown',e=>{
  if(!V||e.isComposing||e.keyCode===229)return;
  if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();e.stopPropagation();endNote();return}
  if(e.key==='Escape'){e.preventDefault();endNote();return}
  if(e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return;
  if(e.target===vInput&&(vInput.value||V.o.hear?.viewFocus))return; 
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();go(e.key==='ArrowRight'?1:-1)}
});
const paneOf=e=>panes.find(q=>q.p.contains(e.target))||panes[1];
// Mouse wheel = zoom. Trackpad: pinch = zoom, two fingers pan when zoomed (it reports whole numbers, exactly a third of the legacy wheel value)
const whole=x=>Math.abs(x-Math.round(x))<1e-4;
const isPad=e=>e.deltaMode===0&&[devicePixelRatio,devicePixelRatio/2].some(z=>whole(e.deltaX*z)&&whole(e.deltaY*z)&&Math.abs(e.wheelDeltaY+3*e.deltaY*z)<.01); // Still recognised when the page is zoomed
let spin={at:-1e4,pad:false,pan:false,z:1};
vStage.addEventListener('wheel',e=>{
  if(!V)return;e.preventDefault();arrive();
  const q=paneOf(e), r=q.p.getBoundingClientRect(), pinch=e.ctrlKey||e.metaKey, gap=e.timeStamp-spin.at;
  if(gap>160){ // Decide at the start of a gesture (momentum included) what it does
    const pad=isPad(e);
    spin={pad,pan:q.big&&(pad||!V.cell&&V.pin<0&&tall(q)),side:pad&&!V.cell&&!q.big&&V.pin<0&&V.list.length>1&&Math.abs(e.deltaX)>Math.abs(e.deltaY)*1.2,z:V.z};
  }
  spin.at=e.timeStamp;
  if(!q.nw)return;
  if(!pinch&&spin.pan){vc.nudge(-e.deltaX,-e.deltaY);return}
  if(!pinch&&spin.side){slideBy(-e.deltaX);return}
  const d=(e.deltaMode===1?e.deltaY*16:e.deltaY)||0;if(!d)return;
  let f=pinch?Math.exp(-clamp(d,-40,40)*.012):Math.exp(-Math.sign(d)*clamp(Math.abs(d),spin.pad||gap<40?0:55,120)*.0022);
  if(!pinch&&!spin.pad){vc.to(clamp(vc.to_*f,cellFit(),zMax(panes[1])),e.clientX-r.left,e.clientY-r.top,.24);return} 
  if(spin.pad&&!pinch)f=clamp(V.z*f,spin.z/2.5,spin.z*2.5)/V.z; // One flick zooms 2.5× at most, never to the end
  vc.zoom(f,e.clientX-r.left,e.clientY-r.top);
},{passive:false});

const swipe={x:0,v:0,lock:0,idle:0}, ghost=make('img','ghost');ghost.draggable=false;ghost.alt='';ghost.hidden=true;panes[1].p.append(ghost);
const slip_=spring(0,{response:.34,eps:.4,on:x=>slideTo(x),done:x=>{if(!x||!V)return ghost.hidden=true;const d=x<0?1:-1;swipe.x=0;go(d);ghost.hidden=true}});
function slideTo(x){
  const q=panes[1];if(!V||!q.nw)return;swipe.x=x;lay(q,vc.x+x,vc.y);const d=x<0?1:-1,n=V.list[V.back?boardView.neighbor(d):(V.i+d+V.list.length)%V.list.length]?.im;
  if(!x||!n?.naturalWidth){ghost.hidden=true;return}
  const f=Math.min(q.W/n.naturalWidth,q.H/n.naturalHeight),w=n.naturalWidth*f,h=n.naturalHeight*f;if(ghost.of!==n){ghost.of=n;ghost.src=n.currentSrc||n.src}
  ghost.hidden=false;Object.assign(ghost.style,{width:w+'px',height:h+'px',transform:`translate(${((q.W-w)/2+x+d*(q.W+24)).toFixed(1)}px,${((q.H-h)/2).toFixed(1)}px)`});
}
function slideBy(dx){
  const now=performance.now();if(swipe.lock){if(Math.abs(dx)>Math.max(14,swipe.last*1.6)||now-swipe.at>160)swipe.lock=0;swipe.last=Math.abs(dx);swipe.at=now;if(swipe.lock)return}
  if(slip_.busy){if(Math.abs(slip_.to)>1)return;slip_.stop()}swipe.v=dx;slideTo(swipe.x+dx);clearTimeout(swipe.idle);
  const W=panes[1].W,far=Math.abs(swipe.x)>W*.26||Math.abs(swipe.x)>50&&Math.abs(dx)>34&&dx*swipe.x>0;
  if(far){swipe.lock=1;swipe.last=Math.abs(dx);swipe.at=now;slip_.set(swipe.x);slip_.go(Math.sign(swipe.x)*(W+24),{v:clamp(dx*60,-5000,5000)})}
  else swipe.idle=setTimeout(()=>{slip_.set(swipe.x);slip_.go(0)},90);
}
let vgz=1; // Safari trackpad pinch
vStage.addEventListener('gesturestart',e=>{e.preventDefault();vgz=1});
vStage.addEventListener('gesturechange',e=>{if(!V)return;e.preventDefault();const q=paneOf(e),r=q.p.getBoundingClientRect();vc.zoom(e.scale/vgz,e.clientX-r.left,e.clientY-r.top);vgz=e.scale});
let drag=null;
const onPic=(q,e)=>{const r=q.p.getBoundingClientRect();return [(e.clientX-r.left-q.x)/q.w,(e.clientY-r.top-q.y)/q.h].map(v=>clamp(v,0,1))};
vStage.addEventListener('pointerdown',e=>{
  if(!V||e.button||e.target.closest('button'))return;
  arrive();const q=paneOf(e);drag={q,x:e.clientX,y:e.clientY,log:pace([]),caught:vc.sliding,far:false,on:e.target===q.im,draw:vDraw()&&!!q.nw,pts:q.nw?[onPic(q,e)]:[]};
  drag.log.add(e.timeStamp,e.clientX,e.clientY);if(!drag.draw)vc.grab();try{vStage.setPointerCapture(e.pointerId)}catch(_){}
  e.preventDefault();
});
vStage.addEventListener('pointermove',e=>{
  if(!drag||!V)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y,q=drag.q;if(Math.hypot(dx,dy)>(drag.draw?6:4))drag.far=true;
  for(const c of e.getCoalescedEvents?.()||[e])drag.log.add(c.timeStamp,c.clientX,c.clientY);if(!drag.far)return;
  if(drag.draw){
    const list=e.getCoalescedEvents?.()||[];for(const c of list.length?list:[e])drag.pts.push(onPic(q,c));
    if(!drag.path){q.ink.append(drag.path=sv('path',{class:'live'}));q.ink.classList.add('wet')}const w=q.w/V.z,h=q.h/V.z;drag.path.setAttribute('d',brush(drag.pts.map(p=>[p[0]*w,p[1]*h]),nibOf(w),true));
  }else if(q.big){vStage.classList.add('drag');vc.drag(dx,dy)}
});
let lastTap=0,tapIn=false;
const vHint=()=>{vTip.textContent="Drag to circle. To zoom, switch to Zoom.";vTip.hidden=false;clearTimeout(tipTimer);tipTimer=setTimeout(()=>{vTip.hidden=true},2600)};
const drop=e=>{
  if(!drag||!V){drag=null;return}
  const {q,far,on,draw,pts,path,log,caught}=drag;drag=null;vStage.classList.remove('drag');path?.remove();q.ink.classList.remove('wet');
  if(e.type==='pointerup'&&far&&draw&&pts.length>3&&pts.some(p=>p.every(v=>v>0&&v<1)))circlePic(q,thin(pts)); // Starting on the black edge is fine; a stroke that never touches the image does not count
  else if(far&&!draw){const [vx,vy]=e.type==='pointerup'?log.at(e.timeStamp):[0,0];vc.fling(vx,vy)} 
  else if(e.type==='pointerup'&&!far){
    const r=q.p.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,again=lastTap>0&&e.timeStamp-lastTap<330;lastTap=e.timeStamp;
    if(caught&&!again)vc.fling(0,0);             
    else if(draw&&on)vHint();                    // Pencil in hand: a click does not zoom, it says how to
    else if(V.cell&&!again)boardView.leave();
    else if(!on)endNote();                       // Click the black edge to close
    else if(V.cell&&again)vc.to(clamp(cellFit()*2,1,zMax(q)),x,y);
    else if(boardView.pick(q,e)){tapIn=true}
    else if(again&&tapIn)vc.to(clamp(vc.to_*2,1,zMax(q)),x,y); 
    else if(tapIn=V.z<=1.05)vc.to(Math.max(2,1/fit(q)),x,y);   // Zoom in where you click
    else zoomTo(1);                              // Already zoomed: click to go back to fit
  }
  if(V)refocus();
};
vStage.addEventListener('pointerup',drop);vStage.addEventListener('pointercancel',drop);

/* ---------- Image wiring: click to fill this page, no new tab; linked images use the original ---------- */
function wirePics(o){
  const pics=all('img',o.card), used=new Map();
  const ownNum=/^(?:(?:图|Frame)\s*(\d{1,3})(?![\d.])\s*[·、：:]?\s*|(\d{1,2})\s*[·、]\s*)/;   // Only "Frame 3 · …" or "3 · …" count as numbers, "204.1 …" doesn't
  const raws=pics.map(im=>{
    const u=im.closest('.unit')||im, fig=im.closest('figure');
    const cap=flat(fig&&one('figcaption',fig)?.textContent||(u===im?'':u.textContent.replace(/(?:打开原图|Open original)\s*\d*/g,'')));
    const lead=flat(im.dataset.label||(u===im||fig?'':one('b,strong,h3,h4',u)?.textContent)||'');
    let name=lead||(cap.length<=60?cap:'')||(/^\d*$/.test(im.alt)?'':flat(im.alt))||flat(im.title)||cap.slice(0,40)||tail(im.getAttribute('src')||'');
    name=name.replace(/[【】\[\]\r\n]/g,' ').trim();
    return {im,name,cap:cap.startsWith(lead)?cap.slice(lead.length).replace(/^[\s：:—-]+/,''):cap,num:(m=>m&&(m[1]||m[2]))(ownNum.exec(name)),ref:/对照|参考|定妆|\b[Rr]ef\b|[Rr]eference|[Cc]ast/.test(one('summary',im.closest('details')||im)?.textContent||'')};
  });
  const numbered=raws.some(r=>r.num);
  o.pics=raws.map(({im,name,cap,num,ref},i)=>{
    const a=im.closest('a[href]'), src=im.getAttribute('src'), full=im.dataset.full||(a&&isPic(a.getAttribute('href'))?a.getAttribute('href'):src);
    const short=name.replace(ownNum,'').slice(0,44);
    // Use the author's numbers; unnumbered images keep just their name, so numbers never collide
    let label=num?"Frame "+num+(short?' · '+short:''):numbered&&short?(ref?"Ref · ":'')+short:"Frame "+(i+1)+(short?' · '+short:'');
    const seen=(used.get(label)||0)+1;used.set(label,seen);if(seen>1)label+=" ("+seen+")";
    const pic={im,src,full,label,ref,name:num?label:short||label,more:cap===name||cap.replace(ownNum,'')===short?'':cap};
    const open=e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.button)return;e.preventDefault();openPic(o,i)};
    if(a)a.addEventListener('click',e=>{if(e.target===im||all('img',a).length===1)open(e)});
    else{im.tabIndex=0;im.addEventListener('click',open);im.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.metaKey&&!e.ctrlKey){e.preventDefault();openPic(o,i)}})}
    if(im.closest('.unit')!==im){const ph=make('span','photo');im.before(ph);ph.append(im)}
    im.addEventListener('pointerenter',()=>{if(!activeNote&&im.complete&&im.naturalWidth&&!o.playing?.())shineTo(im,900)});
    return pic;
  });
  for(const a of all('a[href]',o.card)){ // Text links like "Open original 3" open here too
    if(one('img',a)||!isPic(a.getAttribute('href')))continue;
    const k=o.pics.findIndex(p=>[p.full,p.src].includes(a.getAttribute('href')));if(k<0)continue;
    if(/^(?:打开原图|Open original)\s*\d*$/.test(flat(a.textContent)))a.classList.add('dup');
    a.addEventListener('click',e=>{if(e.metaKey||e.ctrlKey||e.shiftKey)return;e.preventDefault();openPic(o,k)});
  }
}
// Images with notes get a red mark on the thumbnail and the words underneath
function noted(o){
  for(const [i,p] of o.pics.entries()){
    const n=noteAt(o,p.label)?.text||'';if((p.noted||'')===n)continue;
    const had=!!p.noted;p.noted=n;p.mk?.remove();p.said?.remove();p.mk=p.said=null;
    const box=p.im.parentElement.matches('.photo')?p.im.parentElement:null;box?.closest('.unit')?.classList.toggle('marked',!!n);if(!n||!box)continue;
    const H=Math.round(1000*(p.im.naturalHeight||9)/(p.im.naturalWidth||16)), drawn=inksOf(o,p.label);
    p.mk=sv('svg',{class:'ink show',viewBox:'0 0 1000 '+H,preserveAspectRatio:'xMinYMin meet'});box.append(p.mk);
    scrawl(p.mk,drawn.length?drawn.map(s=>s.map(a=>[a[0]*1000,a[1]*H])):sign('ok',74,70,46,42,i+1),9,drawn.length||had?0:460);
    const words=n.replace(/(?:［[^］]*］|\{(?:circle|line)[^}]*\})\s*/g,'');if(words){p.said=make('div','said',words);(box.closest('a')||box).after(p.said)}
  }
}

/* ==========================================================================
   Reader: scripts and long text. Scenes on the left, text in the middle, your margin notes on the right
   Select a line to note just that line: [S03 · the line] …; changes since the version you last read are marked
   ========================================================================== */
const BLOCK='p,li,.line,blockquote,.ask';
const quoteBtn=btn("Note",()=>quoteBtn.say?.(),'quote');quoteBtn.hidden=true;quoteBtn.title="Note just this line (M)";
quoteBtn.addEventListener('pointerdown',e=>e.preventDefault()); // Keep the selection from vanishing
const bare=s=>s.replace(/[\s【】]/g,'');
function wireText(o){
  const book=one('.book',o.card), roots=book?[one('.script',book)]:o.rich?[]:all('.paper,.doc-pane',o.card).filter(e=>!e.parentElement.closest('.paper,.doc-pane'));
  if(!roots.length)return;
  const blocks=roots.flatMap(r=>all(BLOCK,r).filter(e=>!e.parentElement.closest('.line,li,blockquote')&&!e.closest('.slip,.tbl')&&flat(e.textContent)));
  const secs=[], secOf=new Map(), names=new Set();
  { // Which scene each block belongs to; long text without scenes goes under its heading
    const heads=roots.flatMap(r=>all('.scene,.fore,h2,h3,h4,h5,summary',r)).filter(h=>h.matches('.scene')||!h.closest('.scene'));let k=0; 
    const add=(el,name)=>{let n=flat(name).replace(/[【】\[\]·]/g,' ').slice(0,16).trim()||"Text";for(let j=2;names.has(n);j++)n=n.replace(/ \d+$/,'')+' '+j;names.add(n);const s={el,name:n,blocks:[]};secs.push(s);return s};
    let cur=null;
    for(const b of blocks){
      while(k<heads.length&&heads[k].compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING){const h=heads[k++];cur=add(h,h.dataset.no||h.dataset.name||h.parentElement.dataset?.name||[...h.childNodes].filter(n=>!n.matches?.('.gist')).map(n=>n.textContent).join(''))}
      cur=cur||add(b,"Text");cur.blocks.push(b);secOf.set(b,cur);
    }
  }
  /* Character index: with spaces removed, which node and offset each character is at */
  o.secs=secs.map(s=>s.name);
  const indexOf=s=>{
    if(s.str!==undefined)return s;s.str='';s.at=[];
    for(const b of s.blocks){const w=document.createTreeWalker(b,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode())for(let i=0;i<n.data.length;i++)if(bare(n.data[i])){s.str+=n.data[i];s.at.push([n,i])}}
    return s;
  };
  const find=(s,q)=>{ // "start … end" abbreviates a long line; a trailing (2) means the second identical one in the scene
    const m=/(?:（| \()(\d+)[）)]$/.exec(q), nth=m?Number(m[1]):1, [a,b]=(m?q.slice(0,m.index):q).split(' … ').map(bare);indexOf(s);
    let i=-1;for(let k=0;k<nth;k++){i=s.str.indexOf(a,i+1);if(i<0)return m?find(s,q.slice(0,m.index)):null}
    let e=i+a.length;if(b){const j=s.str.indexOf(b,e);if(j<0)return null;e=j+b.length}
    return [i,e];
  };
  const spot=(s,i,e)=>{ // Give these words a short name: recognisable, and pointing to only this spot
    const words=(a,b)=>{let t='';for(let k=a;k<b;k++){const [n,j]=s.at[k],p=s.at[k-1];if(k>a&&(p[0]!==n?/[a-z.,!?]/i.test(p[0].data[p[1]]):j>p[1]+1))t+=' ';t+=n.data[j]}return t}; // Keep English spaces as they were
    let q=e-i>30?words(i,i+14)+' … '+words(e-10,e):words(i,e);
    for(let k=2;k<40;k++){const f=find(s,q);if(f&&f[0]===i)break;q=q.replace(/(?:（| \()\d+[）)]$/,'')+" ("+k+")"}
    return s.name+' · '+q;
  };
  const lead=t=>{const m=/^(?:.{5,22}?[。！？!?；，,：:—…]+|.{5,40}?[.!?;,:]+)[”」』’\"]?/.exec(t);return m?m[0]:t.slice(0,20)}; // Clicking "Note": name it after the first half-sentence of the block
  const offs=(s,n,i)=>{indexOf(s);let a=s.at.findIndex(x=>x[0]===n&&x[1]>=i);if(a>=0)return a;a=s.at.findIndex(x=>x[0].compareDocumentPosition(n)&Node.DOCUMENT_POSITION_PRECEDING);return a<0?s.at.length:a};
  const hitOf=r=>{
    const b=blocks.find(x=>r.intersectsNode(x)&&!(r.endContainer===x&&!r.endOffset));if(!b)return null;
    const s=secOf.get(b), text=(n,i)=>n.nodeType===3?[n,i]:[n.childNodes[i]||n,-1];
    const st=text(r.startContainer,r.startOffset), en=text(r.endContainer,r.endOffset);
    let i=s.blocks[0].compareDocumentPosition(st[0])&Node.DOCUMENT_POSITION_PRECEDING?0:offs(s,...st), e=s.blocks.at(-1).compareDocumentPosition(en[0])&Node.DOCUMENT_POSITION_FOLLOWING&&!s.blocks.at(-1).contains(en[0])?s.at.length:offs(s,...en);
    return e>i?{s,i,e,r}:null;
  };
  const chosen=()=>{const g=getSelection();return !g||g.isCollapsed||!g.rangeCount?null:hitOf(g.getRangeAt(0))}; // The current selection
  const labelOf=hit=>{
    if(!hit.b)return spot(hit.s,hit.i,hit.e);
    const s=secOf.get(hit.b);indexOf(s);const n=s.at.findIndex(x=>hit.b.contains(x[0])),say=one('.talk>p',hit.b)||hit.b;
    const who=one('.who',hit.b), skip=who?bare(who.textContent).length:0, t=s.str.slice(n,n+skip+bare(say.textContent).length); // For dialogue take only the first-language line
    return spot(s,n+skip,n+skip+lead(t.slice(skip)).length);
  };
  
  o.pointing=()=>{const h=chosen()||o.saying?.hit||(o.over?.isConnected&&!quoteBtn.hidden&&{b:o.over});if(h)return labelOf(h);const y=innerHeight*.42,b=blocks.find(b=>{const r=b.getBoundingClientRect();return r.height&&r.bottom>y});return b&&b.getBoundingClientRect().top<innerHeight*.8?labelOf({b}):''};
  let reveal=0;
  function quote(at){
    const hit=at||chosen()||o.saying?.hit||(o.over&&{b:o.over});if(!hit||busy)return false;
    const label=labelOf(hit);
    getSelection()?.removeAllRanges();quoteBtn.hidden=true;
    const ta=o.ta;ta.value=ta.value.replace(/\n?[【\[][^】\]\n]* · [^】\]\n]*[】\]][ \t]*$/,''); // If the last pick got no words, replace it with this one
    const had=noteAt(o,label);let pos;
    if(had)pos=had.b;else{ta.value=(ta.value.trim()?ta.value.trimEnd()+'\n':'')+"["+label+"] ";pos=ta.value.length}
    o.option=picked(o);persist(o);ta.focus({preventScroll:true});ta.setSelectionRange(pos,pos);if(!had)ta.scrollTop=ta.scrollHeight;
    const y=scrollY;clearTimeout(reveal);
    reveal=setTimeout(()=>{ 
      if(current!==o||document.activeElement!==ta||Math.abs(y-scrollY)>1)return;
      const x=live.get(label),r=x&&rectsOf(x.hit,x.s).at(-1),low=innerHeight-o.aside.offsetHeight-36;
      if(r&&r.bottom>low&&r.top<innerHeight)scrollBy({top:r.bottom-low,behavior:calm()?'auto':'smooth'});
    },280);
    return true;
  }
  const stamp=o.mark;o.mark=t=>stamp&&!chosen()?stamp(t):quote();   // Cards with clips: with nothing selected, M still stamps the time
  o.pickText=()=>{const c=chosen();return !!c&&quote(c)};

  /* ---------- Margin notes: a red underline, the words beside it ---------- */
  const host=roots[0], pen=sv('svg',{class:'under','aria-hidden':'true'}), live=new Map();host.classList.add('noted-text');host.append(pen);
  let dots=()=>{}; 
  const rectsOf=([i,e],s)=>{const out=[];let k=i;
    while(k<e){const n=s.at[k][0];let j=k;while(j+1<e&&s.at[j+1][0]===n)j++;const r=document.createRange();r.setStart(n,s.at[k][1]);r.setEnd(n,s.at[j][1]+1);out.push(...r.getClientRects());k=j+1}
    return out.filter(r=>r.width>1)};
  function under(x,ms){
    const h=host.getBoundingClientRect(), rows=[];
    for(const r of rectsOf(x.hit,x.s)){const l=rows.at(-1);if(l&&Math.abs(l.y-r.bottom)<8){l.b=Math.max(l.b,r.right);l.y=Math.max(l.y,r.bottom)}else rows.push({a:r.left,b:r.right,y:r.bottom})}
    x.g.style.display=rows.length?'':'none';
    scrawl(x.g,rows.map((r,k)=>{const n=Math.max(4,Math.round((r.b-r.a)/7)),y=r.y-h.top+1;return Array.from({length:n+1},(_,i)=>[r.a-h.left+(r.b-r.a)*i/n,y+Math.sin(i*.9+k*2+x.seed)*.7+Math.sin(i*.23+x.seed)*1.1])}),2.5,ms);
    x.top=rows.length?rows[0].y-h.top-24:0;
  }
  function stack(){let y=-1e9;for(const x of [...live.values()].filter(x=>x.side&&x.side.getClientRects().length).sort((a,b)=>a.top-b.top)){const t=Math.max(x.top,y+14), in_=x.side.offsetParent;x.side.style.setProperty('--y',t-(in_&&in_!==host&&host.contains(in_)?in_.offsetTop:0)+'px');y=t+x.side.offsetHeight}}
  function notes(){
    const now=new Map();
    for(const m of o.ta.value.matchAll(/(?:^|\n)[【\[]([^】\]\n]+?) · ([^】\]\n]+)[】\]][ \t]*([^\n]*(?:\n(?![【\[])[^\n]*)*)/g)){const s=secs.find(s=>s.name===m[1]), hit=s&&find(s,m[2]);if(hit)now.set(m[1]+' · '+m[2],{s,hit,text:m[3].trim()})}
    for(const [k,x] of live)if(!now.has(k)){x.g.remove();x.side?.remove();live.delete(k)}
    let moved=false;
    for(const [k,v] of now){
      let x=live.get(k);
      if(!x){x={...v,text:null,g:sv('g'),seed:live.size*1.7+v.hit[0]};pen.append(x.g);live.set(k,x);if(o.el.isConnected&&!o.el.hidden)under(x,o.drawn?380:0);moved=true}
      if(x.text===v.text)continue;x.text=v.text;moved=true;
      if(!v.text){x.side?.remove();x.side=null;continue}
      if(!x.side){
        const b=x.s.blocks.find(b=>b.contains(x.s.at[x.hit[1]-1][0]));x.side=make('div','side');x.side.append(make('p'));
        const del=btn("Strike",e=>{e.stopPropagation();putNote(o,k,'')},'plain');del.setAttribute('aria-label',"Strike this note");x.side.append(del);
        const shut=b.closest('details:not([open])');if(shut)shut.open=true;x.side.title="Click to keep writing";x.side.onclick=()=>{const n=noteAt(o,k);if(n){o.ta.focus({preventScroll:true});o.ta.setSelectionRange(n.b,n.b)}};b.after(x.side);
      }
      x.side.firstChild.textContent=v.text;
    }
    if(moved){stack();dots()}
    o.drawn=true;
  }
  const cues=o.cues;o.cues=()=>{cues?.();notes()};
  let wide=0;new ResizeObserver(()=>{const w=host.offsetWidth+host.offsetHeight/1e5;if(!host.offsetWidth||w===wide)return;wide=w;for(const x of live.values())under(x,0);stack()}).observe(host);

  /* ---------- "Note": sits beside the paragraph you point at; follows a selection to its end ---------- */
  const show=(x,y,say,word)=>{host.append(quoteBtn);quoteBtn.textContent=word;quoteBtn.classList.toggle('pick',word!=="Note");quoteBtn.style.left=x+'px';quoteBtn.style.top=y+'px';quoteBtn.say=say;quoteBtn.hidden=false};
  const hover=e=>{
    if(e.pointerType==='touch'||e.buttons||chosen()||quoteBtn.contains(e.target)||e.target.closest?.('.side'))return;
    const b=blocks.find(b=>b.contains(e.target));if(b===o.over&&!quoteBtn.hidden)return;
    if(!b){if(e.target===host||!host.contains(e.target))return;quoteBtn.hidden=true;o.over=null;return}
    o.over=b;const h=host.getBoundingClientRect(),r=b.getBoundingClientRect();show(host.offsetWidth,r.top-h.top,()=>quote({b}),"Note");
  };
  host.addEventListener('pointermove',hover,{passive:true});
  host.addEventListener('pointerleave',e=>{if(!chosen()&&!quoteBtn.contains(e.relatedTarget)){quoteBtn.hidden=true;o.over=null}});
  const picking=()=>{
    if(current!==o)return;const c=chosen();
    if(!c){if(quoteBtn.matches('.pick'))quoteBtn.hidden=true;return}
    const r=rectsOf([c.i,c.e],c.s).at(-1), h=host.getBoundingClientRect();if(r)show(clamp(r.right-h.left,0,host.offsetWidth-20),r.bottom-h.top+7,()=>quote(c),"Note this");
  };
  document.addEventListener('pointerup',()=>setTimeout(picking,0));
  document.addEventListener('keyup',e=>{if(e.shiftKey||/^Arrow|Shift/.test(e.key))picking()});
  document.addEventListener('selectionchange',()=>{if(quoteBtn.matches('.pick')&&!chosen())quoteBtn.hidden=true});

  if(!book)return;
  
  const TOP=96, toc=one('.scenes',book), reel=make('div','tale'), stops=all('.script>section',book).map(el=>({el,no:el.dataset.no||'',name:el.dataset.name||''}));
  const goTo=(el,gap=TOP)=>{const d=el.closest('details:not([open])');if(d)d.open=true;const y=el.getBoundingClientRect().top-gap;scrollTo({top:y+scrollY,behavior:calm()||Math.abs(y)>innerHeight*3?'auto':'smooth'})}; // Far away: jump straight there instead of scrolling past
  const lines=new Map();for(const w of all('.line .who',book)){const n=w.firstChild.data;lines.set(n,(lines.get(n)||0)+1)}
  const cast=[...lines].sort((a,b)=>b[1]-a[1]).map(x=>x[0]), laneOf=n=>Math.min(3,Math.max(0,cast.indexOf(n)));
  const needle=make('em','needle'), peek=make('div','peek words');peek.hidden=true;
  for(const s of stops){
    
    let t=0;s.beats=s.no?blocks.filter(x=>s.el.contains(x)&&!x.closest('.how,.gone,.where')).map(el=>{
      const talk=el.matches('.line'), txt=talk?one('.talk>p',el).textContent:el.textContent, n=bare(txt).length, x={el,talk,txt,who:talk?one('.who',el).firstChild.data:'',at:t,len:talk?n/4.2+.45:n/9+.3,in:[]};
      if(!talk)for(const m of txt.matchAll(/「([^」]{1,80})」|（字幕[：:]([^）]{1,80})）/g))x.in.push([m.index/txt.length,m[0].length/txt.length]);
      t+=x.len;return x}):[];
    s.est=t;s.secs=Number(s.el.dataset.secs)||t;const k=t?s.secs/t:1;for(const x of s.beats){x.at*=k;x.len*=k}
    s.b=btn('',e=>{goTo(s.el);if(e.detail)s.b.blur()},'');s.score=sv('svg',{class:'score','aria-hidden':'true'},sv('path',{class:'act'}),sv('path',{class:'said'}));
    s.b.append(s.score,make('b','',s.no),make('span','',s.name),make('i'));s.b.style.setProperty('--long',s.no?Math.max(4,s.secs).toFixed(1):0);s.b.style.setProperty('--i',toc.children.length);s.b.classList.toggle('bare',!s.no);toc.append(s.b);
  }
  toc.replaceWith(reel);reel.append(toc);toc.append(needle,peek);toc.style.setProperty('--n',stops.filter(s=>s.no).length);
  for(const s of stops)if(s.no&&!s.el.dataset.secs){ 
    const who=[...new Set(s.beats.map(b=>b.who).filter(Boolean))], slate=one('.stuck',s.el);if(slate&&!one('em',slate)&&who.length)slate.append(make('em','',who.join(" ")));
  }
  const whole=stops.reduce((a,s)=>a+(s.no?s.secs:0),0), told=stops.some(s=>s.el.dataset.secs);
  const long=t=>t<59.5?Math.round(t)+" sec":Math.floor(Math.round(t)/60)+" min"+(Math.round(t)%60?' '+String(Math.round(t)%60).padStart(2,'0')+" sec":"");
  const score=()=>{ 
    if(!toc.offsetWidth)return;
    for(const s of stops){
      s.x=s.b.offsetLeft;s.w=s.b.offsetWidth;if(!s.no)continue;const px=s.w/Math.max(.1,s.secs), bar=(x,y,w,h)=>`M${x.toFixed(1)} ${y}h${Math.max(1.5,w).toFixed(1)}v${h}h-${Math.max(1.5,w).toFixed(1)}z`;let act='',said='';
      for(const x of s.beats){
        const X=x.at*px, W=Math.max(1.5,x.len*px-(x.len*px>5?1.5:.5));
        if(x.talk)said+=bar(X,8+laneOf(x.who)*6,Math.max(3,W),4);
        else{act+=bar(X,32,W,2);for(const [f,n] of x.in)said+=bar(X+f*W,8,Math.max(3,n*W),4)}
      }
      s.score.children[0].setAttribute('d',act);s.score.children[1].setAttribute('d',said);
    }
    here=-1;reading();dots();
  };
  new ResizeObserver(()=>score()).observe(toc);
  const spotAt=x=>{const s=stops.findLast(s=>s.x<=x+1)||stops[0];if(!s.no||!s.beats.length)return {s,b:null,f:clamp((x-s.x)/s.w,0,1)};const t=clamp((x-s.x)/s.w,0,1)*s.secs, b=s.beats.findLast(b=>b.at<=t)||s.beats[0];return {s,b,t,f:clamp((t-b.at)/b.len,0,1)}};
  const LINE=.42; 
  let here=-1, held=null, lastX=-1;
  dots=()=>{
    for(const e of all('.tick',toc))e.remove();
    for(const s of stops)s.b.classList.toggle('has',[...live.values()].some(x=>s.el.contains(x.s.el)||s.el===x.s.el));
    for(const x of live.values()){const n=x.s.at[x.hit[0]]?.[0], s=stops.find(s=>s.el.contains(n)), b=s?.beats.find(b=>b.el.contains(n));if(!s||!s.w)continue;const i=make('i','tick');i.style.left=(s.x+(b?(b.at/s.secs)*s.w:0))+'px';toc.append(i)}
  };
  const atKey=prefix+'at.'+o.id;
  const reading=()=>{
    if(current!==o||!book.isConnected||!toc.offsetWidth)return;
    const y=innerHeight*LINE, end=scrollY+innerHeight>document.documentElement.scrollHeight-4;let k=0;stops.forEach((s,i)=>{if(s.el.getBoundingClientRect().top<y)k=i});
    const s=stops[k];let p=0;
    if(s.beats.length){p=s.secs;for(const b of s.beats){const r=b.el.getBoundingClientRect();if(!r.height)continue;if(r.bottom>y){p=b.at+b.len*clamp((y-r.top)/r.height,0,1);break}}if(end&&k===stops.length-1)p=s.secs}
    else p=clamp((y-s.el.getBoundingClientRect().top)/Math.max(1,s.el.offsetHeight),0,1);
    const x=o.saying?.x??s.x+(s.no?p/s.secs:p)*s.w;
    if(Math.abs(x-lastX)>.2){lastX=x;needle.style.transform=`translateX(${x.toFixed(1)}px)`;const m=`linear-gradient(90deg,#000 ${(x-s.x).toFixed(1)}px,rgb(0 0 0/.38) ${(x-s.x).toFixed(1)}px)`;s.score.style.maskImage=s.score.style.webkitMaskImage=m}
    if(k===here)return;here=k;
    stops.forEach((s,i)=>{s.b.setAttribute('aria-current',String(i===k));s.b.classList.toggle('past',i<k);if(i!==k)s.score.style.maskImage=s.score.style.webkitMaskImage=''});
    if(!look&&scrollY>200)set(atKey,JSON.stringify([o.version,s.no||s.name]));
  };
  let queued=0;const follow=()=>{if(!queued)queued=requestAnimationFrame(()=>{queued=0;reading()})};
  window.addEventListener('scroll',follow,{passive:true});
  o.hopScene=d=>{const y=stops.map(s=>s.el.getBoundingClientRect().top-TOP);const k=d>0?y.findIndex(v=>v>12):y.findLastIndex(v=>v<-12);if(k>=0)goTo(stops[k].el)};
  
  const show2=e=>{const x=e.clientX-toc.getBoundingClientRect().left, h=spotAt(x);if(!h.b){peek.hidden=true;return h}
    const q=h.b.txt.replace(/\s+/g,' ').trim(), sec=q.match(/[^。！？!?.]+[。！？!?”」.]*/g)||[q];let n=h.f*q.length, i=0;while(i<sec.length-1&&n>sec[i].length)n-=sec[i++].length;
    peek.replaceChildren(make('small','',(h.b.who||h.s.name||h.s.no)),make('span','',sec[i].trim()));peek.hidden=false;const w=peek.offsetWidth;peek.style.transform=`translateX(${clamp(x-w/2,8,toc.offsetWidth-w-8)}px)`;return h};
  const land=h=>{const el=h.b?h.b.el:h.s.el, r=el.getBoundingClientRect();scrollTo({top:h.b?scrollY+r.top+r.height*h.f-innerHeight*LINE:h.s.no?scrollY+r.top-TOP:h.f*(scrollY+r.bottom-innerHeight*LINE),behavior:'instant'})};
  toc.addEventListener('pointerdown',e=>{if(e.button||e.pointerType==='touch'&&toc.scrollWidth>toc.clientWidth)return;held={x:e.clientX,id:e.pointerId,on:false}});
  toc.addEventListener('pointermove',e=>{
    if(held&&!held.on&&Math.abs(e.clientX-held.x)>4){held.on=true;toc.setPointerCapture(held.id);toc.classList.add('drag')}
    const h=e.pointerType==='touch'&&!held?.on?null:show2(e);if(held?.on&&h)land(h);
  });
  const drop=()=>{if(held?.on){toc.classList.remove('drag');const stop=e=>{e.stopPropagation();e.preventDefault()};toc.addEventListener('click',stop,{capture:true,once:true});setTimeout(()=>toc.removeEventListener('click',stop,true),60)}held=null};
  for(const n of ['pointerup','pointercancel','lostpointercapture'])toc.addEventListener(n,drop);
  toc.addEventListener('pointerleave',()=>{if(!held?.on)peek.hidden=true});
  o.book={stops,cast,goTo,blocks,host,reel,toc,hitOf,chosen,labelOf,reading,TOP,LINE};

  /* ---------- Compared with the version you last read: new, changed, removed ---------- */
  const mine=blocks.map(b=>flat(b.textContent)), shelfKey=prefix+'scripts'+(o.crew?'.'+o.crew:''), shelf=(look?null:parse(get(shelfKey)))||[], same=e=>e.t.length===mine.length&&e.t.every((x,i)=>x===mine[i]);
  const setMine=new Set(mine), me=shelf.findIndex(same), past_=(me<0?shelf:shelf.slice(0,me)).findLast(e=>e.t.filter(x=>setMine.has(x)).length>Math.min(e.t.length,mine.length)*.35);
  if(!look&&me<0){shelf.push({t:mine});while(shelf.length>5)shelf.shift();set(shelfKey,JSON.stringify(shelf))}
  const changes=past_?compare(past_.t,mine):[];
  for(const c of changes){
    if(c.at===undefined){const d=make('details','gone');d.append(make('summary','',"Cut here: "+c.old.length+" paragraphs"),...c.old.map(x=>make('p','',x)));const by=blocks[Math.min(c.before,blocks.length-1)],spotAt=by.closest('.how')||by;spotAt[c.before<blocks.length?'before':'after'](d);c.el=d;continue}
    c.el=blocks[c.at];c.el.classList.add(c.old?'edited':'added');
    if(c.old){const b=btn('',()=>{was.hidden=!was.hidden;b.setAttribute('aria-expanded',String(!was.hidden))},'bar'), was=make('div','was',c.old);was.hidden=true;b.title="Show what it said before";b.setAttribute('aria-label',b.title);b.setAttribute('aria-expanded','false');c.el.append(b);c.el.after(was)}
  }
  for(const s of stops)s.b.classList.toggle('changed',changes.some(c=>s.el.contains(c.el)));

  /* ---------- Row under the title: where to start ---------- */
  const first=stops.find(s=>s.no), was=parse(get(atKey)), back=!look&&Array.isArray(was)&&was[0]===o.version&&stops.find(s=>(s.no||s.name)===was[1]);
  const acts=make('div','actions'), jump=(t,s)=>{const b=btn(t,()=>goTo(s.el),'actionlink');acts.append(b);return b};
  if(back&&back!==first&&back.no)jump("Resume at "+back.no+(back.name?' '+back.name:''),back);
  if(first)jump("Start at "+first.no+" ",first);
  if(changes.length){let k=-1;const b=btn("Changed in "+changes.length+" places",()=>o.nextChange(),'actionlink');acts.append(b);o.nextChange=()=>{k=(k+1)%changes.length;goTo(changes[k].el,innerHeight*.3)}}
  acts.append(make('span','aid',stops.filter(s=>s.no).length+" scenes"+(told?", about "+long(whole):'')));
  o.acts=acts;
}
// Compare two versions paragraph by paragraph: anchor the unchanged, pair what's between as old → new; the rest is new or cut
function compare(a,b){
  const n=a.length,m=b.length,T=Array.from({length:n+1},()=>new Uint16Array(m+1)), out=[];
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)T[i][j]=a[i]===b[j]?T[i+1][j+1]+1:Math.max(T[i+1][j],T[i][j+1]);
  const pairs=s=>{const k=new Set();for(let i=0;i<s.length-1;i++)k.add(s.slice(i,i+2));return k};
  const like=(x,y)=>{const p=pairs(x),q=pairs(y);let c=0;for(const k of p)if(q.has(k))c++;return 2*c/(p.size+q.size||1)};
  let i=0,j=0,A=[],B=[];
  const flush=()=>{let k=0,gone=[];
    for(const y of B){let best=-1,v=.3;for(let q=k;q<A.length;q++){const l=like(a[A[q]],b[y]);if(l>v){v=l;best=q}}
      if(best<0){out.push({at:y});continue}
      if(best>k){out.push({before:y,old:A.slice(k,best).map(q=>a[q])})}
      out.push({at:y,old:a[A[best]]});k=best+1}
    gone=A.slice(k);if(gone.length)out.push({before:j,old:gone.map(q=>a[q])});A=[];B=[]};
  while(i<n||j<m){if(i<n&&j<m&&a[i]===b[j]){flush();i++;j++}else if(j>=m||i<n&&T[i+1][j]>=T[i][j+1])A.push(i++);else B.push(j++)}
  flush();return out;
}

{
  const WORD={ok:"Keep",so:"Tweak",no:"Retake"}, HEAD=/^(通过|微调|重拍|Keep|Tweak|Retake)(?=$|[\s，,。；;：:！!.])[\s，,。；;：:！!.]*/;
  const SINGLE=/^(?:s|sc|shot|镜头|镜|第)?[\s_-]*\d/i; 
  const here=o=>{const t=o.takes?.[o.S?.k];return t?.shots&&!o.S.joined?t:null};
  const nth=(t,at)=>{const i=t.shots.findIndex(s=>at<s.b-.004);return i<0?t.shots.length-1:i};

  async function split(o,t){
    if(t.asked)return;t.asked=true;let r=o.cutList&&{state:'done',cuts:o.cutList};if(!r&&!(await can).shots)return; 
    for(let i=0;i<120&&!t.dur;i++)await wait(250);
    if(!r){
      const src=t.solo.v.getAttribute('src');if(!src||!(t.dur>12)||SINGLE.test(t.solo.name)&&t.dur<=30)return;
      try{for(let i=0;i<150;i++){r=await ask('shots?src='+encodeURIComponent(src));if(r.state!=='working')break;await wait(i<8?400:1500)}}catch(e){return}
    }
    const cuts=(r.state==='done'?r.cuts:[]).filter(c=>c<t.dur-.1);if(!cuts.length)return;
    const edge=[0,...cuts,t.dur];t.shots=cuts.concat(t.dur).map((b,i)=>({a:edge[i],b}));
    t.over=make('div','shots');t.over.append(t.lit_=make('i'));t.seg.append(t.over);
    if(o.film.clientWidth/t.shots.length>=9)o.slits(t,t.shots); 
    stamp(o);glide(o,t,o.time());
  }
  
  function glide(o,t,at){
    if(!t.shots||o.S.joined)return;const i=nth(t,at);if(t.shot===i)return;t.shot=i;
    const s=t.shots[i];t.lit_.style.transform=`translateX(${(s.a/t.dur*100).toFixed(3)}%) scaleX(${((s.b-s.a)/t.dur).toFixed(5)})`;
  }
  const lines=(o,t)=>[...o.ta.value.matchAll(TC)].filter(m=>m[1]===t.solo.name).map(m=>{const label=m[0].slice(1,-1),text=noteAt(o,label)?.text||'';return {label,at:Number(m[2])*60+Number(m[3])+Number(m[4])/100,text,word:HEAD.exec(text)?.[1]}});
  const inside=(s,x)=>x.word&&x.at>=s.a-.006&&x.at<s.b-.006;
  
  function stamp(o){
    const t=here(o);if(!t)return;const said=lines(o,t);t.red??=new Map();
    t.shots.forEach((s,i)=>{
      const w=said.find(x=>inside(s,x))?.word, kind=Object.keys(WORD).find(k=>WORD[k]===w)||'', old=t.red.get(i);if((old?.kind||'')===kind)return;
      if(!kind){old.g.remove();t.red.delete(i);return}
      const g=old?.g||sv('svg',{viewBox:'0 0 60 60','aria-hidden':'true'});g.style.left=((s.a+s.b)/2/t.dur*100).toFixed(3)+'%';if(!old)t.over.append(g);
      scrawl(g,sign(kind,30,30,kind==='ok'?25:20,kind==='ok'?23:20,i+1),4.6,t.inked?kind==='no'?300:460:0);t.red.set(i,{kind,g});
    });
    t.inked=true;
  }
  function verdict(o,kind){
    if(busy||look)return true;
    const t=here(o),at=o.face(),s=t.shots[nth(t,at)],was=lines(o,t).find(x=>inside(s,x)),rest=was?was.text.replace(HEAD,''):'',on=was?.word===WORD[kind]?'':kind,label=was?.label||t.solo.name+' '+clock(at);
    putNote(o,label,(on==='ok'?WORD.ok+(rest&&", "):on?WORD[on]+": ":'')+rest);
    if(on&&on!=='ok'){const n=noteAt(o,label);o.ta.focus({preventScroll:true});o.ta.setSelectionRange(n.b,n.b)} // For tweak or retake, leave the cursor after this line so you can say why
    return true;
  }
  
  function leap(o,d){
    const t=here(o),at=o.time(),i=nth(t,at),k=d>0?i+1:at-t.shots[i].a>.7?i:i-1;
    if(k<t.shots.length)o.seek(k>0?t.shots[k].a+.012:0);return true;
  }

  plug({name:"Shots",
    card(o){
      if(!o.stage)return;const cues=o.cues;o.cues=()=>{cues();if(o===current)void split(o,o.takes[o.S.k]);stamp(o)};
      o.shotNow=(t,at)=>glide(o,t,at);
    },
    show(o){if(o.stage)void split(o,o.takes[o.S.k])},
    keys:o=>!here(o)||o.audit?[]:[["Play",[[o.takes.length>1?'⇧ ↑ ↓':'↑ ↓',"Previous / next shot"]]],...(o.takes.length>1?[]:[["Call it",[['A',"Keep this shot"],['S',"Tweak"],['D',"Retake"]]]])],
    key(e,o){
      if(!o.stage||!here(o)||scrollY>=40)return;const one_=o.takes.length<2;
      if(o.audit?.key(e))return true; 
      if((e.code==='ArrowUp'||e.code==='ArrowDown')&&e.shiftKey!==one_)return leap(o,e.code==='ArrowDown'?1:-1);
      const k={KeyA:'ok',KeyS:'so',KeyD:'no'}[e.code];if(k&&one_&&!o.audit&&!e.shiftKey&&!e.repeat)return verdict(o,k);
    }});
}


{
  const synth=window.speechSynthesis, keyOf=(o,name)=>prefix+'voice.'+(o.crew?o.crew+'/':'')+name; 
  const HE=/弟|哥|爷|爸|爹|叔|伯|公$|翁|先生|秀才|将军|和尚|道士|老板|师傅|师父|男|王|皇|郎|汉|兵/, SHE=/妈|娘|奶|婆|姐|妹|姑|姨|嫂|婶|女|妃|她|花|满/, OLD=/爷|奶|婆|翁|老|伯/;
  const MEN=/^(?:Eddy|Reed|Rocko|Grandpa|Han|Binbin|Bobo|Haohao|Kangkang)/i, AGED=/^Grand/i, FINE=/premium|enhanced|优化|高级|增强|高音质/i;
  let voices=[], R=null, spin=0, wish=null, late=false;
  const base=v=>v.name.split(/\s*[（(]/)[0];
  const load=()=>{
    const list=(synth?.getVoices()||[]).filter(v=>v.localService&&/^en(?:-|_|$)/i.test(v.lang));
    voices=list.sort((a,b)=>FINE.test(b.name)-FINE.test(a.name)||b.default-a.default);return voices.length;
  };
  
  function castVoices(o){
    const map=new Map([['',{v:voices[0],pitch:1}]]), used=new Set([voices[0]]), pick=f=>voices.find(v=>!used.has(v)&&f(v));
    for(const name of o.book.cast){
      const kept=voices.find(v=>v.name===get(keyOf(o,name))), he=HE.test(name)&&!SHE.test(name), she=SHE.test(name)&&!HE.test(name), aged=OLD.test(name);
      let v=kept||pick(v=>AGED.test(v.name)===aged&&(!he||MEN.test(v.name))&&(!she||!MEN.test(v.name)))||pick(v=>(!he||MEN.test(v.name))&&(!she||!MEN.test(v.name)))||pick(()=>true), pitch=1;
      if(!v){v=voices[map.size%voices.length];pitch=[1.28,.78,1.45,.62][(map.size-1)%4]}
      used.add(v);map.set(name,{v,pitch});
    }
    return map;
  }
  
  function sentences(el){
    const nodes=[], w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let n, str='';while(n=w.nextNode()){nodes.push([n,str.length]);str+=n.data}
    const at=(k,end)=>{let j=nodes.length-1;while(j&&(end?nodes[j][1]>=k:nodes[j][1]>k))j--;return [nodes[j][0],Math.min(nodes[j][0].length,k-nodes[j][1])]};
    const out=[];
    for(const m of str.matchAll(/[^。！？!?；;\n.]+[。！？!?；;.]*[”」』）)"]*/g)){
      let a=m.index, b=a+m[0].length;const last=out.at(-1);
      if(last&&(b-a<3||last.b-last.a<3)){last.b=b;continue}
      while(b-a>96){const c=str.lastIndexOf(", ",a+88);if(c<=a)break;out.push({a,b:c+1});a=c+1}
      out.push({a,b});
    }
    return out.filter(x=>/[\p{L}\p{N}]/u.test(str.slice(x.a,x.b))).map(x=>{const r=document.createRange();r.setStart(...at(x.a));r.setEnd(...at(x.b,true));return {r,a:x.a/str.length,b:x.b/str.length,text:str.slice(x.a,x.b)}});
  }
  function listOf(o){
    const out=[];
    for(const s of o.book.stops){
      if(!s.no)continue;
      const slug=one('.slug',s.el), r=document.createRange(), no=/^S0*(\d+)([A-Z]?)$/.exec(s.no);r.selectNodeContents(slug);
      out.push({s,el:s.el,r,who:'',say:(no?"Scene "+no[1]+no[2]+"":s.no)+". "+s.name+". ",at:0,to:0,head:true,gap:520});
      for(const el of o.book.blocks){
        if(!s.el.contains(el)||el.closest('.how,.gone,.side')||el.matches('.en'))continue;
        const talk=one('.talk>p',el), beat=s.beats.find(b=>b.el===el), who=talk?beat.who:'', list=sentences(talk||el);
        list.forEach((x,i)=>{
          const words=(talk?x.text.replace(/（[^）]*）|\([^)]*\)/g,' '):x.text).replace(/[（）“”"「」『』]/g,'').replace(/—{2,}/g,", ").replace(/…+/g,", ").trim();
          if(/[\p{L}\p{N}]/u.test(words))out.push({s,el,r:x.r,who,say:words,at:beat?beat.at+beat.len*x.a:0,to:beat?beat.at+beat.len*x.b:0,gap:i<list.length-1?40:talk?240:320});
        });
      }
    }
    return out;
  }
  const lit=window.Highlight&&CSS.highlights?new Highlight():null;if(lit)CSS.highlights.set('saying',lit);
  const where=(x,f=0)=>x.s.x+((x.at+(x.to-x.at)*f)/x.s.secs)*x.s.w;
  function light(x){
    const {o}=R;for(const e of all('.now',o.book.host))e.classList.remove('now');
    lit?.clear();if(!x)return;lit?.add(x.r);x.el.classList.add('now');if(x.head)one('.slate',x.el)?.classList.add('now');
    o.saying={x:where(x),hit:x.head?null:o.book.hitOf(x.r)};o.book.reading();
    const b=x.head?x.el.getBoundingClientRect():x.r.getBoundingClientRect(), H=innerHeight, bottom=x.head?b.top+60:b.bottom;
    if(R.free&&b.top>H*.14&&bottom<H*.66)R.free=false; 
    if(!R.free&&(bottom>H*.6||b.top<H*.16)){R.auto=performance.now();const y=scrollY+b.top-(x.head?o.book.TOP:H*.34);scrollTo({top:y,behavior:calm()||Math.abs(y-scrollY)>H*2?'auto':'smooth'})}
  }
  function play(i){
    const me=++spin, {o,list}=R;clearTimeout(R.timer);synth.cancel();
    if(i>=list.length)return stop();
    R.i=Math.max(0,i);R.on=true;paint();const x=list[R.i], c=R.cast.get(x.who)||R.cast.get('');light(x);
    const solo=voices.length<3&&x.who&&list[R.i-1]?.who!==x.who; 
    const u=new SpeechSynthesisUtterance((solo?x.who+", ":'')+x.say);u.voice=c.v;u.lang=c.v.lang;u.pitch=c.pitch;u.rate=R.rate;
    const next=()=>{if(me===spin&&R?.on)R.timer=setTimeout(()=>{if(me===spin&&R?.on)play(R.i+1)},x.gap/R.rate)};
    u.onend=next;u.onerror=e=>{if(me!==spin||/interrupted|canceled/.test(e.error||''))return;if(++R.bad>3){pause();say("Check the volume or choose a different system voice.")}else next()};
    u.onstart=()=>{if(R)R.bad=0};
    u.onboundary=e=>{if(me!==spin||!R)return;o.saying.x=where(x,Math.min(1,e.charIndex/x.say.length));o.book.reading()};
    R.u=u;synth.speak(u); 
  }
  const paint=()=>{const {o}=R;o.book.host.classList.toggle('telling',true);o.book.reel.classList.add('telling');o.tell.setAttribute('aria-pressed',String(R.on))};
  function begin(o,i){
    if(!load()){if(late)return say("Install a local English voice in system settings to hear the script.");wish={o,i};return} 
    if(R&&R.o!==o)stop();
    if(!R){R={o,list:listOf(o),cast:castVoices(o),rate:Number(get(prefix+'pace'))||1,i:0,bad:0};o.pace.textContent=R.rate+'×';}
    if(i===undefined){ 
      const y=o.book.TOP+6;i=scrollY<240?0:R.list.findIndex(x=>!x.head&&x.r.getBoundingClientRect().bottom>y);if(i>0&&R.list[i-1].head)i--;
    }
    R.free=false;play(Math.max(0,i));
  }
  function pause(held){if(!R)return;spin++;clearTimeout(R.timer);synth.cancel();R.on=false;R.held=!!held;paint()}
  function stop(){
    if(!R)return;const {o}=R;light(null);spin++;clearTimeout(R.timer);synth.cancel();o.saying=null;
    o.book.host.classList.remove('telling');o.book.reel.classList.remove('telling');o.tell.setAttribute('aria-pressed','false');R=null;o.book.reading();
  }
  const toggle=o=>R?.o===o?R.on?pause():play(R.i):begin(o);
  const hop=d=>{ 
    const heads=R.list.map((x,i)=>x.head?i:-1).filter(i=>i>=0);const i=d>0?heads.find(i=>i>R.i):heads.findLast(i=>i<R.i-1);R.free=false;move(i??(d>0?R.i:0))};
  const move=i=>{i=clamp(i,0,R.list.length-1);if(R.on)play(i);else{R.i=i;light(R.list[i])}};

  plug({name:"Table read",
    card(o){
      if(!o.book||look||!synth)return;
      const b=o.tell=btn('',()=>toggle(o),'cell play');b.append(icon('M6 4v12l10-6z'),icon('M6 4h3v12H6zM11 4h3v12h-3z'));b.title="Read aloud (P)";b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed','false');
      o.pace=btn('1×',()=>{const l=[1,1.25,1.5,.8];if(!R)return;R.rate=l[(l.indexOf(R.rate)+1)%l.length];set(prefix+'pace',String(R.rate));o.pace.textContent=R.rate+'×';if(R.on)play(R.i)},'cell pace');o.pace.title="Change the reading speed";
      o.book.reel.prepend(b,o.pace);
      const words=o.book.stops.reduce((a,s)=>a+s.beats.reduce((a,b)=>a+b.txt.length,0),0), open=btn("Read aloud",()=>begin(o),'actionlink');open.title="About "+Math.max(1,Math.round(words/4.6/60))+" min";
      
      (one('.aid',o.acts)||o.acts.lastChild)?.before(open);
      const show=last=>{const on=!!load();if(on||last===true)b.hidden=o.pace.hidden=open.hidden=!on;if(last===true)late=true;if(on&&wish?.o===o){const i=wish.i;wish=null;if(current===o)begin(o,i)}};
      show();synth.addEventListener?.('voiceschanged',show);setTimeout(show,2000,true);
      o.hush=on=>{if(R?.o!==o)return;if(on){if(R.on)pause(true)}else if(R.held&&!R.on){R.held=false;play(R.i)}}; 
      o.book.host.addEventListener('click',e=>{
        if(R?.o!==o||o.book.chosen()||e.target.closest('button,a,summary,.side'))return;
        const who=e.target.closest('.who');
        if(who){ 
          const n=who.firstChild.data, c=R.cast.get(n), v=voices[(voices.indexOf(c?.v)+1)%voices.length];R.cast.set(n,{v,pitch:1});set(keyOf(R.o,n),v.name);say(n+"Switched to “"+base(v)+"”");
        }
        const p=document.caretPositionFromPoint?.(e.clientX,e.clientY), r=p?null:document.caretRangeFromPoint?.(e.clientX,e.clientY), node=p?.offsetNode||r?.startContainer, off=p?p.offset:r?.startOffset, el=o.book.blocks.find(b=>b.contains(e.target));
        let i=who?-1:R.list.findIndex(x=>!x.head&&node&&x.r.comparePoint?.(node,off)===0);if(i<0)i=R.list.findIndex(x=>x.el===el&&!x.head);
        if(i>=0){R.free=false;play(i)}
      });
      o.ta.addEventListener('focus',()=>o.hush(true));o.ta.addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement!==o.ta&&!busy&&current===o)o.hush(false)},250));
    },
    hide(o){wish=null;if(R?.o===o)stop()},
    keys(o){return o.tell&&!o.tell.hidden?[["Read",[['P',"Read or pause"],["Space","Pause or resume"],[",    .","Previous / next line"],['← →',"Previous / next scene"],['Esc',"Stop reading"]]]]:[]},
    key(e,o){
      if(!o.tell||o.tell.hidden||e.shiftKey)return false;
      if(e.code==='KeyP'){if(!e.repeat)toggle(o);return true}
      if(R?.o!==o)return false;
      if(e.code==='Space'&&!e.target.closest('a,button,summary')){if(!e.repeat)toggle(o);return true}
      if(e.code==='Comma'||e.code==='Period'){R.free=false;move(R.i+(e.code==='Period'?1:-1));return true}
      if(e.code==='ArrowLeft'||e.code==='ArrowRight'){hop(e.code==='ArrowRight'?1:-1);return true}
      if(e.code==='Escape'){stop();return true}
    }
  });
  const away=()=>{if(R&&performance.now()-(R.auto||0)>900)R.free=true};
  for(const e of ['wheel','touchmove'])window.addEventListener(e,away,{passive:true});
  window.addEventListener('pagehide',()=>synth?.cancel());
}

function gridRects(im){
  const W=im.naturalWidth,H=im.naturalHeight, scale=Math.min(1,1480/Math.max(W,H));
  if(Math.min(W,H)<210)return [];
  const canvas=document.createElement('canvas'),w=canvas.width=Math.round(W*scale),h=canvas.height=Math.round(H*scale);
  const g=canvas.getContext('2d',{willReadFrequently:true});g.imageSmoothingEnabled=false;g.drawImage(im,0,0,w,h);
  const a=g.getImageData(0,0,w,h).data;canvas.width=canvas.height=1;
  
  const hist=new Uint32Array(32768);let bg=0;
  for(let y=0;y<h;y++){
    let prev=-1,n=0;
    for(let i=y*w*4;i<(y+1)*w*4;i+=16){
      const k=(a[i]>>3)*1024+(a[i+1]>>3)*32+(a[i+2]>>3);
      if(k===prev){if(++n>=4&&++hist[k]>hist[bg])bg=k}else{prev=k;n=0}
    }
  }
  const R=(bg>>10)*8+4,G=(bg>>5&31)*8+4,B=(bg&31)*8+4,mask=new Uint8Array(w*h),rows=new Uint16Array(h);
  for(let j=0;j<w*h;j++){
    const i=j*4;
    if(Math.max(Math.abs(a[i]-R),Math.abs(a[i+1]-G),Math.abs(a[i+2]-B))>8){mask[j]=1;rows[Math.floor(j/w)]++}
  }
  const runs=(n,min,ok)=>{
    const bands=[];let lo=0;
    for(let i=0;i<=n;i++)if(i===n||!ok(i)){if(i-lo>=min)bands.push([lo,i]);lo=i+1}
    return bands;
  };
  const bands=runs(h,Math.max(12,h*.017),y=>rows[y]>w*.36);
  const cells=bands.map(([y,b])=>{
    const cols=new Uint16Array(w);
    for(let j=y*w;j<b*w;j++)cols[j%w]+=mask[j];
    return [y,b,runs(w,Math.max(12,w*.038),x=>cols[x]>(b-y)*.18)];
  });
  
  const rulers=cells.filter(([y,b,row])=>{
    if(row.length<2||row.length>16)return false;
    const mean=(row.at(-1)[1]-row[0][0])/row.length;
    return mean>0&&row.at(-1)[1]-row[0][0]>w*.78&&row.every(([x,r],i)=>Math.abs(x-row[0][0]-mean*i)<mean*.09&&r-x>mean*.8);
  });
  const tiles=[];
  for(const [y,b,row] of cells){
    const peers=rulers.filter(([t,d])=>Math.abs((d-t)/(b-y)-1)<.085);
    const ruler=peers.find(p=>p[2]===row)||peers[0];
    if(!ruler)continue;
    const cols=ruler[2];
    for(const [i,[x,r]] of cols.entries()){
      if(!row.some(([l,f])=>Math.min(f,r)-Math.max(l,x)>(r-x)*.22))continue;
      const item={x:x/w,y:y/h,w:(r-x)/w,h:(b-y)/h};
      if((r-x)/(b-y)>.23&&(r-x)/(b-y)<4.5)tiles.push(item);
    }
  }
  if(!tiles.length&&cells.length>=3&&cells.every(([y,b,row])=>row.length===1&&row[0][1]-row[0][0]>w*.8&&Math.abs((b-y)/(cells[0][1]-cells[0][0])-1)<.06)){
    for(const [y,b,[[x,r]]] of cells)tiles.push({x:x/w,y:y/h,w:(r-x)/w,h:(b-y)/h});
  }
  return tiles.length>=3&&tiles.reduce((n,t)=>n+t.w*t.h,0)>.42?tiles:[];
}

const boardPrints=new WeakMap();
function boardPrint(im,t){
  if(!t&&boardPrints.get(im)?.src===im.currentSrc)return boardPrints.get(im).data;
  const W=im.naturalWidth,H=im.naturalHeight,box=t||{x:0,y:0,w:1,h:1};
  const a=document.createElement('canvas'),b=document.createElement('canvas');
  a.width=112;a.height=64;b.width=28;b.height=16;
  
  const g=a.getContext('2d',{willReadFrequently:true}),f=b.getContext('2d',{willReadFrequently:true});
  g.imageSmoothingQuality='medium';
  g.drawImage(im,(box.x+.035*box.w)*W,(box.y+.035*box.h)*H,.93*box.w*W,.93*box.h*H,0,0,112,64);
  f.drawImage(a,0,0,28,16);
  const data=f.getImageData(0,0,28,16).data;
  a.width=b.width=1;
  if(!t)boardPrints.set(im,{src:im.currentSrc,data});
  return data;
}
function boardMatch(sheet,t,list){
  const a=boardPrint(sheet,t),w=t.w*sheet.naturalWidth,h=t.h*sheet.naturalHeight;
  let best=-1,delta=Infinity,next=Infinity,contrast=0;
  for(let k=4;k<a.length;k+=4)contrast+=Math.abs(a[k]-a[k-4])+Math.abs(a[k+1]-a[k-3])+Math.abs(a[k+2]-a[k-2]);
  if(contrast<a.length*1.5)return -1;
  for(const [i,p] of list.entries()){
    const im=p.im;
    if(!im.complete||!im.naturalWidth||Math.abs((im.naturalWidth/im.naturalHeight)/(w/h)-1)>.065)continue;
    if(p.full===p.src&&im.naturalWidth<w*1.12)continue;
    try{
      const b=boardPrint(im);let sum=0;
      for(let k=0;k<a.length;k+=4)sum+=Math.abs(a[k]-b[k])+Math.abs(a[k+1]-b[k+1])+Math.abs(a[k+2]-b[k+2]);
      const d=sum/(a.length*.75);if(d<delta){next=delta;delta=d;best=i}else next=Math.min(next,d);
    }catch{}
  }
  return delta<=11&&next>delta*1.35+2.5?best:-1;
}

const boardView=(()=>{
  const q=panes[1], outlines=make('div','v-outline'), cache=new WeakMap();
  const stepper=btn('',()=>V?.cell?leave():focus(0),'plain v-grid');
  const open=btn("Open original",original,'plain v-source');
  const back=btn("Back to sheet",()=>{if(V?.back)showPic(V.back.pic,false,{restore:V.back})},'plain v-source');
  const status=make('span','v-count');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');
  stepper.append(icon('M3 3h5v5H3z M12 3h5v5h-5z M3 12h5v5H3z M12 12h5v5h-5z'),status);
  vPct.before(stepper,open,back);q.p.append(outlines);stepper.hidden=open.hidden=back.hidden=outlines.hidden=true;
  vPair.classList.add('v-pair');vFit.classList.add('v-fit');vClose.classList.add('v-close');
  vIn.setAttribute('aria-label',vIn.title);vOut.setAttribute('aria-label',vOut.title);
  const hint=vInput.placeholder;let timer=0,matchJob=0,target=-1,motion=null;
  const saved=()=>noteAt(V.o,V.list[V.i].label)?.text||'';
  const markers=s=>[...s.matchAll(/^(?:〔第 |\(Panel )(\d+)(?: 格〕|\))[ \t]*/gm)];
  
  function part(){
    const s=saved(),ms=markers(s),i=ms.findIndex(m=>+m[1]===V.cell.i+1);
    if(i<0)return {before:s,text:'',after:''};
    const a=ms[i].index,b=ms[i+1]?.index??s.length;
    return {before:s.slice(0,a).trimEnd(),text:s.slice(a+ms[i][0].length,b).trim(),after:s.slice(b).trimStart()};
  }
  function merge(s){
    if(!V.cell)return s;
    const {before,after}=part();return [before,s&&"(Panel "+(V.cell.i+1)+") "+s,after].filter(Boolean).join('\n');
  }
  function ui(){
    const c=V?.cell,n=V?.board?.length;
    stepper.hidden=!n;back.hidden=!V?.back;open.hidden=true;target=-1;
    dialog.classList.toggle('in-cell',!!c);dialog.classList.toggle('has-board',!!n);
    if(V?.back){const b=V.back;back.setAttribute('aria-label',back.textContent);back.dataset.cell=(b.i+1)+' / '+b.tiles.length;back.title=V.list[b.pic].name+" "+back.dataset.cell}
    if(n){
      status.textContent=c?(c.i+1)+' / '+n+" panels":"Panels · "+n;
      stepper.title=c?"Return to your place on the sheet":"Start at the first panel and use ← → to move";
      stepper.setAttribute('aria-label',stepper.title);
    }
    for(const [b,dir,key] of [[vPrev,"upper",'←'],[vNext,"lower",'→']]){
      const label=(b===vPrev?'Previous ':'Next ')+(c?'panel':'image');b.title=label+' '+key;b.setAttribute('aria-label',label);
    }
    vInput.placeholder=c?'Comment on panel '+(c.i+1):hint;
    vInput.setAttribute('aria-label',c?"Note for panel "+(c.i+1)+"":"Note on this image");
    pens();
  }
  const mask=(c,animate=false)=>{
    const s=c?'inset('+[c.y,1-c.x-c.w,1-c.y-c.h,c.x].map(x=>(Math.max(0,x)*100).toFixed(5)+'%').join(' ')+')':'';
    for(const e of [q.im,q.ink]){
      const current=animate&&!calm()?getComputedStyle(e).clipPath:'';
      e.cropMotion?.cancel();e.style.clipPath=s;
      if(current)e.cropMotion=e.animate([{clipPath:current==='none'?'inset(0%)':current},{clipPath:s||'inset(0%)'}],{duration:c?260:215,easing:'cubic-bezier(.23,.78,.32,1)'});
    }
  };
  function reset(route){
    clearTimeout(timer);clearTimeout(matchJob);outlines.hidden=true;motion?.cancel();motion=null;
    V.cell=V.board=V.home=V.sheet=null;V.back=route?.back;V.restore=route?.restore;
    mask(null);ui();vTip.hidden=true;
  }
  function scan(job){
    if(V.pin>=0||V.back||V.cell)return;
    const pic=q.pic,src=q.im.currentSrc;
    if(q.loadingFull)return;
    const ready=()=>{
      if(!V||q.job!==job||q.pic!==pic||V.pin>=0||V.cell||q.im.currentSrc!==src)return;
      let tiles=cache.get(pic);
      if(!tiles){
        try{tiles=gridRects(q.im)}catch{return}
        cache.set(pic,tiles);
      }
      if(!tiles.length)return;
      V.board=tiles;ui();
      if(V.restore){const {home,i}=V.restore;V.restore=null;V.home=home;focus(i,true);return}
    };
    clearTimeout(timer);timer=setTimeout(ready,cache.has(pic)?0:35);
  }
  const choices=()=>V.list.map((p,k)=>{
    if(p.im.complete&&p.im.naturalWidth)return p;
    const im=vStrip.children[k]?.firstElementChild;return im?.naturalWidth?{...p,im}:p;
  });
  
  function original(){
    if(!V?.cell||target<0)return;
    const sheet=V.sheet;
    const back={pic:V.i,i:V.cell.i,home:V.home,tiles:V.board,sheet,found:new Map([[V.cell.i,target]])};
    showPic(target,false,{back});
  }
  const adjacent=(b,d)=>(b.i+d+b.tiles.length)%b.tiles.length;
  function neighbor(d){
    const b=V.back,i=adjacent(b,d);
    if(!b.found.has(i)&&b.sheet.complete&&b.sheet.naturalWidth){
      try{
        const n=boardMatch(b.sheet,b.tiles[i],choices());
        if(n>=0&&n!==b.pic)b.found.set(i,n);
      }catch{}
    }
    return b.found.get(i)??-1;
  }
  function browse(d){
    if(V.restore){V.restore.i=adjacent(V.restore,d);return}
    const b=V.back,n=neighbor(d),route={...b,i:adjacent(b,d)};
    if(n<0)showPic(b.pic,false,{restore:route});else showPic(n,false,{back:route});
  }
  function match(){
    clearTimeout(matchJob);const c=V.cell;
    
    matchJob=setTimeout(async()=>{
      if(!V||V.cell!==c||!q.nw)return;
      try{
        
        const candidates=choices();
        let start=performance.now();
        for(const p of candidates){
          const im=p.im;if(!im?.naturalWidth||!im.complete||Math.abs((im.naturalWidth/im.naturalHeight)/(q.nw*c.w/(q.nh*c.h))-1)>.065)continue;
          try{boardPrint(im)}catch{}
          if(performance.now()-start>6){
            await new Promise(ok=>requestAnimationFrame(ok));
            if(!V||V.cell!==c)return;
            start=performance.now();
          }
        }
        const i=boardMatch(q.im,c,candidates);
        if(i<0||i===V.i)return;
        
        if(!V.sheet||V.sheet.src!==q.im.currentSrc){V.sheet=new Image();V.sheet.src=q.im.currentSrc}
        target=i;open.title=V.list[i].name;open.hidden=false;
      }catch{}
    },calm()?20:240);
  }
  const pos=()=>({z:V.z,cx:V.cx,cy:V.cy});
  function focus(i,instant=false,dir=0){
    if(!V?.board?.[i]||!q.nw)return;
    arrive();if(drag)stopPicture();outlines.hidden=vTip.hidden=true;motion?.cancel();
    if(!V.cell&&!V.home)V.home=pos();
    const c=V.cell={...V.board[i],i};spin.at=-1e4;
    ui();vInput.value=part().text;growNote();gauge();mask(c,!instant);
    if(instant){
      const z=cellFit();vc.set(z,q.W/2-(c.x+c.w/2)*q.nw*fit(q)*z,q.H/2-(c.y+c.h/2)*q.nh*fit(q)*z);
      if(dir&&!calm())motion=q.p.animate([{opacity:.7,transform:'translateX('+(dir*12)+'px)'},{opacity:1,transform:'none'}],{duration:165,easing:'cubic-bezier(.2,.65,.25,1)'});
    }else vc.frame(cellFit(),c.x+c.w/2,c.y+c.h/2);
    match();refocus();vInput.setSelectionRange(vInput.value.length,vInput.value.length);
  }
  function leave(whole=false){
    if(!V?.cell)return;
    const a=whole?null:V.home;V.cell=V.home=null;lastTap=0;spin.at=-1e4;motion?.cancel();clearTimeout(matchJob);
    ui();vInput.value=saved();growNote();gauge();mask(null,true);vc.frame(a?.z||1,a?.cx??.5,a?.cy??.5);refocus();
  }
  const move=d=>focus((V.cell.i+d+V.board.length)%V.board.length,true,d);
  const index=e=>{
    if(!V?.board||V.cell||V.pin>=0)return -1;
    const [x,y]=onPic(q,e);return V.board.findIndex(t=>x>=t.x&&x<t.x+t.w&&y>=t.y&&y<t.y+t.h);
  };
  function pick(p,e){
    if(p!==q||!V.board||V.cell)return false;
    const i=index(e);
    if(i<0)return false;focus(i);return true;
  }
  vStage.addEventListener('pointermove',e=>{
    const i=drag||V?.pen||e.pointerType==='touch'||e.target!==q.im?-1:index(e);outlines.hidden=i<0;
    if(i<0)return;const c=V.board[i];
    Object.assign(outlines.style,{left:(q.x+c.x*q.w)+'px',top:(q.y+c.y*q.h)+'px',width:c.w*q.w+'px',height:c.h*q.h+'px'});
  });
  for(const name of ['pointerdown','pointerleave','wheel'])vStage.addEventListener(name,()=>{outlines.hidden=true},{passive:true});
  return {reset,scan,pick,move,leave,merge,browse,neighbor};
})();

{
const BOX=1280*720, SHORT=15.5;                       
const PIN='M5 3l12 7-12 7z', HOLD='M5 3h3.5v14H5zM11.5 3H15v14h-3.5z';
const load=(k,d)=>parse(get(k))||d, day=s=>String(s||'').replace(/^\d{4}-0?(\d+)-0?(\d+)\s+(\d\d:\d\d).*$/,"$1/$2 $3");
const long=d=>(d>=60?Math.floor(d/60)+" min "+Math.round(d%60):+d.toFixed(2))+" sec";
const link=p=>p.split('/').map(encodeURIComponent).join('/');

const through=(M,t,a=0,b=1)=>{for(let k=M.length-1;k>0;k--){const p=M[k-1],q=M[k];if(q[a]>p[a]&&t>=p[a])return p[b]+(Math.min(t,q[a])-p[a])*(q[b]-p[b])/(q[a]-p[a])}return M[0][b]};
const pace=(M,y)=>{for(let k=M.length-1;k>0;k--){const p=M[k-1],q=M[k];if(q[1]>p[1]&&y>=p[1])return (q[0]-p[0])/(q[1]-p[1])}return 1};

const ZHENG=[[[.1,.13],[.9,.11]],[[.52,.13],[.5,.88]],[[.52,.47],[.86,.45]],[[.23,.46],[.22,.88]],[[.02,.89],[.98,.87]]];
function tally(n,done=0){
  const k=Math.ceil(n/5),g=sv('svg',{viewBox:`0 0 ${k*34-6} 28`,class:'dp-tally','aria-hidden':'true'});
  for(let i=0;i<n;i++){const s=ZHENG[i%5].map(([x,y])=>[Math.floor(i/5)*34+x*28,y*26+1]);g.append(sv('path',{d:brush(along(...s),3),class:i<done?'off':''}))}
  return g;
}


const AGAIN=/^(?:(重拍|微调|Retake|Tweak)[：:，,\s]*)?(?:没改到|Still open)(?:。上一轮说的[：:]\s*|\. Previous note:\s*|$)/, VERB=/^(重拍|微调|Retake|Tweak)(?:[：:，,。\s]+|$)/, LIST=/^(?:这|那|以下)几(?:条|处|镜).{0,16}(?:其余|其他|别的).{0,4}(?:通过|都行|可以)?[：:]?$/;
function quotes(text,fills){
  const out=[], all_=[];
  for(const raw of text.split('\n')){
    const line=raw.trim();if(!line)continue;
    const m=/^[【\[]([^【】\[\]\n]+?)(?: (\d+):(\d\d)\.(\d\d))?[】\]]\s*(.*)$/.exec(line);
    let s=m?m[5]:line, was=0, verb='';
    if(!m){const f=fills.find(f=>s.startsWith(f));if(f)s=s.slice(f.length).replace(/^[\s，,。；;、！!]+/,'');if(!s||LIST.test(s))continue}
    if(m&&/^(?:通过|Keep)(?:$|[\s，,。；;：:])/.test(s))continue;
    for(let a;(a=AGAIN.exec(s));was++){verb=a[1]||verb;s=s.slice(a[0].length)}
    const v=m&&m[2]===undefined&&VERB.exec(s);if(v){verb=v[1];s=s.slice(v[0].length)}
    const q={label:m?m[1]:'',t:m&&m[2]!==undefined?+m[2]*60+ +m[3]+m[4]/100:null,text:s,verb,was,ring:/［(?:圈|划线)：[^］]*］|\{(?:circle|line):[^}]*\}/.exec(s)?.[0]||'',words:s.replace(/(?:［[^］]*］|\{(?:circle|line)[^}]*\})\s*/g,'').trim()};
    if(!m){const k=/(?<![A-Za-z0-9])S0*\d{1,3}(?![A-Za-z0-9])/i.exec(s);q.loose=k?k[0]:''}
    (m||q.loose?out:all_).push(q);
  }
  return [out,all_];
}


const refused=o=>get(prefix+'dp.no.'+o.version);
async function recall(o){
  const cs=clipsOf(o);let R=null;
  if((await can).rounds)R=await ask('prev',{id:o.id,title:o.titled,crew:o.crew,work:o.work,version:o.version,prev:o.card.dataset.prev||'',clips:cs.map(({c})=>({name:c.name,src:c.v.getAttribute('src')||'',join:c.join}))}).catch(()=>null);
  const was=o.prior||o.card.dataset.prev&&priorOf(o.card.dataset.prev,o.crew);if(!R&&was)R={found:true,how:'id',at:was.at,title:was.title,decision:was.text,clips:[],marks:[]}; 
  if(!R?.found||refused(o)===(R.receipt||R.at))return;
  const L=o.last={R,o,cs,P:[],id:R.receipt||R.at};
  take(L);recover(L);mark(L);bill(L);
  if(current===o)ready(L);
  for(let n=0;R.aligning&&n<90;n++){ 
    await wait(1500);if(o.last!==L)return;const X=await ask('prev',{id:o.id,title:o.titled,crew:o.crew,work:o.work,version:o.version,prev:o.card.dataset.prev||'',clips:cs.map(({c})=>({name:c.name,src:c.v.getAttribute('src')||'',join:c.join}))}).catch(()=>null);
    const fine=X?.found&&X.receipt===R.receipt;R.aligning=!!fine&&X.aligning;if(fine)R.map=X.map;
    for(const p of L.P)if(aim(p,L)&&p.new)p.new.still=null;
    if(L.room){if(!R.aligning)L.room.again()}else if(current===o)ready(L);
  }
}
const clipsOf=o=>o.takes.flatMap(t=>[t.solo,t.join].filter(Boolean).map(c=>({t,c})));
function take(L){
  const {R,o,cs}=L,[spots,rest]=quotes(R.decision,o.fills), old=R.clips||[];
  const find=name=>{const k=R.where?.[name];if(k!==undefined)return k;const e=cs.findIndex(x=>x.c.name===name);if(e>=0)return e;const g=/^S0*(\d+)$/i.exec(name)?.[1]||/^S0*(\d+)/i.exec(name)?.[1];return g?cs.findIndex(x=>/^S0*(\d+)/i.exec(x.c.name)?.[1]===g):-1};
  for(const q of spots){
    const name=q.label||q.loose, i=find(name), far=q.label?old.find(c=>c.name===q.label):old.find(c=>c.to>=0&&c.to===i);
    if(!far&&(i<0?!/^S\d/i.test(name):/ · /.test(name)&&cs[i].c.name!==name)){rest.push(q);continue} 
    const ink=(R.marks||[]).find(m=>m.ink?.length&&m.clip===q.label&&Math.abs(m.t-q.t)<.02), x=cs[i];
    const p={kind:q.t===null?'whole':'spot',q,name:far?.name||q.label||name,t:ink?ink.t:q.t,ink:ink?.ink,v:'',extra:''};
    p.old=far?.kept?{src:link(far.kept),dur:far.dur}:null;
    p.new=x?{src:x.c.v.getAttribute('src'),t:x.t,c:x.c,same:!!R.now?.[i]?.same&&!!far?.same,dur:x.c.join?0:x.t.dur}:null;
    p.tag=o.takes.length>1||/^S\d/i.test(x?.t.tag||name)?(x?.t.tag||tagOf(name,i)):p.t===null?"Whole take":clock(p.t).slice(0,5);
    L.P.push(p);
  }
  if(rest.length)L.P.push({kind:'all',tag:"Overall",lines:rest.map(q=>({q,no:false})),v:''});
  const at_=L.P.filter(p=>p.tag.includes(':'));if(new Set(at_.map(p=>p.tag)).size<at_.length)for(const p of at_)p.tag=clock(p.t); 
  L.P.forEach((p,i)=>{p.i=i;aim(p,L)});each('quoted',L); 
}

function aim(p,L){
  if(p.kind==='all'||!p.new)return false;
  const x=p.t??0,a=p.old?.dur,b=p.new.dur||p.new.t.dur,M=p.map=L.R.map?.[p.name],was=p.now;
  if(p.hand===undefined){
    p.how=!p.old||p.new.same?'same':M?'map':!a||!b?'same':Math.abs(a-b)<.1?'same':Math.max(a,b)<=SHORT?p.way||'ratio':'raw';
    p.now=M&&p.how==='map'?through(M,x):p.how==='ratio'?x*b/a:x;
  }else p.now=p.hand;
  if(b)p.now=clamp(p.now,0,Math.max(0,b-.05));
  const off=was!==undefined&&Math.abs(was-p.now)>.015;if(off)p.moved=true;return off; 
}
const oldAt=(p,y)=>p.how==='map'?through(p.map,y,1,0):(p.t??0)+y-p.now, newAt=(p,x)=>p.how==='map'?through(p.map,x):p.now+x-(p.t??0);


const nameNow=p=>p.new?p.new.c.name+(p.t===null?'':' '+clock(p.now)):p.name+(p.t===null?'':' '+clock(p.t));
const told=(s,x)=>s+(x?(/[。！？!?.…，,；;：:］}]$/.test(s)?'':". ")+x:'');
const lineOf=p=>told((p.q.verb?p.q.verb+": ":'')+"Still open"+(p.q.text?". Previous note: "+p.q.text:'')+(p.new?'':" (this shot is no longer in the cut)"),p.extra);
const hold=(o,at)=>{try{o.ta.setSelectionRange(at,at)}catch(e){}};
function strike(L,p){ 
  const o=L.o;for(const b of p.body||[]){
    if(p.kind==='all'){const s=o.ta.value,i=('\n'+s+'\n').indexOf('\n'+b+'\n');if(i>=0){o.ta.value=(s.slice(0,i)+s.slice(i+b.length+1)).replace(/^\n|\n$/g,'');o.option=picked(o);persist(o)}continue}
    const n=noteAt(o,p.w);if(n?.text.includes(b))putNote(o,p.w,n.text.replace(b,'').trim());
  }
  p.body=null;
}
function jot(L,p){ 
  const o=L.o;if(look)return;
  if(p.kind==='all'){
    p.body=p.lines.filter(l=>l.no).map(l=>told("Still open. Previous note: "+(l.q.label?"["+l.q.label+"] ":'')+l.q.text.replace(/^[【\[]/,"{"),l.extra));
    const s=o.ta.value,m=/(?:^|\n)[【\[]/.exec(s),at=m?m.index:s.length,add=p.body.join('\n');
    o.ta.value=[s.slice(0,at).trimEnd(),add,s.slice(at).replace(/^\n/,'')].filter(Boolean).join('\n');o.option=picked(o);persist(o);hold(o,o.ta.value.indexOf(add)+add.length);return;
  }
  const b=lineOf(p);p.w=nameNow(p);p.body=[b];
  if(p.ink&&p.new&&!o.inks.some(k=>k.w===p.w)){o.inks.push({w:p.w,n:p.new.c.name,t:p.now,s:p.ink,say:p.q.ring});set(o.key+'.ink',JSON.stringify(o.inks));if(p.new.t.pane)o.fitInk(p.new.t)}
  const n=noteAt(o,p.w);putNote(o,p.w,n?.text?n.text+" "+b:b);
  const e=noteAt(o,p.w);if(e)hold(o,o.ta.value.indexOf(b,e.a)+b.length);
}
const save=L=>{if(!look)set(L.o.key+'.dp',JSON.stringify({id:L.id,i:L.i||0,v:L.P.map(p=>p.v?[p.v,p.w,p.body,p.extra,p.lines?.map(l=>l.no?1:0)]:0)}))};
function recover(L){ 
  const s=load(L.o.key+'.dp',null);if(s?.id!==L.id||s.v?.length!==L.P.length)return;
  L.i=s.i;s.v.forEach((x,i)=>{if(x){const p=L.P[i];[p.v,p.w,p.body,p.extra]=x;x[4]?.forEach((n,k)=>{p.lines[k].no=!!n})}});recheck(L);
}

const recheck=L=>{for(const p of L.P)if(p.v==='no'&&!p.body?.some(b=>L.o.ta.value.includes(b.slice(0,40)))){p.v='';p.body=null;p.lines?.forEach(l=>{l.no=false})}};
const count=L=>({n:L.P.length,ok:L.P.filter(p=>p.v==='ok').length,no:L.P.filter(p=>p.v==='no').length,left:L.P.filter(p=>!p.v).length});


function mark(L){
  const {R,o}=L,now=R.now||[];if(o.takes.length<2||!now.some(n=>n.same!==null&&n.same!==undefined))return;
  L.same=o.takes.filter((t,k)=>{const i=L.cs.findIndex(x=>x.t===t),s=now[i]?.same===true;t.seg.classList.toggle('dp-same',s);if(s)t.seg.title=t.name+"  Same file as before";return s});
  L.fresh=o.takes.filter(t=>!L.same.includes(t));
}
function bill(L){
  const {o}=L;L.say?.remove();L.door?.remove();if(!L.P.length&&!L.same?.length)return;
  const box=L.say=make('div','dp-last'), many=L.fresh?.length, names=many&&L.fresh.map(t=>t.tag).join(", ");
  if(L.P.length){
    const b=btn('',()=>go(o),'dp-go');b.title="Check each note against this cut (R)";box.append(b);
    L.door=btn("Compare revisions",()=>go(o),'plain dp-door');L.door.title="Check the notes from last time (R)";o.quick.append(L.door);
    one('.bill .prior-quote',o.stage)?.classList.add('dp-had');
  }
  if(L.same)box.append(make('p','',!many?"All files match the previous cut":!L.same.length?'':many<=6?`Updated ${names} · ${L.same.length} unchanged`:`${many} updated, ${L.same.length} unchanged`));
  one('.bill',o.stage).append(box);dial(L);
}
function dial(L){
  const c=count(L),b=L.say&&one('.dp-go',L.say);if(!b)return;
  b.replaceChildren(tally(c.n,c.n-c.left),make('span','',c.left===c.n?`Check ${c.n} previous note${c.n===1?"":"s"}`:c.left?`${c.left} of ${c.n} notes left to check`:c.no?`${c.n} reviewed, ${c.ok} fixed, ${c.no} open`:`All ${c.n} addressed`),make('kbd','','R'));
  L.door.textContent=c.left===c.n||!c.left?"Compare revisions":`Compare revisions (${c.left} left)`;
}


const small=(c,h)=>{const s=make('canvas');s.height=Math.min(h,c.height);s.width=Math.max(2,Math.round(s.height*c.width/c.height));s.getContext('2d').drawImage(c,0,0,s.width,s.height);return s};
const develop_=(side,v)=>{side.still=print(v,Math.round(v.videoHeight*Math.min(1,Math.sqrt(BOX/(v.videoWidth*v.videoHeight)))));side.r=v.videoWidth/v.videoHeight;side.thumb=small(side.still,120)};
function wash_(L,p,rank,then){
  if(p.kind==='all')return;
  const job=(side,at,after)=>{
    const f=v=>{side.busy=false;if(v){develop_(side,v);if(side===p.old&&p.new&&aim(p,L))p.new.still=null}
      else if(!side.again){side.again=true;return job(side,at,after)} 
      else if(side===p.old){p.old=null;aim(p,L)}else side.bad=true;
      after?.();then?.(p)};f.dp=side;side.busy=true;develop(side.src,d=>{side.dur=d;return at()},rank,f)};
  const fresh=()=>{const n=p.new;if(n&&!n.bad&&!n.busy&&!(n.still&&n.still.big!==false))job(n,()=>{aim(p,L);return p.now||.001})};
  const a=p.old;if(a&&!a.busy&&!(a.still&&a.still.big!==false)){const known=a.dur;job(a,()=>p.t||.001,known?null:fresh);if(!known)return}
  fresh();
}
const thumbOf=(L,x)=>x&&L.o.takes.length>1&&x.t.seg.classList.contains('shot')?x.t.thumb:null, dab=(c,s)=>{c.width=s.width;c.height=s.height;c.getContext('2d').drawImage(s,0,0);return c};
const ready=L=>{const p=L.P[L.i||0]||L.P[0];if(p&&!look)wash_(L,p,2.9)};


function go(o){
  const L=o.last;if(!L?.P.length||room||busy||look)return;
  recheck(L);const {P}=L,onto=()=>P[cur]?.new?.c;
  let cur=clamp(L.i||0,0,P.length-1),turn=0,flight=null,mode='pair',run=false,ear='new',back=-1,said=-1;
  if(P[cur].v){const k=P.findIndex(p=>!p.v);cur=k<0?P.length:k}
  const came={t:o.takes[o.S.k],at:o.time(),cold:!o.S.started,pic:(s=>{try{return s&&small(s.tagName==='VIDEO'?print(s,Math.min(720,s.videoHeight)):s,720)}catch(e){return null}})(o.now()),box:o.frameRect()};
  const undo=[];
  
  let dusk=0;const glowTo=(c,ms)=>{clearTimeout(dusk);dusk=setTimeout(()=>{if(d.open)shineTo(c,ms)},50)};

  
  const d=make('dialog','room dp');d.tabIndex=-1;d.setAttribute('aria-label',"Compare revisions");
  const top=make('div','dp-top'),from=make('span','',L.R.at?`Compare with ${day(L.R.at)}`:"Compare revisions"),exit=btn('',()=>goBack(),'plain');exit.append(make('span','',"Back"),make('kbd','','Esc'));from.title=L.R.title||'';top.append(from);
  if(L.R.how==='shots')top.append(btn("Wrong revision",()=>{set(prefix+'dp.no.'+o.version,L.id);for(const p of P)strike(L,p);set(o.key+'.dp',null);leave();L.say?.remove();L.door?.remove();one('.dp-had',o.stage)?.classList.remove('dp-had');for(const t of o.takes)t.seg.classList.remove('dp-same');o.last=null},'plain'));
  top.append(exit);
  const set_=make('div','dp-set'), pane=k=>{
    const e=make('div','dp-pane '+k),v=make('video'),pic=make('div','dp-still'),ink=sv('svg',{class:'ink'}),name=make('b','dp-name'),tc=make('span','dp-tc'),none=make('p','dp-none');
    v.playsInline=true;v.preload='auto';v.disablePictureInPicture=true;v.tabIndex=-1;e.append(v,pic,ink,none,name,tc);e.onclick=()=>{if(k==='old'&&run&&ear!=='old'){ear='old';sound()}else if(k==='new'&&run&&ear!=='new'){ear='new';sound()}else toggle()};
    const rail=make('div','dp-rail '+k),tick=make('i','tk'),needle=make('i','nd');rail.append(make('i','ln'),tick,needle);
    const s={k,e,v,pic,ink,name,tc,none,rail,tick,needle,src:'',live:false};grab(rail,s);return s;
  };
  const A=pane('old'),B=pane('new'),seam=make('div','dp-seam'),twin=make('canvas','dp-twin');twin.hidden=true;B.pic.after(twin);
  seam.append(make('i'),make('b'));set_.append(A.e,B.e,A.rail,B.rail,seam);
  const say_=make('div','dp-say'),head=make('div','dp-head'),tag=make('b'),tagMk=sv('svg',{class:'mark',viewBox:'0 0 60 60',preserveAspectRatio:'none','aria-hidden':'true'}),tagName=make('span'),text=make('blockquote'),info=make('p','dp-info');text.setAttribute('aria-live','polite');head.append(tag,tagName);say_.append(head,text,info);
  const reel=make('div','dp-reel'),cells=P.map((p,i)=>{const b=btn('',()=>show(i),'dp-cell');p.mk=sv('svg',{class:'mark',viewBox:'0 0 60 60',preserveAspectRatio:'none','aria-hidden':'true'});p.pic=make('canvas');b.append(p.pic,p.mk,make('span','',p.tag));b.title=p.kind==='all'?"Overall notes":p.tag+" "+(p.q.words||"Marked");b.setAttribute('aria-label',b.title);if(p.v)stamp(p,0);film(p);reel.append(b);return b});
  const desk=make('div','dp-desk'),cell=(t,ic,run_,title)=>{const b=btn('',run_,'cell');b.append(icon(...ic),make('small','',t));b.title=title;return b};
  const bPlay=btn('',()=>toggle(),'cell play');bPlay.append(icon(PIN),icon(HOLD));bPlay.title="Play or pause both versions (Space)";bPlay.setAttribute('aria-label',bPlay.title);
  const bWipe=cell("Wipe",['M2.5 4.5h15v11h-15zM10 2v16'],()=>lap(),"Drag the wipe to compare (W)"),bBlink=cell("Blink",['M3 5h9v7H3z','M8 8h9v7H8z'],null,"Hold Space to alternate between old and new");
  bBlink.onpointerdown=e=>{e.preventDefault();bBlink.setPointerCapture(e.pointerId);blink(true)};bBlink.onpointerup=bBlink.onpointercancel=()=>blink(false);
  const talk=make('div','dp-talk'),talkTag=make('b'),area=make('textarea');area.rows=1;area.setAttribute('aria-label',"Still open, add a note");talk.append(talkTag,area);
  const judges=['ok','no'].map(k=>{const b=btn('',()=>judge(k),'qbtn dp-j'),g=sv('svg',{viewBox:'0 0 28 28',class:'mk','aria-hidden':'true'});b.append(g,make('span','',k==='ok'?"Fixed":"Still open"),make('kbd','',k==='ok'?'Y':'N'));b.k=k;b.g=g;return b});
  const bOut=btn('',()=>goBack(),'prime dp-back');bOut.append(make('span','lb'),make('kbd','',"Return"));
  desk.append(bPlay,bWipe,bBlink,talk,...judges,bOut);
  const all_=make('div','dp-all'),end=make('div','dp-end');all_.hidden=end.hidden=true;
  d.append(top,set_,say_,all_,end,reel,desk);d.classList.toggle('only',P.length<2);reel.classList.toggle('fine',P.length>26);

  
  let G=null;const lean=spring(0,{response:.42,eps:.002,on:x=>{pose();if(Math.abs(x-lean.to)<.02)set_.classList.remove('move')}});
  const aimCut=p=>{if(mode==='lap'&&p?.ink){const x=p.ink.flat().map(q=>q[0]);o.S.cutAt=clamp((Math.min(...x)+Math.max(...x))/2,.04,.96)}}; 
  function lay(){
    const p=P[cur];if(!p||p.kind==='all')return;
    const W=innerWidth,H=innerHeight,T=54,base=d.classList.contains('only')?78:140,room_=H-T-base,r=p.new?.r||p.old?.r||p.new?.t.ratio||16/9,wide=r>=1,solo=!p.old;
    const text_=Math.max(118,Math.min(190,H*.2)),rail=20,box=(x,y,w)=>({x,y,w,h:w/r});let a,b,big,say;
    if(solo){const h=Math.min(room_-rail-(wide?0:6),W*(wide?.6:.46)/r),w=h*r;b=big=box(W-w,T+(wide?Math.max(0,(room_-rail-h)*.36):0),w);a=null;say={x:0,y:T,w:W-w,h:room_};d.dataset.shape='solo'}
    else if(wide){const w=Math.min((W-2)/2,(room_-rail-text_)*r),x=(W-2*w-2)/2;a=box(x,T,w);b=box(x+w+2,T,w);const bw=Math.min(W,(room_-rail-104)*r);big=box((W-bw)/2,T,bw);say={x:0,y:T+a.h+rail,w:W,h:room_-a.h-rail,y2:T+big.h+rail,h2:room_-big.h-rail};d.dataset.shape='wide'}
    else{const h=room_-rail-6,w=Math.min(h*r,(W*.66-2)/2),x=W-2*w-2-Math.max(0,(W*.66-2*w)/2);a=box(x,T,w);b=box(x+w+2,T,w);big=box(x+(w+2)/2,T,w);say={x:0,y:T,w:x,h:room_};d.dataset.shape='tall'}
    G={a,b,big,say,r};
    for(const s of [A,B]){Object.assign(s.e.style,{width:big.w+'px',height:big.h+'px'});ring(s,p)}
    fix_();
  }
  function pose(){ 
    if(!G)return;const u=G.a?lean.x:0,{a,b,big,say}=G,mid=(p,q)=>p+(q-p)*u,put=(s,from)=>{const x=mid(from.x,big.x),y=mid(from.y,big.y),k=mid(from.w,big.w)/big.w;s.e.style.transform=`translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${k.toFixed(5)})`;s.name.style.transform=s.tc.style.transform=`scale(${(1/k).toFixed(4)})`;return {x,y,k}};
    const pb=put(B,b);if(!G.a){say_.style.transform='';return}
    const pa=put(A,a),cut=mid(b.x-1,big.x+big.w*o.S.cutAt),y=mid(a.y,big.y),h=mid(a.h,big.h);
    A.e.style.clipPath=u>.001?`inset(0 ${Math.max(0,big.w-(cut-pa.x)/pa.k).toFixed(1)}px 0 0)`:'';B.e.style.clipPath=u>.001&&!phase?`inset(0 0 0 ${Math.max(0,(cut-pb.x)/pb.k).toFixed(1)}px)`:'';
    seam.style.transform=`translate(${cut.toFixed(1)}px,${y.toFixed(1)}px)`;seam.firstChild.style.transform=`scaleY(${(h/big.h).toFixed(4)})`;seam.lastChild.style.transform=`translateY(${(h/2).toFixed(1)}px)`;
    if(say.y2)say_.style.transform=`translateY(${((say.y2-say.y)*u).toFixed(1)}px)`;
  }
  function fix_(){ 
    const {a,b,big,say}=G,lapped=mode==='lap'&&a,rail=(s,r)=>{s.rail.style.cssText=`left:${r.x}px;top:${r.y+r.h}px;width:${r.w}px`};
    if(a)rail(A,a);rail(B,lapped?big:b);seam.firstChild.style.height=seam.style.height=big.h+'px';
    Object.assign(say_.style,{left:say.x+'px',top:say.y+'px',width:say.w+'px',height:(lapped&&say.h2||say.h)+'px'});pose();fitText();const p=P[cur];if(p&&p.kind!=='all')times(...now(p));
  }
  
  function fitText(){
    const n=units(text.textContent)/2,most=say_.clientHeight-(G.say.y2?22:head.offsetHeight+80);
    for(const s of [60,34,27,21,17]){if(s===60&&(n>14||mode==='lap')||s===34&&n>90)continue;text.style.fontSize=s+'px';text.style.lineHeight=s>30?1.24:1.5;if(text.offsetHeight+info.offsetHeight+9<=most)break}
    say_.classList.toggle('roll',text.offsetHeight+info.offsetHeight+9>most);
  }
  function ring(s,p){
    s.ink.replaceChildren();if(!p?.ink||!G)return;const {w,h}=G.big;s.ink.setAttribute('viewBox',`0 0 ${w} ${h}`);
    const g=sv('g');for(const k of p.ink)g.append(sv('path',{d:brush(k.map(q=>[q[0]*w,q[1]*h]),o.nib({w})*1.15)}));s.ink.append(g);glint();
  }
  function lap(){const p=P[cur];if(!p?.old||p.kind==='all'||!p.new)return;mode=mode==='lap'?'pair':'lap';d.classList.toggle('dp-lap',mode==='lap');bWipe.setAttribute('aria-pressed',String(mode==='lap'));aimCut(p);set_.classList.add('move');fix_();lean.go(mode==='lap'?1:0)}
  seam.onpointerdown=e=>{if(mode!=='lap')return;e.preventDefault();e.stopPropagation();seam.setPointerCapture(e.pointerId);const off=e.clientX-(G.big.x+G.big.w*o.S.cutAt);
    seam.onpointermove=m=>{o.S.cutAt=clamp((m.clientX-off-G.big.x)/G.big.w,.01,.99);pose()};seam.onpointerup=seam.onpointercancel=()=>{seam.onpointermove=null}};

  
  function show(i){
    if(i<0)return;turn++;stop();blink(false);flight?.stop();land();endTalk(true);
    cur=L.i=Math.min(i,P.length);save(L);const p=P[cur];
    cells.forEach((c,k)=>c.setAttribute('aria-current',String(k===cur)));cells[cur]?.scrollIntoView({block:'nearest',inline:'nearest'});
    d.classList.toggle('dp-over',!p);end.hidden=!!p;all_.hidden=p?.kind!=='all';set_.hidden=say_.hidden=!p||p.kind==='all';
    lamps();if(!p)return finish();if(p.kind==='all')return whole(p);
    for(const s of [A,B])hood(s);
    tag.textContent=p.tag;if(p.v)seal(p,0);tagName.textContent=p.kind==='spot'?[o.takes.length>1&&p.new?.t.title!==p.tag&&p.new?.t.title,p.tag.includes(':')?'':clock(p.t)].filter(Boolean).join(" "):p.new?.t.title&&p.new.t.title!==p.tag&&o.takes.length>1?p.new.t.title+"  Full take":"Full take";
    text.textContent=p.q.words||(p.q.verb&&!p.ink?p.q.verb:p.ink||p.q.ring?"Marked area":"Shot");text.classList.toggle('mute',!p.q.words);
    A.name.textContent="Previous";B.name.textContent="Current";aimCut(p);p.moved=false;facts(p);pics(p);lay();times(p.t??0,p.now??p.t??0);near();
    const my=turn;setTimeout(()=>{if(my===turn)void wake(p,my)},bare_(p)?0:p.kind==='whole'?60:140); 
  }
  function facts(p){
    const a=p.old?.dur,b=p.new?.dur,f=[],swap=p.how==='ratio'||p.how==='sec';
    if(p.new?.same)f.push("This shot is unchanged");
    if(p.new&&p.old&&p.new.c.name!==p.name&&o.takes.length>1&&tagOf(p.name,0)!==p.new.t.tag)f.push(`${p.name} is now ${p.new.c.name}`);
    if(!p.old)f.push(p.t===null?"No previous frame saved. Showing the new cut.":"No previous frame saved. Showing the old timecode.");
    else if(p.how==='map'&&p.t!==null&&Math.abs(p.now-p.t)>.1)f.push(`Cut matched from ${clock(p.t)} to ${clock(p.now)}`);
    else if(p.how==='ratio')f.push(`${long(a)} to ${long(b)}, matched by duration`);
    else if(p.how==='sec')f.push(`${long(a)} to ${long(b)}, matched by time`);
    else if(p.how==='raw')f.push(L.R.aligning?`Matching cuts around ${clock(p.t||0)}`:`No matching cut near ${clock(p.t||0)}. Drag the right marker to align.`);
    else if(p.hand!==undefined)f.push(`Matched ${clock(p.t||0)} to ${clock(p.now)} by hand`);
    if(p.q.was)f.push("Raised twice");
    info.replaceChildren(...(p.q.reply?[make('b','dp-reply',p.q.reply)]:[]),f.join(" "));if(swap&&p.t!==null){const b_=btn(p.how==='ratio'?"Match by time":"Match by duration",()=>swing(),'plain');b_.append(make('kbd','','T'));info.append(b_)}
  }
  function swing(){const p=P[cur];if(!p||p.kind!=='spot'||p.how!=='ratio'&&p.how!=='sec')return;p.way=p.how==='ratio'?'sec':'ratio';redo(p)}
  function redo(p,keep){const had=p.v==='no';if(had)strike(L,p);aim(p,L);p.moved=false;if(had)jot(L,p);save(L);if(p.new&&!keep)p.new.still=null;if(P[cur]===p){turn++;stop();hood(B);facts(p);fitText();times(p.t??0,p.now);const my=turn;wash_(L,p,.1,()=>{if(my===turn)pics(p)});void wake(p,my)}}
  
  function pics(p){
    for(const [s,x] of [[A,p.old],[B,p.new]]){
      const gone=!x||!!x.bad;s.e.classList.toggle('gone',gone);s.none.textContent=!gone?'':s===B?(x?"This clip wouldn't load. Check the file.":"This shot is missing from the new cut"):'';
      const t=s===B&&thumbOf(L,x),c=x?.still||x?.thumb||t;
      s.pic.replaceChildren(...(c?[c===t?small(c,120):c]:[]));s.e.classList.toggle('blank',!gone&&!c&&!s.seen);
      if(s===B&&c&&!s.live)glowTo(c,240);
    }
    set_.classList.toggle('solo',!p.old);bWipe.disabled=bBlink.disabled=!p.old||!p.new;
    if(!p.new&&p.old?.still)glowTo(p.old.still,240);
  }
  function film(p){const c=p.new?.thumb||p.old?.thumb||thumbOf(L,p.new);if(c)dab(p.pic,c)}
  const got=p=>{if(!d.open)return;film(p);p.face?.();if(p.moved&&P[cur]===p)return redo(p,true);if(P[cur]===p){const r=G?.r;pics(p);if(!r||!G.a===!!p.old&&p.new||Math.abs(r-(p.new?.r||p.old?.r||r))>.01)lay();facts(p);times(...now(p))}};
  const bare_=p=>!!(p.old&&!p.old.still||p.new&&!p.new.bad&&!p.new.still);
  function near(){ 
    forget(j=>j.done.dp&&!(j.done.dp.busy=false));
    const order=[...P.keys()].sort((a,b)=>Math.abs(a-cur)-(a>cur?.5:0)-Math.abs(b-cur)+(b>cur?.5:0));
    order.forEach((i,n)=>{const p=P[i],by=Math.abs(i-cur);if(by>4)for(const x of [p.old,p.new])if(x?.still&&x.still.big!==false){x.still=small(x.still,270);x.still.big=false}
      if(by>4&&(!p.new||p.new.still)&&(!p.old||p.old.still))return;if(n||p!==P[cur])wash_(L,p,.2+n*.01,got)}); 
  }

  
  const now=p=>B.live&&p.new?[A.live?A.v.currentTime:oldAt(p,B.v.currentTime),B.v.currentTime]:A.live?[A.v.currentTime,p.now??0]:[p.t??0,p.now??p.t??0];
  const hood=s=>{s.live=s.seen=false;s.e.classList.remove('live')};
  
  for(const s of [A,B])if(s.v.requestVideoFrameCallback){const f=(n,m)=>{s.at=m.mediaTime;s.v.requestVideoFrameCallback(f)};s.v.requestVideoFrameCallback(f)}else s.at=null;
  const drawn=async(s,ms)=>{if(s.at===null){await wait(80);return true}for(const end=performance.now()+ms;;await wait(12)){if(!s.v.seeking&&Math.abs(s.at-s.v.currentTime)<.1)return true;if(performance.now()>end)return false}};
  async function wire(s,x,at,my){ 
    s.lift=null;if(!x||x.bad)return;const v=s.v,p=P[cur];if(s.src!==x.src){s.src=x.src;v.src=x.src;if(s.at!==null)s.at=NaN}
    for(let n=0;n<5;n++){await cue(v,at).catch(()=>{});if(my!==turn||v.error)return;if(v.readyState&&!v.seeking&&Math.abs(v.currentTime-at)<.05)break} 
    s.live=true;if(!x.dur&&v.duration){x.dur=v.duration;aim(p,L)}if(p.moved)return redo(p); 
    const lift_=()=>{if(my!==turn)return;s.seen=true;s.e.classList.add('live');s.e.classList.remove('blank');if(!run&&(!x.still||x.still.big===false)){develop_(x,v);got(p)}};
    s.lift=(async()=>{let ok=await drawn(s,400);
      for(let n=0;!ok&&my===turn&&d.open;n++){ 
        if(run||moving||v.seeking){ok=await drawn(s,300);continue}const t=v.currentTime;
        v.currentTime=t>.1?t-.07:t+.07;await until(v,'seeked',2000).catch(()=>{});if(my!==turn||run||moving)continue;v.currentTime=t;await until(v,'seeked',2000).catch(()=>{});ok=await drawn(s,n<6?400:1500)}
      lift_()})();
    await drawn(s,220);
  }
  let waking=null;
  const wake=(p,my)=>waking=(async()=>{await Promise.all([wire(A,p.old,clamp(p.t??0,0,(p.old?.dur||1e9)-.05),my).catch(()=>{}),wire(B,p.new,p.now??0,my).catch(()=>{})]);
    if(my!==turn)return;void Promise.all([A.lift,B.lift]).then(()=>{if(my===turn&&bare_(p))wash_(L,p,.1,got)});sound();times(...now(p));glint();if(p.kind==='whole'&&!calm()&&!p.seen){p.seen=true;void play()}})();
  const sound=()=>{const only=P[cur]&&!P[cur].new;A.v.muted=vol.m||!(ear==='old'||only);B.v.muted=vol.m||ear!=='new';A.v.volume=B.v.volume=vol.v;A.e.classList.toggle('ear',!A.v.muted);B.e.classList.toggle('ear',!B.v.muted)};
  const lead=()=>P[cur]?.new&&!P[cur].new.bad?B:A;
  const span=p=>{const v=lead().v,d_=v.duration||0;if(d_<=SHORT||p.kind==='whole')return [0,d_];const x=lead()===B?p.now:p.t;return [Math.max(0,x-2),Math.min(d_,x+5)]};
  async function play(from){
    const p=P[cur],my=turn;if(!p||p.kind==='all')return;run=true;d.classList.add('going');bPlay.setAttribute('aria-pressed','true');
    if(!lead().live)await wake(p,my);if(my!==turn||!run)return;
    const s=lead(),[a,b]=span(p),x=from??s.v.currentTime;
    if(from!==undefined||x>=b-.06)await place(from??a,my);if(my!==turn||!run)return;
    const go_=v=>v.play().catch(e=>{if(e?.name==='NotAllowedError'){v.muted=true;v.play().catch(()=>{})}});
    go_(s.v);if(s===B&&A.live&&!stuck(p))go_(A.v);requestAnimationFrame(tick);
  }
  const stuck=p=>{const x=oldAt(p,B.v.currentTime);return x<0||x>(A.v.duration||0)-.05||p.how==='map'&&pace(p.map,B.v.currentTime)<.1};
  let fix=0,late=.06,miss=0,last=0;
  
  const chase=x=>{const o_=A.v,t0=performance.now();o_.currentTime=x+late*o_.playbackRate;until(o_,'seeked',3000).then(()=>{late=clamp((performance.now()-t0)/1000,.02,.8)},()=>{})};
  const afresh=x=>{const my=turn,s=lead();A.v.pause();B.v.pause();void place(x,my).then(()=>{if(my!==turn||!run)return;s.v.play().catch(()=>{});if(s===B&&A.live&&!stuck(P[cur]))A.v.play().catch(()=>{})})};
  function tick(t){
    if(!run||!d.open)return;const p=P[cur],s=lead(),v=s.v,[a,b]=span(p),more=s===B&&A.live&&p.how!=='map'&&!A.v.paused&&!A.v.ended; 
    if((v.ended||v.currentTime>=b-.02)&&!(v.ended&&more)&&!v.seeking)afresh(a);
    else if(s===B&&A.live&&!v.ended&&!v.seeking&&!A.v.seeking&&t-fix>120){fix=t;const o_=A.v;
      if(stuck(p)){if(!o_.paused)o_.pause()}else{const want=oldAt(p,v.currentTime),off=want-o_.currentTime,rate=p.how==='map'?clamp(pace(p.map,v.currentTime),.25,4):1;if(o_.paused)o_.play().catch(()=>{});if(Math.abs(off)<=.3){miss=0;o_.playbackRate=clamp(rate+off*2.5,.25,4)}else{o_.playbackRate=rate;if(++miss<3)chase(want);else if(t-last>1500){last=t;miss=0;afresh(v.currentTime)}}}}
    times(...now(p));glint();if(phase&&!twin.hidden)ghost();shine(s.v,.25);requestAnimationFrame(tick);
  }
  function stop(){if(!run)return;run=false;d.classList.remove('going');bPlay.setAttribute('aria-pressed','false');A.v.pause();B.v.pause();A.v.playbackRate=1;const p=P[cur];if(p&&A.live&&B.live){const x=clamp(oldAt(p,B.v.currentTime),0,Math.max(0,(A.v.duration||0)-.04));if(Math.abs(A.v.currentTime-x)>.015)A.v.currentTime=x}if(p&&p.kind!=='all')times(...now(p));glint()}
  const toggle=()=>{const p=P[cur];if(p&&p.kind!=='all')run?stop():void play()};
  
  let want=null,moving=false;
  async function place(x,my=turn){
    const p=P[cur];want=x;if(moving)return;moving=true;
    try{while(want!==null&&my===turn){const y=want;want=null;const s=lead();if(s===B)await Promise.all([cue(B.v,y),A.live&&cue(A.v,clamp(oldAt(p,y),0,1e6))]);else await cue(A.v,y);times(...now(p));glint()}}catch(e){}finally{moving=false}
  }
  async function nudge(n){const p=P[cur],my=turn;if(!p||p.kind==='all')return;stop();if(!lead().live)await wake(p,my);if(my===turn)void place(clamp(stepFrom(want??lead().v.currentTime,n,onto()),0,lead().v.duration||0),my)}
  function times(x,y){
    const p=P[cur];for(const [s,t,m,side] of [[A,x,p.t,p.old],[B,y,p.now,p.new]]){const d_=s.v.duration&&s.live?s.v.duration:side?.dur||0;s.tc.textContent=side?clock(clamp(t,0,d_||t)):'';s.rail.classList.toggle('off',!side||!d_);
      const w=parseFloat(s.rail.style.width)||0;s.needle.style.transform=`translateX(${(d_?clamp(t/d_,0,1)*w:0).toFixed(1)}px)`;s.tick.hidden=p.t===null;if(p.t!==null&&d_)s.tick.style.left=clamp(m/d_*100,0,100)+'%'}
  }
  
  function glint(){const p=P[cur];if(!p?.ink)return;const [x]=now(p),near_=p.t===null||Math.abs(x-p.t)<(run?.6:.5)&&!(run&&x<p.t-.08);for(const s of [A,B])s.ink.firstChild?.classList.toggle('show',near_)}
  function grab(rail,s){
    rail.onpointerdown=e=>{const p=P[cur];if(!p||!lead().live)return;e.preventDefault();rail.setPointerCapture(e.pointerId);const was=run;stop();const r=rail.getBoundingClientRect(),at=m=>clamp((m.clientX-r.left)/r.width,0,1)*(s.v.duration||0),own=s===B&&A.live&&(p.how==='raw'||p.hand!==undefined);
      const drag=m=>{const t=at(m);if(own){B.v.currentTime=t;const x=A.v.currentTime;p.how='hand';p.hand=p.now=t-(x-(p.t??0));times(x,t)}else void place(s===B||lead()===A?t:clamp(newAt(p,t),0,B.v.duration||0))};drag(e);
      rail.onpointermove=drag;rail.onpointerup=rail.onpointercancel=()=>{rail.onpointermove=null;if(own){if(p.v==='no'){strike(L,p);jot(L,p)}p.new.still=null;facts(p);save(L)}if(was)void play()}};
  }

  
  let phase=0,beat=0;
  function ghost(){const s=A.seen?A.v:P[cur]?.old?.still;if(!s||!G)return;const w=s.videoWidth||s.width,h=s.videoHeight||s.height;if(!w)return;if(twin.width!==w||twin.height!==h){twin.width=w;twin.height=h}twin.getContext('2d').drawImage(s,0,0,w,h)}
  function blink(on){
    clearInterval(beat);if(on&&(bBlink.disabled||P[cur]?.kind==='all'))return;if(!on&&!phase)return;
    const face=old=>{twin.hidden=!old;if(old)ghost();B.name.textContent=old?"Previous":"Current";B.e.classList.toggle('dp-was',old)};
    d.classList.toggle('dp-blink',on);bBlink.setAttribute('aria-pressed',String(on));phase=on?1:0;face(on);if(G)pose();if(on)beat=setInterval(()=>{phase=3-phase;face(phase===1)},340);
  }

  
  function stamp(p,ms){if(!p.v)return p.mk.replaceChildren();scrawl(p.mk,sign(p.v,30,30,p.v==='ok'?23:18,p.v==='ok'?21:18,p.i+1),3.6,ms)}
  function seal(p,ms){tag.append(tagMk);p.v?scrawl(tagMk,sign(p.v,30,30,p.v==='ok'?26:21,p.v==='ok'?25:21,p.i+2),2.7,ms):tagMk.replaceChildren()}
  function lamps(){const v=P[cur]?.v||'';for(const b of judges){const on=b.k===v;b.disabled=!P[cur];if(b.on===on)continue;b.on=on;b.setAttribute('aria-pressed',String(on));scrawl(b.g,sign(b.k,14,14,on?10.5:8.6,on?10.5:8.6,b.k.length+(on?2:0)),on?2.7:1.9,0)}hint()}
  function settle(p,v){ 
    if(p.v==='no')strike(L,p);p.v=v;if(p.kind==='all'){if(v==='no'){if(!p.lines.some(l=>l.no))p.lines.forEach(l=>{l.no=true})}else p.lines.forEach(l=>{l.no=false})}
    if(v==='no')jot(L,p);said=v==='no'?p.i:-1;save(L);
  }
  function judge(v){
    const p=P[cur];if(!p)return;const had=[p.i,p.v,p.lines?.map(l=>l.no)],on=p.v===v?'':v;undo.push(had);settle(p,on);stamp(p,on==='ok'?460:300);
    if(on)show(cur+1);else{if(p.kind==='all')whole(p);else seal(p,0);lamps()}
  }
  function takeBack(){const u=undo.pop();if(!u)return;const p=P[u[0]];if(p.v==='no')strike(L,p);p.v=u[1];p.lines?.forEach((l,i)=>{l.no=u[2][i]});if(p.v==='no')jot(L,p);said=-1;save(L);stamp(p,0);show(p.i)}

  
  const hint=()=>{if(document.activeElement===area)return;const p=P[cur],s=P[said];area.value=p?.v==='no'&&p.kind!=='all'?p.extra||'':'';talkTag.textContent=p?.v==='no'?"Still open":'';talk.hidden=!p;
    area.placeholder=p?.v==='no'?"Added to notes. Press Return to add detail.":s&&said===cur-1?`${s.tag} still open. Return to add detail.`:''};
  function speak(){
    let j=cur;if(said>=0&&said===cur-1&&P[cur]?.v!=='no')j=said;const p=P[j];if(!p)return;if(p.kind==='all'){goBack(true);return}
    if(j!==cur){show(j);back=j+1}talkTag.textContent=p.tag+" still open";area.placeholder="Add detail";area.value=p.extra||'';area.focus({preventScroll:true});area.setSelectionRange(area.value.length,area.value.length);d.classList.add('talking');
  }
  function endTalk(quiet){if(document.activeElement===area){area.blur();d.focus()}if(!d.classList.contains('talking'))return;d.classList.remove('talking');const to=back;back=-1;if(!quiet){lamps();if(to>=0)show(to)}}
  area.onfocus=()=>{if(!d.classList.contains('talking'))speak()};
  area.oninput=()=>{const p=P[cur];if(!p||p.kind==='all')return;const x=area.value.replace(/\n/g,' ').trim();if(p.v!=='no'){if(!x)return;undo.push([p.i,p.v]);settle(p,'no');stamp(p,300);seal(p,300);talkTag.textContent=p.tag+" still open"}strike(L,p);p.extra=x;jot(L,p);save(L)};
  area.onblur=()=>setTimeout(()=>{if(d.classList.contains('talking')&&document.activeElement!==area&&d.open)endTalk()},0);

  
  function whole(p){
    const bars=make('div','dp-bars'),n=o.takes.length;
    if(!p.bars){ 
      p.bars=[[],[]];const one_=n===1,t=o.takes[0],k=one_?14:n,K=(L.R.clips||[]).filter(c=>!c.join&&c.kept),lone=one_&&K.find(c=>c.to===0),keep=(src,at,rank,...cs)=>{const f=v=>{if(v){const s=print(v,120);for(const c of cs)dab(c,s)}};f.bar=true;develop(src,at,rank,f)};
      for(let i=0;i<k;i++){const now_=p.bars[1][i]=make('canvas'),was=p.bars[0][i]=make('canvas');
        if(one_){const y=d_=>(i+.5)/k*d_,m=L.R.map?.[lone?.name];keep(t.solo.v.getAttribute('src'),y,3+i*.01,now_);if(lone)keep(link(lone.kept),d_=>m?through(m,(i+.5)/k*(t.dur||d_),1,0):y(d_),3.005+i*.01,was)}
        else{const x=o.takes[i],c=K.find(c=>L.cs[c.to]?.t===x),cs_=c?.same?[now_,was]:[now_],s=thumbOf(L,{t:x});now_.same=was.same=!!c?.same;if(s)for(const c of cs_)dab(c,s);else keep(x.solo.v.getAttribute('src'),d_=>d_*.4,3+i*.01,...cs_);if(c&&!c.same)keep(link(c.kept),d_=>d_*.4,3.005+i*.01,was)}
      }
      if(!(one_?lone:K.length))p.bars[0]=null;
    }
    p.bars.forEach((r,i)=>{if(!r)return;const row=make('div','dp-bar');row.append(...r);for(const c of r)c.classList.toggle('same',!!c.same);const w=make('div');w.append(row,make('b','',i?"Current":"Previous"));bars.append(w)});
    const list=make('ol');p.lines.forEach((l,i)=>{const li=make('li'),b=btn('',()=>cross(p,i),''),g=sv('svg',{viewBox:'0 0 28 28',class:'mk','aria-hidden':'true'});if(l.no)for(const s of sign('no',14,14,10,10,i))g.append(sv('path',{d:brush(s,2.6)}));b.append(l.no?g:make('kbd','',p.lines.length>1&&i<9?String(i+1):''),make('span','',(l.q.label?l.q.label+": ":'')+(l.q.words||l.q.text)));if(l.q.reply)b.lastChild.append(make('small','dp-reply',l.q.reply));b.setAttribute('aria-pressed',String(l.no));b.title="Mark just this note as still open";li.append(b);list.append(li)});
    all_.replaceChildren(bars,make('h2','',p.lines.length>1?"Were these overall notes addressed?":"Was this overall note addressed?"),list);const s=o.now()||B.pic.firstChild;if(s)glowTo(s,240);
  }
  function cross(p,i){undo.push([p.i,p.v,p.lines.map(l=>l.no)]);if(p.v==='no')strike(L,p);p.lines[i].no=!p.lines[i].no;p.v=p.lines.some(l=>l.no)?'no':'';if(p.v)jot(L,p);save(L);stamp(p,300);whole(p);lamps()}

  
  function finish(){
    const c=count(L),bad=P.filter(p=>p.v==='no'),left_=P.findIndex(p=>!p.v),h=make('h1');
    h.textContent=!c.ok&&!c.no?"Needs review":!c.no?(c.n===1?"Fixed":`All ${c.ok} fixed`):c.ok?`${c.ok} fixed, ${c.no} open`:c.n===1?"Still open":`${c.no} still open`;
    const row=make('div','dp-bad'),r=bad.map(p=>p.new?.r||p.old?.r).find(Boolean)||16/9,W=innerWidth-68-Math.min(340,innerWidth*.24),H=innerHeight-(d.classList.contains('only')?132:194)-190;
    let k=1;while(k<12&&Math.ceil(bad.length/k)*(Math.min(560,(W-k*6+6)/k)/r+76)>H)k++;row.style.setProperty('--k',k); 
    for(const p of bad){
      const b=btn('',()=>show(p.i),'dp-card'),box=make('div','dp-pic'),src=()=>p.new?.still||p.new?.thumb||p.old?.still||thumbOf(L,p.new);
      if(p.kind!=='all'){box.style.aspectRatio=p.new?.r||p.old?.r||r;(p.face=()=>{const c=src();if(!c)return;one('canvas',box)?.remove();box.style.aspectRatio=c.width/c.height;box.prepend(small(c,360))})();
        if(p.ink){const v=sv('svg',{viewBox:'0 0 320 '+Math.round(320/(p.new?.r||16/9)),class:'ink'}),H=320/(p.new?.r||16/9);const g=sv('g',{class:'show'});for(const k of p.ink)g.append(sv('path',{d:brush(k.map(q=>[q[0]*320,q[1]*H]),3)}));v.append(g);box.append(v)}
        b.append(box)}
      const s=make('span','dp-cap');s.append(make('b','',p.tag),make('span','',p.kind==='all'?p.lines.filter(l=>l.no).map(l=>l.q.words||l.q.text).join("; "):told(p.q.words||p.q.verb||"Marked area",p.extra)));b.append(s);b.title="Revisit this note";row.append(b);
    }
    const out=btn('',()=>goBack(),'dp-out'),pic=make('div','dp-pic');const back_=came.pic||(came.pic=(s=>s&&small(s,720))(P.findLast(p=>p.new?.still)?.new.still));if(back_)pic.append(back_);end.classList.toggle('fine',!bad.length);out.style.setProperty('--r',back_?back_.width/back_.height:16/9);out.append(pic);out.title="Back to the screen (Return)";
    one('span',bOut).textContent=came.cold?"Play the new cut":"Resume the new cut";
    const foot=make('div','dp-foot');if(left_>=0)foot.append(btn(`${c.left} left to check`,()=>show(left_),'plain'));if(c.no)foot.append(make('span','',"Open items are in your notes, ready to send."));
    const g=make('div','dp-sum');g.append(h);if(c.ok+c.no)g.prepend(...(c.no?[]:[(s=>{scrawl(s,sign('ok',50,50,40,38,3),5,460);return s})(sv('svg',{viewBox:'0 0 100 100',class:'mk big','aria-hidden':'true'}))]));
    g.append(foot);end.replaceChildren(g,row,out);dial(L);near();const s=came.pic;if(s)glowTo(s,300);
  }

  
  const land=()=>{flight=null;set_.classList.remove('fly')}, at=r=>[r.x,r.y,r.w,r.h];
  const spot=s=>{const r=s.e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
  function shut(){turn++;clearTimeout(dusk);run=false;clearInterval(beat);flight?.stop();lean.stop();forget(j=>j.done.bar||j.done.dp&&!(j.done.dp.busy=false));for(const s of [A,B]){s.v.pause();s.v.removeAttribute('src');s.v.load()}removeEventListener('resize',lay);L.room=null;d.remove();dial(L);save(L)}
  function goBack(write_){
    if(flight&&write_!==true)return flight.back();if(!d.open)return;
    turn++;stop();blink(false);endTalk(true);const p=P[cur],after=()=>{leave();if(write_===true)o.ta.focus({preventScroll:true})};
    if(!p||p.kind==='all'||!p.new||p.new.bad){ 
      const e=one('.dp-out .dp-pic',end);if(p||!came.pic||!e||calm())return after();const r=e.getBoundingClientRect();
      d.classList.add('dp-leave');flight=fly([{src:came.pic,a:{r:[r.x,r.y,r.width,r.height]},b:{r:came.box}}],{response:.34,host:d,done:after});return;
    }
    const y=B.live?B.v.currentTime:p.now??0,k=p.new.t.k,ok=(async()=>{if(p.new.c===p.new.t.join!==o.S.joined&&p.new.t.join)await o.setJoin(p.new.c===p.new.t.join);await o.cut(k,{play:false,at:y});o.seek(y)})().catch(()=>{});
    const src=s=>circled(s.seen?s.v:s.pic.firstChild,p),F=o.frameRect(p.new.t),list=[];
    if(!src(B)||calm()||document.hidden)return void Promise.race([ok,wait(400)]).then(after);
    if(!p.old||!src(A)){}else if(mode==='pair')list.push({src:src(A),a:{r:spot(A)},b:{r:F},fade:[1,0]});
    const bare=B.seen?B.v:B.pic.firstChild;list.push({src:bare,a:{r:spot(B)},b:{r:F}});if(p.ink&&p.v!=='no')list.push({src:src(B),a:{r:spot(B)},b:{r:F},fade:[1,0]});else if(p.ink)list[list.length-1].src=src(B);d.classList.add('dp-leave');set_.classList.add('fly');
    flight=fly(list,{response:.34,host:d,done:()=>Promise.race([ok,wait(500)]).then(after)});
  }
  L.room={again(){const p=P[cur];if(p&&p.kind!=='all'&&!run&&p.hand===undefined)redo(p);near()}};
  const circled=(c,p)=>{if(!p.ink||!c)return c;const k=make('canvas'),w=k.width=c.videoWidth||c.width,h=k.height=c.videoHeight||c.height,g=k.getContext('2d');g.drawImage(c,0,0,w,h);g.fillStyle=getComputedStyle(document.body).getPropertyValue('--pen');for(const s of p.ink)g.fill(new Path2D(brush(s.map(q=>[q[0]*w,q[1]*h]),o.nib({w})*1.15)));return k};
  const near_=f=>{const go_=()=>{if(flight!==f)return;if(f.p>.996){f.stop();land();return}requestAnimationFrame(go_)};go_()};
  enter(d,{leave:shut});addEventListener('resize',lay);
  show(cur);d.focus();
  const p=P[cur],F=came.box;
  const part=()=>{
    const sA=G.a&&A.pic.firstChild,sB=B.pic.firstChild,list=[],here=p.new?.t===came.t&&!came.cold&&Math.abs(came.at-p.now)<.05;if(!sA&&!sB&&!came.pic)return land();
    if(sA)list.push({src:circled(sA,p),a:{r:F},b:{r:at(G.a)}});if(sB)list.push({src:circled(sB,p),a:{r:F},b:{r:at(G.b)}});
    if(came.pic&&(!here||!sB))list.push({src:came.pic,a:{r:F},b:{r:at(G.b)},fade:[1,-.6]}); 
    flight=fly(list,{response:.38,host:d,done:arrived=>{land();if(!arrived)leave()}});near_(flight);
  };
  if(p&&p.kind!=='all'&&!calm()&&!document.hidden){
    set_.classList.add('fly');const set1=()=>(!p.old||p.old.still)&&(!p.new||p.new.bad||p.new.still);
    if(set1())part();else{ 
      const c=came.pic&&small(came.pic,720),end_=performance.now()+900;if(c){c.className='dp-held';Object.assign(c.style,{left:F[0]+'px',top:F[1]+'px',width:F[2]+'px',height:F[3]+'px'});d.append(c)}
      const f=flight={stop(){c?.remove()},back(){f.stop();land();leave()}},look_=()=>{if(flight!==f)return;if(!set1()&&performance.now()<end_)return void requestAnimationFrame(look_);part();f.stop()};requestAnimationFrame(look_);
    }
  }

  
  let down=0,hold_=0;
  const lift=()=>{clearTimeout(hold_);hold_=0;if(!down)return;down=0;bPlay.classList.remove('press');if(phase)blink(false);else if(P[cur])toggle()};
  d.addEventListener('keydown',e=>{
    if(e.isComposing||e.keyCode===229)return;e.stopPropagation();const K=e.code,hit=f=>{e.preventDefault();f()};
    if(e.target===area){if(K==='Escape'||e.key==='Enter')hit(()=>endTalk());return}
    if((e.metaKey||e.ctrlKey)&&K==='KeyZ')return hit(takeBack);if(e.metaKey||e.ctrlKey||e.altKey)return;
    if(K==='Space'){e.preventDefault();if(e.repeat||down)return;if(!P[cur])return goBack();down=1;bPlay.classList.add('press');hold_=setTimeout(()=>{hold_=0;blink(true)},170);return}
    if(K==='Escape'||K==='KeyR')return hit(()=>e.repeat||goBack());
    if((K==='ArrowLeft'||K==='ArrowRight')&&e.shiftKey||K==='Comma'||K==='Period')return hit(()=>nudge(K==='ArrowRight'||K==='Period'?1:-1));
    if(/^Arrow(?:Left|Up)$/.test(K))return hit(()=>show(cur-1));if(/^Arrow(?:Right|Down)$/.test(K))return hit(()=>cur<P.length&&show(cur+1));
    if(e.repeat)return;
    if(K==='Enter')return hit(()=>P[cur]?speak():goBack());
    if(K==='Tab')return;
    const f={KeyY:()=>judge('ok'),KeyN:()=>judge('no'),KeyW:lap,KeyT:swing,KeyZ:takeBack,Backspace:takeBack}[K];if(f&&!e.shiftKey)hit(f);
    else if(/^Digit[1-9]$/.test(K)&&P[cur]?.kind==='all'&&P[cur].lines[K.at(-1)-1])hit(()=>cross(P[cur],K.at(-1)-1));
  });
  d.addEventListener('keyup',e=>{if(e.code==='Space'){e.preventDefault();e.stopPropagation();lift()}});
  d.addEventListener('click',e=>{if(e.target.closest('button')&&document.activeElement!==area)d.focus()});
  d.addEventListener('cancel',e=>{e.preventDefault();if(document.activeElement!==area)goBack()});
  window.addEventListener('blur',()=>{if(phase)blink(false);down=0},{signal:(s=>{const c=new AbortController();d.addEventListener('close',()=>c.abort());return c.signal})()});
}

plug({name:"Revisions",
  card(o){if(o.takes?.length&&!look&&!study)void recall(o).catch(e=>console.error("Revisions",e))},
  show(o){if(o.last){recheck(o.last);dial(o.last);ready(o.last)}},
  keys:o=>o.last?.P.length?[["Compare",[['R',"Compare revisions"]]]]:[],
  key(e,o){if(e.code!=='KeyR'||e.shiftKey||e.repeat||!o.last?.P.length)return false;go(o);return true},
  
  pack(rows,data){rows.forEach((o,i)=>{
    if(!o.takes?.length)return;const cs=clipsOf(o),clipOf_=n=>cs.find(x=>x.c.name===n)?.c;
    data[i].clips=cs.map(({t,c})=>({name:c.name,src:c.v.getAttribute('src')||'',...(t.dur&&!c.join?{dur:+t.dur.toFixed(3)}:c.v.duration?{dur:+c.v.duration.toFixed(3)}:{}),...(c.join?{join:true}:{})}));
    data[i].marks=[...data[i].decision.matchAll(/^[【\[]([^【】\[\]\n]+?)(?: (\d+):(\d\d)\.(\d\d))?[】\]][ \t]*(.*)$/gm)].filter(m=>cs.some(x=>x.c.name===m[1])).map(m=>{
      const t=m[2]===undefined?null:+m[2]*60+ +m[3]+m[4]/100,k=t===null?null:o.inks.find(k=>k.n===m[1]&&k.w===m[1]+' '+clock(t)),c=clipOf_(m[1]);
      return {clip:m[1],t:k?+k.t.toFixed(4):t,...(k?{ink:k.s}:{}),text:m[5].trim(),...(t!==null&&c?.fps?{frame:gridOf(c).n(k?k.t:t+.0049)}:{})};
    });
  })},
  sent(rows){for(const o of rows)set(o.key+'.dp',null)}});
}

{
  const VERDICT=/^(?:(Keep)(?=$|[\s,.;:])|(Tweak|Retake))[\s,.;:]*/; 
  const COLOR={Keep:'Green',Tweak:'Yellow',Retake:'Red'};
  const pad2=n=>String(n).padStart(2,'0');
  const today=()=>new Date().toLocaleDateString('sv-SE');

  
  const dropOf=f=>Math.abs(f-30000/1001)<.01?2:Math.abs(f-60000/1001)<.01?4:0;
  
  function timecode(frame,fps){
    const base=Math.round(fps), d=dropOf(fps);let n=Math.max(0,Math.round(frame));
    if(d){const ten=base*600-d*9, min=base*60-d, a=Math.floor(n/ten), m=n%ten;n+=d*9*a+(m>d?d*Math.floor((m-d)/min):0)}
    const s=Math.floor(n/base);
    return pad2(Math.floor(s/3600))+':'+pad2(Math.floor(s/60)%60)+':'+pad2(s%60)+(d?';':':')+pad2(n%base);
  }
  const hourFrame=fps=>3600*Math.round(fps)-dropOf(fps)*54; 

  
  const rateOf=c=>c.fps||24;
  const durOf=(t,c)=>c.info?.dur||c.v.duration||t.dur||0;
  const tagName=t=>t.solo.num?t.solo.num+" ":/[A-Za-z一-鿿]|\d+-\d+/.test(t.tag)?t.tag:t.solo.name;
  function collect(o){
    const notes=stills.notes(o).map(n=>{
      
      const faces=/［接戏：|\{continuity: /.test(n.body||''), said=faces?n.body.replace(/(?:［圈：[^］]*］|\{circle:[^}]*\})\s*/g,'').split(/(?=［接戏：|\{continuity: )/).map(x=>{const m=/^(?:［接戏：|\{continuity: )([^］}]*)[］}]\s*([^]*)$/.exec(x.trim());return m?m[1]+(m[2].trim()?": "+m[2].trim():''):x.trim()}).filter(Boolean).join("; "):n.text;
      const r={kind:n.kind,head:n.head,text:said,circle:n.circles.filter(x=>!/^(?:接戏：|continuity: )/.test(x)).join("; ").replace(/(^|；|; )(?:圈：|circle: )/g,'$1'),verdict:'',strokes:n.ink?.s||null,take:n.t,clip:n.c?.name||n.name||'',note:n};
      if(n.kind==='time'){const f=rateOf(n.c);r.fps=f;r.frame=stills.frameNo(o,n,f);r.sec=gridOf(n.c).at(r.frame);r.stamp=n.sec;if(n.c.at)r.frame=Math.floor(r.sec*f+.002)} 
      if(n.kind==='sound'){r.sec=n.sec;r.stamp=n.sec}
      const m=(n.kind==='shot'||n.kind==='time')&&VERDICT.exec(r.text);
      if(m){r.verdict=m[1]||m[2];r.text=r.text.slice(m[0].length).trim()}
      r.shot=n.t?tagName(n.t):n.kind==='all'?"Entire card":n.kind==='pic'?n.pic.label.split(' · ')[0]:n.kind==='line'?n.head.split(' · ')[0]:n.name||n.head;
      r.cat=r.verdict||(faces?"Continuity":r.circle&&n.kind==='time'?"Circle":{time:"Note",sound:"Audio",shot:"Note",pic:"Image",line:"Script",all:"Overall"}[n.kind]||"Note");
      r.words=n.kind==='line'?(n.head.split(' · ').slice(1).join(' · ')+": "+r.text):r.text;
      return r;
    });
    
    const used=new Set(notes.map(r=>r.take).filter(Boolean));
    const clips=(o.takes||[]).filter(t=>!t.fold||used.has(t)).map(t=>({t,name:t.solo.name,src:srcOf(t.solo.v),fps:rateOf(t.solo),dur:durOf(t,t.solo),frames:t.solo.info?.frames,w:t.solo.info?.w||t.solo.v.videoWidth||1920,h:t.solo.info?.h||t.solo.v.videoHeight||1080}));
    const count=new Map();for(const c of clips)count.set(c.fps,(count.get(c.fps)||0)+1);
    const tfps=[...count].sort((a,b)=>b[1]-a[1])[0]?.[0]||24;
    let off=0;for(const c of clips){c.at=off;c.len=Math.max(1,c.frames&&c.fps===tfps?c.frames:Math.round(c.dur*tfps));off+=c.len}
    return {o,notes,clips,fps:tfps,length:off};
  }
  
  function markers(sheet){
    const {fps,clips,notes}=sheet, taken=new Set(), list=[];
    for(const r of notes){
      const c=clips.find(x=>x.t===r.take);let at=0, src=0;
      if(c&&r.kind==='time'){
        let sec=r.sec, f=r.frame;
        const join=r.take.join;
        if(join&&r.clip===join.name){const d=durOf(r.take,join)-c.dur;if(Math.abs(Math.abs(d)-3)<=1.2){sec=Math.max(0,sec-d);f=Math.round(sec*r.fps)}} 
        const local=r.fps===fps?f:Math.floor(sec*fps+.002);
        at=c.at+Math.min(local,c.len-1);src=f;
      }else if(c)at=c.at;
      else if(r.kind==='sound')at=Math.floor((r.sec+.0049)*fps);
      list.push({r,c,at,src,srcFps:r.kind==='time'?r.fps:c?.fps||fps});
    }
    list.sort((a,b)=>a.at-b.at);
    for(const m of list){while(taken.has(m.at))m.at++;taken.add(m.at)}
    return list;
  }
  const oneLine=s=>String(s).replace(/\s*\n\s*/g,' ').trim();
  const label=r=>oneLine((r.verdict?r.verdict+(r.words?": ":''):'')+r.words+(r.circle?" (circle: "+r.circle+")":''))||r.cat;

  
  function edl(sheet){
    const {o,fps}=sheet, start=hourFrame(fps), out=['TITLE: '+oneLine(o.title),'FCM: '+(dropOf(fps)?'DROP FRAME':'NON-DROP FRAME'),''];
    markers(sheet).forEach((m,i)=>{
      const color=COLOR[m.r.verdict]||'Blue', text=label(m.r).replace(/\|/g," / "), rec=timecode(start+m.at,fps);
      const sf=dropOf(m.srcFps)&&!dropOf(fps)?Math.round(m.srcFps):m.srcFps; 
      out.push(String(i+1).padStart(3,'0')+'  001      V     C        '+[timecode(m.src,sf),timecode(m.src+1,sf),rec,timecode(start+m.at+1,fps)].join(' '),
        ' |C:ResolveColor'+color+' |M:'+text+' |D:1',
        '* FROM CLIP NAME: '+oneLine(m.c?.name||m.r.clip||o.title),
        '* LOC: '+rec+' '+color.toUpperCase().padEnd(8)+text,'');
    });
    return out.join('\r\n');
  }

  
  const xml=s=>String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]).replace(/\n/g,'&#10;');
  const stepOf=f=>dropOf(f)?[1001,Math.round(f)*1000]:Math.abs(f-24000/1001)<.01?[1001,24000]:[100,Math.round(f)*100];
  function fcpxml(sheet){
    const {o,fps,clips,length}=sheet, [num,den]=stepOf(fps), at=n=>n?`${n*num}/${den}s`:'0s', start=hourFrame(fps), list=markers(sheet);
    const total=Math.max(length,...list.map(m=>m.at+1),1), spans=clips.map(c=>({name:c.name,at:c.at,len:c.len}));
    if(total>length)spans.push({name:"Note",at:length,len:total-length});
    const gaps=spans.map(s=>{
      const inside=list.filter(m=>m.at>=s.at&&m.at<s.at+s.len);
      return `          <gap name="${xml(s.name)}" offset="${at(start+s.at)}" start="0s" duration="${at(s.len)}">\n`+
        inside.map(m=>`            <marker start="${at(m.at-s.at)}" duration="${at(1)}" value="${xml(label(m.r))}" note="${xml([m.r.head,m.r.note.text].filter(Boolean).join('\n'))}" completed="${m.r.verdict==="Keep"?1:0}"/>\n`).join('')+
        '          </gap>';
    }).join('\n');
    const w=clips[0]?.w||1920, h=clips[0]?.h||1080;
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
    <format id="r1" frameDuration="${num}/${den}s" width="${w}" height="${h}"/>
  </resources>
  <library>
    <event name="Review notes">
      <project name="${xml(o.title)}">
        <sequence format="r1" duration="${at(total)}" tcStart="${at(start)}" tcFormat="${dropOf(fps)?'DF':'NDF'}">
          <spine>
${gaps}
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
  }

  
  const tcOf=r=>r.kind==='time'?timecode(r.frame,r.fps):r.kind==='sound'?timecode(Math.floor((r.sec+.0049)*24),24):'';
  const cell=s=>{s=String(s);if(/^[=+\-@\t]/.test(s))s="'"+s;return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s}; 
  const csv=sheet=>'\ufeff'+[["Timecode","Shot","Type","Note"],...sheet.notes.map(r=>[tcOf(r),r.shot,r.cat,r.words+(r.circle?" (circle: "+r.circle+")":'')])].map(x=>x.map(cell).join(',')).join('\r\n')+'\r\n';
  const rateName=f=>String(+f.toFixed(3))+" fps"+(dropOf(f)?", drop-frame timecode":'');
  
  function groups(sheet){
    const m=new Map(), key=r=>r.kind==='all'?0:r.take?1+sheet.clips.findIndex(c=>c.t===r.take):r.kind==='sound'?900:r.kind==='pic'?901:902;
    for(const r of [...sheet.notes].sort((a,b)=>key(a)-key(b)||(a.frame??-1)-(b.frame??-1))){
      const name=r.kind==='all'?"Overall":r.kind==='pic'?"Image":r.kind==='line'?"Script notes":r.take?r.shot:r.shot;
      if(!m.has(name))m.set(name,{name,take:r.take,rows:[]});m.get(name).rows.push(r);
    }
    return [...m.values()];
  }
  function markdown(sheet){
    const {o}=sheet, out=['# '+oneLine(o.title)+"  Review notes",'',"Date: "+today(),''];
    for(const g of groups(sheet)){
      out.push('## '+g.name,'');
      for(const r of g.rows){
        const where=r.kind==='time'?tcOf(r)+" ("+r.clip+", "+rateName(r.fps)+")":r.kind==='pic'?r.head:r.kind==='sound'?tcOf(r)+" (audio "+r.clip+")":'';
        const lines=r.words.split('\n').filter(Boolean);
        out.push('- '+[where,r.verdict?'**'+r.verdict+'**':''].filter(Boolean).join(' ')+(where||r.verdict?' ':'')+(lines[0]||''),...lines.slice(1).map(x=>'  '+x));
        if(r.circle)out.push("  - Mark: "+r.circle);
      }
      out.push('');
    }
    return out.join('\n');
  }
  const box=s=>{const p=s.flat(), x=p.map(v=>v[0]), y=p.map(v=>v[1]), f=n=>+n.toFixed(3);return [f(Math.min(...x)),f(Math.min(...y)),f(Math.max(...x)),f(Math.max(...y))]};
  const json=sheet=>JSON.stringify({card:{id:sheet.o.id,title:sheet.o.title,version:sheet.o.version},date:today(),
    timeline:{fps:+sheet.fps.toFixed(5),dropFrame:!!dropOf(sheet.fps),start:timecode(hourFrame(sheet.fps),sheet.fps)},
    clips:sheet.clips.map(c=>({name:c.name,src:c.src,fps:+c.fps.toFixed(5),duration:+c.dur.toFixed(4),width:c.w,height:c.h})),
    notes:sheet.notes.map(r=>({shot:r.shot,type:r.kind,category:r.cat,...(r.verdict?{verdict:r.verdict}:{}),...(r.clip?{clip:r.clip}:{}),
      ...(r.kind==='time'?{time:+r.sec.toFixed(4),frame:r.frame,fps:+r.fps.toFixed(5),timecode:tcOf(r)}:{}),
      ...(r.head?{mark:r.head}:{}),text:r.words,...(r.circle?{circle:r.circle}:{}),...(r.strokes?{circleBox:box(r.strokes)}:{})}))},null,2);

  
  const SIGN={Keep:'ok',Tweak:'so',Retake:'no'};
  const mk=(kind,seed)=>`<svg class="mk" viewBox="0 0 48 48" aria-hidden="true">${sign(kind,24,24,kind==='ok'?17:15,kind==='ok'?16:15,seed).map(s=>`<path d="${brush(s,3.4)}"/>`).join('')}</svg>`;
  async function report(sheet){
    const {o}=sheet;let seed=0;
    const pictures=await Promise.all(sheet.notes.map(async r=>{
      try{
        if(r.kind==='time'||r.kind==='pic')return await stills.picture(o,r.note,2.1);
        if(r.kind==='shot'&&r.take.seg.classList.contains('shot'))return {main:r.take.thumb.toDataURL('image/jpeg',.9),crop:null,small:true};
      }catch(e){console.warn("Report still",e.message)}
      return null;
    }));
    const count=v=>sheet.notes.filter(r=>r.verdict===v).length, circles=sheet.notes.filter(r=>r.circle).length;
    const tally=Object.keys(SIGN).filter(count).map(v=>`<span>${mk(SIGN[v],v.length+count(v))}<b>${count(v)}</b>${v}</span>`).join('')+(circles?`<span><b>${circles}</b> marked</span>`:'');
    const body=groups(sheet).map(g=>{
      if(g.name==="Overall")return `<section class="all">${g.rows.map(r=>`<p>${xml(r.words)}</p>`).join('')}</section>`;
      const sub=g.take&&g.take.title&&g.take.title!==g.name?g.take.title:'';
      return `<section><h2><b>${xml(g.name)}</b>${sub?`<i>${xml(sub)}</i>`:''}</h2>`+g.rows.map(r=>{
        const img=pictures[sheet.notes.indexOf(r)], side=r.kind==='time'?`<b class="tc">${tcOf(r)}</b><small>Frame ${r.frame}, ${rateName(r.fps)}</small>`:r.kind==='sound'?`<b class="tc">${tcOf(r)}</b><small>Audio</small>`:r.kind==='shot'?"<small>Whole take</small>":r.kind==='pic'?`<small>${xml(r.head)}</small>`:'';
        return `<article${img?'':' class="bare"'}><div class="side">${side}${r.verdict?`<em>${mk(SIGN[r.verdict],++seed)}${r.verdict}</em>`:''}</div>`+
          (img?`<figure><img src="${img.main.startsWith('data:')?img.main:''}" alt="${xml(r.head)}">${img.crop?`<img class="crop" src="${img.crop}" alt="Detail of marked area">`:''}</figure>`:'')+
          `<div class="say">${r.words.split('\n').filter(Boolean).map(x=>`<p>${xml(x)}</p>`).join('')}${r.circle?`<small>Mark: ${xml(r.circle)}</small>`:''}</div></article>`;
      }).join('')+'</section>';
    }).join('\n');
    const name="Review_report_"+fileName(o.title)+'_'+today();
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${xml(name)}</title><style>${REPORT_CSS}</style></head>
<body><nav><button type="button" onclick="print()">Print or save as PDF</button><button type="button" id="keep">Save as HTML</button></nav>
<main><header><div><h1${/^[《「『“（]/.test(oneLine(o.title))?' class="hang"':''}>${xml(oneLine(o.title))}</h1><p>Reviewed ${today()}</p></div>${tally?`<div class="tally">${tally}</div>`:''}</header>
${body}
</main><script>document.getElementById('keep').onclick=function(){var a=document.createElement('a');a.download=${JSON.stringify(name+'.html').replace(/</g,'\\u003c')};a.href=URL.createObjectURL(new Blob(['<!doctype html>'+document.documentElement.outerHTML],{type:'text/html'}));a.click()}</script></body></html>`;
  }
  const REPORT_CSS=`
@page{size:A4;margin:13mm 13mm 14mm}
*{box-sizing:border-box}
html{background:#15130f}
body{margin:0;padding:72px 16px 64px;color:#17140f;font:14px/1.7 -apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
nav{position:fixed;left:0;right:0;top:0;display:flex;justify-content:center;gap:2px;padding:10px;background:#15130f;z-index:2}
nav button{border:0;padding:9px 20px;font:500 14px/1.4 inherit;font-family:inherit;cursor:pointer;background:#2b2720;color:#f4efe6}
nav button:first-child{background:#efe7d8;color:#1d1a14}
main{width:min(100%,210mm);margin:0 auto;padding:16mm 14mm 18mm;background:#fdfcf9}
header{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;padding-bottom:12px;border-bottom:3px solid #17140f}
h1{margin:0;font:900 34px/1.15 "Songti SC","Source Han Serif SC","Noto Serif CJK SC",STSong,serif;letter-spacing:-.04em;text-wrap:balance}
h1.hang{text-indent:-.5em}
header p{margin:6px 0 0;color:#6d665a;font-size:12px}
.tally{display:flex;align-items:center;gap:18px;white-space:nowrap;font-size:12px;color:#6d665a}
.tally span{display:flex;align-items:center;gap:5px}
.tally b{font:700 27px/1 "DIN Alternate","Bahnschrift","Avenir Next Condensed",sans-serif;color:#17140f}
.mk{width:28px;height:28px;fill:#ff4b32;overflow:visible;flex:none}
.all{padding:16px 0 4px;font:400 17px/1.9 "Songti SC","Source Han Serif SC",STSong,serif}
.all p{margin:0 0 .4em;white-space:pre-wrap}
h2{display:flex;align-items:baseline;gap:14px;margin:0;padding:18px 0 8px;border-bottom:1px solid #17140f;break-after:avoid;break-inside:avoid}
h2 b{font:700 30px/1 "DIN Condensed","Bahnschrift Condensed","Avenir Next Condensed",sans-serif}
h2 i{font-style:normal;color:#6d665a;font-size:13px}
article{display:grid;grid-template-columns:31mm 76mm minmax(0,1fr);column-gap:5mm;padding:12px 0;border-bottom:1px solid #d9d3c6;break-inside:avoid}
article.bare{grid-template-columns:31mm minmax(0,1fr)}
.side{display:flex;flex-direction:column;align-items:flex-start;gap:4px}
.tc{font:700 17px/1.1 "DIN Alternate","Bahnschrift","Avenir Next Condensed",sans-serif;font-variant-numeric:tabular-nums}
.side small,.say small{color:#6d665a;font-size:11px;line-height:1.5;overflow-wrap:anywhere}
em{display:flex;align-items:center;gap:4px;margin-top:4px;font-style:normal;font-weight:600;font-size:15px}
figure{margin:0;display:flex;flex-direction:column;align-items:flex-start;gap:2px}
figure img{display:block;max-width:100%;max-height:82mm;background:#000}
figure img.crop{max-width:62%;max-height:48mm}
.say p{margin:0 0 .5em;font-size:15px;line-height:1.75;white-space:pre-wrap;overflow-wrap:anywhere}
.say small{display:block}
@media screen and (max-width:720px){main{padding:24px 18px}article,article.bare{grid-template-columns:minmax(0,1fr);row-gap:8px}header{flex-direction:column;align-items:flex-start}}
@media print{html,body{background:#fff}body{padding:0;font-size:12px}nav{display:none}main{width:auto;margin:0;padding:0;background:none}.say p{font-size:12.5px}h1{font-size:28px}}
`;

  
  const fileName=s=>oneLine(s).replace(/[\\/:*?"<>|\x00-\x1f]+/g,'-').replace(/\s+/g,'').slice(0,40)||"Review notes";
  function download(name,text,type){
    const a=make('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  }
  const signed=o=>o.titled===o.title?o:Object.create(o,{title:{value:o.titled}}); 
  async function openReport(o){
    const tab=window.open('about:blank','_blank'); 
    if(tab){tab.document.title="Review report";tab.document.body.style.cssText='margin:0;padding:40px;background:#15130f;color:#bdb5a6;font:15px/1.6 -apple-system,"PingFang SC",sans-serif';tab.document.body.textContent="Laying out the report"}
    await ready(o);const sheet=collect(signed(o)), html=await report(sheet);
    if(tab&&!tab.closed)tab.location.replace(URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'})));
    else download("Review_report_"+fileName(o.titled)+'_'+today()+'.html',html,'text/html');
    return tab&&!tab.closed?"Opened in a new tab":window.screeningApp?.savePrompt||"Downloaded";
  }
  const save=(o,ext,type,fn)=>async()=>{await ready(o);download("Review_notes_"+fileName(o.titled)+'_'+today()+'.'+ext,fn(collect(signed(o))),type);return window.screeningApp?.savePrompt||"Downloaded"};
  async function copy(o){
    const text=markdown(collect(signed(o))); 
    try{await navigator.clipboard.writeText(text);return "Copied"}
    catch(e){download("Review_notes_"+fileName(o.titled)+'_'+today()+'.md',text,'text/markdown');return window.screeningApp?.savePrompt||"Could not copy. Saved as a file instead."}
  }
  const ready=o=>{stills.remember(o);return Promise.all(stills.clipsOf(o).map(x=>clipInfo(x.c).catch(()=>null)))};

  
  let button=null, panel=null;
  function shut(){
    const p=panel;if(!p)return;panel=null;button.setAttribute('aria-expanded','false');
    if(p.contains(document.activeElement))document.activeElement.blur();
    p.classList.add('out');const a=p.animate(calm()?[{opacity:1},{opacity:0}]:[{clipPath:'inset(0 0 0 0)',opacity:1},{clipPath:'inset(0 0 60% 0)',opacity:0}],{duration:120,easing:'ease-in',fill:'forwards'});
    a.finished.catch(()=>{}).finally(()=>p.remove());setTimeout(()=>p.remove(),300);
  }
  function open(o){
    if(panel)return shut();
    const p=panel=make('div','ex-panel');p.setAttribute('role','dialog');p.setAttribute('aria-label',"Export");
    void ready(o);
    const videos=!!o.takes?.length;
    if(!o.ta.value.trim())p.append(make('p','ex-empty',"Add a note or circle something first."));
    else{
      const row=(name,kind,run)=>{const b=btn('',async()=>{
        if(b.disabled)return;b.disabled=true;hint.textContent="Preparing";let done="Try again";
        try{done=await run()}catch(e){console.error("Export",e)}
        hint.textContent=done;b.disabled=false;clearTimeout(b.back);b.back=setTimeout(()=>{hint.textContent=kind},1800);
      },'ex-row'), hint=make('small','',kind);b.append(make('span','',name),hint);p.append(b);return b};
      row("Review report","Print or save as PDF",()=>openReport(o));
      if(videos){
        p.append(make('i','ex-cut'));
        row("Resolve markers",'EDL',save(o,'edl','text/plain',edl));
        row("Final Cut markers",'FCPXML',save(o,'fcpxml','application/xml',fcpxml));
      }
      p.append(make('i','ex-cut'));
      row("Table",'CSV',save(o,'csv','text/csv',csv));
      row("Notes for AI",'Markdown',save(o,'md','text/markdown',markdown));
      row("Data for AI",'JSON',save(o,'json','application/json',json));
      p.append(make('i','ex-cut'));
      row("Copy to clipboard","Text",()=>copy(o));
    }
    p.addEventListener('keydown',e=>{
      if(e.key!=='Tab')e.stopPropagation();
      if(e.key==='Escape'){e.preventDefault();shut()}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const list=all('.ex-row',p), i=list.indexOf(document.activeElement);list[(i+(e.key==='ArrowDown'?1:-1)+list.length)%list.length]?.focus()}
    });
    document.body.append(p);button.setAttribute('aria-expanded','true');
    p.animate(calm()?[{opacity:0},{opacity:1}]:[{clipPath:'inset(0 0 100% 0)',transform:'translateY(-6px)'},{clipPath:'inset(0 0 0 0)',transform:'none'}],{duration:260,easing:'cubic-bezier(.32,.72,0,1)'});
    one('.ex-row',p)?.focus({preventScroll:true});
  }
  document.addEventListener('pointerdown',e=>{if(panel&&!panel.contains(e.target)&&!button.contains(e.target))shut()},true);

  plug({name:"Export",
    card(){
      if(button||study)return;
      button=btn("Export",()=>current&&!busy&&open(current),'plain ex-open');button.title="Export these notes";button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-expanded','false');
      helpBtn.before(button);
    },
    show(){if(button)button.hidden=false},
    hide(){shut();if(button)button.hidden=!current},
    key(e){if(panel&&e.key==='Escape'){shut();return true}},
  });
}



const gridOf=c=>{
  const f=c?.fps||24, T=c?.at;
  if(!T||T.length<2)return {n:t=>Math.max(0,Math.floor(t*f+.002)),near:t=>Math.max(0,Math.round(t*f)),at:i=>Math.max(0,i)/f,gap:()=>1/f};
  const last=T.length-1, k=i=>clamp(i,0,last), gap=i=>i<last?T[k(i)+1]-T[k(i)]:1/f;
  const n=t=>{let a=0,b=last;while(a<b){const m=a+b+1>>1;if(T[m]<=t+.0005)a=m;else b=m-1}return a};
  return {n,near:t=>{const i=n(t);return i<last&&T[i+1]-t<t-T[i]?i+1:i},at:i=>T[k(i)],gap};
};

const stepFrom=(t,n,c)=>{const g=gridOf(c), i=Math.max(0,g.n(t)+n);return g.at(i)+Math.min(.006,.4*g.gap(i))};

const shownAt=v=>v.drift&&!v.seeking&&v.pts!==undefined&&Math.abs(v.currentTime-v.pts)<.5?v.pts:undefined; 

function frameTime(v,n,c){
  const cur=v.currentTime||0, g=gridOf(c);
  
  const going=v.paused&&v.want!==undefined&&(v.seeking||v.repainting||performance.now()-v.wantAt<400&&Math.abs(cur-v.want)<.002), seen=going?undefined:shownAt(v);
  return stepFrom(seen===undefined?going?v.want:cur:g.at(g.near(seen)),n,c);
}

const bound=(v,x)=>{clearTimeout(v.again);v.repainting=false;v.want=x;v.wantAt=performance.now();v.ticket=(v.ticket||0)+1};


function landAt(v,x,c){
  const g=gridOf(c),i=g.n(x);bound(v,x);
  const ticket=v.ticket,start=v.wantAt,near=t=>Math.abs(v.currentTime-t)<.002;
  if(Math.abs(v.currentTime-x)>.0005)v.currentTime=x;
  if(!v.watched||!v.paused)return;
  const mine=()=>v.ticket===ticket&&v.paused&&v.isConnected&&!v.error;
  const ready=()=>v.pts!==undefined&&g.near(v.pts)===i;
  const settle=async(tries)=>{
    if(!mine()||ready()||tries>1||performance.now()-start>2200)return;
    if(v.seeking){v.again=setTimeout(settle,60,tries);return}
    if(!near(x))return; 
    const t=tries?stepFrom(x,i?-1:1,c):g.at(i)+g.gap(i)*(x-g.at(i)>.5*g.gap(i) ? .18 : .78);
    if(t>=v.duration||Math.abs(t-x)<.0005)return;
    v.repainting=true;v.currentTime=t;
    try{await until(v,'seeked',1000);await wait(42)}catch{}
    if(!mine())return;
    v.repainting=false;if(!near(t))return;
    v.wantAt=performance.now();v.currentTime=x;v.again=setTimeout(settle,140,tries+1);
  };
  v.again=setTimeout(settle,140,0);
}

function watchFrames(v){
  if(v.watched||!v.requestVideoFrameCallback)return;v.watched=true;v.drift=!v.paused;
  v.addEventListener('play',()=>{bound(v,undefined);v.drift=true});
  v.addEventListener('seeking',()=>{v.pts=undefined;if(v.paused)v.drift=false}); 
  const tick=(now,m)=>{v.pts=m.mediaTime;v.requestVideoFrameCallback(tick)};v.requestVideoFrameCallback(tick);
}
const srcOf=v=>v.getAttribute('src')||one('source',v)?.getAttribute('src')||'';
const stdRate=f=>{const s=[24000/1001,24,25,30000/1001,30,48,50,60000/1001,60,90,120].reduce((a,b)=>Math.abs(b-f)<Math.abs(a-f)?b:a);return Math.abs(s-f)<=s*.006?s:f};
const rates=new Map(); // src → Promise<{fps,frames,dur,w,h,audio}|null>

async function measureRate(src){
  const v=make('video');if(!v.requestVideoFrameCallback)return null;
  v.muted=true;v.playsInline=true;v.preload='auto';v.style.cssText='position:fixed;left:-9px;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
  document.body.append(v);
  try{
    v.src=src;v.playbackRate=.5;
    const at=[];
    await new Promise(done=>{const tick=(now,m)=>{at.push(m.mediaTime);if(at.length<20&&v.isConnected)v.requestVideoFrameCallback(tick);else done()};v.requestVideoFrameCallback(tick);v.play().catch(done);setTimeout(done,1800)});
    const d=at.slice(1).map((x,i)=>x-at[i]).filter(x=>x>.002).sort((a,b)=>a-b);if(d.length<4)return null;
    const near=d.filter(x=>x<d[0]*1.4), mean=near.reduce((a,b)=>a+b,0)/near.length;
    return {fps:stdRate(1/mean),dur:v.duration,w:v.videoWidth,h:v.videoHeight};
  }catch(e){return null}
  finally{v.pause();v.removeAttribute('src');v.load();v.remove()}
}

function clipInfo(c){
  const src=srcOf(c.v);let p=rates.get(src);
  if(!p){
    p=(async()=>{
      if((await can).clip)try{const u=new URL(src,location.href);const x=await ask('clip?src='+encodeURIComponent(u.pathname.slice(1)),undefined,6000);if(x.fps>0)return x}catch(e){}
      return measureRate(src);
    })();
    rates.set(src,p);
  }
  return p.then(x=>{if(x){c.fps=x.fps;c.at=x.at;c.info=x}c.rateReady=true;return x});
}
{
  const owned=o=>(o.takes||[]).flatMap(t=>[t.solo,t.join].filter(Boolean).map(c=>({t,c})));
  const learn=({t,c})=>clipInfo(c).then(x=>{if(x&&c===t.solo)t.fps=x.fps});
  plug({name:"Frame rate",
    card(o){
      if(!o.takes)return;
      
      const now=()=>{const c=o.clip?.();if(!c)return;watchFrames(c.v);void learn({t:o.takes.find(t=>t.solo===c||t.join===c),c})};
      const cues=o.cues;o.cues=()=>{cues?.();now()};
      void(async()=>{if(!(await can).clip)return;const list=owned(o);for(let i=0;i<list.length;i+=2)await Promise.all(list.slice(i,i+2).map(learn))})();
    },
    show(o){const c=o.clip?.();if(c){watchFrames(c.v);void clipInfo(c)}},
  });
}

{
const OUT=.6, BIG=1.36, TOPH=46, SAY=/(?:［接戏：[^］]*］|\{continuity:[^}]*\})\s*/;       
const d=make('dialog','room jx off'), dark=make('div','jx-dark'), inn=make('div','jx-in'), bar=make('div','jx-say');
d.setAttribute('aria-label',"Continuity");d.tabIndex=-1;
let X=null, going='', after=null;                                 
const air=new Set();                                              
const dpr=()=>Math.min(2,devicePixelRatio||1);
const sheet_=(c,w,h)=>{const k=dpr(),W=Math.max(1,Math.round(w*k)),H=Math.max(1,Math.round(h*k));if(c.width!==W||c.height!==H){c.width=W;c.height=H}else c.getContext('2d').clearRect(0,0,W,H);const g=c.getContext('2d');g.imageSmoothingQuality='high';return g};


const frames_=o=>o.pics.filter(p=>!p.supplement&&!/定妆|reference|cast/i.test(p.name));           
function album(o){
  if(o.albumOf)return o.albumOf;
  const takes=frames_(o).map((pic,k)=>{
    const name=pic.label.replace(/^(?:图\s*\d+|对照|Frame\s*\d+|Reference)\s*·\s*/,''), no=/(?:^|[^A-Za-z\d])(S\d+(?:[-–.]\d+)*)/i.exec(name)?.[1], t={k,pic,tag:no||/^(?:图|Frame)\s*\d+/.exec(pic.label)?.[0]||(units(name)<=12?name:"Frame "+(k+1)),solo:{name:pic.label},src:pic.full,seg:make('i'),get ratio(){return pic.im.naturalWidth/pic.im.naturalHeight||16/9}};
    t.title=no?name.replace(no,'').replace(/^[\s·、：:_-]+/,''):name===t.tag?'':name;return t;
  });
  const tags=new Map();for(const t of takes)tags.set(t.tag,(tags.get(t.tag)||0)+1);for(const t of takes)if(tags.get(t.tag)>1&&/^S/i.test(t.tag)){const n=/^(?:图|Frame)\s*(\d+)/.exec(t.pic.label)?.[1];if(n)t.tag+=" "+n} 
  const own={real:o,takes,stage:make('div'),S:{k:0,mode:'one',started:true},from:null,time:()=>0,pause(){for(const x of o.sounds||[])x.v.pause()},setMode(){},fitInk(){},now:()=>own.from?.shot||null,
    screen:{getBoundingClientRect:()=>({left:0,top:0,right:innerWidth,bottom:innerHeight-o.aside.offsetHeight})},
    frameRect:t=>own.from?.r||own.segRect(t),
    segRect:t=>{const im=t.pic.im;let r=im.getClientRects().length&&inThumb(im);if(!r||!(r[2]>0&&r[3]>0)){const b=im.closest('details:not([open])')?.getBoundingClientRect();r=b?.width?[b.left,b.top,b.height*t.ratio,b.height]:[innerWidth/2-60,innerHeight,120,120/t.ratio]}r[1]=clamp(r[1],-r[3]-30,innerHeight+30);return r}};
  return o.albumOf=new Proxy(o,{get:(t,k)=>k in own?own[k]:t[k],set:(t,k,v)=>{(k in own?own:t)[k]=v;return true}});
}

const looksOf=o=>{
  const sets=parse(o.card.dataset.cast||'null');if(Array.isArray(sets)&&sets.length)return sets;
  return (o.pics||[]).filter(p=>/定妆|reference|cast/i.test(p.name)).map(p=>({name:flat(p.name.replace(/^(?:图|Frame)\s*\d+\s*·?\s*/,'').replace(/的?(?:定妆照?|参考图?|对照)|reference|cast/gi,'').replace(/[·：:（）()]+/g,' ')).slice(0,12),ref:p.full})).filter(c=>c.name);
};


const bank=new Map();
const pic=(src,w)=>{
  if(!src)return Promise.resolve(null);
  const id=src+'|'+(w||'');if(bank.has(id))return bank.get(id);
  const p=fetch(src).then(r=>{if(!r.ok)throw Error(r.status);return r.blob()}).then(b=>w?createImageBitmap(b,{resizeWidth:w,resizeQuality:'medium'}).catch(()=>createImageBitmap(b)):createImageBitmap(b)).catch(()=>null);
  bank.set(id,p);p.then(v=>{if(!v)bank.delete(id)});return p;
};

// In frame mode there are no face crops. Keep the image and ink in the
// same square coordinate space used by the review tools, letterboxed.
function panelBitmap(c,b,n){
  const w=Math.min(1,9*b.width/(16*b.height)), h=Math.min(9/16,b.height/b.width);
  c.getContext('2d').drawImage(b,(1-w)*n/2,(1-h)*n/2,w*n,h*n);
  c.frameBox=[(1-1/w)/2,(1-1/h)/2,1/w,1/h];return c;
}

// Give each frame its own space and a readable shot number. The reference
// is already shown in the comparison column on the left.
function layFrames(width,height,move){
  const count=Math.max(X.order.length,X.data?.total||X.o.takes.length,1);
  const gap=12, caption=28, room=Math.max(64,height-TOPH-12);
  const max=Math.min(8,count,Math.max(1,Math.floor((width+gap)/142)));
  let cols=1,size=0;
  for(let n=1;n<=max;n++){
    const rows=Math.ceil(count/n);
    const w=Math.min(460,(width-(n-1)*gap)/n,(room/rows-caption)*16/9);
    if(w>size){size=w;cols=n}
  }
  if(size<128){cols=max;size=Math.max(34,(width-(cols-1)*gap)/cols)}
  const w=Math.floor(size), h=w*9/16, row=h+caption, extent=Math.ceil(count/cols)*row;
  const x0=(width-(w*cols+(cols-1)*gap))/2,y0=TOPH+Math.max(0,(room-extent)/2);
  X.p=w;
  for(const b of X.blocks){
    const e=lead(b);e.hidden=true;b.box=[x0,y0,width,extent];
    const reference=b.tiles.find(t=>t.rep.img===b.ref.img);
    b.c.name=reference?.shot.tag||b.tiles[0]?.shot.tag||'';
  }
  X.order.forEach((t,i)=>{
    const x=x0+i%cols*(w+gap), y=y0+Math.floor(i/cols)*row, was=t.x===undefined?null:[t.x,t.y,t.w];
    Object.assign(t,{x,y,w,h,s:w});
    Object.assign(t.el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
    t.el.style.setProperty('--s',w+'px');
    if(t.el.parentNode!==faces)faces.append(t.el);
    paintT(t);
    if(move&&was&&t.seen&&!t.away)slip(t.el,was,[x,y,w]);
  });
  faces.style.height=Math.max(height,y0+extent+8)+'px';
  if(X.mode==='seam')laySeams();long();
}

async function headOf(src,plain){const frameOnly=X?.o.frameOnly;
  const id="face|"+(src||plain);if(bank.has(id))return bank.get(id);
  const job=(async()=>{
    const b=await pic(src||plain);if(!b)return null;
    const c=make('canvas'),n=c.width=c.height=Math.min(400,b.width),g=c.getContext('2d');if(frameOnly)return panelBitmap(c,b,n);g.drawImage(b,0,0,n,n);g.globalCompositeOperation='destination-in';
    if(!src){const r=g.createRadialGradient(n/2,n/2,n*.26,n/2,n/2,n*.5);r.addColorStop(0,'#000');r.addColorStop(1,'transparent');g.fillStyle=r;g.fillRect(0,0,n,n);return c}
    const lr=g.createLinearGradient(0,0,n,0);for(const [p,a] of [[0,0],[.05,.12],[.11,.55],[.17,.92],[.21,1],[.79,1],[.83,.92],[.89,.55],[.95,.12],[1,0]])lr.addColorStop(p,`rgb(0 0 0/${a})`);g.fillStyle=lr;g.fillRect(0,0,n,n);
    const tb=g.createLinearGradient(0,0,0,n);for(const [p,a] of [[0,.1],[.03,1],[.76,1],[.83,.9],[.9,.5],[.96,.12],[1,0]])tb.addColorStop(p,`rgb(0 0 0/${a})`);g.fillStyle=tb;g.fillRect(0,0,n,n);
    if(b.close&&src)bank.delete(src+'|'),b.close();return c;
  })();
  bank.set(id,job);job.then(v=>{if(!v)bank.delete(id)});return job;
}

function face(c,f,w,h,s=w,ref){
  const g=sheet_(c,w,h),k=c.width/w;c.f=f;
  if(!f)return;
  if(!X.bg){const p=f.head;if(p?.frameBox)f.box=p.frameBox;if(p)g.drawImage(p,(w-s)/2*k,(h-s)/2*k,s*k,s*k);else headOf(f.cut,f.img).then(v=>{f.head=v;if(v&&c.f===f&&!X.bg)face(c,f,w,h,s)});return}
  const b=f.pic;if(!b){pic(f.img).then(v=>{f.pic=v;if(v&&c.f===f&&X.bg)face(c,f,w,h,s)});return}
  const [x,y,bw,bh]=f.box||[0,0,1,1],n=b.width,u0=Math.max((s-w)/2/s,-x/bw),v0=Math.max((s-h)/2/s,-y/bh),u1=Math.min((s+w)/2/s,(1-x)/bw),v1=Math.min((s+h)/2/s,(1-y)/bh);
  if(u1>u0&&v1>v0)g.drawImage(b,u0*n,v0*n,(u1-u0)*n,(v1-v0)*n,(u0*s-(s-w)/2)*k,(v0*s-(s-h)/2)*k,(u1-u0)*s*k,(v1-v0)*s*k);
}


const wall=make('div','jx-wall'), faces=make('div','jx-floor'), seams=make('div','jx-floor jx-seams'), dock=make('div','jx-dock'), head=make('div','jx-top'), words=make('div','jx-none'), tip=make('div','jx-tip');
const refC=make('canvas'), curC=make('canvas'), refB=make('div','jx-big ref'), curB=make('div','jx-big cur'), refN=btn('',()=>rename(X.at?.b||X.blocks[0],refN),'jx-name'), refS=make('small','',"Reference"), curN=make('b'), curS=make('small'), curI=sv('svg',{class:'jx-ring','aria-hidden':'true'}), more=make('div','jx-more');
refN.title="Rename";
{const a=make('div','jx-cap'),b=make('div','jx-cap');a.append(refN,refS);b.append(curN,curS);refB.append(refC,a);curB.append(curC,curI,b,more);dock.append(refB,curB)}
const tFace=btn("Faces",()=>mode('face'),'plain'), tSeam=btn("Cuts",()=>mode('seam'),'plain'), tBack=btn("Context",()=>backdrop(),'plain'), tOut=btn("Back",()=>out(),'plain');
tFace.title="Group faces by character (J)";tSeam.title="Last frame of a shot beside the next first frame (J)";tBack.title="Show or hide the background (B)";tOut.title="Back to the film (Esc)";
{const a=make('div'),b=make('div');a.append(tFace,tSeam);b.append(tBack,tOut);head.append(a,b)}
const flash=make('div','jx-flash'), flashC=make('canvas'), flashT=make('b');flash.append(flashC,flashT);flash.hidden=true;
wall.append(faces,seams);words.hidden=tip.hidden=true;inn.append(wall,dock,head,words,tip,flash);
const who=make('div','jx-who'), whoB=make('b'), whoS=make('small'), line=make('textarea'), acts=make('div','jx-acts');
who.append(whoB,whoS);line.rows=1;line.setAttribute('aria-label',"What looks different?");
const act=(str,key,run,title)=>{const b=btn('',run,'cell');b.append(make('span','',str),make('small','',key));b.title=title;acts.append(b);return b};
const aNo=act("Mismatch",'D',()=>mark(),"Circle the difference and leave a note (D)"), aWipe=act("Clear",'⌫',()=>erase(),"Remove this circle and note (Backspace)"), aOk=act("Intentional",'F',()=>meant(),"Stop flagging this difference (F)"), aRef=act("Use as reference",'R',()=>X.at&&crown(X.at,X.face),"Compare against this face from now on (R)"), aBlink=act("Blink","Hold Space",()=>{},"Hold Space to alternate with the reference"), aOpen=act("View shot","Return",()=>open(),"Open this shot (Return)");
bar.append(who,line,acts);d.append(dark,inn,bar);
const live=make('div','jx-hand');inn.append(live);                


const nameOfClip=f=>f.w;                                          
const label=L=>{if(X.o.real){for(const f of L)f.w=f.clip;return}const used=new Set();for(const f of L){let t=f.t;while(used.has(f.w=f.clip+' '+clock(t)))t+=.01;used.add(f.w)}};
const tagOf=f=>{if(X.o.frameOnly)return "{continuity: This shot does not match the surrounding shots}"; 
  const c=X.blocks.find(b=>b.c.id===f.who)?.c, n=c&&(c.named!==false||X.o.real)&&c.name;return `{continuity: ${n&&/\S/.test(n)?n:"This face"} looks different in other ${X.o.real?"images":"shots"}}`};
const inkOf=f=>X.o.inks.find(k=>k.w===nameOfClip(f)&&SAY.test(k.say)&&(!X.o.real||k.face===f.who));

const part=f=>{const all=noteAt(X.o,nameOfClip(f))?.text;if(all===undefined)return null;const tag=inkOf(f)?.say||tagOf(f),a=all.indexOf(tag);if(a<0)return null;const b=all.indexOf("{continuity: ",a+tag.length);return {all,a,b:b<0?all.length:b,tag}};
const noteOf=f=>{ 
  if(X.o.real){const p=part(f);return p?p.all.slice(p.a+p.tag.length,p.b).trim():null}
  const n=noteAt(X.o,nameOfClip(f))?.text;return n!==undefined&&SAY.test(n)?n.replace(SAY,''):null};
const retell=(f,v)=>{ 
  const o=X.o,w=nameOfClip(f);
  if(o.real){const p=part(f);if(!p)return;putNote(o,w,[p.all.slice(0,p.a).trim(),v===null?'':(p.tag+' '+v).trim(),p.all.slice(p.b).trim()].filter(Boolean).join(' '));return}
  const all=noteAt(o,w).text;if(v!==null)putNote(o,w,SAY.exec(all)[0].trim()+' '+v);else{const rest=noteOf(f);putNote(o,w,/［圈：|\{circle: /.test(rest)?rest:'')}};
const meantOf=o=>parse(get(prefix+'meant.'+o.id))||{};
const meantKey=T=>T.shot.a===undefined?T.shot.key:T.shot.key+' '+X.o.version.slice(0,8); 
const isMeant=T=>(meantOf(X.o)[meantKey(T)]||[]).includes(T.b.c.id);
const oddOf=T=>Math.max(...T.list.map(f=>f.odd||0))>=OUT;

function shotOf(clip,n){
  const t=X.o.takes.find(t=>t.solo.name===clip);if(!t)return null;const key=n==null?clip:clip+'@'+n, c=n==null?null:(X.data.shots||[]).find(s=>s.clip===clip&&s.n===n);
  let s=X.shots.get(key);if(!s)X.shots.set(key,s={key,t,n:n??0});
  if(c){s.a=c.a;s.b=c.b;s.tag=(X.o.takes.length>1?t.tag+" ":'')+clock(c.a).slice(0,5);s.title=''}else{s.tag=t.tag;s.title=t.title&&t.title!==t.tag?t.title:''}
  return s;
}
const nowShot=()=>{const o=X.o,t=o.takes[o.S.k],at=o.time(),L=[...X.shots.values()].filter(s=>s.t===t);return L.filter(s=>s.a!==undefined).sort((a,b)=>a.a-b.a).findLast(s=>s.a<=at+.05)||L.find(s=>s.a===undefined)||L[0]||null};
function cast(){ 
  const {data}=X, old=X.tiles||new Map();X.tiles=new Map();label(data.faces||[]);
  const spots=new Map([...old.values()].map(T=>[T.b.c.id+'|'+T.shot.key,T])), held=new Set(), teams=X.blocks;        
  for(const s of data.seams||[]){shotOf(s.a,s.sa);shotOf(s.b,s.sb)} 
  X.blocks=(data.cast||[]).map(c=>{
    const b=X.blocks?.find(b=>b.c.id===c.id)||{};b.c=c;
    if(b.ref?.img!==c.ref||b.ref?.cut!==c.refCut)b.ref={img:c.ref,cut:c.refCut,box:(data.faces||[]).find(f=>f.img===c.ref)?.box};
    const shots=new Map();for(const f of data.faces||[]){const s=f.who===c.id&&shotOf(f.clip,f.shot);if(s)shots.has(s)?shots.get(s).push(f):shots.set(s,[f])}
    b.tiles=[...shots].sort((a,z)=>a[0].t.k-z[0].t.k||a[0].n-z[0].n).map(([shot,list])=>{
      list.sort((a,z)=>a.t-z.t);const rep=list.find(f=>f.best)||list.reduce((a,z)=>(z.score||0)>(a.score||0)?z:a);
      const free=T=>T&&!held.has(T), same=[old.get(rep.id),spots.get(c.id+'|'+shot.key)].find(free)||[...old.values()].find(T=>free(T)&&T.shot===shot&&list.some(f=>T.keep[f.id])), T=same||{seen:false};held.add(T);T.id=rep.id;const was=T.rep;Object.assign(T,{t:shot.t,shot,list,rep,b});if(was&&was!==rep&&was.id===rep.id&&was.head){rep.head=was.head;rep.pic=was.pic;rep.mini=was.mini}
      for(const f of list)if(f!==rep&&T.keep?.[f.id])f.head??=T.keep[f.id].head;T.keep=Object.fromEntries(list.map(f=>[f.id,f]));
      if(!T.el)build(T);X.tiles.set(T.id,T);return T;
    });
    return b;
  });
  for(const T of old.values())if(!held.has(T))T.el.remove();for(const b of teams)if(!X.blocks.includes(b))b.el?.remove(); 
  X.order=X.blocks.flatMap(b=>b.tiles);X.at=X.order.includes(X.at)?X.at:null;
}
function build(T){
  const e=T.el=make('div','jx-f');e.T=T;T.body=make('div','jx-b');T.bg=make('canvas','jx-bg');T.hd=make('canvas','jx-hd');T.ring=sv('svg',{class:'jx-ring','aria-hidden':'true'});T.kids=make('div','jx-kids');T.tag=make('b','jx-tag');T.said=make('span','jx-said');
  T.body.append(T.bg,T.hd,T.kids,T.ring);e.append(T.body,T.tag,T.said);e.id='jx'+T.id.replace(/[^\w]/g,'_');e.setAttribute('role','option');T.tag.textContent=T.shot.tag;e.setAttribute('aria-label',T.shot.tag);
}

function plan(teams,W,H,most){
  let best=null;
  for(let n=2;n<=30;n++){
    const sets=teams.map(w=>{const R=[];let row=0,u=0;for(const k of w){if(u&&u+k>n+.01){row++;u=0}R.push([row,u]);u+=k}return {R,rows:row+1,last:u,wide:row?n:u}});
    const many=sets.some(s=>s.rows>1), p=Math.min(most,W/(n+(many?.5:0)));if(p<74&&best)break;
    let row=0,used=0,shared=false;
    for(const s of sets){if(shared&&s.rows===1&&used+.7+s.last<=n){s.row=row-1;s.col=used+.7;used+=.7+s.last;continue}s.row=row;s.col=0;row+=s.rows;used=s.last;shared=s.rows===1}
    const lines=new Set(sets.map(s=>s.row)).size, h=row*p*.95+(lines-1)*p*.3+p*(BIG-1), fit=h<=H, score=fit?1e4+p*(row===lines&&p>=130?1.35:1):p>=88?1e3-p:p; 
    if(!best||score>best.score)best={n,p,sets,h,score,many};
  }
  return best;
}
const roomOf=T=>{if(X.roomy&&!T.room&&oddOf(T)&&!isMeant(T))T.room=1+.5*Math.min(4,T.list.length-1);return T.room||1}; 
const slip=(e,a,b,ms=340)=>{if(!calm()&&(Math.abs(a[0]-b[0])>1||Math.abs(a[1]-b[1])>1||Math.abs(a[2]-b[2])>1))e.animate([{transform:`translate(${a[0]-b[0]+(a[2]-b[2])/2}px,${a[1]-b[1]+(a[2]-b[2])/2}px) scale(${a[2]/b[2]})`},{transform:'none'}],{duration:ms,easing:'cubic-bezier(.32,.72,0,1)'})};
function lay(move){
  const o=X.o, r=o.screen.getBoundingClientRect(), full_=document.body.classList.contains('full'), below=full_?X.desk+62:innerHeight-r.bottom;
  d.style.setProperty('--below',below+'px');const W=innerWidth,H=innerHeight-below, D=Math.round(Math.min(W*.27,(H-26)/1.92,W>2200?540:620)), solo=X.blocks.length===1;X.D=D;X.H=H;
  d.style.setProperty('--dock',D+'px');dock.style.width=D+'px';
  if(o.frameOnly)return layFrames(Math.max(44,W-D-44),H,move);const inW=W-D-44, teams=X.blocks.map(b=>[1,...b.tiles.map(roomOf)]); 
  if(X.state!=='done')X.blocks.forEach((b,i)=>{while(teams[i].length<(b.c.count||0)+1)teams[i].push(1)}); 
  const P=plan(teams,inW,H-TOPH-6,solo?Math.min(320,D*.86):Math.min(230,D*.62)), {p,n}=P, ph=p*.95, s=p*BIG;X.p=p;
  const right=Math.max(...P.sets.map(s=>s.col+s.wide))+(P.many&&!solo?.5:0), x0=Math.max(0,(inW-right*p)/2), y0=TOPH+Math.max(0,(H-TOPH-6-P.h)/2)+p*(BIG-1)/2;
  let gaps=0,lastRow=-1;
  X.blocks.forEach((b,i)=>{
    const a=P.sets[i];if(a.row!==lastRow&&lastRow>=0)gaps+=p*.3;lastRow=a.row;b.box=[x0+a.col*p,y0+a.row*ph+gaps,(a.wide+(a.rows>1?.5:0))*p,a.rows*ph];
    const wide=[];if(solo)teams[i].forEach((k,j)=>{const [r,c]=a.R[j];wide[r]=c+k}); 
    [b,...b.tiles].forEach((T,j)=>{
      const [row,col]=a.R[j], x=x0+(solo?(right-wide[row])/2+col:a.col+col+(row%2?.5:0))*p, y=y0+(a.row+row)*ph+gaps, e=T===b?lead(b):T.el, was=T.x===undefined?null:[T.x,T.y,T.w];
      Object.assign(T,{x,y,w:p,h:ph,s});e.style.cssText=`left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${p.toFixed(1)}px;height:${ph.toFixed(1)}px;--s:${s.toFixed(1)}px`;
      if(e.parentNode!==faces||e.nextSibling)faces.append(e); 
      paintT(T);if(move&&was&&(T===b||T.seen&&!T.away))slip(e,was,[x,y,p]);
    });
  });
  faces.style.height=P.h+TOPH+6>H?Math.ceil(P.h+TOPH+20)+'px':H+'px';
  if(X.mode==='seam')laySeams();long();
}
const long=()=>wall.classList.toggle('long',parseFloat((X.mode==='seam'?seams:faces).style.height)>X.H+1); 

const pin=on=>{const e=X.o.stage;e.style.transition='none';if(on)e.style.setProperty('--desk',X.desk+'px');else e.style.removeProperty('--desk');void e.offsetHeight;e.style.transition=''};
function lead(b){ 
  if(b.el)return b.el;b.el=make('div','jx-f jx-lead in');b.bg=make('canvas','jx-bg');b.hd=make('canvas','jx-hd');b.body=make('div','jx-b');b.body.append(b.bg,b.hd);b.name=btn('',()=>rename(b,b.name),'jx-name');b.name.title="Rename";b.el.append(b.body,b.name);b.el.b=b;return b.el;
}
function paintT(T){
  const s=T.s,f=T.rep||T.ref,key=s+'|'+X.bg+'|'+f.img;
  if(T.drawn!==key&&T.rep&&T.drawn&&!X.bg&&!f.head){void headOf(f.cut,f.img).then(v=>{f.head=v;if(v&&T.rep===f)paintT(T)});state(T);return} 
  if(T.drawn!==key){T.drawn=key;if(X.bg)face(T.bg,f,T.w-2,T.h-2,s);else face(T.hd,f,s,s)}
  if(T.rep)state(T);
}

function state(T){
  const out_=oddOf(T)&&X.state==='done'&&!isMeant(T), notes=T.list.map(f=>[f,noteOf(f)]).filter(x=>x[1]!==null), kids=T.list.filter(f=>f!==T.rep), show=kids.length&&(out_||oddOf(T)&&X.state==='done'||notes.some(x=>x[0]!==T.rep));
  if(T.tag.textContent!==T.shot.tag)T.tag.textContent=T.shot.tag;T.el.classList.toggle('odd',out_);T.el.classList.toggle('noted',!!notes.length);
  T.said.textContent=notes.map(x=>flat(x[1]).replace(/［[^］]*］|\{(?:circle|line|continuity):[^}]*\}/g,'')).find(Boolean)||'';
  if(show){const q=X.bg?T.w*.5-2:T.w*.62;if(T.kids.childElementCount!==kids.length){T.kids.replaceChildren(...kids.map(f=>{const k=make('div','jx-kid'),c=make('canvas');k.f=f;k.append(c,sv('svg',{class:'jx-ring','aria-hidden':'true'}));return k}))}
    [...T.kids.children].forEach((k,i)=>{k.style.cssText=`width:${q}px;height:${q}px;margin-right:${T.w*.5-q}px`;k.f=kids[i];const c=k.firstChild;c.style.cssText=`width:${q}px;height:${q}px`;const w=q+'|'+X.bg+'|'+k.f.id;if(k.w!==w){k.w=w;face(c,k.f,q,q)}ring(k.lastChild,k.f,q);k.classList.toggle('now',T===X.at&&X.face===k.f)})}
  else T.kids.replaceChildren();
  ring(T.ring,T.rep,T.s);
}

function ring(svg,f,s,ms=0){
  const said=f&&noteOf(f), ink=said!==null&&f&&inkOf(f), key=said===null||!f?'':s.toFixed(0)+(ink?JSON.stringify(ink.s):'')+f.id;
  if(svg.key===key)return;svg.key=key;svg.replaceChildren();if(!key)return;
  svg.setAttribute('viewBox',`0 0 ${s} ${s}`);svg.style.width=svg.style.height=s+'px';const g=sv('g');svg.append(g);
  scrawl(g,ink?ink.s.map(q=>q.map(([x,y])=>[(x-f.box[0])/f.box[2]*s,(y-f.box[1])/f.box[3]*s])):loop(f).map(q=>q.map(([x,y])=>[x*s,y*s])),clamp(s/44,2,6),ms);
}
const loop=f=>sign('ok',.5,.5,.41,.41,(f.k||0)+2);


const spot=[make('i','jx-here'),make('i','jx-here')], dim=make('i','jx-dim');
const point=(...S)=>spot.forEach((e,i)=>{const s=S[i];if(!s)return e.remove();const on=s.a!==undefined&&s.t.dur&&s.t===X.o.takes[X.o.S.k];e.style.left=on?`calc(var(--full)*${(s.a/s.t.dur).toFixed(5)})`:'0';e.style.width=on?`calc(var(--full)*${((s.b-s.a)/s.t.dur).toFixed(5)})`:'100%';s.t.seg.append(e)});


function look_(T,f=T?.rep){ 
  if(!T)return;const old=X.at;X.at=T;X.face=f;X.auto=false;
  if(old!==T){old?.el.classList.remove('now');T.el.classList.add('now');faces.setAttribute('aria-activedescendant',T.el.id);point(T.shot)}
  if(old&&old!==T&&old.kids.childElementCount)state(old);if(T.kids.childElementCount)state(T);
  const y=T.y,view=wall.scrollTop;if(y-TOPH-T.w*.3<view)wall.scrollTop=y-TOPH-T.w*.3;else if(y+T.h*1.25>view+X.H)wall.scrollTop=y+T.h*1.25-X.H;
  show_();void pic(f.full);
}
function show_(){
  if(X.mode==='seam')return showSeam();
  for(const c of [refC,curC])c.style.cssText='';const T=X.at,f=X.face,D=X.bg?Math.min(X.D,Math.floor((X.H-TOPH-2)/2)):X.D,b=T?.b||X.blocks[0];for(const e of [refB,curB])e.style.width=e.style.height=D+'px';dock.classList.toggle('jx-lone',!T);dock.style.visibility=T||X.blocks.length&&X.state==='done'?'':'hidden';
  face(refC,b?.ref,D,D);refN.textContent=b?.c.name||"Name this character";refN.classList.toggle('none',!b?.c.name);
  for(const x of X.blocks){x.name.textContent=x.c.name||"Name this character";x.name.classList.toggle('none',!x.c.name);x.el.classList.toggle('now',!!T&&x===b)}
  tFace.setAttribute('aria-pressed','true');tSeam.setAttribute('aria-pressed','false');tBack.hidden=!!X.o.frameOnly;tBack.setAttribute('aria-pressed',String(X.bg));
  aNo.hidden=aOk.hidden=aRef.hidden=line.hidden=false;aOpen.firstChild.textContent=X.o.real?"Image viewer":"View shot";aOpen.title=X.o.frameOnly?"Open this shot (Return)":"Open this shot (Return)";tFace.hidden=tSeam.hidden=!!X.o.real;tOut.textContent=X.o.real?"Back to images":"Back";
  for(const a of [aNo,aOk,aBlink,aOpen,aWipe])a.disabled=!T;aRef.disabled=!T||f.img===b.ref.img;
  if(!T){face(curC,null,D,D);curI.replaceChildren();curI.key='';more.replaceChildren();more.key='';curN.textContent=curS.textContent='';aWipe.hidden=true;whoIs();return}
  face(curC,f,D,D);ring(curI,f,D);curN.textContent=T.shot.tag;curS.textContent=T.shot.title;
  
  const key=T.id+T.list.length+X.bg;if(more.key!==key){more.key=key;more.replaceChildren(...(T.list.length<2?[]:T.list.map(g=>{const e=btn('',()=>look_(T,g),''),c=make('canvas');e.f=g;c.style.cssText='width:58px;height:58px';face(c,g,58,58);e.append(c);e.title=clock(g.t);e.setAttribute('aria-label',T.shot.tag+' '+clock(g.t));e.onpointerenter=()=>{if(!writing())look_(T,g)};return e})))}
  for(const e of more.children)e.setAttribute('aria-current',String(e.f===f));
  const said=noteOf(f);if(document.activeElement!==line)line.value=said||'';line.placeholder=look?"Read-only page. Nothing gets sent.":"Describe the difference";line.readOnly=!!look;
  aNo.setAttribute('aria-pressed',String(said!==null));aNo.hidden=said!==null;aWipe.hidden=said===null;aOk.setAttribute('aria-pressed',String(isMeant(T)));whoIs();
}
function whoIs(){if(X.o.frameOnly&&X.state==='working'){whoB.textContent=X.at?.shot?.tag||'';whoS.textContent="Extracting frames";return}
  const T=X.at,f=X.face,busy_=X.state==='working';
  if(busy_&&!T){whoB.textContent=X.data?.total?`${X.data.done||0}/${X.data.total}`:'';whoS.textContent=X.o.real?"Finding faces in each image":"Finding faces in each shot";return}
  whoB.textContent=T?T.shot.tag:'';whoS.textContent=busy_?`Finding faces ${X.data.done||0}/${X.data.total||X.o.takes.length}`:T?X.o.real?T.shot.title:clock(f.t):'';
}
const landed=T=>T.seen&&!T.away;
function walk(dx,dy){
  const L=X.order.filter(landed);if(!L.length)return;const T=X.at&&landed(X.at)?X.at:null;if(!T)return look_(L[0]);
  if(dx)return look_(L[clamp(L.indexOf(T)+dx,0,L.length-1)]);
  const rows=[...new Set(L.map(t=>t.y))].sort((a,b)=>a-b),y=rows[rows.indexOf(T.y)+dy];if(y===undefined)return;
  look_(L.filter(t=>t.y===y).reduce((a,b)=>Math.abs(b.x-T.x)<Math.abs(a.x-T.x)?b:a));
}

let blinking=0;
function blink(on){
  clearInterval(blinking);blinking=0;d.classList.remove('blinking');flash.hidden=true;aBlink.classList.remove('on');if(!on||going!=='wall')return;
  const seam=X.mode==='seam',s=X.seam,T=X.at;if(seam?!s:!T)return;
  const A=make('canvas'),B=make('canvas'),room_=[innerWidth-60,X.H-90],w=seam?Math.min(room_[0],room_[1]*s.ratio,1100):Math.min(room_[1],560),h=seam?w/s.ratio:w;
  if(seam){frameTo(A,s.B,w,h);frameTo(B,s.A,w,h)}else{face(A,X.face,w,h);face(B,T.b.ref,w,h)}
  const names=seam?[s.b.tag,s.a.tag]:[T.shot.tag,T.b.c.name?T.b.c.name+" reference":"Reference"];let i=0;
  const step=()=>{const c=[A,B][i%2],g=sheet_(flashC,w,h);g.drawImage(c,0,0);flashT.textContent=names[i%2];flash.dataset.i=i%2;i++};
  flashC.style.width=w+'px';flashC.style.height=h+'px';flash.hidden=false;d.classList.add('blinking');aBlink.classList.add('on');step();blinking=setInterval(step,calm()?560:215);
}
aBlink.onpointerdown=e=>{if(e.button)return;e.preventDefault();aBlink.setPointerCapture(e.pointerId);blink(true)};aBlink.onpointerup=aBlink.onpointercancel=()=>blink(false);


const box4=e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]};
const cover=(r,ratio)=>{const k=r[2]/r[3]/ratio;return k<1?[(1-k)/2,0,k,1]:[0,(1-1/k)/2,1,1/k]};
const segOf=s=>{const r=X.o.segRect(s.t);if(s.a!==undefined&&s.t.dur&&s.t===X.o.takes[X.o.S.k]){r[0]+=r[2]*s.a/s.t.dur;r[2]=Math.max(3,r[2]*(s.b-s.a)/s.t.dur)}return {r,c:cover(r,s.t.ratio||16/9)}}; 

function leg(T,f,fr,{wait=0,src,only}={}){
  const c=fr.c||[0,0,1,1],w=fr.r[2]/c[2],h=fr.r[3]/c[3],x=fr.r[0]-c[0]*w,y=fr.r[1]-c[1]*h,[bx,by,bw,bh]=f.box, to=box4(T.body), s=T.s*to[2]/T.w, sq=[to[0]+(to[2]-s)/2,to[1]+(to[3]-s)/2,s,s], out_=[];
  if(X.bg){const u=(to[2]-2)/s,v=(to[3]-2)/s;if(src)out_.push({src,wait,a:fr,b:{r:[to[0]+1,to[1]+1,to[2]-2,to[3]-2],c:[bx+(1-u)/2*bw,by+(1-v)/2*bh,u*bw,v*bh]},fade:only?[0,1]:null});return out_}
  if(src&&!only){const q=.21,z=1-2*q;out_.push({src,wait,a:fr,b:{r:[sq[0]+q*s,sq[1]+q*s,z*s,z*s],c:[bx+q*bw,by+q*bh,z*bw,z*bh]},fade:[2.6,-.12]})} 
  if(f.head)out_.push({src:f.head,wait,a:{r:[x+bx*w,y+by*h,bw*w,bh*h]},b:{r:sq},fade:only?[-.1,1.5]:[-.2,1.7]});
  const k=ringPic(f);if(k)out_.push({src:k,wait,a:{r:[x+bx*w,y+by*h,bw*w,bh*h]},b:{r:sq}});
  return out_;
}
function ringPic(f){ 
  const said=noteOf(f);if(said===null)return null;const ink=inkOf(f);if(!ink)return null;
  const c=make('canvas'),n=c.width=c.height=480,g=c.getContext('2d');g.fillStyle=getComputedStyle(document.body).getPropertyValue('--pen');for(const q of ink.s)g.fill(new Path2D(brush(q.map(([x,y])=>[(x-f.box[0])/f.box[2]*n,(y-f.box[1])/f.box[3]*n]),n/44)));return c;
}
function send(list,done,{from=0,back,response=.5}={}){
  if(calm()||document.hidden||!list.length){void Promise.resolve(done(!back)).then(()=>{});return}
  const h={turn:v=>v?h.f.on():h.f.back()};air.add(h);
  h.f=fly(list,{from,response,host:inn.parentNode,done:x=>{air.delete(h);return done(x)}});if(back)h.f.back();
}

function still_(src,w=960){if(!src)return null;const sw=src.videoWidth||src.width,sh=src.videoHeight||src.height;if(!sw)return null;const c=make('canvas');c.width=Math.min(w,sw);c.height=Math.round(c.width*sh/sw);const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(src,0,0,c.width,c.height);return c}
function melt(c,src,ms=150){const g=c.getContext('2d'),t0=performance.now(),from=make('canvas');from.width=c.width;from.height=c.height;from.getContext('2d').drawImage(c,0,0);const to=still_(src,c.width);if(!to)return;
  const go=now=>{const u=clamp((now-t0)/ms,0,1);g.globalAlpha=1;g.drawImage(from,0,0);g.globalAlpha=u;g.drawImage(to,0,0,c.width,c.height);g.globalAlpha=1;if(u<1)requestAnimationFrame(go)};requestAnimationFrame(go)}
const inView=T=>{const y=T.y-wall.scrollTop;return y>-T.s&&y<X.H+T.s*.3};
const reveal=T=>{T.away=false;T.seen=true;T.el.classList.add('in');if(T.land)slip(T.el,T.land,[T.x,T.y,T.w]);T.land=null};


const ready=async T=>{const f=T.rep;[f.head,f.mini]=await Promise.all([f.head||headOf(f.cut,f.img),f.mini||pic(f.full,420)]);return T};
function come(o){
  if(busy||room||!o.jxCan)return;
  d.classList.toggle('frame-wall',!!o.frameOnly);refN.disabled=!!o.frameOnly;
  if(o.frameOnly){
    tFace.textContent="Frames";tFace.title="One frame per shot (J)";tBack.title="Show full frame (B)";
    refS.textContent="Reference frame";aRef.firstChild.textContent="Set reference";aRef.title="Use this frame as reference (R)";aBlink.title="Hold Space to blink against the reference frame";
  }
  if(o.stage){if(scrollY)scrollTo(0,0);if(o.S.mode!=='one')o.setMode('one')}else{
    const A=album(o);if(A.takes.length<2)return;
    if(V&&V.o===o){const q=panes[1],k=A.takes.findIndex(t=>t.pic===V.list[V.i]),b=q.p.getBoundingClientRect();A.from=q.nw&&k>=0?{shot:still_(q.im,1200),r:[b.left+q.x,b.top+q.y,q.w,q.h]}:null;if(k>=0)A.S.k=k;shut_()} 
    else{A.from=null;const L=A.takes.map(t=>[t.k,A.segRect(t)]).filter(x=>x[1][1]+x[1][3]*.5>0&&x[1][1]+x[1][3]*.5<innerHeight);if(L.length&&!L.some(x=>x[0]===A.S.k))A.S.k=L[0][0]}
    document.documentElement.classList.add('still');o=A;
  }
  X=o.jx;if(X)for(const T of X.order)T.room=0;X||=o.jx=({o,mode:'face',bg:false,state:'',blocks:[],order:[],tiles:new Map(),shots:new Map()});
  const back_=X.back;X.back=null;if(!back_)X.mode='face';
  X.blocks=X.data?X.blocks:[];faces.replaceChildren();seams.replaceChildren();o.pause();
  const shot=still_(o.now?.()), t=o.takes[o.S.k];
  X.desk=o.aside.offsetHeight;d.style.setProperty('--jd',X.desk+'px');pin(true);going='wall';d.classList.add('off');d.classList.remove('steady');d.dataset.mode=X.mode;enter(d,{leave:bye});document.body.prepend(glow,veil); 
  d.focus({preventScroll:true});
  if(X.data){cast();lay();aim(back_?.T)}else{lay();show_()}note();
  void d.offsetWidth;d.classList.remove('off');
  if(X.state!=='done')void find();
  o.stage.classList.add('jx-hold');
  if(X.mode==='seam'&&back_?.seam){buildSeams();laySeams();lookSeam(back_.seam);for(const T of X.order)reveal(T);return backSeam(shot,back_.seam)}
  if(X.mode==='seam')mode('face',true);
  const here=nowShot(), hero=X.order.find(T=>T===X.at&&T.shot===here&&T.rep.head)||X.order.find(T=>T.shot===here&&T.rep.head);
  const settle=()=>steady();
  if(back_&&hero){ 
    for(const T of X.order)if(T!==hero)reveal(T);hero.away=true;hero.el.classList.remove('in');hero.seen=true;
    const f=back_.f&&hero.list.includes(back_.f)?back_.f:hero.rep, c=shot||hero.rep.mini;if(shot)pic(hero.rep.full).then(b=>b&&melt(c,b,130));
    send(leg(hero,hero.rep,{r:o.frameRect(t)},{src:c}),x=>{if(x){reveal(hero);look_(hero,f);settle();return}return home()},{response:.46});return;
  }
  
  if(!hero&&shot)send([{src:shot,a:{r:o.frameRect(t)},b:segOf(here||{t}),fade:[1.6,.15]}],x=>x?undefined:home(),{response:.34});
  X.shot=hero&&shot?{shot,hero}:null;for(const T of X.order){T.seen=false;T.away=false;T.el.classList.remove('in')}
  launch(X.order.filter(T=>T.rep.head&&T.rep.mini));gather();
}

function launch(L,{back}={}){
  const o=X.o, S_=X.shot, go=L.filter(inView);for(const T of L)if(!go.includes(T)&&!back)reveal(T);
  if(!go.length)return;const list=[], late=[], n=go.length;
  go.forEach((T,i)=>{const w=n>1?.4*i/(n-1):0;
    if(S_&&T.shot===S_.hero.shot){const fr={r:o.frameRect(T.t)};if(T===S_.hero){const c=S_.shot;if(!back)pic(T.rep.full).then(b=>b&&melt(c,b,170));late.push(...leg(T,T.rep,fr,{src:c}))}else late.push(...leg(T,T.rep,fr,{only:true,src:T.rep.mini}))}
    else list.push(...leg(T,T.rep,segOf(T.shot),{wait:w,src:T.rep.mini}));
    T.away=true;T.land=[T.x,T.y,T.w];T.el.classList.remove('in')});
  send([...list,...late],x=>{for(const T of go){T.away=false;if(x)reveal(T);else T.seen=false}if(x)steady();else return home()},back?{from:1,back:true,response:.4}:{response:.52});
}

let gang=0;
function gather(){
  for(const T of X.order)if(!T.seen&&!T.away&&!T.wait){T.wait=true;const x=X;void ready(T).then(()=>{T.wait=false;if(X!==x||going!=='wall'||T.seen||T.away)return;if(!T.rep.head&&!T.rep.mini)return reveal(T);T.go=true;gang||=setTimeout(()=>{gang=0;if(going!=='wall'||!X)return;const L=X.order.filter(T=>T.go&&!T.seen&&!T.away);for(const T of L)T.go=false;launch(L)},L_())})}
}
const L_=()=>X.state==='done'?90:50;
let steadyT=0;
function steady(){ 
  if(!X||going!=='wall')return;whoIs();if(X.state!=='done'||air.size||X.order.some(T=>!T.seen||T.away))return;
  clearTimeout(steadyT);steadyT=setTimeout(()=>{if(going!=='wall')return;d.classList.add('steady');if(!X.roomy){X.roomy=true;lay(true);if(X.at)look_(X.at,X.face)}for(const T of X.order){state(T);void pic(T.rep.img).then(v=>{T.rep.pic=v})}teach()},120);
}
function aim(T,s=nowShot()){ 
  T=X.order.includes(T)?T:X.at&&X.at.shot===s?X.at:X.order.find(x=>x.shot===s)||X.at||X.order[0];if(T){look_(T,X.at===T&&T.list.includes(X.face)?X.face:T.rep);X.auto=T.shot!==s}else show_(); 
}
async function find(){
  const o=X.o,x=X;if(x.asking)return;x.asking=true;x.state='working';x.shots.clear();whoIs();
  const todo=(u,done)=>{o.takes.forEach((t,k)=>t.seg.classList.toggle('jx-todo',o.takes.length>1&&!done&&k>=u*o.takes.length));if(o.takes.length>1||done)dim.remove();else{o.takes[0].seg.append(dim);dim.style.left=(u*100).toFixed(1)+'%'}};todo(0);
  try{
    const sets=o.frameOnly?[]:looksOf(o), {job}=await ask('lineup',{card:o.id,crew:o.crew,clips:o.takes.filter(t=>!t.fold).map(t=>({name:t.solo.name,src:t.src||t.solo.v.getAttribute('src')})),...(sets.length?{cast:sets}:{})});x.job=job;
    for(let bad=0;;){
      let r;try{r=await ask('lineup/'+encodeURIComponent(job));bad=0}catch(e){if(++bad>4)throw e;await wait(600);continue}
      x.data=r;x.state=r.state;
      todo(r.total?(r.done||0)/r.total:0,r.state!=='working');
      if(X===x&&going==='wall'&&room===d){cast();lay(true);if(!X.at||X.auto)aim();else show_();if(X.mode==='face')gather();if(r.state==='done')steady()}
      if(r.state!=='working')break;await wait(260);
    }
    if(x.state==='failed')throw Error(x.data.error||'failed');
  }catch(e){x.state='failed';console.warn("Continuity",e)}
  x.asking=false;todo(1,true);if(X===x)note();
}
function note(){ 
  const g=!!X.o.real, back_=g?"Esc to return":"Esc to return to the film", one_=X.state==='done'&&X.shots.size<2, none=X.state==='failed'?["Analysis stopped",(g?"Image":"Clip")+"You can still watch and send notes. "+back_+", then press L to retry."]:X.state==='done'&&!X.order.length?[X.o.frameOnly?"No frames available":"No clear faces found",(X.data.seams||[]).length?"Press J to check the cuts.":back_+". "]:one_?g?["Only one image has a face","No other images to compare."+back_+". "]:["Only one shot","No other shots to compare."+back_+". "]:null;
  words.hidden=!none||X.mode==='seam';if(none)words.replaceChildren(make('h2','',none[0]),make('p','',none[1]));dock.hidden=!!none&&X.mode==='face';
}
const teach=()=>{const n=Number(get(prefix+'tip-jx'))||0;if(n>0||look)return;set(prefix+'tip-jx','1');tip.textContent=X.o.frameOnly?"One frame per shot. Press J to compare cuts.":"Circle a mismatch or drag a face to the right group.";tip.hidden=false;setTimeout(()=>{tip.hidden=true},5200)};


function out(){
  if(going!=='wall')return;if(hand)drop_({type:'cancel'});finish();blink(false);going='film';d.classList.add('off');pin(false);
  if(X.mode==='seam')return outSeams();
  const o=X.o,t=o.takes[o.S.k],here=nowShot(),shot=still_(o.now?.()),hero=X.order.find(T=>T.shot===here&&T.seen&&inView(T)&&T.rep.head);X.shot=hero&&shot?{shot,hero}:null;
  for(const h of air)h.turn(false);
  const L=X.order.filter(T=>T.seen&&!T.away&&T.rep.head&&T.rep.mini);
  if(!hero&&shot)send([{src:shot,a:{r:o.frameRect(t)},b:segOf(here||{t}),fade:[1.6,0]}],x=>x?undefined:home(),{from:1,back:true,response:.4});
  launch(L,{back:true});if(!air.size)home();
}
let pend=null;                                                  
function open(T=X.at,f=X.face){
  if(X.mode==='seam')return openSeam();if(!T||going!=='wall'||!landed(T))return;finish();blink(false);if(X.o.real)return openBig(T,f);
  const o=X.o,t=T.t,at=Math.max(.055,f.t);going='shot';pin(false);X.back={T,f};look_(T,f);
  o.S.started=true;const cut=o.cut(t.k,{play:false,at,quiet:true}).catch(()=>{});
  o.stage.classList.add('jx-hold');
  const c=make('canvas'),r=t.ratio||16/9;c.width=960;c.height=Math.round(960/r);const g=c.getContext('2d');g.imageSmoothingQuality='high';if(f.mini||T.rep.mini)g.drawImage(f===T.rep&&f.mini||f.mini||T.rep.mini,0,0,c.width,c.height);
  const x=X,v=t.solo.v;let live_=false;pic(f.full).then(b=>{if(b&&!live_)g.drawImage(b,0,0,c.width,c.height)});
  cut.then(()=>{live_=true;if(v.readyState>1&&Math.abs(v.currentTime-at)<.1)melt(c,v,110)}); 
  
  const run=pend=()=>{if(pend!==run)return;pend=null;if(X!==x||going!=='shot')return;const fr={r:o.frameRect(t)};d.classList.add('off');T.away=true;T.el.classList.remove('in');
  send(leg(T,f.head?f:T.rep,fr,{src:c}),async far=>{if(far){reveal(T);d.classList.remove('off');going='wall';pin(true);return}await Promise.race([cut,wait(1500)]);if(X===x)return home()},{from:1,back:true,response:.5})};
  if(calm()||document.hidden)run();else requestAnimationFrame(()=>requestAnimationFrame(run));
}

function openBig(T,f){
  const o=X.o,x=X,big=panes[1];going='shot';X.back={T,f};look_(T,f);o.S.k=T.t.k;const real=o.real;let h=null;
  room=null;openPic(real,o.pics.indexOf(T.t.pic),true);room=d;if(!V){going='wall';return} 
  homeTo=()=>come(real);
  const land_=()=>{if(h){h.over=true;h.f.stop();air.delete(h)}trip=null;big.im.style.opacity=big.ink.style.opacity='';if(X===x&&room===d){leave();dialog.prepend(glow,veil);refocus()}};
  if(!big.nw||calm()||document.hidden)return land_();
  const c=make('canvas'),w=c.width=Math.min(1600,big.im.naturalWidth);c.height=Math.round(w*big.im.naturalHeight/big.im.naturalWidth);const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(big.im,0,0,c.width,c.height);
  big.im.style.opacity=big.ink.style.opacity=0;for(const e of [vBar,vFoot,glow,veil])e.animate([{opacity:0},{}],{duration:240,easing:'ease-out'});dialog.animate([{background:'transparent'},{}],{duration:260,easing:'ease-out'});
  const b=big.p.getBoundingClientRect();h={turn:v=>v?h.f.on():h.f.back()};air.add(h);
  h.f=fly(leg(T,f.head?f:T.rep,{r:[b.left+big.x,b.top+big.y,big.w,big.h]},{src:c}),{from:1,response:.5,host:dialog,done:far=>{
    if(h.over)return;if(!far)return land_(); 
    air.delete(h);trip=null;big.im.style.opacity=big.ink.style.opacity='';shut_();d.prepend(glow,veil);document.body.prepend(glow,veil);document.documentElement.classList.add('still');going='wall';d.focus({preventScroll:true})}}); 
  h.f.back();trip={back:()=>h.f.on(),stop:land_};
}

async function home(){
  if(going==='wall'||!X||air.size)return;const o=X.o,shot=going==='shot',x=X;
  o.stage.classList.remove('jx-hold');if(calm()||document.hidden){leave();return}
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));if(going==='wall')return;
  const cvs=all('.flight',d);X.away=shot;leave();for(const c of cvs)document.body.append(c);await Promise.all(cvs.map(c=>c.animate([{opacity:1},{opacity:0}],{duration:90}).finished)).catch(()=>{});
}
function bye(){
  if(!X)return;const o=X.o,run=after;if(o.real){o.from=null;for(const p of o.pics)p.noted=p.noted&&' ';if(!activeNote)document.documentElement.classList.remove('still')}after=pend=null;pin(false);clearTimeout(steadyT);clearTimeout(gang);gang=0;blink(false);hand=null;live.replaceChildren();o.stage.classList.remove('jx-hold');for(const e of spot)e.remove();dim.remove();
  if(going!=='shot')X.back=null;else X.back.k=o.S.k;for(const T of X.order)T.away=false;going='';d.classList.add('off');run?.();
}

function turn(){
  const o=X.o;if(going==='wall')return out();if(pend)pend=after=null;
  going='wall';pin(true);d.classList.remove('off');o.stage.classList.add('jx-hold');for(const h of air)h.turn(true);
  if(X.mode==='face')launch(X.order.filter(T=>!T.seen&&!T.away&&T.rep.head&&T.rep.mini)),gather();else for(const s of X.seams)s.el.classList.add('in');
}


function backdrop(){if(X.o.frameOnly)return;
  X.bg=!X.bg;const at=X.at;for(const T of X.order){const w=at?Math.hypot(T.x-at.x,T.y-at.y)/Math.max(1,innerWidth):0;T.el.style.setProperty('--wait',Math.min(150,w*220).toFixed(0)+'ms');
    paintT(T)}
  for(const b of X.blocks)paintT(b);d.classList.toggle('bg',X.bg);show_();
}


const writing=()=>document.activeElement===line;
const saveInk=()=>set(X.o.key+'.ink',X.o.inks.length?JSON.stringify(X.o.inks):null);
function mark(strokes,T=X.at,f=X.face){
  if(look||!T||going!=='wall')return;const o=X.o,w=nameOfClip(f),had=noteOf(f),say_=tagOf(f),on=inkOf(f), mine=k=>k.w===w&&SAY.test(k.say)&&(!o.real||k.face===f.who);
  const inFrame=q=>thin(q.map(([x,y])=>[clamp(f.box[0]+x*f.box[2],0,1),clamp(f.box[1]+y*f.box[3],0,1)]));
  if(had===null){ 
    for(let i=o.inks.length;i--;)if(mine(o.inks[i]))o.inks.splice(i,1);
    const was=noteAt(o,w)?.text||'';o.inks.push({w,n:f.clip,...(o.real?{face:f.who}:{t:f.t}),s:(strokes||loop(f)).map(inFrame),say:say_});putNote(o,w,o.real?(was+' '+say_).trim():say_+' '+was);
  }else if(strokes&&on)on.s=strokes.map(inFrame);
  saveInk();redraw(T,f,had===null||strokes?strokes?0:420:0);edit();
}
function redraw(T,f,ms=0){
  if(T.t.pane)X.o.fitInk(T.t);const g=f===T.rep?T.ring:null;if(g&&ms){g.key='';state(T);g.key='';ring(g,f,T.s,ms);curI.key='';ring(curI,f,curB.clientWidth,ms)}else state(T);look_(T,f);
}
function edit(){if(look)return;line.value=noteOf(X.face)||'';line.focus({preventScroll:true});line.setSelectionRange(line.value.length,line.value.length)}
function erase(){
  const T=X.at,f=X.face;if(look||!T||noteOf(f)===null)return;const o=X.o,w=nameOfClip(f);
  retell(f,null);o.inks=o.inks.filter(k=>!(k.w===w&&SAY.test(k.say)&&(!o.real||k.face===f.who)));saveInk();line.value='';finish();redraw(T,f);
}
function finish(){if(writing()){line.blur();d.focus({preventScroll:true})}}
line.oninput=()=>{
  if(look||!X?.at)return;const T=X.at,f=X.face,v=line.value.replace(/\s*\n\s*/g,' ').replace(/[【\[]/g,"(").replace(/[】\]]/g,")");if(noteOf(f)===null){if(!v.trim())return;const keep=v;mark();line.value=keep;line.setSelectionRange(keep.length,keep.length)}
  retell(f,X.o.real?v.replace(/［接戏：|\{continuity: /g,"{").trim():v.trim());state(T);aNo.hidden=true;aWipe.hidden=false;
};
line.onkeydown=e=>{e.stopPropagation();if(e.isComposing||e.keyCode===229)return;if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();finish()}};
line.onblur=()=>{if(X&&going==='wall'&&X.at)show_()};
function meant(){
  const T=X.at;if(!T||look)return;const all_=meantOf(X.o),n=meantKey(T),id=T.b.c.id,L=all_[n]||[];if(L.includes(id)){all_[n]=L.filter(x=>x!==id);if(!all_[n].length)delete all_[n]}else all_[n]=[...L,id];
  set(prefix+'meant.'+X.o.id,Object.keys(all_).length?JSON.stringify(all_):null);state(T);show_();
}


async function fix(body){
  try{const r=await ask('lineup/'+encodeURIComponent(X.job)+'/fix',body);if(r?.cast)X.data=r;return true}catch(e){tip.textContent="No response from the local analyzer";tip.hidden=false;setTimeout(()=>{tip.hidden=true},4200);return false}
}
function rename(b,at){
  if(!b||at.nextSibling?.matches?.('input'))return;const i=make('input','jx-name');i.value=b.c.name||'';i.maxLength=12;i.setAttribute('aria-label',"Character name");at.after(i);at.hidden=true;i.focus();i.select();let over=false;
  const end=ok=>{if(over)return;over=true;const v=i.value.trim();i.remove();at.hidden=false;d.focus({preventScroll:true});if(!ok||!v||v===b.c.name)return;const was=b.c.name;b.c.name=v;show_();void fix({cast:b.c.id,name:v}).then(ok=>{if(!ok)b.c.name=was;cast();lay();show_()})};
  i.onkeydown=e=>{e.stopPropagation();if(e.isComposing||e.keyCode===229)return;if(e.key==='Enter'){e.preventDefault();end(true)}else if(e.key==='Escape'){e.preventDefault();end(false)}};i.onblur=()=>end(true);
}
async function move(T,only,to,from){ 
  const L=only?[only]:T.list, was=L.map(f=>f.who);for(const f of L)f.who=to;const keep=X.at===T;
  cast();const N=X.tiles.get((only||T.rep).id)||X.tiles.get(T.id);if(N){N.seen=true;N.away=false;N.el.classList.add('in');if(from)Object.assign(N,from)}
  lay(true);if(N&&keep)look_(N);else aim(null);
  for(const f of L)if(!await fix({face:f.id,who:to})){L.forEach((f,i)=>{f.who=was[i]});break}
  const seen=X.at?.id;cast();for(const x of X.order)if(!x.away)reveal(x);lay(true);const N2=keep&&to&&X.order.find(x=>x.list.some(f=>f.id===L[0].id))||X.tiles.get(seen);if(N2)look_(N2);else aim(); 
}
async function crown(T,f=T.rep){ 
  const b=T.b;if(look||f.img===b.c.ref)return;if(T.away)return;b.c.ref=f.img;b.c.refCut=f.cut;const id=b.c.id;cast();lay();look_(X.tiles.get(T.id),f);await fix({cast:id,ref:f.id}); 
 const c=X.data.cast.find(c=>c.id===id);if(c){c.ref=f.img;c.refCut=f.cut}cast();lay();show_();
}


let hand=null,lastP=null,rest=0;
const tileAt=e=>e.target.closest?.('.jx-f:not(.jx-lead)')?.T||null, kidAt=e=>e.target.closest?.('.jx-kid')?.f;
wall.addEventListener('pointermove',e=>{
  if(hand||going!=='wall'||writing())return;const sp=lastP?Math.hypot(e.clientX-lastP[0],e.clientY-lastP[1])/Math.max(1,e.timeStamp-lastP[2]):0;lastP=[e.clientX,e.clientY,e.timeStamp];clearTimeout(rest);
  if(X.mode==='seam'){const s=e.target.closest?.('.jx-pair')?.s;if(s&&s!==X.seam)lookSeam(s,true);return}
  const T=tileAt(e);if(!T||!landed(T))return;const f=kidAt(e)||(T===X.at&&!T.kids.childElementCount?X.face:T.rep);if(T===X.at&&f===X.face)return;
  if(sp<1.1)look_(T,f);else rest=setTimeout(()=>{if(!hand&&going==='wall'&&!writing()&&landed(T))look_(T,f)},70); 
},{passive:true});
wall.addEventListener('pointerleave',()=>clearTimeout(rest));
wall.addEventListener('pointerdown',e=>{
  if(e.button||going!=='wall'||e.target.closest('button,input'))return;
  if(X.mode==='seam'){const s=e.target.closest('.jx-pair')?.s;if(s)lookSeam(s,true);return}
  const T=tileAt(e);if(writing()){e.preventDefault();finish();if(T&&landed(T)&&T!==X.at)look_(T);if(!T)return;}else e.preventDefault();
  if(e.target.closest('.jx-said')&&T){look_(T,T.list.find(f=>noteOf(f)!==null));hand=null;edit();return}
  if(!T||!landed(T))return;const f=kidAt(e)||T.rep;if(T!==X.at||kidAt(e))look_(T,f);
  T.el.classList.add('down');hand={T,f,kid:kidAt(e),x:e.clientX,y:e.clientY,pts:[[e.clientX,e.clientY]],len:0,id:e.pointerId};wall.setPointerCapture(e.pointerId);
});
wall.addEventListener('pointermove',e=>{
  if(!hand)return;const h=hand;for(const c of e.getCoalescedEvents?.()||[e]){const a=h.pts.at(-1);h.len+=Math.hypot(c.clientX-a[0],c.clientY-a[1]);h.pts.push([c.clientX,c.clientY])}if(e.getCoalescedEvents&&!e.getCoalescedEvents().length)h.pts.push([e.clientX,e.clientY]);
  const far=Math.hypot(e.clientX-h.x,e.clientY-h.y);if(!h.on){if(far<6)return;h.on=true;h.T.el.classList.remove('down');h.path=sv('path');h.svg=sv('svg',{class:'jx-ink'},h.path);live.append(h.svg)}
  if(!X.o.frameOnly&&!h.lift&&!look&&far>X.p*.78&&far/Math.max(1,h.len)>.86)pick(h,e); 
  if(h.lift)carry(h,e);else h.path.setAttribute('d',brush(h.pts,3.4,true));
});
function pick(h,e){
  h.lift=true;h.svg.remove();const s=h.kid?h.T.s*.7:h.T.s,c=make('canvas','jx-lift');c.style.width=c.style.height=s+'px';face(c,h.f,s,s);h.c=c;h.s=s;live.append(c);h.T.el.classList.toggle('gone',!h.kid);
  const r=h.T.body.getBoundingClientRect();h.dx=r.left+r.width/2-h.x;h.dy=r.top+r.height/2-h.y;d.classList.add('carry');line.placeholder='';whoB.textContent='';h.v=[0,0];
}
function carry(h,e){
  h.c.style.transform=`translate(${e.clientX+h.dx-h.s/2}px,${e.clientY+h.dy-h.s/2}px)`;h.at=[e.clientX+h.dx,e.clientY+h.dy];
  const y=e.clientY+wall.scrollTop,x=e.clientX-wall.getBoundingClientRect().left,near=X.blocks.find(b=>x>b.box[0]-20&&x<b.box[0]+Math.max(b.box[2],X.p*4)+20&&y>b.box[1]-X.p*.15&&y<b.box[1]+b.box[3]+X.p*.15), lead_=near&&near===h.T.b&&x<near.box[0]+X.p&&y<near.box[1]+near.h;
  const off=e.clientY>X.H+30;h.to=off?null:near;h.off=off;h.crown=lead_;
  for(const b of X.blocks)b.el.classList.toggle('take',!off&&b===near&&(b!==h.T.b||lead_));bar.classList.toggle('take',off);
  const with_=near&&!off?near:h.T.b;if(h.with!==with_){h.with=with_;face(refC,with_.ref,refB.clientWidth,refB.clientWidth);refN.textContent=with_.c.name||"Name this character"} 
  const nm=b=>b.c.name||"This group";whoS.textContent=off?"Release to exclude":lead_?`Release to use as the reference for ${nm(near)}`:near&&near!==h.T.b?`Release to assign to ${nm(near)}`:"Drag to the right group or drop here to exclude";
}
function drop_(e){
  if(!hand)return;const h=hand;hand=null;const {T}=h;T.el.classList.remove('down','gone');h.svg?.remove();for(const b of X.blocks)b.el.classList.remove('take');bar.classList.remove('take');d.classList.remove('carry');
  if(e.type!=='pointerup'){h.c?.remove();show_();return}
  if(!h.on)return open(T,h.f);
  if(h.lift){
    const r=wall.getBoundingClientRect(),from=h.at&&{x:h.at[0]-r.left-T.w/2,y:h.at[1]-r.top+wall.scrollTop-T.h/2,w:h.kid?T.w*.7:T.w};h.c.remove();
    if(h.crown)void crown(T,h.f);else if(h.off)void move(T,h.kid,null);else if(h.to&&h.to!==T.b)return void move(T,h.kid,h.to.c.id,from);
    if(!h.off&&from){const x=T.x,y=T.y;T.el.animate([{transform:`translate(${from.x-x}px,${from.y-y}px)`},{transform:'none'}],{duration:calm()?0:320,easing:'cubic-bezier(.32,.72,0,1)'})}
    show_();return;
  }
  if(look||h.pts.length<4)return;
  
  const xs=h.pts.map(p=>p[0]),ys=h.pts.map(p=>p[1]),cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;let best=T,near=1e9;
  if(!h.kid)for(const t of X.order){const r=t.body.getBoundingClientRect(),q=Math.hypot(r.left+r.width/2-cx,r.top+r.height/2-cy);if(q<near){near=q;best=t}}
  const el=h.kid?[...T.kids.children].find(k=>k.f===h.kid):best.hd,r=el.getBoundingClientRect(),f=h.kid||best.rep;look_(best,f);
  mark([h.pts.map(([x,y])=>[(x-r.left)/r.width,(y-r.top)/r.height])],best,f);
}
wall.addEventListener('pointerup',drop_);wall.addEventListener('pointercancel',drop_);
wall.addEventListener('click',e=>{const s=X?.mode==='seam'&&e.target.closest('.jx-pair')?.s;if(s){lookSeam(s,true);openSeam()}});

d.addEventListener('pointerdown',e=>{if(e.target!==d||going!=='wall'||X.o.real)return;const s=[...X.shots.values()].find(s=>{const [x,y,w,h]=segOf(s).r;return e.clientX>=x&&e.clientX<=x+w&&e.clientY>=y&&e.clientY<=y+h});if(!s)return;
  if(X.mode==='seam'){const q=X.seams.find(q=>q.b===s)||X.seams.find(q=>q.a===s);if(q)lookSeam(q);return}const T=X.order.find(T=>T.shot===s);if(T)look_(T)});


function buildSeams(){
  if(X.seamsOf===X.data&&X.seams.every(s=>X.shots.get(s.a.key)===s.a))return seams.childElementCount||seams.append(...X.seams.map(s=>s.el));X.seamsOf=X.data;
  X.seams=(X.data?.seams||[]).map(s=>({...s,a:shotOf(s.a,s.sa),b:shotOf(s.b,s.sb)})).filter(s=>s.a&&s.b);
  for(const s of X.seams){
    const e=s.el=make('div','jx-pair');e.s=s;e.setAttribute('role','option');e.setAttribute('aria-label',`${s.a.tag} to ${s.b.tag}`);s.A=make('img');s.B=make('img');for(const [i,src] of [[s.A,s.imgA],[s.B,s.imgB]]){i.alt='';i.decoding='async';i.loading='lazy';i.src=src;i.draggable=false}
    const r=make('div');r.append(s.A,s.B);const c=make('div','jx-two');c.append(make('b','',s.a.tag),make('b','',s.b.tag));e.append(r,c);e.classList.toggle('odd',s.jump>=OUT);s.ratio=s.a.t.ratio||16/9;
  }
  seams.replaceChildren(...X.seams.map(s=>s.el));
}
function laySeams(){
  const W=innerWidth-X.D-44,n=X.seams.length;if(!n){seams.style.height='';return}const r=X.seams[0].ratio,H=X.H-TOPH-10;let c=1;for(;c<8;c++){const w=(W-(c-1)*16)/c;if(Math.ceil(n/c)*(w/2/r+27)<=H)break;if((W-c*16)/(c+1)<244)break}
  const w=Math.min((W-(c-1)*16)/c,X.D*1.7),h=w/2/r+27,rows=Math.ceil(n/c),used=c*w+(Math.min(c,n)-1)*16,x0=Math.max(0,(W-used)/2),y0=TOPH+4+Math.max(0,(H-rows*h)/2);
  X.seams.forEach((s,i)=>{s.x=x0+i%c*(w+16);s.y=y0+Math.floor(i/c)*h;s.w=w;s.h=h;s.el.style.cssText=`left:${s.x.toFixed(1)}px;top:${s.y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;--r:${r}`});
  seams.style.height=Math.max(X.H,y0+rows*h+10)+'px';
}
function frameTo(c,img,w,h){const g=sheet_(c,w,h),put=()=>{if(img.naturalWidth)g.drawImage(img,0,0,c.width,c.height)};if(img.complete)put();else{img.loading='eager';img.addEventListener('load',put,{once:true})}}
function lookSeam(s,still_y){
  if(!s)return show_();X.seam?.el.classList.remove('now');X.seam=s;s.el.classList.add('now');point(s.a,s.b);
  if(!still_y){const v=wall.scrollTop;if(s.y-TOPH-6<v)wall.scrollTop=s.y-TOPH-6;else if(s.y+s.h+8>v+X.H)wall.scrollTop=s.y+s.h+8-X.H}showSeam();
}
function showSeam(){
  const s=X.seam;tFace.setAttribute('aria-pressed','false');tSeam.setAttribute('aria-pressed','true');tBack.hidden=true;aNo.hidden=aWipe.hidden=aOk.hidden=aRef.hidden=line.hidden=true;aOpen.firstChild.textContent="Play cut";aOpen.title="Play a second on each side of the cut (Return)";aBlink.disabled=aOpen.disabled=!s;more.replaceChildren();more.key='';curI.replaceChildren();curI.key='';
  if(!s){whoB.textContent='';whoS.textContent=X.state==='working'?"Checking shots":'';return}
  const w=Math.min(X.D-18,(X.H-TOPH*2)/2*s.ratio),h=w/s.ratio;frameTo(refC,s.A,w,h);frameTo(curC,s.B,w,h);for(const c of [refC,curC]){c.style.width=w+'px';c.style.height=h+'px';c.f=null}
  refN.textContent=s.a.tag;refS.textContent=s.a.title||'';curN.textContent=s.b.tag;curS.textContent=s.b.title||'';whoB.textContent=s.a.tag+" "+s.b.tag;whoS.textContent='';
}
function mode(m,quick){
  if(!X||m===X.mode&&!quick)return;if(going!=='wall')return;finish();blink(false);tip.hidden=true;const from=X.mode;X.mode=m;d.dataset.mode=m;note();if(m==='face')long();
  if(m==='seam'){buildSeams();laySeams();long();const t=X.at?.shot;X.top=wall.scrollTop;wall.scrollTop=0;refN.classList.remove('none');lookSeam(X.seams.find(s=>s.b===t)||X.seams.find(s=>s.a===t)||X.seam||X.seams[0])}
  else{wall.scrollTop=X.top||0;refS.textContent=X.o.frameOnly?"Reference frame":"Reference";const s=X.seam,T=X.at&&(X.at.shot===s?.b||X.at.shot===s?.a)?X.at:X.order.find(T=>T.shot===s?.b)||X.order.find(T=>T.shot===s?.a);if(X.order.length)look_(T||X.at||X.order[0],T===X.at?X.face:undefined);else show_();if(quick)return}
  if(from===m)return;
  
  const list=[],gone=[];for(const s of X.seams||[]){const y=s.y-(m==='seam'?wall.scrollTop:X.seamTop||0);if(y>X.H||y<-s.h)continue;for(const [t,i] of [[s.a,0],[s.b,1]]){const T=X.order.find(T=>T.shot===t&&T.rep.head&&inView(T)&&!gone.includes(T));if(!T)continue;gone.push(T);const r=wall.getBoundingClientRect(),hh=s.w/2/s.ratio;list.push(...leg(T,T.rep,{r:[r.left+s.x+i*s.w/2,y,s.w/2,hh]},{only:true,src:T.rep.mini}))}}
  if(m==='seam')X.seamTop=wall.scrollTop;
  if(m==='seam')send(list,()=>{},{from:1,back:true,response:.36});else{for(const T of gone)T.el.classList.remove('in');send(list,()=>{for(const T of X.order)if(T.seen)T.el.classList.add('in')},{response:.36})}
}
function walkSeam(dx,dy){const L=X.seams,i=L.indexOf(X.seam);if(dx)return lookSeam(L[clamp(i+dx,0,L.length-1)]);const s=X.seam,y=[...new Set(L.map(t=>t.y))],k=y.indexOf(s?.y)+dy;if(y[k]!==undefined)lookSeam(L.filter(t=>t.y===y[k]).reduce((a,b)=>Math.abs(b.x-s.x)<Math.abs(a.x-s.x)?b:a))}

function openSeam(){
  const s=X.seam;if(!s||going!=='wall')return;blink(false);const o=X.o,x=X,A=s.a.t,B=s.b.t,va=A.solo.v,vb=B.solo.v;going='shot';pin(false);X.back={seam:s};o.S.started=true;
  const len=isFinite(va.duration)&&va.duration||A.dur||0, ta=len?Math.min(s.ta,len):s.ta, end=()=>A===B?s.tb+1:isFinite(va.duration)&&va.duration||ta+.04, cut=o.cut(A.k,{play:false,at:Math.max(.055,ta-1),quiet:true}).catch(()=>{});
  o.stage.classList.add('jx-hold');o.frameRect(A);if(A!==B){o.frameRect(B);vb.preload='auto';if(vb.readyState<1)vb.load();void cue(vb,0).catch(()=>{})}
  const c=still_(s.A.naturalWidth?s.A:null)||make('canvas');cut.then(()=>{if(va.readyState>1&&c.width>1)melt(c,va,120)});
  after=()=>void splice(o,A,B,end);
  const run=pend=()=>{if(pend!==run)return;pend=null;if(X!==x||going!=='shot')return;const r=box4(s.A);d.classList.add('off');s.el.classList.add('lent');
  send([{src:c,a:{r:o.frameRect(A)},b:{r}}],async far=>{s.el.classList.remove('lent');if(far){d.classList.remove('off');after=null;going='wall';pin(true);return}await Promise.race([cut,wait(1500)]);if(X===x)return home()},{from:1,back:true,response:.44})};
  if(calm()||document.hidden)run();else requestAnimationFrame(()=>requestAnimationFrame(run));
}
async function splice(o,A,B,end){
  const va=A.solo.v,vb=B.solo.v,mine=splice.id=(splice.id||0)+1,off=()=>mine!==splice.id||room||current!==o, loop_=()=>{va.loop=o.S.loop==='one'||o.S.loop==='auto'&&va.duration<=15.5};
  va.loop=false;B.fresh=false;B.pane?.classList.remove('fresh');await va.play().catch(()=>{});
  if(A===B){const go=()=>{if(off()||va.paused)return;if(va.currentTime>=end())return o.pause();requestAnimationFrame(go)};return go()} 
  const go=()=>{if(off()||o.S.k!==A.k)return loop_();va.loop=false;if(!va.ended&&va.currentTime<end()-.03){if(va.paused)return loop_();return void requestAnimationFrame(go)}
    void o.cut(B.k,{play:true,at:0,quiet:true}).then(()=>{loop_();const stop=()=>{if(off()||o.S.k!==B.k||vb.paused)return;if(vb.currentTime>=Math.min(1,(vb.duration||9)-.06)){o.pause();return}requestAnimationFrame(stop)};stop()})};go();
}
function backSeam(shot,s){
  const o=X.o,t=o.takes[o.S.k],img=nowShot()===s.a?s.A:s.B;if(!shot)return;s.el.classList.add('lent');const go=()=>{const c=shot;if(img.naturalWidth)melt(c,img,150)};img.loading='eager';img.complete?go():img.addEventListener('load',go,{once:true});
  send([{src:shot,a:{r:o.frameRect(t)},b:{r:box4(img)}}],x=>{s.el.classList.remove('lent');return x?undefined:home()},{response:.42});
}
function outSeams(){
  const o=X.o,t=o.takes[o.S.k],here=nowShot(),shot=still_(o.now?.()),list=[];for(const h of air)h.turn(false);
  for(const s of X.seams){const y=s.y-wall.scrollTop;if(y>X.H||y<-s.h)continue;for(const [i,q] of [[s.A,s.a],[s.B,s.b]])if(i.naturalWidth&&q!==here)list.push({src:i,a:segOf(q),b:{r:box4(i)},wait:.3*(1-y/X.H)*.9,fade:[.2,1]})}
  if(shot)list.push({src:shot,a:{r:o.frameRect(t)},b:segOf(here||{t}),fade:[1.6,0]});send(list,x=>x?undefined:home(),{from:1,back:true,response:.4});if(!air.size)home();
}


d.addEventListener('cancel',e=>e.preventDefault());
d.addEventListener('close',()=>{if(room===d)leave()});
d.addEventListener('keydown',e=>{
  if(!X||e.metaKey||e.ctrlKey||e.altKey||e.target.closest('input,textarea'))return;const did=f=>{e.preventDefault();e.stopPropagation();f?.()};
  const quit=e.key==='Escape'||e.code==='KeyL';if(quit)return did(()=>{if(e.repeat)return;if(hand)return drop_({type:'cancel'});turn()}); 
  if(going==='shot'&&e.code==='Space'&&X.back?.T)return did(()=>{after=()=>X.o.toggle()}); 
  if(going!=='wall')return did();
  const m={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.code];
  if(m)return did(()=>{if(X.mode==='seam')return walkSeam(...m);if(e.shiftKey&&m[0]&&X.at){const L=X.at.list;return look_(X.at,L[clamp(L.indexOf(X.face)+m[0],0,L.length-1)])}walk(...m)});
  if(e.code==='Space')return did(()=>{if(!e.repeat)blink(true)});
  if(e.repeat)return did();
  if(e.key==='Enter'&&!e.target.closest('button'))return did(()=>open());
  if(e.key==='?'||e.key==="?")return did(keys);
  const f={KeyB:()=>X.mode==='face'&&backdrop(),KeyJ:()=>!X.o.real&&mode(X.mode==='seam'?'face':'seam')}[e.code]||X.mode==='face'&&{KeyD:()=>mark(),KeyF:meant,KeyR:()=>X.at&&crown(X.at,X.face),Backspace:erase,Delete:erase}[e.code];if(f)did(f);
});
d.addEventListener('keyup',e=>{if(e.code==='Space'){if(!e.target.closest('input,textarea'))e.preventDefault();blink(false)}});
addEventListener('blur',()=>blink(false));
let sizing=0;addEventListener('resize',()=>{if(room!==d||!X)return;cancelAnimationFrame(sizing);sizing=requestAnimationFrame(()=>{if(room!==d)return;lay();if(X.mode==='seam')lookSeam(X.seam);else if(X.at)look_(X.at,X.face);else show_()})});

const dTop=btn("Continuity",()=>current&&come(current),'plain jx-go'), dBig=btn("Continuity",()=>V&&come(V.o),'plain');dTop.hidden=dBig.hidden=true;dTop.title=dBig.title="Compare faces across images (L)";
vPair.before(dBig);
const doors=()=>{if(!dTop.isConnected)pureBtn.before(dTop);dTop.hidden=!(current&&!current.stage&&current.jxCan);dBig.hidden=!(current?.jxCan&&!current.stage)};
plug({name:"Continuity",
  card(o){
    if(study)return;
    void can.then(c=>{
      if(!c.lineup||!o.stage&&(c.lineup!=="face"||frames_(o).length<2))return;o.jxCan=true;o.frameOnly=c.lineup==='frame';if(!o.stage)return doors();
      const b=btn('',()=>come(o),'cell');b.append(icon('M10 3.2a3.3 3.3 0 100 6.6 3.3 3.3 0 000-6.6zM4 17c.4-3.4 2.9-5.2 6-5.2s5.6 1.8 6 5.2','M3.2 5v3.4M16.8 5v3.4'),make('small','',"Continuity"));b.title=c.lineup==='frame'?"Compare frames and cuts across shots (L)":"Compare faces across shots (L)";b.classList.add('jx-go');o.side.append(b)});
  },
  show:doors,
  hide(o){if(o.jx?.away)o.jx.away=false},
  keys:o=>o.jxCan?[["Compare",[['L',"Continuity"]]],...(room===d?[["Continuity",[["Space",o.frameOnly?"Hold Space to blink against the reference frame":"Hold to blink against reference"],['⇧ ← →',"Other frames from this shot"],['D',"Mismatch"],['F',"Intentional"],['R',o.frameOnly?"Set reference":"Use as reference"],...(o.frameOnly?[]:[['B',"Context"]]),...(o.stage?[['J',"Cuts"]]:[])]]]:[])]:[],
  key(e,o){
    if(!o.jxCan||e.shiftKey)return false;
    if(e.code==='KeyL'){if(!e.repeat)come(o);return true}
    if(e.key==='Escape'&&o.stage&&o.jx?.back&&(o.jx.back.seam?[o.jx.back.seam.a.t.k,o.jx.back.seam.b.t.k].includes(o.S.k):o.jx.back.k===o.S.k)){come(o);return true}
    return false;
  }});
}
/* Keep In and Out per clip on this card. Only an explicit action writes to the existing draft. */
{
  const canSelect=o=>current===o&&o.S.mode==='one'&&!o.S.joined&&!o.stage.matches('.vs-editing,.jx-hold')
    &&!o.el.classList.contains('hear-on')&&!room&&!document.body.classList.contains('inroom')&&!dialog.open;
  const complete=r=>r?.a!=null&&r.b!=null;
  function rangePanel(o){
    const ranges=new Map(),trigger=btn('',()=>open(panel.hidden),'knob range-toggle');
    const panel=make('div','range-panel'),head=make('div','range-head'),status=make('span','range-status');
    panel.id='range-panel-'+o.index;panel.hidden=true;panel.setAttribute('role','group');panel.setAttribute('aria-label',"Review range");
    status.setAttribute('role','status');
    trigger.hidden=true;trigger.setAttribute('aria-controls',panel.id);trigger.setAttribute('aria-expanded','false');
    trigger.append(icon('M6.5 3.5H3v13h3.5M13.5 3.5H17v13h-3.5M8 7l5 3-5 3z'),make('span','',"Looping"));
    o.tools.prepend(trigger,panel);
    let take=null,r=null,looping=null,raf=0;
    const band=make('div','range-band'),strip=make('i');band.append(strip);band.setAttribute('aria-hidden','true');
    const control=(label,key,go,cls)=>{
      const b=btn(label,()=>{if(canSelect(o)&&!busy)go()},'range-'+cls);
      b.title=key?`${label} (${key})`:label;b.setAttribute('aria-label',label);
      if(key)b.setAttribute('aria-keyshortcuts',key);return b;
    };
    const close=control("Close range controls",'Escape',()=>open(false),'close');
    close.replaceChildren(icon('M5 5l10 10m0-10L5 15'));
    head.append(make('strong','',"Review range"),status,close);
    const points=make('div','range-points'),actions=make('div','range-actions');
    const times={};
    for(const [edge,label,jump,key] of [['a',"Set In","Go to In",'I'],['b',"Set Out","Go to Out",'O']]){
      const pair=make('div','range-pair'),set=control(label,key,()=>point(edge),'set');
      set.prepend(make('kbd','',key));
      const time=times[edge]=control(jump,'',()=>{end();o.pause();o.seek(r[edge])},'time');
      pair.append(set,time);points.append(pair);
    }
    const clear=control("Clear",'X',reset,'clear'),loop=control("Loop",'U',toggleLoop,'loop'),note=control("Add to notes",'Shift+M',append,'write');
    note.hidden=!!look;note.title="Add this range to notes (⇧ M)";clear.title="Clear In and Out (X)";
    loop.prepend(icon('M3 9V7a2 2 0 0 1 2-2h10m-2.5-2.5L15 5l-2.5 2.5M17 11v2a2 2 0 0 1-2 2H5m2.5-2.5L5 15l2.5 2.5'));
    actions.append(clear,loop,note);panel.append(head,points,actions);
    for(const el of [trigger,panel]){
      el.addEventListener('pointerdown',e=>e.stopPropagation());
      // Release pointer focus so Space controls playback. Keep focus for keyboard navigation.
      el.addEventListener('click',e=>{if(e.detail){e.target.closest('button')?.blur();trigger.blur()}});
    }
    panel.addEventListener('wheel',e=>e.stopPropagation(),{passive:true});
    function open(on,message){
      if(on&&(!canSelect(o)||busy))return;
      const focused=panel.contains(document.activeElement);
      panel.hidden=!on;trigger.setAttribute('aria-expanded',String(on));
      if(on)render(message);
      else{trigger.classList.toggle('lit',!!r);if(focused)trigger.focus({preventScroll:true})}
    }
    function render(message){
      const both=complete(r),on=!!looping;
      trigger.title=on?"Looping range. Press U to stop.":"Review range (I for In, O for Out)";
      trigger.setAttribute('aria-label',trigger.title);
      trigger.classList.toggle('lit',!!r||!panel.hidden);trigger.classList.toggle('range-running',on);
      loop.setAttribute('aria-pressed',String(on));loop.lastChild.data=on?"Stop":"Loop";
      loop.title=on?"Stop looping (U)":"Loop from In to Out (U)";loop.setAttribute('aria-label',on?"Stop looping":"Loop range");
      clear.disabled=!r;loop.disabled=note.disabled=!both;
      status.textContent=message||(both?`Duration ${clock(r.b-r.a)}`:r?.a!=null?"Set an Out point":r?"Set an In point":'');
      for(const key of ['a','b']){
        const b=times[key],x=r?.[key];b.disabled=x==null;b.textContent=x==null?'--:--.--':clock(x);
        b.setAttribute('aria-label',b.title+(x==null?'':' '+clock(x)));
      }
      const d=take?.solo.v.duration||take?.dur;
      if(!d||!r||!canSelect(o)){band.remove();return}
      if(band.parentNode!==take.seg)take.ticks.before(band);
      const a=r.a??r.b,b=r.b??r.a;
      strip.style.left=(a/d*100)+'%';strip.style.width=((b-a)/d*100)+'%';
      band.classList.toggle('range-in',r.a!=null);band.classList.toggle('range-out',r.b!=null);band.classList.toggle('range-live',on);
    }
    function sync(){
      const next=canSelect(o)?o.takes[o.S.k]:null;
      if(next===take)return;
      open(false);end();take=next;r=ranges.get(take)||null;trigger.hidden=!take;render();
    }
    function point(edge){
      sync();if(!take||o.S.hold)return;
      const v=take.solo.v;
      if(v.error)return;
      // Use the player clock. WebKit can still report the previous position during a frame step.
      let x=v.paused&&(v.seeking||v.repainting)&&v.want!=null?v.want:o.time();
      if(!v.paused)x=shownAt(v)??x;
      x=clamp(x,0,v.duration||take.dur||x);
      if(take.fresh)o.seek(x);
      const next={...r,[edge]:x};
      if(complete(next)&&(next.a>=next.b||clock(next.a)===clock(next.b)))
        return open(true,edge==='a'?"In must precede Out":"Out must follow In");
      end();ranges.set(take,r=next);open(true);
    }
    function reset(){
      end();ranges.delete(take);r=null;open(false);render();
    }
    // Only loop the selected clip. Yield to scrubbing, stepping or following a mark outside the range.
    const owns=v=>v===looping&&canSelect(o)&&take===o.takes[o.S.k]&&!o.S.hold;
    function end(){
      if(!looping)return;
      cancelAnimationFrame(raf);raf=0;looping=null;o.useCustomLoop(null);render();
    }
    const rewind=v=>{if(!v.paused&&!v.seeking&&v.currentTime>=r.b)jumpTo(v,r.a)};
    function tick(){
      raf=0;const v=looping;
      if(!v||!owns(v))return end();
      if(v.paused)return;
      rewind(v);
      raf=requestAnimationFrame(tick);
    }
    function media(e){
      const v=e.target;
      if(v!==take?.solo.v)return;
      if(e.type==='loadedmetadata'){if(r)render();return}
      if(!looping)return;
      if(!owns(v)||e.type==='error')return end();
      if(e.type==='seeking'){
        const x=v.want??v.currentTime;
        if(x<r.a-.002||x>r.b+.002)end();
      }else if(e.type==='ended'&&v.ended){
        jumpTo(v,r.a);v.play().catch(()=>{if(owns(v))end()});
      }else if(e.type==='play'||e.type==='timeupdate'){
        if(!raf&&!v.paused)tick();else if(document.hidden)rewind(v);
      }
    }
    for(const evt of ['loadedmetadata','error','play','timeupdate','seeking','ended'])o.screen.addEventListener(evt,media,true);
    function toggleLoop(){
      if(looping){end();o.pause();return}
      if(!complete(r))return open(true);
      const v=take.solo.v;if(v.error||o.S.hold)return;
      looping=v;o.useCustomLoop(v);open(false);render();
      o.seek(r.a);if(!o.playing())o.toggle();
      if(!raf&&!v.paused)tick();
    }
    function append(){
      if(look||o.ta.readOnly||busy||!complete(r))return open(true);
      end();open(false);o.pause();
      const label=take.solo.name+' '+clock(r.a),old=noteAt(o,label),text=o.ta.value;
      // Keep the [clip timecode] anchor. Append to an existing note on that frame to avoid overlapping marks.
      const shots=take.shots;
      const a=shots&&(shots.findIndex(s=>r.a<s.b-.004)+1||shots.length);
      const b=shots&&Math.max(a,shots.findIndex(s=>r.b<=s.b+.0005)+1||shots.length);
      const part=`to ${clock(r.b)}`+(!a?'':a===b?` (shot ${a})`:` (shots ${a}–${b})`);
      if(!old)write(o,text+(text&&!text.endsWith('\n')?'\n':'')+"["+label+"] "+part+' ');
      else{
        const sep=/\s/.test(text[old.b-1])?'':old.text?", ":' ';
        // The language switch converts the timestamp anchor and preserves the original note body.
        const same=[...old.text.matchAll(/(?:至|\bto) (\d+:\d\d\.\d\d)\b/g)].some(m=>m[1]===clock(r.b));
        const extra=same?'':sep+part+' ';
        if(extra)write(o,text.slice(0,old.b)+extra+text.slice(old.b));
        else o.ta.focus({preventScroll:true});
        const pos=old.b+extra.length;o.ta.setSelectionRange(pos,pos);
      }
    }
    const outside=e=>{
      if(e.target.closest('.tick,.slot'))end();
      if(!panel.hidden&&!panel.contains(e.target)&&!o.tools.contains(e.target)&&!o.film.contains(e.target))open(false);
    };
    o.ta.addEventListener('focus',()=>{if(!panel.hidden)open(false)});
    o.film.addEventListener('click',e=>{if(e.target.closest('.tick'))end()},true);
    const monitor=new MutationObserver(sync);
    return {
      
      stopLoop:end,
      snapshot(){return o.takes.map(t=>ranges.get(t)).map((x,i)=>x?[i,x.a??null,x.b??null]:null).filter(Boolean)},
      restore(list){
        if(!Array.isArray(list))return;
        const valid=x=>x===null||Number.isFinite(x)&&x>=0;
        for(const item of list){
          if(!Array.isArray(item))continue;
          const [i,a,b]=item,t=o.takes[i];
          if(!Number.isInteger(i)||!t||!valid(a)||!valid(b)||a===null&&b===null||a!=null&&b!=null&&a>=b)continue;
          ranges.set(t,{a,b});
        }
        if(take){r=ranges.get(take)||null;render()}
      },
      show(){
        for(const el of [document.body,o.el,o.stage,o.row])monitor.observe(el,{attributeFilter:['class','data-mode','data-k']});
        if(o.takes.some(t=>t.join))monitor.observe(one('.lens',o.screen),{subtree:true,attributeFilter:['class']});
        monitor.observe(dialog,{attributeFilter:['open']});
        document.addEventListener('pointerdown',outside,true);sync();
      },
      hide(){monitor.disconnect();document.removeEventListener('pointerdown',outside,true);sync()},
      key(e){
        if(!canSelect(o)||e.repeat||e.keyCode===229||e.target.closest('audio,dialog')||document.body.classList.contains('reading'))return;
        if(e.key==='Escape'&&!panel.hidden){open(false);return true}
        const run=e.shiftKey?(e.code==='KeyM'&&!look&&append):({KeyI:()=>point('a'),KeyO:()=>point('b'),KeyU:toggleLoop,KeyX:reset})[e.code];
        if(run){sync();run();return true}
      }
    };
  }
  plug({name:"Range",
    card(o){if(o.stage&&!study)o.rangePanel=rangePanel(o)},
    show(o){o.rangePanel?.show()},hide(o){o.rangePanel?.hide()},
    key(e,o){return o.rangePanel?.key(e)},
    keys(o){return !o.rangePanel||!canSelect(o)?[]:[["Range",[['I / O',"Set In and Out"],['U',"Start or stop looping"],['X',"Clear range"],...(look?[]:[['⇧ M',"Add range to notes"]])]]]}
  });
}

const stills=(()=>{
  const RED='#ff4b32', STAMP=/^(.+) (\d+):(\d\d)\.(\d\d)$/;
  const clipsOf=o=>(o.takes||[]).flatMap(t=>[t.solo,t.join].filter(Boolean).map(c=>({t,c})));

  
  function notes(o){
    const s=o.ta.value, cuts=[...s.matchAll(/[【\[]([^【】\[\]\n]+)[】\]]/g)].filter(m=>!m.index||s[m.index-1]==='\n'||STAMP.test(m[1]));
    const clips=clipsOf(o), out=[], lead=s.slice(0,cuts[0]?.index??s.length).trim();
    if(lead)out.push({kind:'all',head:'',text:lead,circles:[]});
    cuts.forEach((m,i)=>{
      const head=m[1], body=s.slice(m.index+m[0].length,cuts[i+1]?.index??s.length).trim(), st=STAMP.exec(head);
      const rings=o.inks.filter(k=>(k.w===head||k.p===head)&&s.includes(k.say)); 
      const n={head,body,kind:'other',circles:[...body.matchAll(/[［{]((?:圈|划线|接戏|circle|line|continuity)[：:][^］}]*)[］}]/g)].map(x=>x[1]),text:body.replace(/(?:［[^］]*］|\{(?:circle|line|continuity):[^}]*\})[ \t]*/g,'').trim(),
        ink:rings.length>1?{...rings[0],s:rings.flatMap(k=>k.s)}:rings[0]};
      const at=st&&clips.find(x=>x.c.name===st[1]), pic=!st&&o.pics?.find(p=>p.label===head), shot=!st&&clips.find(x=>x.c.name===head);
      if(st)Object.assign(n,{kind:at?'time':'sound',name:st[1],sec:Number(st[2])*60+Number(st[3])+Number(st[4])/100},at);
      else if(pic)Object.assign(n,{kind:'pic',pic});
      else if(shot)Object.assign(n,{kind:'shot'},shot);
      else if(head.includes(' · '))n.kind='line';
      out.push(n);
    });
    return out;
  }

  
  
  const seen=new Map(); 
  function remember(o){
    for(const n of notes(o)){
      if(n.kind!=='time')continue;const key=o.key+'|'+n.head, v=n.c.v;
      if(seen.has(key)||!v.paused||v.seeking||v.readyState<2||clock(secOf(v))!==clock(n.sec))continue;
      const p=shownAt(v);seen.set(key,p===undefined?{x:v.currentTime}:{x:p,pts:true});
    }
  }
  function frameNo(o,n,f){
    const g=gridOf({fps:f,at:n.c?.at}), e=seen.get(o.key+'|'+n.head);if(e)return e.pts?g.near(e.x):g.n(e.x);
    if(n.ink?.t!==undefined&&clock(n.ink.t)===clock(n.sec))return g.n(n.ink.t);
    return g.n(n.sec+.0049); 
  }

  
  const queue=[], lanes=[0,1,2].map(()=>({v:null,src:'',busy:false}));
  const grab=(src,at,f)=>new Promise((ok,bad)=>{queue.push({src,at,f,ok,bad});lanes.forEach(pump)});
  
  const drawn=(v,at,f,ms)=>{
    if(!v.requestVideoFrameCallback)return ()=>wait(90).then(()=>true);
    let done;const got=new Promise(ok=>{done=ok});
    const ask_=()=>v.requestVideoFrameCallback((now,m)=>{v.told=true;if(m.mediaTime<=at+.001&&m.mediaTime>at-1.1/f)done(true);else ask_()});ask_();
    return ()=>Promise.race([got,wait(ms).then(()=>false)]);
  };
  let pause=0; 
  async function pump(l){
    if(l.busy)return;l.busy=true;await null;
    while(queue.length){
      let i=queue.findIndex(j=>j.src===l.src);
      if(i<0)i=Math.max(0,queue.findIndex(j=>!lanes.some(x=>x!==l&&x.busy&&x.src===j.src)));
      const j=queue.splice(i,1)[0];
      try{
        let v=l.v;
        if(!v){v=l.v=make('video');v.muted=true;v.playsInline=true;v.preload='auto';v.style.cssText='position:fixed;left:-9px;top:0;width:2px;height:2px;opacity:0;pointer-events:none';document.body.append(v)}
        let first=null;
        if(l.src!==j.src){l.src=j.src;v.told=false;first=drawn(v,j.at,j.f,500);v.src=j.src;await until(v,'loadedmetadata',8000)}else if(pause)await wait(pause);
        const at=clamp(j.at,0,Math.max(0,v.duration-.001));
        let right=false;
        for(let n=0;n<3&&!right;n++){
          const here=first||drawn(v,at,j.f,260);first=null;
          if(Math.abs(v.currentTime-at)>.0005){v.currentTime=at;await until(v,'seeked',5000)}
          if(v.readyState<2)await until(v,'loadeddata',4000);
          right=await here();if(right)break;
          pause=40;await wait(50);v.currentTime=at>2/j.f?at-2/j.f:at+2/j.f;await until(v,'seeked',5000);await wait(50);
        }
        if(!right&&v.told)throw Error("Could not verify the frame"); 
        const c=make('canvas');c.width=v.videoWidth;c.height=v.videoHeight;if(!c.width)throw Error("Missing picture");
        c.getContext('2d').drawImage(v,0,0);j.ok(c);
      }catch(e){l.src='';j.bad(e)}
    }
    if(l.v){l.v.removeAttribute('src');l.v.load();l.v.remove();l.v=null}l.src='';l.busy=false;
    if(queue.length)void pump(l);
  }
  const image=src=>new Promise((ok,bad)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=()=>bad(Error("Image unavailable"));im.src=src});

  
  
  function redline(g,strokes,W,H,width,ox=0,oy=0,s=1){
    g.fillStyle=RED;g.shadowColor='rgba(0,0,0,.5)';g.shadowBlur=2;
    for(const k of strokes)if(k.length>1)g.fill(new Path2D(brush(k.map(p=>[(p[0]*W-ox)*s,(p[1]*H-oy)*s]),width)));
  }
  
  const toURL=c=>{
    for(const q of [.86,.7,.5]){const u=c.toDataURL('image/jpeg',q);if(u.length<=4e6)return u}
    throw Error("Image too large");
  };
  const nib=w=>clamp(w/210,3.4,8); 
  const canvas=(w,h)=>{const c=make('canvas');c.width=Math.max(2,Math.round(w));c.height=Math.max(2,Math.round(h));const g=c.getContext('2d');g.imageSmoothingQuality='high';return [c,g]};
  async function compose(src,W,H,strokes,bold=1){
    const k=Math.min(1,1280/Math.max(W,H)), [c,g]=canvas(W*k,H*k);
    g.drawImage(src,0,0,c.width,c.height);
    if(strokes)redline(g,strokes,c.width,c.height,nib(c.width)*bold);
    const out={main:toURL(c),crop:null};
    if(!strokes)return out;
    const pts=strokes.flat(), X=pts.map(p=>p[0]), Y=pts.map(p=>p[1]);
    
    const side=(a,b,px)=>{const w=Math.min(1,Math.max(b-a,Math.min(.16,96/px))*1.4);return [clamp((a+b)/2-w/2,0,1-w),w]};
    const [x,bw]=side(Math.min(...X),Math.max(...X),W), [y,bh]=side(Math.min(...Y),Math.max(...Y),H);
    if(bw*bh>.85)return out; 
    const sx=x*W, sy=y*H, sw=bw*W, sh=bh*H, L=Math.max(sw,sh), s=Math.min(1280/L,clamp(640/L,1,3)), [d,h]=canvas(sw*s,sh*s);
    h.drawImage(src,sx,sy,sw,sh,0,0,d.width,d.height);
    redline(h,strokes,W,H,nib(d.width)*bold,sx,sy,s);
    out.crop=toURL(d);return out;
  }
  const made=new Map(); 
  async function picture(o,n,bold=1){ 
    const strokes=n.ink?.s?.length?n.ink.s:null;
    let src, at, f;
    if(n.kind==='time'){await clipInfo(n.c);f=n.c.fps||24;src=srcOf(n.c.v);const g=gridOf(n.c), k=frameNo(o,n,f);at=g.at(k)+g.gap(k)/2;f=1/g.gap(k)}
    else if(n.kind==='pic')src=n.pic.full;
    else return null;
    const key=[src,at?.toFixed(4)||'',JSON.stringify(strokes),bold].join('|');
    let p=made.get(key);
    if(!p){
      p=(async()=>{
        if(at===undefined){const im=await image(src).catch(()=>image(n.pic.src));return compose(im,im.naturalWidth,im.naturalHeight,strokes,bold)}
        const c=await grab(src,at,f);return compose(c,c.width,c.height,strokes,bold);
      })();
      made.set(key,p);p.catch(()=>made.delete(key));
      if(made.size>80)made.delete(made.keys().next().value);
    }
    return p;
  }

  
  const wants=o=>{const got=new Set();return notes(o).filter(n=>(n.kind==='time'||n.kind==='pic'&&n.ink)&&!got.has(n.head)&&got.add(n.head))};

  
  const idle=()=>new Promise(ok=>window.requestIdleCallback?requestIdleCallback(ok,{timeout:600}):setTimeout(ok,40));
  function later(o,ms=700){
    clearTimeout(o.stillTimer);o.stillTimer=setTimeout(async()=>{
      if(look||document.hidden||!(await can).frames)return;
      for(const n of wants(o)){if(o.playing?.())return later(o,1500);await idle();await picture(o,n).catch(()=>{})} 
    },ms);
  }

  plug({name:"Attachments",
    card(o){const cues=o.cues;o.cues=()=>{cues?.();remember(o);later(o)}},
    async pack(rows,data){
      if(!(await can).frames)return;
      let open=true;const end=performance.now()+2200, jobs=[]; 
      rows.forEach((o,i)=>{
        remember(o);const slots=[];
        wants(o).forEach((n,j)=>jobs.push(async()=>{
          const img=await picture(o,n);if(!open)return;
          const send=(url,more)=>ask('frame',{card:o.id,crew:o.crew,clip:n.kind==='time'?n.name:n.head,t:n.kind==='time'?n.sec:null,jpeg:url,...more},Math.max(300,end-performance.now())).then(x=>x.file);
          const e={mark:n.head,file:await send(img.main,{circle:!!n.ink})};
          if(img.crop)try{e.crop=await send(img.crop,{circle:true,crop:true})}catch(x){}
          if(!open)return; 
          slots[j]=e;data[i].frames=slots.filter(Boolean);
        }));
      });
      const run=async()=>{while(open&&jobs.length&&performance.now()<end)await jobs.shift()().catch(e=>console.warn("Attachments",e.message))};
      await Promise.race([Promise.all(Array.from({length:6},run)),wait(end-performance.now())]);
      open=false;
    },
  });
  return {notes,picture,frameNo,remember,clipsOf};
})();

/* ==========================================================================
   Folder mode: language switch, live updates and the agent's replies
   ========================================================================== */
{
  const zh=document.documentElement.lang.startsWith('zh'), other=zh?'en':'zh';
  // Reconcile only the generated anchors of a draft when its display language changes.
  // Do not translate the director's prose, names or ink descriptions.
  const cn=String.fromCharCode, frame=cn(0x56fe)+' ',ref=cn(0x5bf9,0x7167)+' · ';
  const words=[['Keep',cn(0x901a,0x8fc7)],['Tweak',cn(0x5fae,0x8c03)],['Retake',cn(0x91cd,0x62cd)]];
  function resume(o){
    if(!o.ta.value||look||o.sent&&!get(o.draft))return;
    const card=all('.card',doc).find(c=>c.dataset.id===o.id);
    const text=o.ta.value, images=new Map();
    for(const p of o.pics){
      const s=p.label;
      const otherLabel=zh?s.replace(frame,'Frame ').replace(ref,'Ref · '):s.replace('Frame ',frame).replace('Ref · ',ref);
      images.set(otherLabel,s);images.set(s,s);
    }
    let v=text.split('\n').map(line=>{
      const m=/^[【\[]([^】\]\n]+)[】\]]([ \t]*)(.*)$/.exec(line);if(!m)return line;
      const label=images.get(m[1])||m[1];if(!isHead(o,label))return line;
      let rest=m[3];
      if(!images.has(label))for(const pair of words){
        const from=pair[zh?0:1], to=pair[zh?1:0];
        if(rest===from||rest.startsWith(from+': ')||rest.startsWith(from+cn(0xff1a))){
          rest=to+(rest===from?'':(zh?cn(0xff1a):': ')+rest.slice(from.length+1).trimStart());break;
        }
      }
      return (zh?cn(0x3010)+label+cn(0x3011):'['+label+']')+m[2]+rest;
    }).join('\n');
    for(const b of card?all('button.qbtn[data-fill]',card):[]){
      const from=zh?b.dataset.fill:b.dataset.fillZh,to=zh?b.dataset.fillZh:b.dataset.fill;
      if(from&&to&&(v===from||v.startsWith(from+'\n'))){v=to+v.slice(from.length);break}
    }
    if(text===v)return;
    const inks=o.inks.map(k=>({...k,...(images.has(k.p)?{p:images.get(k.p)}:{}),...(images.has(k.w)?{w:images.get(k.w)}:{})}));
    if(!set(o.draft,v))return;
    o.ta.value=v;o.option=picked(o);o.inks=inks;
    if(inks.length)set(o.key+'.ink',JSON.stringify(inks));
  }
  setTimeout(()=>{
    const name=other==='zh'?String.fromCharCode(0x4e2d,0x6587):'English';
    const b=btn(name,()=>{
      if(busy)return;
      if(items.some(o=>o.dirty))return say("Unsaved notes. Export them before switching languages.",false,true);
      if(!set(prefix+'lang',other))return location.replace(location.pathname+'?lang='+other);
      location.replace(location.pathname);
    },'plain');
    b.lang=other;topTools.append(b);
    archiveTop.href='notes.html?lang='+(zh?'zh':'en');
    if(!items.length){ // an empty folder is not "all watched"
      const box=one('.lobby',empty), h=box&&one('h1',box);if(!h)return;
      h.replaceWith(rise(make('h1'),"Nothing here yet"));one('p',box).textContent="Drop video or images into this folder. They show up on their own.";
    }
  },0);

  // New or changed files show up within a few seconds
  let stamp=null;
  const poll=async()=>{
    if(document.hidden||busy)return;
    try{const next=(await ask('stamp',undefined,4000)).stamp;if(stamp!==null&&next!==stamp)await check();stamp=next}catch(e){}
  };
  setTimeout(poll,0);setInterval(poll,2500);

  const says=n=>`Agent: ${n.reply||'Fixed'}`;
  // the coordinates of a circle are for the agent, not for the person who drew it
  const quote=(box,text)=>{const s=flat(text.replace(/(?:［[^］]*］|\{(?:circle|line)[^}]*\})\s*/g,''));one('span',box).textContent=s.length>140?s.slice(0,140)+'…':s};
  plug({name:'folder',
    // Clips rarely land all at once. Until someone touches the page or has notes on it, show what came in instead of asking.
    incoming(){if(!activeAt&&!document.hidden&&!pending().some(filled))location.reload()},
    card(o){
      resume(o);
      const was=one('.prior-quote',o.el);if(!was)return;
      quote(was,o.prior.text);
      // pictures and scripts have no old clip to line up with, so the replies go under the quote
      if(!o.takes?.length)void ask('prev',{id:o.id,version:o.version,clips:[]}).then(({done=[]})=>{for(const n of done)was.append(make('span','',says(n)+(done.length>1&&n.head?` (${n.head})`:'')))}).catch(()=>{});
    },
    quoted(L){
      // a shot that moved to a card of its own took its notes along
      const was=one('.bill .prior-quote',L.o.stage);
      if(was&&L.R.decision)quote(was,L.R.decision);else was?.remove();
      // what the agent said it changed, next to the note it answers
      for(const q of L.P.flatMap(p=>p.lines?p.lines.map(l=>l.q):p.q)){
        const head=q.label+(q.t===null?'':' '+clock(q.t)), d=(L.R.done||[]).find(n=>q.label?n.head===head:!n.head&&n.text.includes(q.text));
        if(d)q.reply=says(d);
      }
    }
  });
}

const NIGHT='_ct/standby.jpg';
const still=()=>{const im=new Image();im.onload=()=>shineTo(im);im.src=NIGHT};
plug({name:'wallpaper',backdrop:still});
const torch=(()=>{
  const box=make('div','night'), pic=make('i','pic_'), dark=make('i','dark');box.append(pic,dark);box.setAttribute('aria-hidden','true');pic.style.backgroundImage=`url("${NIGHT}")`;
  let X=null,Y=null;const put=()=>{dark.style.transform=`translate3d(${X.x.toFixed(1)}px,${Y.x.toFixed(1)}px,0)`};
  const home=()=>[innerWidth*.6,box.offsetHeight*.6];
  const move=(x,y,k)=>{X.go(x,k);Y.go(y,k)};
  return {box,on(){const [x,y]=home();X=spring(x,{response:.62,eps:.3,on:put});Y=spring(y,{response:.62,eps:.3,on:put});put()},
    to(e){if(!X||!box.isConnected||e.pointerType==='touch')return;const r=box.getBoundingClientRect();if(e.clientY>r.bottom){const [x,y]=home();move(x,y);return}move(e.clientX-r.left,e.clientY-r.top)},
    rest(){if(X&&box.isConnected)move(...home())}};
})();
document.addEventListener('pointermove',e=>{if(!current)torch.to(e)},{passive:true});
document.documentElement.addEventListener('pointerleave',()=>{if(!current)torch.rest()});
window.addEventListener('resize',()=>{if(!current)torch.rest()});

const PASS=/^(?:All good, keep going|Good, cut it in|Script approved|Use take \d+|都可以，往下走|顺，就这么接|这版剧本通过|用 ?\d+ ?号)$/, KEPT=/^[\[【][^\]】]*[\]】]\s*(?:Keep|通过)$/gm;
const callOf=text=>{const rest=text.replace(KEPT,'').trim();return !rest||PASS.test(rest)?'ok':verdictOf(rest)==='no'?'no':'so'};
function standby(){
  const got=items.length, box=make('div','lobby'), h=rise(make('h1'),got?"Notes saved":"All watched");
  const say_=make('p','',"New clips show up here on their own."), act=make('div','actions'), a=make('a','actionlink',"All notes");a.href="notes.html";
  let line='';const tell=btn("Copy a line for your agent",()=>navigator.clipboard.writeText(line).then(()=>{tell.textContent="Copied"},()=>{say_.textContent=line}),'plain');tell.hidden=true;
  act.append(tell,a);box.append(h,say_,act);
  
  if(got)void(async()=>{for(await wait(700);box.isConnected;await wait(2500))try{
    const {receipt}=await ask('latest');if(!receipt)return;
    const {status,read_with}=await ask('delivery/'+receipt), taken=status==='confirmed';
    line="I sent my notes. Read them and make the changes: "+read_with;tell.hidden=taken;
    say_.textContent=taken?"Your agent has them. New clips appear here on their own.":"Your agent hasn't picked them up yet. Let it know.";
    if(taken)return;
  }catch(e){}})();
  const last=[...new Map([...past].reverse().map(x=>[x.at+x.id,x])).values()].slice(0,8), log=make('ol','log');let day='';
  for(const x of last){
    const li=make('li'), g=sv('svg',{viewBox:'0 0 28 28',class:'mk','aria-hidden':'true'}), k=callOf(x.text), m=/^\d{4}-0?(\d+)-0?(\d+)\s+(\d\d:\d\d)/.exec(x.at), d=m?m[1]+"/"+m[2]+" ":'';
    li.dataset.call=k;for(const s of sign(k,14,14,10,10,x.text.length))g.append(sv('path',{d:brush(s,2.5)}));
    const t=btn('',()=>{const on=li.classList.toggle('open');t.setAttribute('aria-expanded',String(on))},'what');t.setAttribute('aria-expanded','false');t.append(make('span','',flat(x.text.replace(/(?:［[^］]*］|\{(?:circle|line)[^}]*\})\s*/g,''))));
    const at=make('time','',m?d+' '+m[3]:x.at);if(d!==day){li.classList.add('day');li.dataset.day=d;day=d}
    li.append(make('b','',nameplate(x.title||x.id)[0]),g,t,at);log.append(li);
  }
  empty.replaceChildren(torch.box,box);if(last.length)empty.append(make('h2','',"Recent calls"),log);
  
  requestAnimationFrame(()=>{torch.on();for(const t of all('.what',log)){const s=t.firstChild;t.classList.toggle('longer',s.scrollHeight>s.clientHeight+2)}});
  still();
}

/* ==========================================================================
   Flow: shell, switching cards, writing, submitting, checking for new clips
   ========================================================================== */
const shell=make('main'), top=make('header','top'), notice=make('div','notice');
const brand=btn('',()=>toTop(),'brand'), trail=btn('',()=>toTop(),'trail'), nav=make('nav','nav'), index=make('div','index'), topTools=make('div','tools');
brand.innerHTML='<svg viewBox="0 0 48 32" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2.6" aria-hidden="true"><path d="M34 6C24 1 10 5 10 16s13 14 23 10 9-17-1-20c-6-3-14-1-17 3"/></svg>';
brand.title=BRAND;brand.setAttribute('aria-label',"Back to the picture");trail.title="Back to the picture";nav.setAttribute('aria-label',"Cards waiting");
const toTop=()=>scrollTo({top:0,behavior:calm()?'auto':'smooth'});
const archiveTop=make('a','',"All notes");archiveTop.href="notes.html";archiveTop.title="Every note you've sent";
const copy=btn("Copy notes",copyDrafts,'plain');copy.title="Copy titles and notes without sending";
const batch=btn("Send all",()=>submit(pending().filter(o=>!o.audit&&ready(o))),'plain');
const pureBtn=btn("Picture only",()=>setPure(!pure),'plain'), colBox=make('div','cols');
pureBtn.title="Hide briefs and prompts; keep pictures and clips";
colBox.append(make('span','',"Per row"));
for(const n of [1,2,3,4,5]){const b=btn(String(n),()=>setCols(n),'plain');b.dataset.n=n;b.title="Per row: "+n+" ";colBox.append(b)}
const helpBtn=btn('?',()=>keys(),'plain');helpBtn.title="Keyboard (?)";helpBtn.setAttribute('aria-label',"Keyboard");
topTools.append(index,colBox,pureBtn,copy,batch,archiveTop,helpBtn);
const left=make('div','brand-group'), whose=make('span','whose');whose.hidden=true;left.append(brand,whose,trail);top.append(left,nav,topTools);
notice.hidden=true;notice.setAttribute('role','alert');

const body=make('div','desk-body'), empty=make('section','empty'), history=make('details','reopen'), detail=make('details','detail'), activity=make('p','meta');
const when=initial.match(/\d{4}-(\d\d-\d\d\s+\d\d:\d\d)/)?.[1]||'';
detail.append(make('summary','',"Notes"+(when?" "+when+" updated":'')),...info,activity);detail.hidden=!info.length;
const showActivity=()=>{
  const n=Number(get(prefix+'seconds.'+new Date().toLocaleDateString('sv-SE')))||0;
  activity.textContent=n?"Watched here today: about "+Math.floor(n/60)+" min "+(n%60)+" sec":'';
};
detail.addEventListener('toggle',showActivity);
shell.append(body,empty,history,detail);

// Two view switches kept locally: picture only, items per row
let pure=get(prefix+'pure')==='1', cols=Math.min(5,Math.max(1,Number(get(prefix+'cols'))||2));
function setPure(v){pure=v;set(prefix+'pure',v?'1':null);looks()}
function setCols(n){cols=n;set(prefix+'cols',String(n));looks()}
const smallGrid=matchMedia('(max-width:920px)');
smallGrid.addEventListener('change',looks);
body.addEventListener('toggle',()=>looks(),true);
function looks(){
  const shown=smallGrid.matches?Math.min(2,cols):cols;
  const b=document.body;b.classList.toggle('pure',pure&&!!current?.rich);b.style.setProperty('--cols',shown);
  pureBtn.hidden=!current?.rich||!current.wordy||current.card.hidden;pureBtn.setAttribute('aria-pressed',String(pure));
  colBox.hidden=!current||!all('.pics.many',current.card).some(g=>!g.closest('details:not([open]),.picSide'));
  for(const x of all('button',colBox)){
    x.hidden=smallGrid.matches&&Number(x.dataset.n)>2;
    x.setAttribute('aria-pressed',String(Number(x.dataset.n)===shown));
  }
}

// The "?" key sheet lists only what applies to this card
const keyCard=make('dialog','keys');keyCard.setAttribute('aria-label',"Keyboard");
function closeKeys(){
  keyCard.close();
  
  if(keyCard.contains(document.activeElement))helpBtn.focus({preventScroll:true});
}
keyCard.onclick=closeKeys;
function keys(){
  if(keyCard.open)return closeKeys();
  if(!current||dialog.open||busy)return;
  const o=current,s=!!o.stage,n=o.takes?.length||0,more=extras.flatMap(x=>{try{return x.keys?.(o)||[]}catch(err){console.error(x.name,err);return []}}),g=[
    ["Read",[!s&&o.hopScene&&['← →',"Previous / next scene"],!s&&o.nextChange&&['N',"Next change"]]],
    ["Play",[s&&["Space","Play, stop"],s&&['← →',"One second"],s&&['⇧ ← →',"One frame"],s&&n>1&&['1 – '+Math.min(9,n),"Go to shot"],s&&n>1&&['↑ ↓',"Previous / next shot"],s&&['F',"Full screen"]]],
    ["Compare",[s&&n>1&&['G',"Play together"],s&&n>1&&['W',"Wipe two"],s&&o.takes.some(t=>t.join)&&['J',"With lead-in"]]],
    ["Call it",[...(o.judge&&o.signs?.children.length?[['A',"Keep this shot"],['S',"Tweak"],['D',"Retake"]]:[]),s&&['C',"Pencil, when zoomed"],o.mark&&['M',o.stage?"Stamp this frame":"Note just this line"],["Return","Start typing"],['Esc',"Back to the picture"],["⌘ Return","Send"]]]];
  for(const [h,rows] of more){const at=g.find(x=>x[0]===h);at?at[1].push(...rows):g.push([h,rows])}
  let i=0;keyCard.replaceChildren(...g.map(([h,rows])=>[h,rows.filter(Boolean)]).filter(x=>x[1].length).map(([h,rows])=>{
    const c=make('section'),d=make('dl');c.style.setProperty('--i',i++);c.append(make('h2','',h),d);for(const [k,t] of rows)d.append(make('dt','',k),make('dd','',t));return c}));
  each('keyGuide',keyCard);o.pause?.();keyCard.showModal();
}
keyCard.addEventListener('keydown',e=>{if(keyCard.open&&e.key!=='Tab'){e.preventDefault();e.stopPropagation();if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&e.key!=='Shift')closeKeys()}});


const waiting=()=>items.filter(o=>!o.sent||o.editing||o.audit?.pending());

const pending=()=>crews.lined(waiting().filter(o=>crews.sees(o.crew)));
const filled=o=>o.ta.value.trim()!==''||!!o.audit?.changed();
const ready=o=>!look&&!busy&&!stale&&!o.auditBlocked&&filled(o)&&(o.audit?o.audit.canPost():o.sent?.decision!==o.ta.value.trim());

const canSend=o=>o.audit?!o.send.disabled:ready(o);
let current=null, checking=false, busy=false, stale=false, newCardHinted=false, activeAt=0, lastT=0, activeMs=0, activeNote=null, toastTimer=0;


let going=null;
const hush=()=>{if(notice.hidden||going)return;if(calm()||document.hidden){notice.hidden=true;return}going=notice.animate([{transform:'none',opacity:1},{transform:'translateY(-14px)',opacity:0}],{duration:200,easing:'cubic-bezier(.5,0,.9,.5)',fill:'forwards'});const g=going;g.onfinish=()=>{if(going!==g)return;notice.hidden=true;g.cancel();going=null}};
function say(s,refresh=false,sticky=false){
  clearTimeout(toastTimer);going?.cancel();going=null;
  const was=!notice.hidden;notice.hidden=false;notice.replaceChildren(make('span','',s));
  if(refresh)notice.append(btn("Load new clips",()=>location.reload(),'plain'));
  if(!calm()&&!document.hidden)was?notice.firstChild.animate([{opacity:0},{opacity:1}],{duration:180}):notice.animate([{transform:'translateY(-18px)',opacity:0},{transform:'none',opacity:1}],{duration:340,easing:'cubic-bezier(.2,.85,.25,1)'});
  if(!refresh&&!sticky){toastTimer=setTimeout(hush,5200)}
}

function autoGrow(o){
  if(!o||o!==current)return;
  const t=o.ta, LINE=parseFloat(getComputedStyle(t).lineHeight)||27, on=document.activeElement===t, old=t.offsetHeight, at=t.scrollTop, most=on?Math.max(3,Math.floor(innerHeight*.4/LINE)):3; // When not writing, three lines at most; the picture matters more
  t.style.transition='none';t.style.height='0px';const need=Math.max(1,Math.ceil((t.scrollHeight-2)/LINE));
  const rows=Math.min(most,!t.value||need<=2?need:Math.ceil(need/3)*3);
  t.style.height=old+'px';void t.offsetHeight;t.style.transition='';t.style.height=rows*LINE+'px';t.style.overflowY=need>rows?'auto':'hidden';t.scrollTop=on?at:need*LINE;
}
let deskWas=-1;
const desk=()=>{
  const h=current?current.aside.offsetHeight:0;if(h===deskWas)return;
  
  const bottom=deskWas>0&&h>deskWas&&current?.ta===document.activeElement&&(!current.stage||scrollY>1)
    &&document.documentElement.scrollHeight-innerHeight-scrollY<=2;
  document.body.style.setProperty('--desk',(deskWas=h)+'px');
  if(bottom)scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});
};
const deskSize=new ResizeObserver(()=>{if(current)desk()});
let measured=0;
const fieldSize=new ResizeObserver(entries=>{
  for(const e of entries)if(e.target===current?.ta&&e.contentRect.width!==measured){
    
    measured=e.contentRect.width;
    requestAnimationFrame(()=>{if(e.target===current?.ta){autoGrow(current);desk()}});
  }
});
function write(o,v){
  if(busy)return;
  o.ta.value=v;o.option=picked(o);persist(o);
  o.ta.focus({preventScroll:true});
  o.ta.setSelectionRange(v.length,v.length);o.ta.scrollTop=o.ta.scrollHeight;
}
function persist(o){
  const ok=look?true:set(o.draft,o.ta.value||null);o.dirty=!ok;o.afterDraft?.();if(!look&&ok&&o.ta.value.trim())set(prefix+'last.'+o.id,o.draft);
  update();
}
function label(o){
  const name=x=>crews.bare(x.card.dataset.short||'',x.said)||nameplate(x.title)[0], n=name(o), last=o.title.split(/\s*[·｜|]\s*/).at(-1);
  return n!==last&&items.some(x=>x!==o&&name(x)===n)?n+" "+last:n; 
}
function update(){
  const list=pending(), n=list.filter(o=>!o.audit&&filled(o)).length;
  batch.hidden=!n||list.some(o=>o.audit&&filled(o))||!!current?.audit||n===1&&!!current&&filled(current);word(batch,"Send all"+(n?` (${n})`:''));
  copy.hidden=!list.some(filled)||!stale&&!list.some(o=>o.dirty||o.audit?.unsaved());copy.disabled=busy;batch.disabled=busy||stale||!n||!!activeNote;
  for(const o of list){
    const pick=picked(o), p=o.picks.find(x=>x.fill===pick), seal=!filled(o)?'':p?p.kind:'dot';
    if(o.tab&&o.tab.seal!==seal){const g=one('.mark',o.tab);o.tab.classList.toggle('done',!!seal);if(!seal)g.replaceChildren();else if(seal==='dot')g.replaceChildren(sv('circle',{cx:30,cy:-6,r:6}));else scrawl(g,sign(seal,30,30,26,24,o.index+3),4,o.tab.seal===undefined?0:380);o.tab.seal=seal}
    o.send.disabled=!ready(o);
    word(o.sendLabel,look?"Read only":busy?"Sending":o.editing?"Send correction":crews.many?`Send to ${crews.name(o.crew,o.said)}`:"Send");o.send.classList.toggle('busy',busy);o.send.classList.toggle('toCrew',crews.many);o.aside.classList.toggle('chosen',!!p);
    word(o.sendHint,look?"Not sent":p?.hint||(p&&units(p.text)<=16?p.text:"⌘ Return"));
    o.next.hidden=list.length<2&&!o.editing;o.next.disabled=busy;
    word(o.next,o.editing?"Cancel":"Next item");
    o.ta.readOnly=busy;
    for(const q of o.picks){
      q.b.disabled=busy;
      let on=pick===q.fill;
      if(!on&&!pick&&q.kind==='no'&&/^(?:都不行|不顺|全不行|重拍|不行|No\b|None\b|Retake|Go again)/.test(o.ta.value.trim()))on=true; // Dictating "none of these" counts as picking it too
      if(on!==q.on){q.on=on;q.b.setAttribute('aria-pressed',String(on));scrawl(q.g,sign(q.kind,14,14,on?10.5:8.6,on?10.5:8.6,q.fill.length+(on?2:0)),on?2.7:1.9,on?380:0)}
    }
    for(const b of all('button',o.quick))b.disabled=busy;
    o.note.className=o.dirty?'note warn':'note';word(o.note,o.dirty?"Your browser didn't save this draft. Use Copy notes first.":o.duck&&o.playing?.()?"Muted while you type":'');
    o.cues?.();o.updateScope?.();o.audit?.update();noted(o);autoGrow(o);
  }
  word(trail,current?current.title:'');looks();
  whose.hidden=!crews.many||!current;if(!whose.hidden&&whose.dataset.crew!==(current.crew||'main')){whose.dataset.crew=current.crew||'main';whose.replaceChildren(crews.tag(current.crew,current.said))}
}
function step(o){
  if(o.editing){o.editing=false;render();return}
  const list=pending();render(list[(list.indexOf(o)+1)%list.length]);
}
// Top-right contents: what else is on this card, one click away
function contents(o){
  index.replaceChildren();if(!o||o.card.hidden||o.book&&!o.stage)return; 
  const add=(name,n)=>{if(n)index.append(btn(name,()=>{const d=n.closest('details:not([open])');if(d)d.open=true;scrollTo({top:n.getBoundingClientRect().top+scrollY-84,behavior:calm()?'auto':'smooth'})},'plain'))};
  const pics=o.pics.filter(p=>!p.im.closest('details:not([open])')).length||o.pics.length, sheetRow=all('table',o.card).map(t=>[Number(t.dataset.rows)||0,t]).sort((a,b)=>b[0]-a[0])[0], prompts=all('.slip',o.card).length, slots=all('.slot',o.card);
  const picBox=o.pics.length&&(one('.pics',o.card)||o.pics[0].im);
  if(slots.length>4)add("Shots "+slots.length,slots[0].closest('.vids,.grid2,.unit')||slots[0]);
  if(picBox&&(o.stage||pics>3))add("Frame "+pics,picBox);
  add("Story",o.stage&&one('.book',o.card)||one('.story',o.card));
  if(sheetRow&&sheetRow[0]>3)add("Table, "+sheetRow[0]+" rows",sheetRow[1].closest('details.drawer')||sheetRow[1]);
  if(prompts)add("Prompts"+(prompts>1?' '+prompts+" paragraphs":''),one('.slip',o.card).closest('details.drawer,.paper')||one('.slip',o.card));
  if(!index.children.length&&o.stage&&flat(o.card.textContent).length>30)add("Notes",o.card);
}

function lineUp(list,was){
  nav.hidden=list.length<2;nav.replaceChildren();document.body.classList.toggle('many',list.length>1);
  if(!current)return;
  list.forEach((entry,i)=>{
    entry.tab=btn('',()=>render(entry));entry.tab.append(make('b','',String(i+1)),make('span','',label(entry)));entry.tab.firstChild.append(sv('svg',{class:'mark',viewBox:'0 0 60 60',preserveAspectRatio:'none','aria-hidden':'true'}));entry.tab.title=entry.title;
    if(crews.marks(entry.crew)){ 
      const t=crews.tag(entry.crew,entry.said);t.classList.toggle('dot',!!i&&list[i-1].crew===entry.crew);entry.tab.prepend(t);entry.tab.classList.add('crewed');entry.tab.setAttribute('aria-label',t.textContent+' · '+label(entry));
    }
    entry.tab.setAttribute('aria-current',String(entry===current));nav.append(entry.tab);
  });
  each('tabs',list,was);
}
function handedIn(){
  history.replaceChildren(make('summary','',"Just sent"));history.hidden=true;
  for(const entry of items.filter(x=>x.sent&&!x.editing&&!x.audit?.pending()&&crews.sees(x.crew))){
    history.hidden=false;
    const row=make('div','prior-quote');
    row.append(make('strong','',entry.title),make('span','',entry.sent.decision),btn("Change this",()=>{
      if(busy)return;entry.editing=true;entry.ta.value=entry.audit?.editText()??(get(entry.draft)||entry.sent.decision);render(entry);
    },'plain'));
    history.append(row);
  }
}
function render(o){
  if(busy)return;
  endNote(true);
  const list=pending();
  if(current&&current!==o)for(const m of [...all('audio',current.card)])m.pause();
  if(current&&current!==o)current.pause?.();
  const was=current;
  current=list.includes(o)?o:list[0];
  empty.hidden=!!list.length;
  for(const entry of items)entry.el.hidden=entry!==current;
  document.body.classList.remove('playing');
  document.body.classList.toggle('staged',!!current?.stage);document.body.classList.toggle('waiting',!current);
  lineUp(list,was);
  if(current) {
    if(!current.el.isConnected){body.append(current.el);deskSize.observe(current.aside)}
    if(scrollY>60)scrollTo(0,0);
    if(was!==current){measured=0;fieldSize.disconnect();fieldSize.observe(current.ta)}
    current.show?.();
    if(!current.stage){const p=current.pics.find(p=>p.im.complete&&p.im.naturalWidth);if(p)shineTo(p.im);else if(current.pics[0])current.pics[0].im.addEventListener('load',()=>{if(!current?.stage&&!activeNote)shineTo(current.pics[0].im)},{once:true});else each('backdrop')}
  } else {fieldSize.disconnect();standby()}
  handedIn();contents(current);update();scrolled();
  if(was!==current){if(was)each('hide',was);if(current)each('show',current)}
  desk();each('rendered',current,was);
}
async function copyDrafts(){
  const text=pending().filter(filled).map(o=>o.titled+'\n'+(o.audit?.copy()??o.ta.value.trim())).join('\n\n');
  try{await navigator.clipboard.writeText(text);say("Copied. Your notes have not been sent.")}
  catch(e){const p=make('dialog','plainbox'),area=make('textarea');area.value=text;area.readOnly=true;
    p.append(area,btn("Close",()=>p.close()));shell.append(p);p.showModal();area.select();}
}
function invalidate(why){
  stale=true;each('stale');update();say(why||turned('card_changed').no,true,true);
}
async function followReceipt(id,el,who=''){
  const label={started:"The crew is on it",queued:"The crew is busy; queued",
    confirmed:"Picked up",duplicate:"Already delivered",
    held:"Held until the crew confirms",retry:"Reconnecting",
    checking:"Checking delivery",attention:"Saved to notes.md"};
  for(const w of [550,850,1600,3000,5000,10000,20000]){
    await wait(w);
    if(!el.isConnected)return;
    try{
      const {status}=JSON.parse(await read('api/delivery/'+id));
      if(!el.isConnected)return;
      if(label[status])el.textContent=(who?", "+who:'')+label[status];
      if(['started','queued','confirmed','duplicate','attention'].includes(status))return;
    }catch{}
  }
}

const parties=rows=>{const m=new Map();for(const o of rows)m.set(o.crew,[...(m.get(o.crew)||[]),o]);return [...m.values()]};

const slips=()=>{const now=parse(get(prefix+'ops')),old=parse(get(prefix+'op'));return Array.isArray(now)?now.filter(x=>x?.want&&x.op):old?.want&&old.op?[old]:[]};
function slipFor(want){
  const all_=slips(),had=all_.find(x=>x.want===want),op=had?.op||crypto.randomUUID();
  if(!had)set(prefix+'ops',JSON.stringify([...all_,{want,op}].slice(-12)));
  set(prefix+'op',null);return op;
}
const slipDone=want=>{const rest=slips().filter(x=>x.want!==want);set(prefix+'ops',rest.length?JSON.stringify(rest):null)};

const turned=(error,since)=>({
  card_changed:{old:true,no:"This card just changed. Load the new clips. Copy your notes first if you've typed any."},
  card_gone:{old:true,no:"This card was taken down, so nothing was sent. Copy your notes first if you've typed any."},
  card_twice:{old:true,no:"Two cards share an ID, so nothing was sent. Copy your notes first if you've typed any, then fix the cards."},
  card_misread:{no:"This card's version doesn't match the server's, so nothing was sent. Your notes are still here."},
  desk_busy:{no:since>60?"The last card update didn't finish, so nothing was sent. Your notes are still here.":"The cards are being updated, so nothing was sent. Your notes are still here. Try again shortly."},
  desk_unreadable:{no:"Can't read the cards right now, so nothing was sent. Your notes are still here. Try again shortly."},
  not_recorded:{no:"Couldn't save your notes. The disk may be full. They're still here."},
  op_reused:{no:"Not sent. Your notes are still here. Send again."},
})[error]||{no:"Could not confirm delivery. Your notes are still here. Try again."};


async function hand(rows,data,words){
  let posted=false;
  try{
    const page=await source();
    // Only block if a card being sent was changed; new cards added elsewhere don't matter
    if(!valid(page)||!sameCards(page,rows)||!sameLabels(page,rows)||rows.some(o=>get(o.receipt)!==((o.sent&&JSON.stringify(o.sent))||null)))return turned('card_changed');
    
    const latest=parse(await read('api/latest'));
    if(!Array.isArray(latest?.items))throw Error("Couldn't read the inbox");
    const repeated=data.every((d,i)=>latest.items.some(t=>t.id===d.id&&t.decision===d.decision&&t.review_version===d.review_version&&
      (!d.credit_approval||rows[i].credit?.same(t,d))&&(!d.audit_review||rows[i].audit?.same(t,d))));
    let got=repeated?{stamp:latest.submitted_at,receipt:latest.receipt}:null;
    if(!got)for(const x of extras)if(x.received&&(got=await x.received(latest,rows,data)))break;
    if(got?.old)return got;
    let {stamp,receipt}=got||{};
    if(!got){
      if(!data.some(d=>d.credit_approval))await Promise.race([Promise.allSettled(extras.filter(x=>x.pack).map(async x=>x.pack(rows,data))),wait(2500)]); // Screenshots and backups: attached if they make it in time, never delaying the send
      const want=JSON.stringify(data.map(d=>[d.id,d.review_version,d.decision,...(d.credit_approval?[d.credit_approval.quote_id]:[]),...(d.audit_review?[d.audit_review]:[])])), op=slipFor(want), body=JSON.stringify({items:data,op,page:await sha(page.said)});
      let r,res;posted=true;
      for(const from=performance.now();;){
        r=await fetch('api/submit',{method:'POST',headers:{'Content-Type':'application/json'},body,signal:AbortSignal.timeout(10000)});
        res=await r.json();
        if(res?.error!=='desk_busy'||res.since>60||performance.now()-from>7000)break;
        await wait(2000); 
      }
      if(res?.error){if(res.error==='op_reused')slipDone(want);return turned(res.error,res.since)}
      if(!r.ok||res.ok!==true||res.count!==rows.length||!res.submitted_at)throw Error("No complete receipt");
      stamp=res.submitted_at;receipt=res.receipt;slipDone(want);each('sent',rows,data,res);
    }
    let recorded=true;
    rows.forEach((o,i)=>{
      o.credit?.forget();o.sent={at:stamp,decision:data[i].decision};if(data[i].audit_review)o.sent.audit=data[i].audit_review;o.editing=false;
      if(set(o.receipt,JSON.stringify(o.sent))){
        if((get(o.draft)||'').trim()===words[i]){set(o.draft,null);set(o.key+'.ink',null)}
        const old=get(prefix+'last.'+o.id);if(old){if(old!==o.draft&&o.fromOld)set(old,null);set(prefix+'last.'+o.id,null)}
        set(prefix+'at.'+o.id,null);if(o.fromOld||get(o.legacy)===o.sent.decision)set(o.legacy,null);
      }else recorded=false;
      past.push({id:o.id,title:o.title,text:data[i].decision,at:stamp,version:o.version,receipt,crew:o.crew,work:o.work,said:o.said,frames:data[i].frames,marks:data[i].marks,clips:data[i].clips,credit:data[i].credit_approval,audit:data[i].audit_review});
      o.audit?.received(data[i],stamp);
    });
    return {page,stamp,receipt,repeated:!!got,recorded};
  }catch(e){
    return posted?turned():{no:"Can't reach Circle Take. Your notes are still here."};
  }
}

async function submit(rows,intent){
  if(!intent&&rows.length===1&&rows[0].audit)return rows[0].audit.main(); 
  if(look||busy||stale||activeNote||room||!rows.length||rows.some(o=>!ready(o)&&!o.audit?.allows(intent)))return;
  if(rows.length>1&&rows.some(o=>o.audit))return;
  if(rows.some(o=>o.hearPending?.())){say("Finishing transcription. Wait for the last words.");return}
  const data=rows.map(o=>({id:o.id,title:o.titled,decision:o.ta.value.trim(),review_version:o.version,...o.owner}));
  const words=data.map(d=>d.decision);
  
  if(rows[0].audit){
    if(!rows[0].audit.apply(intent,data[0]))return;
  }else if(intent){if(rows.length!==1||!rows[0].credit?.apply(intent,data[0]))return}
  else if(extras.some(x=>x.beforeSubmit?.(rows)))return;
  busy=true;update();
  const done=[],back=[];
  try{
    for(const party of parties(rows)){
      const own=party.map(o=>rows.indexOf(o)),r=await hand(party,own.map(i=>data[i]),own.map(i=>words[i]));
      (r.no?back:done).push({...r,rows:party,who:crews.name(party[0].crew)});
    }
    const old=back.find(b=>b.old), why=!back.length?'':!done.length?(old||back[0]).no:back.map(b=>`${b.rows.length} for ${b.who} not sent: ${b.no}`).join(". ");
    if(!done.length){
      if(old)invalidate(why);else say(why,false,true);
      return;
    }
    current?.pause?.();
    await drop2();
    // Nothing left and new cards just arrived: go straight to them
    if(sig(done.at(-1).page)!==signature && !pending().length){location.reload();return}
    
    const rest=pending(),next=rest.includes(current)?current:rest.find(o=>o.crew===done[0].rows[0].crew)||null;
    busy=false;render(next);document.body.classList.add('opening');void raise(620);
    const stamp=done.at(-1).stamp.slice(11,16);
    say((done.every(d=>d.repeated)?"Already received. Not sent twice.":"Sent "+stamp)+
       (crews.many?", "+done.map(d=>rows.length>1?`${d.rows.length} to ${d.who}`:`to ${d.who}`).join(", "):'')+
       (rows.length===1?(rows[0].credit?.ack(data[0])||rows[0].audit?.ack(data[0])||''):'')+
       (pending().length?`, ${pending().length} more to watch`:'')+
       (done.some(d=>!d.recorded)?". The browser couldn't keep a receipt.":'')+(why?". "+why:''),false,true);
    for(const d of done)if(/^[0-9a-f]{32}$/.test(d.receipt)){
      const ack=make('span','','');notice.append(ack);
      void followReceipt(d.receipt,ack,done.length>1?d.who:'');
    }
    if(old){stale=true;each('stale');update();notice.append(btn("Load new clips",()=>location.reload(),'plain'));return} 
    clearTimeout(toastTimer);if(!why)toastTimer=setTimeout(hush,16000);
  } catch(e) {
    console.error(e);say(done.length?"Your notes were received, but the page fell behind. Reload it.":"Can't reach Circle Take. Your notes are still here.",!!done.length,true);
  } finally {busy=false;update()}
}

const baseline=doc=>{
  const {good,bad}=stand(doc);
  return JSON.stringify([sig(doc),good.map(c=>[c.dataset.creditQuote,c.dataset.audit,c.dataset.crewId,c.dataset.workId]),bad.map(x=>[x.why,fpStr(x.c)]),one('header',doc)?.textContent.trim()]);
};

const fresh=doc=>cardsOf(doc).filter(c=>wasMap.get(c.dataset.id)!==sheetKey(c)).map(c=>({id:crews.idOf(c.dataset.crewId),name:crews.name(crews.idOf(c.dataset.crewId),flat(c.dataset.crewName||''))}));
const namesOf=from=>[...new Set(from.map(x=>x.name))].join(", ");
const snapshot=baseline(doc);
// The short "what to look for" line becomes the note box placeholder instead of repeating; nothing else to show, no extra screen
for(const o of items){
  buildStage(o);wirePics(o);wireText(o);each('card',o);
  const h=one('h1,h2,h3',o.card), ask=one('.desc',o.card), said=flat(ask?.textContent||''), hint=units(said)<=90&&!one(MEDIA,ask||o.card.cloneNode(false))?said:'';
  if(hint)ask.hidden=true;
  if(o.stage){
    const rest=o.card.cloneNode(true);all('.prior-quote,.desc',rest).forEach(e=>e.remove());const title=one('h1,h2,h3',rest);title?.remove();
    if((hint||!said)&&!flat(rest.textContent)&&!one('img,canvas,table,audio',rest)){o.card.hidden=true;if(o.prior){const q=one('.prior-quote',o.card);if(q)one('.bill',o.stage).append(q)}}
  }else{
    const [big,small]=nameplate(o.title), plate=make('div','plate'), t=rise(make('h1'),big);plate.style.setProperty('--len',Math.max(4,units(big)/2));plate.append(t);if(small)plate.append(make('p','',small));if(o.acts)plate.append(o.acts);
    if(h&&crews.bare(flat(h.textContent),o.said)===flat(o.title))h.replaceWith(plate);else o.card.prepend(plate);
  }
  o.ta.placeholder=look?"Read-only page. Nothing gets sent.":o.audit?.hint()||hint||(o.stage?"Write a note or circle something":"Type a note");
}
document.documentElement.classList.add('cine');document.body.className='cinema opening';document.body.replaceChildren(glow,veil,wax,shell,top,notice,dialog,keyCard,curtain);
document.title=BRAND;
each('mounted');
fitGlow();

aim=()=>current?.stage&&!room&&!activeNote&&!document.body.classList.contains('reading')?current.sight():null;
new MutationObserver(()=>lamp.kick(1000)).observe(document.body,{attributeFilter:['class']});
const scrolled=()=>{const s=!!current?.stage;if(s&&scrollY<innerHeight*1.2)lamp.kick(160);document.body.classList.toggle('reading',!s&&scrollY>8||s&&scrollY>innerHeight*.3);if(s&&scrollY>innerHeight*.7&&!current.card.hidden)current.far=true;else if(current?.far){current.far=false;const p=current.now?.();if(p)shineTo(p)}};
render();
if(wrap&&!items.length&&one('.sub',doc))detail.open=false;
// Open the curtain once the first still is developed, 0.8s at most
void(async()=>{if(current?.stage&&!document.hidden)await Promise.race([new Promise(ok=>{current.first=ok}),wait(800)]);
  const card=current?.version||"Ready",seen=parse(get(prefix+'opened'))||[],again=seen.includes(card);if(!again)set(prefix+'opened',JSON.stringify([...seen,card].slice(-20)));
  document.body.classList.toggle('brief',again);await raise(again?300:current?.stage?675:550)})();
for(const e of ['pointerdown','keydown'])document.addEventListener(e,()=>{if(acts.length)hurry()},{capture:true,passive:true});

/* ---------- Hands still, text leaves; hands move, lights up ---------- */
let restTimer=0;
const poke=()=>{
  document.body.classList.remove('rest');clearTimeout(restTimer);
  restTimer=setTimeout(()=>{if(current?.stage&&current.S.started&&scrollY<innerHeight*.3&&document.activeElement!==current.ta&&!one('.top:hover,.reel:hover,.response:hover,.knob:hover,.notice:hover'))document.body.classList.add('rest')},2300);
};
for(const e of ['pointermove','pointerdown','keydown','wheel'])document.addEventListener(e,poke,{passive:true,capture:true});

document.addEventListener('keydown',e=>{
  if(!current||busy||dialog.open||keyCard.open||activeNote||room||e.defaultPrevented||e.isComposing)return;
  if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){
    if(canSend(current)&&!e.repeat){e.preventDefault();submit([current])}
    return;
  }
  if(e.metaKey||e.ctrlKey||e.altKey||e.target.closest('input,textarea,select,[contenteditable]'))return;
  const o=current, press=(f)=>{e.preventDefault();f()};
  if(extras.some(x=>{try{return x.key?.(e,o)}catch(err){console.error(x.name,err)}}))return e.preventDefault();
  if(e.repeat&&!/^Arrow|Comma|Period/.test(e.code))return;
  if(e.key==='?'||e.key==="?")return press(keys);
  if(o.mark&&e.code==='KeyM'&&!e.shiftKey)return press(()=>o.mark(e.target));
  if(!o.stage&&o.hopScene&&/^Arrow(Left|Right)$/.test(e.code))return press(()=>o.hopScene(e.code==='ArrowRight'?1:-1));
  if(!o.stage&&o.nextChange&&e.code==='KeyN')return press(()=>o.nextChange());
  if(e.key==='Enter'&&!e.target.closest('a,button,summary,audio,.seg'))return press(()=>{if(!o.pickText?.())o.ta.focus({preventScroll:true})});
  if(!o.stage)return;
  if(e.code==='Space'&&!e.target.closest('a,button,summary,audio'))return press(()=>o.toggle());
  if(/^Digit[1-9]$/.test(e.code)&&!e.shiftKey){const k=Number(e.code.at(-1));const t=o.takes.find(t=>t.tag===String(k))||o.takes[k-1];if(t&&o.takes.length>1)return press(()=>o.cut(t.k));return}
  if(e.code==='ArrowLeft'||e.code==='ArrowRight'){const d=e.code==='ArrowRight'?1:-1;return press(()=>e.shiftKey?o.step(d):o.seek(o.time()+d))}
  if(e.code==='Comma'||e.code==='Period')return press(()=>o.step(e.code==='Period'?1:-1));
  if((e.code==='ArrowUp'||e.code==='ArrowDown')&&o.takes.length>1&&scrollY<40)return press(()=>o.hop(e.code==='ArrowDown'?1:-1));
  const act={KeyF:o.full,KeyG:()=>o.setMode(o.S.mode==='split'?'one':'split'),KeyW:()=>o.setMode(o.S.mode==='wipe'?'one':'wipe'),KeyC:o.pen,KeyA:()=>o.judge('ok'),KeyS:()=>o.judge('so'),KeyD:()=>o.judge('no'),KeyJ:()=>o.takes.some(t=>t.join)&&o.setJoin(!o.S.joined)}[e.code];
  if(act&&!e.shiftKey)press(act);
});
window.addEventListener('scroll',scrolled,{passive:true});
{ 
  const talk=()=>{const a=current?.aside;document.body.classList.toggle('talk',!!a&&(a.contains(document.activeElement)||a.matches(':hover')))};
  for(const e of ['focusin','focusout','pointerover','pointerout'])document.addEventListener(e,()=>{if(document.body.classList.contains('full'))requestAnimationFrame(talk)},{passive:true});
}
for(const e of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(e,()=>{document.body.classList.toggle('full',!!(document.fullscreenElement||document.webkitFullscreenElement));if(current?.stage)scrollTo(0,0);poke()});
window.addEventListener('resize',()=>{fitGlow();if(current){autoGrow(current);desk()}drawBig()});
document.addEventListener('focusin',e=>{if(current&&e.target===current.ta)autoGrow(current)});
document.addEventListener('focusout',e=>{if(current&&e.target===current.ta)setTimeout(()=>autoGrow(current),60)});
window.addEventListener('beforeunload',e=>{if(busy||waiting().some(o=>o.dirty||o.audit?.unsaved())){e.preventDefault();e.returnValue=''}});
window.addEventListener('storage',e=>{ 
  const o=items.find(o=>o.receipt===e.key);if(!o||look)return;
  const done=parse(e.newValue), mine=o.ta.value.trim();
  if(o.audit&&o.audit.otherWindow(done))return;
  if(!done||!mine||mine===done.decision){
    
    if(done&&o!==current){
      o.sent=done;o.editing=false;past.push({id:o.id,title:o.title,text:done.decision,at:done.at,version:o.version,receipt:'',crew:o.crew,work:o.work,said:o.said,audit:done.audit});
      if(crews.sees(o.crew)){lineUp(pending(),current);handedIn();update()}
      each('elsewhere',o);return;
    }
    if(!waiting().some(x=>x!==o&&x.dirty))location.reload();return;
  }
  o.sent=done;o.editing=true;set(o.draft,o.ta.value);render(current);
  say("Already sent from another tab. Sending your text here will make a correction.",false,true);
});

async function check(){
  if(look||study||checking||busy||stale)return;
  checking=true;
  try{
    const next=await source();
    const good=valid(next);
    each('checked',good);
    if(!good||busy)return;
    if(baseline(next)!==snapshot){
      each('incoming',next);
      if(document.hidden){document.title="● New clips · "+BRAND;return} // You're on another tab: only mark the tab title, switch when you return
      const watchList=pending().filter(o=>o===current||filled(o)&&o.crew===current?.crew); 
      if(!pending().length&&!items.some(o=>o.dirty)&&!activeNote&&!dialog.open&&!room&&!history.open&&!extras.some(x=>x.dirty?.())){
        location.reload();
      }else if(!sameCards(next,watchList)){
        invalidate();
      }else if(sig(next)!==signature && !newCardHinted){
        newCardHinted=true;
        document.title="● New clips · "+BRAND;
        const from=fresh(next),other=from.length&&from.every(x=>x.id!==current?.crew);
        if(!extras.some(x=>x.tells?.()))say(crews.many&&other?`New clips from ${namesOf(from)}. Finish and send this one as usual.`:"A new shot is up. Finish this one and send it; it switches over when you're done.",true,true); 
      }
    }
  }catch(e){each('checked',false)}finally{checking=false}
}
setInterval(check,20000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()});
for(const evt of ['pointerdown','keydown','input','wheel','play'])document.addEventListener(evt,()=>activeAt=Date.now(),{capture:true,passive:true});
setInterval(()=>{
  const t=Date.now(),livePlayback=current&&(current.playing?.()||all('audio',current.card).some(m=>!m.paused&&!m.ended));
  if(current&&!document.hidden&&document.hasFocus()&&(t-activeAt<30000||livePlayback)){
    const key=prefix+'seconds.'+new Date().toLocaleDateString('sv-SE');
    if(lastT&&t-lastT<2300)activeMs+=t-lastT;
    if(activeMs>=5000){
      set(key,String((Number(get(key))||0)+Math.floor(activeMs/1000)));
      activeMs%=1000;if(detail.open)showActivity();
    }
    lastT=t;
  }else lastT=0;
},1000);
})().catch(e=>{console.error(e);if(document.body.dataset.screening==='read')location.replace("cards.html?classic")});
