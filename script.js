/* ==========================================================
   ICONS — re-render lucide after any dynamic DOM insert
   ========================================================== */
function icons(){
  if(window.lucide&&window.lucide.createIcons) window.lucide.createIcons();
}
icons();

/* ==========================================================
   TOASTS
   ========================================================== */
const toastStack=document.getElementById('toastStack');
function toast(msg,type='success',ms=3200){
  const el=document.createElement('div');
  el.className='toast '+type;
  el.setAttribute('role',type==='error'?'alert':'status');
  el.innerHTML=`<span class="t-icon"><i data-lucide="${type==='error'?'alert-triangle':'check-circle-2'}"></i></span>
                <span class="t-msg"></span>`;
  el.querySelector('.t-msg').textContent=msg;
  toastStack.appendChild(el);
  icons();
  const kill=()=>{
    if(el.dataset.dying) return;
    el.dataset.dying='1';
    el.classList.add('out');
    el.addEventListener('animationend',()=>el.remove(),{once:true});
    setTimeout(()=>el.remove(),500);
  };
  const t=setTimeout(kill,ms);
  el.addEventListener('click',()=>{clearTimeout(t);kill();});
}

/* ==========================================================
   THEME (persisted in localStorage)
   ========================================================== */
const html=document.documentElement,
      themeBtn=document.getElementById('themeToggle'),
      themeLabel=document.getElementById('themeLabel');

function applyTheme(dark){
  html.setAttribute('data-theme',dark?'dark':'light');
  themeLabel.textContent=dark?'Light mode':'Dark mode';
  // lucide swaps <i> for <svg>, so replace the node with a fresh <i> each time
  const old=document.getElementById('themeIcon');
  const fresh=document.createElement('i');
  fresh.id='themeIcon';
  fresh.setAttribute('data-lucide',dark?'sun':'moon');
  old.replaceWith(fresh);
  icons();
}
applyTheme(localStorage.getItem('theme')==='dark');

themeBtn.addEventListener('click',()=>{
  const dark=html.getAttribute('data-theme')!=='dark';
  applyTheme(dark);
  localStorage.setItem('theme',dark?'dark':'light');
});

document.getElementById('romanToggle').addEventListener('change', e => {
  romanMode = e.target.checked;
});

/* ==========================================================
   STATE
   ========================================================== */
let dirHandle=null,fileHandle=null,fileHandles={},fixedContent='';

/* review state.
   Each candidate carries state: 'linked' | 'skipped' | 'noanchor'
   - linked   -> will become <a href="target#id">num</a>
   - skipped  -> stays a plain number
   - noanchor -> no matching pagebreak anchor exists; stays plain */
let srcContent='';
let candidates=[];
let anchorOnly=true;
let rangeMin=null,rangeMax=null;
let applied=false;
let romanMode=false;
const ROMAN_LIST = new Set([
  'i','ii','iii','iv','v','vi','vii','viii','ix','x',
  'xi','xii','xiii','xiv','xv','xvi','xvii','xviii','xix','xx',
  'xxi','xxii','xxiii','xxiv','xxv','xxx','xl','l',
  'I','II','III','IV','V','VI','VII','VIII','IX','X',
  'XI','XII','XIII','XIV','XV','XVI','XVII','XVIII','XIX','XX',
  'XXI','XXII','XXIII','XXIV','XXV','XXX','XL','L'
]);
const runBtn=document.getElementById('runBtn'),
      runBtnText=document.getElementById('runBtnText'),
      mainBody=document.getElementById('mainBody'),
      summaryBar=document.getElementById('summaryBar'),
      saveBtn=document.getElementById('saveBtn'),
      copyBtn=document.getElementById('copyBtn');

function checkReady(){runBtn.disabled=!(dirHandle&&fileHandle);}

/* ==========================================================
   TOOLTIP — one element, a direct child of <body> so that no
   overflow:hidden ancestor can ever clip it.
   ========================================================== */
const tip=(()=>{
  let t=document.getElementById('tip');
  if(!t){t=document.createElement('div');t.id='tip';t.setAttribute('role','tooltip');}
  t.className='tip';
  t.hidden=true;
  document.body.appendChild(t);        // re-parent to body no matter where it was authored
  return t;
})();

function showTooltip(span){
  const c=candidates[Number(span.dataset.i)];
  if(!c) return;
  const target=span.dataset.target, id=span.dataset.id, num=span.dataset.num;
  tip.innerHTML=
    `<div class="tip-row"><span class="tip-key">Number</span><span class="tip-val">${num}</span></div>`+
    (target
      ? `<div class="tip-row"><span class="tip-key">Becomes</span><span class="tip-val tip-code">${esc(`<a href="${target}#${id}">${num}</a>`)}</span></div>`+
        `<div class="tip-row"><span class="tip-key">File</span><span class="tip-val tip-code">${esc(target)}</span></div>`+
        `<div class="tip-row"><span class="tip-key">Anchor</span><span class="tip-val tip-code">#${esc(id)}</span></div>`
      : `<div class="tip-row"><span class="tip-key">Anchor</span><span class="tip-val tip-warn">No matching anchor found</span></div>`)+
    `<div class="tip-hint">${
      c.state==='linked' ? 'Will be linked — click to skip'
      : c.state==='noanchor' ? 'No anchor — click to force-select'
      : 'Skipped — click to include'}</div>`;
  tip.hidden=false;
}
function positionTooltip(e){
  const pad=12, w=tip.offsetWidth, h=tip.offsetHeight;
  let x=e.clientX+pad, y=e.clientY+pad;
  if(x+w>window.innerWidth-8)  x=e.clientX-w-pad;   // flip left near the right edge
  if(y+h>window.innerHeight-8) y=e.clientY-h-pad;   // flip up near the bottom edge
  tip.style.left=Math.max(8,x)+'px';
  tip.style.top =Math.max(8,y)+'px';
}
function hideTooltip(){tip.hidden=true;}

/* ==========================================================
   PROGRESS
   ========================================================== */
const progWrap=document.getElementById('progressWrap'),
      progFill=document.getElementById('progressFill'),
      progText=document.getElementById('progressText'),
      progPct =document.getElementById('progressPct');

function showProgress(label){
  progWrap.hidden=false;
  progText.textContent=label;
  progFill.style.width='0%';
  progPct.textContent='0%';
}
function setProgress(done,total,label){
  const p=total?Math.round(done/total*100):0;
  progFill.style.width=p+'%';
  progPct.textContent=p+'%';
  if(label) progText.textContent=label;
}
function hideProgress(){progWrap.hidden=true;}

/* ==========================================================
   SKELETON
   ========================================================== */
function showSkeletons(){
  summaryBar.hidden=true;
  mainBody.innerHTML=`
    <div class="split">
      <div class="panel">
        <div class="panel-head"><span class="panel-title">Loading file</span></div>
        <div class="sk-pad"><div class="skeleton sk-block"></div></div>
      </div>
      <div class="panel">
        <div class="panel-head"><span class="panel-title">Loading fixes</span></div>
        <div class="sk-pad">
          <div class="skeleton sk-line w85"></div>
          <div class="skeleton sk-line w70"></div>
          <div class="skeleton sk-line w85"></div>
          <div class="skeleton sk-line w45"></div>
          <div class="skeleton sk-line w70"></div>
          <div class="skeleton sk-line w85"></div>
        </div>
      </div>
    </div>`;
}

/* ==========================================================
   COUNT-UP
   ========================================================== */
function countUp(el,target,ms=650){
  target=Number(target)||0;
  if(target===0){el.textContent='0';return;}
  const t0=performance.now();
  function frame(t){
    const k=Math.min(1,(t-t0)/ms), eased=1-Math.pow(1-k,3);
    el.textContent=Math.round(target*eased).toLocaleString();
    if(k<1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/* ==========================================================
   STEP 1 — folder picker
   ========================================================== */
document.getElementById('pickFolder').addEventListener('click',async()=>{
  try{
    dirHandle=await window.showDirectoryPicker({
      mode:'readwrite',
      id:'epub-folder',      // browser remembers this picker's last location
      startIn:'documents'
    });
    fileHandles={};
    clIdCache.clear();
    let count=0;
    for await(const [name,handle] of dirHandle.entries()){
      if(handle.kind==='file'&&(name.endsWith('.xhtml')||name.endsWith('.html'))){
        fileHandles[name]=handle; count++;
      }
    }
    document.getElementById('folderBtnText').textContent=dirHandle.name;
    document.getElementById('pickFolder').classList.add('selected');
    document.getElementById('step1').classList.add('done');
    const st=document.getElementById('folderStatus');
    st.textContent=`${count} xhtml file${count===1?'':'s'} found`;
    st.className='step-status ok';
    document.getElementById('pickFile').disabled=false;
    const pc=document.getElementById('pickContents');
    if(pc) pc.disabled=false;
    checkReady();
  }catch(e){if(e.name!=='AbortError')toast('Error: '+e.message,'error');}
});

/* ==========================================================
   STEP 2 — index file picker
   ========================================================== */
document.getElementById('pickFile').addEventListener('click',async()=>{
  try{
    [fileHandle]=await window.showOpenFilePicker({
      id:'index-file',
      startIn:dirHandle||'documents',   // open inside the chosen EPUB folder
      types:[{description:'XHTML/HTML',accept:{'text/html':['.xhtml','.html']}}],
      multiple:false
    });
    document.getElementById('fileBtnText').textContent=fileHandle.name;
    document.getElementById('pickFile').classList.add('selected');
    document.getElementById('step2').classList.add('done');
    const st=document.getElementById('fileStatus');
    st.textContent='Ready to scan';
    st.className='step-status ok';
    checkReady();
  }catch(e){if(e.name!=='AbortError')toast('Error: '+e.message,'error');}
});

/* ==========================================================
   FILE / ESCAPING HELPERS
   ========================================================== */
async function readFile(h){return await(await h.getFile()).text();}
function esc(s){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function escAttr(s){return String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;')
  .replace(/</g,'&lt;').replace(/>/g,'&gt;');}

/* Build anchor map: "page_54" -> "chapter1.xhtml" */
async function buildAnchorMap(onProgress){
  const map={};
  const entries=Object.entries(fileHandles);
  let done=0;
  for(const [fname,handle] of entries){
    const content=await readFile(handle);
    const re=/<span\s+id="(page_[\w]+)"[^>]*\/?>/g;
    let m;
    while((m=re.exec(content))!==null) map[m[1].toLowerCase()]=fname;
    done++;
    if(onProgress) onProgress(done,entries.length,fname);
    await new Promise(r=>requestAnimationFrame(r)); // let the progress bar paint
  }
  return map;
}

/* Extract unique numbers from inside a <p> tag's text content (ignores existing links) */
function extractNumbers(pContent){
  const stripped=pContent.replace(/<a\s+href="[^"]*"[^>]*>(\d+)<\/a>/g,'$1');
  const nums=new Set();
  const re=/\b(\d+)\b/g; let m;
  while((m=re.exec(stripped))!==null) nums.add(m[1]);
  return [...nums];
}

/* ==========================================================
   DETECTION — the original auto-fix regexes, but this records
   offsets instead of committing the replacement immediately.
   ========================================================== */
const P_RE   =/(<li\b[^>]*>)([\s\S]*?)(<\/li>)/g;
const NUM_RE =/(?<!href="[^"]*#page_\d*)(?<!id="page_\d*)(?<!")\b(\d+)\b(?![^<]*<\/a>)/g;

function collectCandidates(content, anchorMap){
  const out=[];
  P_RE.lastIndex=0;
  let pm;
  while((pm=P_RE.exec(content))!==null){
    const inner=pm[2];
    if(!/\b\d+\b/.test(inner)&&!(romanMode&&/\b[IVXLCDMivxlcdm]+\b/i.test(inner))) continue;
    const innerStart=pm.index+pm[1].length;

    // mask existing <a>...</a> so already-linked numbers are skipped
    const masked2=inner.replace(/<a\b[^>]*>[\s\S]*?<\/a>/g, m=>' '.repeat(m.length));

    // detect ranges like "63-5", "63–5", "63—5"
    const RANGE_RE=/\b(\d+)\s*[-\u2013\u2014]\s*(\d+)\b/g;
    const rangePositions=[];
    let rr;
    RANGE_RE.lastIndex=0;
    while((rr=RANGE_RE.exec(masked2))!==null){
      const startNum=rr[1], endShort=rr[2];
      const fullEnd=endShort.length<startNum.length
        ? startNum.slice(0,startNum.length-endShort.length)+endShort
        : endShort;
      const endOffset=rr.index+rr[0].length-endShort.length;
      out.push({
        start:innerStart+rr.index,
        end:innerStart+rr.index+startNum.length,
        num:startNum, id:'page_'+startNum,
        targetFile:anchorMap['page_'+startNum]||null,
        state:'skipped'
      });
      out.push({
        start:innerStart+endOffset,
        end:innerStart+rr.index+rr[0].length,
        num:endShort, id:'page_'+fullEnd,
        targetFile:anchorMap['page_'+fullEnd]||null,
        state:'skipped'
      });
      rangePositions.push([rr.index, rr.index+rr[0].length]);
    }

    NUM_RE.lastIndex=0;
    let nm;
    while((nm=NUM_RE.exec(masked2))!==null){
      const pos=nm.index;
      // skip numbers that are inside a detected range
      if(rangePositions.some(([s,e])=>pos>=s&&pos<e)) continue;
      const num=nm[1];
      const id='page_'+num;
      out.push({
        start:innerStart+nm.index,
        end:innerStart+nm.index+num.length,
        num, id,
        targetFile:anchorMap[id]||null,
        state:'skipped'
      });
    }
    if(romanMode){
      // Build a masked copy of inner where tag content and entities are replaced
      // with spaces — same length so offsets stay valid.
      const masked = inner
        .replace(/<[^>]*>/g,    m => ' '.repeat(m.length))  // blank out tags
        .replace(/&[^;]+;/g,    m => ' '.repeat(m.length)); // blank out entities

      const ROM_SCAN=/(?<![A-Za-z])([A-Za-z]+)(?![A-Za-z])/g;
      let rm;
      ROM_SCAN.lastIndex=0;
      while((rm=ROM_SCAN.exec(masked))!==null){
        const num=rm[1];
        if(!ROMAN_LIST.has(num)) continue;
        // skip if this token sits inside an existing <a href> tag
        const before=inner.slice(0,rm.index);
        const afterMatch=inner.slice(rm.index+num.length);
        const insideAnchor=(/(<a\b[^>]*>)[^<]*$/.test(before))&&(/<\/a>/.test(afterMatch));
        if(insideAnchor) continue;
        const numLower=num.toLowerCase();
        const id='page_'+numLower;
        out.push({
          start: innerStart+rm.index,
          end:   innerStart+rm.index+num.length,
          num,
          id,
          targetFile: anchorMap[id]||null,
          state: 'skipped'
        });
      }
    }
  }
  out.sort((a,b)=>a.start-b.start);
  return out;
}

/* ==========================================================
   AUTO-SAFETY RULES
   ========================================================== */
function inRange(num){
  if(ROMAN_LIST.has(num)) return true; // solo Roman numerals always in range
  const n=Number(num);
  if(rangeMin!==null&&n<rangeMin) return false;
  if(rangeMax!==null&&n>rangeMax) return false;
  return true;
}
function defaultState(c){
  if(!c.targetFile)   return 'noanchor';  // red
  if(!inRange(c.num)) return 'skipped';   // outside the page range
  return 'linked';
}
function applyAutoRules(){
  for(const c of candidates) c.state=defaultState(c);
}

/* ==========================================================
   COMMIT — output built from state==='linked' only. Everything
   outside a linked number is copied verbatim, so the file is
   byte-identical except for the intended links.
   ========================================================== */
function buildOutput(){
  let out='',last=0,linked=0,forcedNoAnchor=0;
  for(const c of candidates){
    if(c.state!=='linked') continue;
    if(!c.targetFile){forcedNoAnchor++;continue;}  // cannot link without an anchor
    out+=srcContent.slice(last,c.start);
    out+=`<a epub:type="index-locator" href="${c.targetFile}#${c.id}">${c.num}</a>`;
    last=c.end;
    linked++;
  }
  out+=srcContent.slice(last);
  return {text:out,linked,forcedNoAnchor};
}

/* ==========================================================
   SYNTAX HIGHLIGHTING (code view)
   ========================================================== */
function hlAttrs(raw){
  return esc(raw).replace(
    /([\w:.\-]+)(\s*=\s*)("[^"]*"|'[^']*')/g,
    (m,name,eq,val)=>`<span class="t-attr">${name}</span><span class="t-punct">${eq}</span><span class="t-str">${val}</span>`
  );
}
function hlTag(tag){
  const m=/^(<\/?)([A-Za-z][\w:.\-]*)([\s\S]*?)(\/?>)$/.exec(tag);
  if(!m) return `<span class="t-punct">${esc(tag)}</span>`;
  return `<span class="t-punct">${esc(m[1])}</span>`+
         `<span class="t-tag">${esc(m[2])}</span>`+
         hlAttrs(m[3])+
         `<span class="t-punct">${esc(m[4])}</span>`;
}
function syntaxHighlight(raw){
  const re=/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/?[A-Za-z][^>]*>/g;
  let out='',last=0,m;
  while((m=re.exec(raw))!==null){
    out+=esc(raw.slice(last,m.index));
    const t=m[0];
    if(t.startsWith('<!--'))                        out+=`<span class="t-com">${esc(t)}</span>`;
    else if(t.startsWith('<!')||t.startsWith('<?')) out+=`<span class="t-meta">${esc(t)}</span>`;
    else                                            out+=hlTag(t);
    last=m.index+t.length;
  }
  return out+esc(raw.slice(last));
}
function highlightCode(content, links){
  const uniq=[...new Set(links)];
  const store=[];
  let work=content;
  for(const tag of uniq){
    if(!work.includes(tag)) continue;
    const i=store.push(tag)-1;
    work=work.split(tag).join(' '+i+'');
  }
  let out=syntaxHighlight(work);
  out=out.replace(/ (\d+)/g,(m,i)=>`<span class="hi">${syntaxHighlight(store[+i])}</span>`);
  return out;
}
function gutterFor(content){
  const n=content.split('\n').length;
  let s='';
  for(let i=1;i<=n;i++) s+=i+(i<n?'\n':'');
  return s;
}

/* ==========================================================
   PREVIEW — the original document with every candidate wrapped
   in a live span. Surrounding file text is left untouched;
   only the number spans are real HTML.
   ========================================================== */
function buildPreviewHTML(){
  let out='',last=0;
  candidates.forEach((c,i)=>{
    out+=srcContent.slice(last,c.start);
    out+=`<span class="num-highlight ${c.state}"`+
         ` data-i="${i}"`+
         ` data-num="${escAttr(c.num)}"`+
         ` data-id="${escAttr(c.id)}"`+
         ` data-target="${escAttr(c.targetFile||'')}"`+
         ` data-state="${c.state}"`+
         ` role="button" tabindex="0">${c.num}</span>`;
    last=c.end;
  });
  out+=srcContent.slice(last);
  return sanitizeDoc(out);
}

/* The index file is the user's own, but it still gets injected into this page —
   strip anything executable or layout-hijacking before rendering. */
function sanitizeDoc(s){
  const b=/<body[^>]*>([\s\S]*?)<\/body\s*>/i.exec(s);
  let h=b?b[1]:s;
  // strip executable blocks
  h=h.replace(/<(script|style|iframe|object|embed|noscript|template)\b[\s\S]*?<\/\1\s*>/gi,'')
  // strip void elements that don't belong in body
     .replace(/<(script|style|link|meta|base|img|input|form)\b[^>]*\/?>/gi,'')
  // strip event handlers
     .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,'')
  // strip javascript: hrefs
     .replace(/\s(?:src|href|xlink:href)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi,'');
  // if result is empty (body tag not found or stripped everything), return original stripped of head
  if(!h.trim()){
    const head=/<head\b[\s\S]*?<\/head\s*>/i.exec(s);
    h=head?s.slice(head.index+head[0].length):s;
  }
  return h;
}

/* pagebreak anchors are markers only, never clickable — converting them
   to spans up front avoids invalid nested <a> when one sits inside an
   outer <a href> (which auto-closes the outer link mid-sentence). */
function pagebreakAnchorsToSpans(html){
  return html.replace(/<a\s+id="(pagebreak_[^"]+)"\s*\/?>(<\/a>)?/gi,'<span id="$1"></span>');
}
function pagebreakSpansToAnchors(html){
  return html.replace(/<span\s+id="(pagebreak_[^"]+)">\s*<\/span>/gi,'<a id="$1"/>');
}

/* ==========================================================
   COUNTS / SYNC
   ========================================================== */
function counts(){
  let sel=0,noAnchor=0;
  for(const c of candidates){
    if(c.state==='linked'&&c.targetFile) sel++;
    if(!c.targetFile) noAnchor++;
  }
  return {sel,noAnchor,total:candidates.length};
}
function updateStats(animate){
  const {sel,noAnchor,total}=counts();
  const set=(id,v)=>{
    const el=document.getElementById(id);
    if(!el) return;
    if(animate) countUp(el,v); else el.textContent=v.toLocaleString();
  };
  set('cTotal',total);
  set('cFixed',sel);
  set('cNotFound',noAnchor);
  set('cFiles',Object.keys(fileHandles).length);
}
function updateSelCount(){
  const {sel,total}=counts();
  const el=document.getElementById('selCount');
  if(el) el.innerHTML=`<b>${sel.toLocaleString()}</b> of ${total.toLocaleString()} numbers selected`;
}

/* ==========================================================
   ROMAN NUMERAL SELECTION LINKING (Enter key)
   ========================================================== */
document.addEventListener('keydown', e => {
  if(e.key !== 'Enter') return;
  if(!romanMode) return;

  const preview = document.getElementById('previewContainer');
  if(!preview) return;

  const sel = window.getSelection();
  if(!sel || sel.isCollapsed || sel.rangeCount === 0) return;

  const range = sel.getRangeAt(0);
  if(!preview.contains(range.commonAncestorContainer)) return;

  let count = 0;
  preview.querySelectorAll('.num-highlight').forEach(span => {
    const i = Number(span.dataset.i);
    const c = candidates[i];
    if(!c) return;
    if(!ROMAN_LIST.has(c.num) && !ROMAN_LIST.has(c.num.toLowerCase())) return;
    if(!c.targetFile) return;

    // check if span overlaps the selection using Range comparison
    const spanRange = document.createRange();
    spanRange.selectNode(span);
    const selRange = sel.getRangeAt(0);
    const afterEnd   = selRange.compareBoundaryPoints(Range.START_TO_END, spanRange) < 0;
    const beforeStart= selRange.compareBoundaryPoints(Range.END_TO_START, spanRange) > 0;
    if(afterEnd || beforeStart) return;

    c.state = 'linked';
    paintSpan(i);
    count++;
  });

  if(!count){ toast('No Roman numerals with anchors found in selection', 'error'); return; }

  updateSelCount();
  updateStats(false);
  toast(`${count} Roman numeral${count===1?'':'s'} linked`, 'success');
  sel.removeAllRanges();
  e.preventDefault();
});

/* write one candidate's state onto its span + its table row */
function paintSpan(i){
  const c=candidates[i];
  const span=document.querySelector(`.num-highlight[data-i="${i}"]`);
  if(span){
    span.dataset.state=c.state;
    span.classList.remove('linked','skipped','noanchor');
    span.classList.add(c.state);
  }
  const row=document.querySelector(`#fixBody tr[data-i="${i}"]`);
  if(row) row.replaceWith(buildRow(i));
  icons();
}
function paintAll(){
  candidates.forEach((c,i)=>{
    const span=document.querySelector(`.num-highlight[data-i="${i}"]`);
    if(span){
      span.dataset.state=c.state;
      span.classList.remove('linked','skipped','noanchor');
      span.classList.add(c.state);
    }
  });
  renderTable(false);
  updateSelCount();
  updateStats(false);
}

/* ==========================================================
   TOGGLE
   ========================================================== */
function cycleState(span){
  const i=Number(span.dataset.i);
  const c=candidates[i];
  if(!c) return;
  if(!c.targetFile){
    // no anchor: allow a forced pick, but it cannot produce a link
    c.state = c.state==='noanchor' ? 'linked' : 'noanchor';
    if(c.state==='linked')
      toast(`No anchor for ${c.id} — it stays a plain number when applied`,'error');
  }else{
    c.state = c.state==='linked' ? 'skipped' : 'linked';
  }
  paintSpan(i);
  updateSelCount();
  updateStats(false);
}

/* ==========================================================
   RIGHT COLUMN — fixes table
   ========================================================== */
const MAX_ROWS=400;

function statusPill(c){
  if(c.state==='linked'){
    return c.targetFile
      ? `<span class="pill pill-pass"><i data-lucide="check"></i>Linked</span>`
      : `<span class="pill pill-warn"><i data-lucide="alert-triangle"></i>No Anchor</span>`;
  }
  if(c.state==='noanchor')
    return `<span class="pill pill-fail"><i data-lucide="x"></i>No Anchor</span>`;
  return `<span class="pill pill-skip"><i data-lucide="minus"></i>Skipped</span>`;
}

function buildRow(i){
  const c=candidates[i];
  const tr=document.createElement('tr');
  tr.dataset.i=i;
  if(c.state!=='linked') tr.className='is-skipped';
  tr.innerHTML=
    `<td class="cell-num">${c.num}</td>`+
    `<td class="cell-mono">${c.id}</td>`+
    `<td class="cell-mono">${c.targetFile?c.targetFile:'<span class="cell-dash">&mdash;</span>'}</td>`+
    `<td>${statusPill(c)}</td>`;
  return tr;
}

function renderTable(onlyApplied){
  const tbody=document.getElementById('fixBody');
  if(!tbody) return;
  const idx=candidates.map((c,i)=>i)
    .filter(i=>onlyApplied?(candidates[i].state==='linked'&&candidates[i].targetFile):true);
  const shown=idx.slice(0,MAX_ROWS);
  tbody.innerHTML='';
  for(const i of shown) tbody.appendChild(buildRow(i));

  const note=document.getElementById('tableNote');
  if(note){
    note.innerHTML=idx.length>MAX_ROWS
      ? `${(idx.length-MAX_ROWS).toLocaleString()} more entries not listed &mdash; all are applied in the file on the left.`
      : '';
    note.hidden=idx.length<=MAX_ROWS;
  }
  const sub=document.getElementById('tableSub');
  if(sub) sub.textContent=`${idx.length.toLocaleString()} ${onlyApplied?'applied':'detected'}`;
  icons();
}

/* ==========================================================
   RENDER — two-column split view.
   Only innerHTML changes; no listeners are attached here.
   ========================================================== */
function renderResults(){
  mainBody.innerHTML=`
    <div class="split">

      <section class="panel">
        <div class="panel-head">
          <i data-lucide="eye"></i>
          <span class="panel-title">Preview &amp; Edit</span>
          <div class="seg" id="viewSeg"></div>
        </div>

        <div class="review-bar">
          <label class="switch">
            <input type="checkbox" id="anchorOnly" ${anchorOnly?'checked':''}/>
            <span class="track"></span>
            <span>Only link numbers with a matching anchor</span>
          </label>
          <div class="range-filter">
            <span>Range</span>
            <input type="number" id="rangeMin" placeholder="min" min="0"
                   value="${rangeMin===null?'':rangeMin}"/>
            <span>&ndash;</span>
            <input type="number" id="rangeMax" placeholder="max" min="0"
                   value="${rangeMax===null?'':rangeMax}"/>
          </div>
        </div>

        <div class="apply-row">
          <span class="sel-count" id="selCount"></span>

          <div class="num-search">
            <div class="ns-field">
              <i data-lucide="search" class="ns-icon"></i>
              <input type="text" id="numSearchInput" inputmode="numeric"
                     autocomplete="off" spellcheck="false"
                     placeholder="Find number" aria-label="Find a page number"/>
              <button class="ns-clear" id="numSearchClear" type="button"
                      hidden aria-label="Clear search"><i data-lucide="x"></i></button>
            </div>
            <div class="ns-nav" id="numSearchNav" hidden>
              <button class="ns-arrow" id="numSearchPrev" type="button"
                      aria-label="Previous match"><i data-lucide="chevron-left"></i></button>
              <span class="ns-count" id="numSearchCount"></span>
              <button class="ns-arrow" id="numSearchNext" type="button"
                      aria-label="Next match"><i data-lucide="chevron-right"></i></button>
            </div>
            <span class="ns-empty" id="numSearchEmpty" hidden role="status">Not found</span>
          </div>

          <span class="hint">Click a number to include or skip it</span>
          <button class="btn-apply" id="applyBtn">
            <i data-lucide="check-check"></i>Apply Selected
          </button>
        </div>

        <div class="panel-body">
          <div class="preview-doc" id="previewContainer">${buildPreviewHTML()}</div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <i data-lucide="list-checks"></i>
          <span class="panel-title">Fixes</span>
          <span class="panel-sub"><span id="tableSub"></span></span>
        </div>
        <div class="panel-body">
          <table class="fix-table">
            <thead>
              <tr><th>Number</th><th>Pagebreak ID</th><th>Target File</th><th>Status</th></tr>
            </thead>
            <tbody id="fixBody"></tbody>
          </table>
          <div class="table-note" id="tableNote" hidden></div>
        </div>
      </section>

    </div>`;

  renderTable(false);
  updateSelCount();
  resetSearch();
  icons();
}

/* ==========================================================
   NUMBER SEARCH — jump to a candidate span in the preview.
   Exact data-num matches win; partial matches are the fallback.
   ========================================================== */
let searchMatches=[], searchPos=0;

function resetSearch(){
  searchMatches=[]; searchPos=0;
  const input=document.getElementById('numSearchInput');
  if(input) input.value='';
  paintSearchUI();
}

function paintSearchUI(){
  const clear=document.getElementById('numSearchClear'),
        nav  =document.getElementById('numSearchNav'),
        count=document.getElementById('numSearchCount'),
        empty=document.getElementById('numSearchEmpty'),
        input=document.getElementById('numSearchInput');
  if(!input) return;
  const q=input.value.trim();
  if(clear) clear.hidden=q==='';
  if(nav)   nav.hidden=searchMatches.length<2;
  if(count) count.textContent=searchMatches.length
    ? `${searchPos+1} of ${searchMatches.length}` : '';
  if(empty) empty.hidden=!(q!==''&&searchMatches.length===0);
}

function runSearch(){
  const input=document.getElementById('numSearchInput');
  if(!input) return;
  const q=input.value.trim();
  searchMatches=[]; searchPos=0;
  if(q!==''){
    const exact=[], partial=[];
    candidates.forEach((c,i)=>{
      if(c.num===q) exact.push(i);
      else if(c.num.includes(q)) partial.push(i);
    });
    searchMatches=exact.length?exact:partial;
  }
  paintSearchUI();
  if(searchMatches.length) focusNumber(searchMatches[0]);
}

function stepSearch(delta){
  if(!searchMatches.length) return;
  const n=searchMatches.length;
  searchPos=(searchPos+delta+n)%n;
  paintSearchUI();
  focusNumber(searchMatches[searchPos]);
}

/* ==========================================================
   ACTIONS
   ========================================================== */
function focusNumber(i){
  const span=document.querySelector(`.num-highlight[data-i="${i}"]`);
  if(!span) return;
  span.scrollIntoView({behavior:'smooth',block:'center'});
  span.classList.remove('flash');
  void span.offsetWidth;              // restart the animation
  span.classList.add('flash');
}

function readRange(){
  const a=document.getElementById('rangeMin'), b=document.getElementById('rangeMax');
  if(!a||!b) return;
  rangeMin=a.value.trim()===''?null:Number(a.value.trim());
  rangeMax=b.value.trim()===''?null:Number(b.value.trim());
  applyAutoRules();
  paintAll();
  const {sel,total}=counts();
  toast(`Range applied — ${sel.toLocaleString()} of ${total.toLocaleString()} selected`,'success');
}

function toggleAnchorOnly(on){
  anchorOnly=on;
  if(on){
    let n=0;
    for(const c of candidates)
      if(!c.targetFile&&c.state==='linked'){c.state='noanchor';n++;}
    paintAll();
    toast(n?`${n} anchorless number(s) skipped`:'Anchor-only filter on','success');
  }else{
    toast('Anchor-only filter off — anchorless numbers can be force-selected','success');
  }
}

function applySelected(){
  const {text,linked,forcedNoAnchor}=buildOutput();
  fixedContent=text;
  applied=true;
  saveBtn.disabled=false;
  copyBtn.disabled=false;
  renderTable(true);
  let msg=`Applied — ${linked.toLocaleString()} link${linked===1?'':'s'} in the output`;
  if(forcedNoAnchor) msg+=`, ${forcedNoAnchor} skipped (no anchor)`;
  toast(msg,'success');
}

/* ==========================================================
   DELEGATED EVENTS — attached ONCE, at load, to #mainBody.
   #mainBody lives in index.html and is never replaced; only
   its innerHTML changes. Nothing below re-binds on re-render.
   ========================================================== */
mainBody.addEventListener('click',e=>{
  const span=e.target.closest('.num-highlight');
  if(span){cycleState(span);return;}

  if(e.target.closest('#applyBtn')){applySelected();return;}

  if(e.target.closest('#numSearchPrev')){stepSearch(-1);return;}
  if(e.target.closest('#numSearchNext')){stepSearch(1);return;}
  if(e.target.closest('#numSearchClear')){
    resetSearch();
    const input=document.getElementById('numSearchInput');
    if(input) input.focus();
    return;
  }

  const row=e.target.closest('#fixBody tr');
  if(row&&row.dataset.i!==undefined){focusNumber(row.dataset.i);return;}
});

mainBody.addEventListener('keydown',e=>{
  if(e.target.id==='numSearchInput'){
    if(e.key==='Enter'){e.preventDefault();stepSearch(e.shiftKey?-1:1);}
    else if(e.key==='Escape'){e.preventDefault();resetSearch();}
    return;
  }
  const span=e.target.closest&&e.target.closest('.num-highlight');
  if(span&&(e.key==='Enter'||e.key===' ')){e.preventDefault();cycleState(span);}
});

mainBody.addEventListener('input',e=>{
  if(e.target.id==='numSearchInput') runSearch();
});

mainBody.addEventListener('mouseover',e=>{
  const span=e.target.closest('.num-highlight');
  if(span){showTooltip(span);positionTooltip(e);}
});
mainBody.addEventListener('mousemove',e=>{
  const span=e.target.closest('.num-highlight');
  if(span){ if(tip.hidden) showTooltip(span); positionTooltip(e); }
  else if(!tip.hidden) hideTooltip();
});
mainBody.addEventListener('mouseout',e=>{
  if(e.target.closest('.num-highlight')) hideTooltip();
});
mainBody.addEventListener('focusin',e=>{
  const span=e.target.closest&&e.target.closest('.num-highlight');
  if(span){
    showTooltip(span);
    const r=span.getBoundingClientRect();
    positionTooltip({clientX:r.left,clientY:r.bottom});
  }
});
mainBody.addEventListener('focusout',e=>{
  if(e.target.closest&&e.target.closest('.num-highlight')) hideTooltip();
});
mainBody.addEventListener('scroll',()=>{ if(!tip.hidden) hideTooltip(); },true);

mainBody.addEventListener('change',e=>{
  if(e.target.id==='anchorOnly'){toggleAnchorOnly(e.target.checked);return;}
  if(e.target.id==='rangeMin'||e.target.id==='rangeMax'){readRange();return;}
});

/* ==========================================================
   RUN — scan, then hand over to review
   ========================================================== */
runBtn.addEventListener('click',async()=>{
  runBtn.disabled=true;
  runBtnText.textContent='Scanning...';
  const spinIcon=runBtn.querySelector('svg,i');
  if(spinIcon) spinIcon.classList.add('spin');
  showSkeletons();
  showProgress('Mapping anchors');
  saveBtn.disabled=true;
  copyBtn.disabled=true;
  applied=false;
  fixedContent='';
  hideTooltip();
  try{
    const anchorMap=await buildAnchorMap((done,total,fname)=>{
      setProgress(done,total,`${done}/${total} · ${fname}`);
    });
    setProgress(1,1,'Detecting numbers');
    srcContent=await readFile(fileHandle);
    candidates=collectCandidates(srcContent,anchorMap);
    applyAutoRules();
    hideProgress();

    summaryBar.hidden=false;
    updateStats(true);
    renderResults();

    const {sel,noAnchor,total}=counts();
    toast(`${total.toLocaleString()} number(s) found — ${sel.toLocaleString()} ready to link`+
          (noAnchor?`, ${noAnchor.toLocaleString()} without an anchor`:'')+
          '. Review, then Apply Selected.','success',4200);

  }catch(e){
    hideProgress();
    console.error(e);
    toast('Error: '+e.message,'error');
    summaryBar.hidden=true;
    mainBody.innerHTML=`
      <div class="empty-state is-error">
        <span class="empty-icon"><i data-lucide="alert-triangle"></i></span>
        <h2>Scan failed</h2>
        <p>${esc(e.message)}</p>
      </div>`;
    icons();
  }
  const doneIcon=runBtn.querySelector('svg,i');
  if(doneIcon) doneIcon.classList.remove('spin');
  runBtnText.textContent='Scan & Fix';
  checkReady();
});

/* ==========================================================
   SAVE / COPY — only ever write the applied output
   ========================================================== */
saveBtn.addEventListener('click',async()=>{
  if(!fileHandle||!applied){toast('Click "Apply Selected" first','error');return;}
  try{
    const writable=await fileHandle.createWritable();
    await writable.write(fixedContent);
    await writable.close();
    toast(`Saved: ${fileHandle.name}`,'success');
  }catch(e){toast('Save error: '+e.message,'error');}
});

copyBtn.addEventListener('click',()=>{
  if(!applied){toast('Click "Apply Selected" first','error');return;}
  navigator.clipboard.writeText(fixedContent)
    .then(()=>toast('Copied to clipboard','success'))
    .catch(e=>toast('Copy failed: '+e.message,'error'));
});

/* ==========================================================
   TAB SWITCHER
   ========================================================== */
const tabBtn1=document.getElementById('tabBtn1'),
      tabBtn2=document.getElementById('tabBtn2'),
      tabBtn3=document.getElementById('tabBtn3'),
      tabPane1=document.getElementById('tabPane1'),
      tabPane2=document.getElementById('tabPane2'),
      tabPane3=document.getElementById('tabPane3'),
      sidebarEl=document.querySelector('.sidebar');

function setTab(n){
  tabBtn1.classList.toggle('active',n===1);
  tabBtn2.classList.toggle('active',n===2);
  if(tabBtn3) tabBtn3.classList.toggle('active',n===3);
  tabPane1.hidden=n!==1;
  tabPane2.hidden=n!==2;
  if(tabPane3) tabPane3.hidden=n!==3;
  sidebarEl.dataset.activeTab=String(n);
  hideClPopup();
  closeAlPopup();
}
tabBtn1.addEventListener('click',()=>setTab(1));
tabBtn2.addEventListener('click',()=>setTab(2));
if(tabBtn3) tabBtn3.addEventListener('click',()=>setTab(3));

/* ==========================================================
   CONTENTS LINKER — STATE
   ========================================================== */
let clFileHandle=null, clRawContent='', clDocBody='', clLinks=[];

const clFileColorMap = new Map(); // fileName -> color

let clUndoStack = []; // each entry: { domHTML: string, links: clLinks shallow copy }
const CL_UNDO_LIMIT = 50;

function clPushUndo(){
  const docView = document.getElementById('clDocView');
  if(!docView) return;
  clUndoStack.push({
    domHTML: docView.innerHTML,
    links: clLinks.map(l => ({...l}))
  });
  if(clUndoStack.length > CL_UNDO_LIMIT) clUndoStack.shift();
}

function clUndo(){
  if(!clUndoStack.length){ toast('Nothing to undo','error'); return; }
  const snap = clUndoStack.pop();
  const docView = document.getElementById('clDocView');
  if(!docView) return;
  docView.innerHTML = snap.domHTML;
  clLinks = snap.links;

  // re-attach node references from restored DOM
  // linked-item nodes in snap.links are stale (from old DOM); re-map by index
  const items = Array.from(docView.querySelectorAll('.linked-item'));
  clLinks.forEach((l, i) => { if(items[i]) l.node = items[i]; });

  // re-attach unlink button listeners (event delegation on clBody handles this already)
  // re-populate id dropdowns for restored linked-items
  items.forEach(span => {
    const badge = span.querySelector('.link-badge');
    const a = span.querySelector('a.linked-text');
    if(!badge || !a) return;
    const fname = badge.dataset.file;
    const href = a.getAttribute('data-href') || a.getAttribute('href') || '';
    const frag = href.includes('#') ? href.split('#')[1] : '';
    const select = badge.querySelector('.badge-id-select');
    // only re-populate if still in loading state or empty
    if(select && (select.dataset.loading || select.options.length <= 1)){
      populateIdDropdown(span, fname, a.textContent, frag);
    }
  });

  syncClContent();
  renderClLog();
  icons();
  toast('Undone','success');
}

function clRandomLightColor(){
  const h = Math.floor(Math.random() * 360);
  const s = 50 + Math.floor(Math.random() * 20);
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const l = isDark
    ? 18 + Math.floor(Math.random() * 8)   // 18–26% for dark mode
    : 88 + Math.floor(Math.random() * 8);  // 88–96% for light mode
  return `hsl(${h},${s}%,${l}%)`;
}

function clColorForFile(fname){
  if(!fname) return '';
  if(!clFileColorMap.has(fname)){
    clFileColorMap.set(fname, clRandomLightColor());
  }
  return clFileColorMap.get(fname);
}

const pickContents=document.getElementById('pickContents'),
      clFileName=document.getElementById('clFileName'),
      clBody=document.getElementById('clBody'),
      clSaveBtn=document.getElementById('clSaveBtn'),
      clCopyBtn=document.getElementById('clCopyBtn');

pickContents.addEventListener('click',async()=>{
  if(!dirHandle){toast('Pick the folder first','error');return;}
  try{
    let handle;
    [handle]=await window.showOpenFilePicker({
      id:'contents-file',
      startIn:dirHandle,
      types:[{description:'XHTML/HTML',accept:{'text/html':['.xhtml','.html']}}],
      multiple:false
    });
    clFileHandle=handle;
    clRawContent=await readFile(clFileHandle);
    clLinks=[];
    clFileColorMap.clear();
    clUndoStack=[];
    document.getElementById('contentsBtnText').textContent=clFileHandle.name;
    pickContents.classList.add('selected');
    document.getElementById('step2b').classList.add('done');
    const st=document.getElementById('contentsStatus');
    st.textContent='Ready';
    st.className='step-status ok';
    clFileName.textContent=clFileHandle.name;
    renderClDoc();
    clSaveBtn.disabled=false;
    clCopyBtn.disabled=false;
  }catch(e){if(e.name!=='AbortError')toast('Error: '+e.message,'error');}
});

/* ==========================================================
   CONTENTS LINKER — RENDER
   ========================================================== */
function fileNameOf(href){
  return String(href||'').split('/').pop().split('#')[0];
}

// Cache: fileName -> array of IDs from that file (excluding pagebreak_*)
const clIdCache = new Map();

async function loadFileIds(fileName){
  if(clIdCache.has(fileName)) return clIdCache.get(fileName);
  const handle = fileHandles[fileName];
  if(!handle){ clIdCache.set(fileName, []); return []; }
  try{
    const content = await readFile(handle);

    // Build file prefix: take everything up to the 2nd underscore or hyphen
    // e.g. "bgc_64195_001.xhtml" -> "bgc_64195"
    const baseName = fileName.replace(/\.[^.]+$/, ''); // strip extension
    const sep = /[_-]/;
    const parts = baseName.split(sep);
    const filePrefix = parts.length >= 2
      ? baseName.slice(0, baseName.indexOf(parts[1]) + parts[1].length)
      : baseName;

    const ids = [];
    const re = /\bid="([^"]+)"/g;
    let m;
    while((m = re.exec(content)) !== null){
      const id = m[1];
      // exclude pagebreak anchors
      if(/^pagebreak_/i.test(id)) continue;
      // exclude IDs starting with the file's own name prefix
      if(id.toLowerCase().startsWith(filePrefix.toLowerCase())) continue;
      ids.push(id);
    }
    // dedupe, preserve order
    const unique = [...new Set(ids)];
    clIdCache.set(fileName, unique);
    return unique;
  }catch(e){
    clIdCache.set(fileName, []);
    return [];
  }
}

// Given TOC text and a list of IDs from the file, return the best matching ID or null.
// Match is case-insensitive.
function resolveSectionId(tocText, ids){
  if(!ids || !ids.length) return null;
  const lowerIds = ids.map(id => ({id, lower: id.toLowerCase()}));
  const text = tocText.trim();

  // 1) Try dotted number pattern -> section-<n>
  const numMatch = text.match(/\b(\d+(?:\.\d+)+)\b/);
  if(numMatch){
    const target = ('section-' + numMatch[1]).toLowerCase();
    const hit = lowerIds.find(x => x.lower === target);
    if(hit) return hit.id;
  }

  // 2) Try leading single number -> section-<n>
  const singleMatch = text.match(/^\s*0*(\d+)\b/);
  if(singleMatch){
    const target = ('section-' + singleMatch[1]).toLowerCase();
    const hit = lowerIds.find(x => x.lower === target);
    if(hit) return hit.id;
  }

  // 3) Keyword matching (case-insensitive), test in order
  const lowerText = text.toLowerCase();
  const keywords = ['references','reference','preface','index','bibliography','glossary','appendix','foreword','introduction','conclusion','acknowledgements','acknowledgments'];
  for(const kw of keywords){
    if(lowerText.includes(kw)){
      const hit = lowerIds.find(x => x.lower === kw);
      if(hit) return hit.id;
    }
  }

  return null;
}

/* wraps a plain <a href> into: <span class="linked-item"><a class="linked-text">...</a><span class="link-badge">...</span></span> */
function wrapAnchorAsLinkedItem(a){
  const href = a.getAttribute('href') || '';
  const fname = fileNameOf(href);
  const frag = href.includes('#') ? href.split('#')[1] : '';
  const span = document.createElement('span');
  span.className = 'linked-item';
  a.classList.add('linked-text');
  a.setAttribute('data-href', href);

  const badge = document.createElement('span');
  badge.className = 'link-badge';
  badge.dataset.href = href;
  badge.dataset.file = fname;
  badge.innerHTML = `
    <span class="badge-file">${esc(fname)}</span>
    <select class="badge-id-select" data-loading="1">
      <option value="">(none)</option>
    </select>
    <button type="button" class="unlink-btn" aria-label="Unlink"><i data-lucide="x"></i></button>`;

  a.replaceWith(span);
  span.appendChild(a);
  span.appendChild(badge);

  // populate dropdown asynchronously
  populateIdDropdown(span, fname, a.textContent, frag);

  // tint the parent <p> with the file's color
  const parentP = span.closest('p');
  const tintColor = clColorForFile(fname);
  if(parentP && tintColor) parentP.style.backgroundColor = tintColor;

  return span;
}

async function populateIdDropdown(spanEl, fname, tocText, currentFrag){
  const select = spanEl.querySelector('.badge-id-select');
  if(!select) return;
  const ids = await loadFileIds(fname);
  const bestGuess = currentFrag || resolveSectionId(tocText, ids) || '';

  // build options
  let html = '<option value="">(none)</option>';
  for(const id of ids){
    html += `<option value="${esc(id)}">${esc(id)}</option>`;
  }
  select.innerHTML = html;
  select.value = bestGuess;
  select.removeAttribute('data-loading');

  // apply the best guess immediately if not already applied
  if(bestGuess && !currentFrag){
    applyFragmentChange(spanEl, bestGuess);
  }
}

function applyFragmentChange(spanEl, newFrag){
  clPushUndo();
  const a = spanEl.querySelector('a.linked-text');
  const badge = spanEl.querySelector('.link-badge');
  if(!a || !badge) return;
  const fname = badge.dataset.file || fileNameOf(a.getAttribute('href') || '');
  const newHref = newFrag ? `${fname}#${newFrag}` : fname;
  a.setAttribute('href', newHref);
  a.setAttribute('data-href', newHref);
  badge.dataset.href = newHref;
  syncClContent();
}

function renderClDoc(){
  clBody.innerHTML=`
    <div class="cl-split">
      <section class="cl-doc-panel">
        <div class="panel-head">
          <i data-lucide="file-text"></i>
          <span class="panel-title">Contents</span>
        </div>
        <div class="cl-doc-body" id="clDocView"></div>
      </section>
      <section class="cl-log-panel">
        <div class="cl-log-head">
          <i data-lucide="history"></i>
          <span class="panel-title" id="clLogCount">0 links added</span>
        </div>
        <div class="cl-log-body" id="clLogBody"></div>
      </section>
    </div>`;

  const docView=document.getElementById('clDocView');
  docView.innerHTML=pagebreakAnchorsToSpans(sanitizeDoc(clRawContent));

  clLinks=[];
  Array.from(docView.querySelectorAll('a[href]')).forEach(a=>{
    const text=a.textContent, href=a.getAttribute('href')||'';
    const span=wrapAnchorAsLinkedItem(a);
    clLinks.push({originalText:text,targetFile:fileNameOf(href),node:span,existing:true});
  });

  syncClContent();
  renderClLog();
  icons();
}

function renderClLog(){
  const body=document.getElementById('clLogBody');
  const count=document.getElementById('clLogCount');
  if(!body) return;
  count.textContent=`${clLinks.length} link${clLinks.length===1?'':'s'} added`;
  if(!clLinks.length){
    body.innerHTML=`<div class="cl-log-empty">No links added yet</div>`;
    icons();
    return;
  }
  body.innerHTML=clLinks.map(l=>`
    <div class="cl-log-row">
      <span class="cl-log-text">${esc(l.originalText)}</span>
      <span class="cl-log-arrow"><i data-lucide="arrow-right"></i><span class="cl-log-target">${esc(l.targetFile)}</span></span>
    </div>`).join('');
  icons();
}

/* ==========================================================
   CONTENTS LINKER — SELECTION -> POPUP
   ========================================================== */
const clPopup=document.getElementById('clPopup'),
      clPopupSel=document.getElementById('clPopupSel'),
      clPopupSearch=document.getElementById('clPopupSearch'),
      clPopupList=document.getElementById('clPopupList'),
      clPopupCancel=document.getElementById('clPopupCancel');

let clPendingRange=null, clPendingText='';

function hideClPopup(){
  clPopup.hidden=true;
  clPendingRange=null;
  clPendingText='';
}

function truncate(s,n){return s.length>n?s.slice(0,n)+'...':s;}

/* strict already-linked check: true only when the selection sits
   inside (or is) an <a> / .linked-item — never for merely nearby text */
function isSelectionAlreadyLinked(selection){
  if(!selection||selection.rangeCount===0) return false;
  const range=selection.getRangeAt(0);
  const ancestor=range.commonAncestorContainer;
  const el=ancestor.nodeType===Node.TEXT_NODE?ancestor.parentElement:ancestor;
  if(!el||typeof el.closest!=='function') return false;
  return !!(el.closest('a')||el.closest('.linked-item'));
}

/* true when the selection crosses INTO a linked item without being
   fully inside it — e.g. starts in plain text, ends inside a link */
function selectionOverlapsLinkedItem(range,docView){
  const items=docView.querySelectorAll('.linked-item');
  for(const item of items){
    const touches=range.intersectsNode
      ? range.intersectsNode(item)
      : item.compareDocumentPosition(range.commonAncestorContainer)&Node.DOCUMENT_POSITION_CONTAINS;
    if(touches&&!item.contains(range.commonAncestorContainer)&&range.commonAncestorContainer!==item)
      return true;
  }
  return false;
}

document.addEventListener('mouseup',e=>{
  if(tabPane2.hidden) return;
  if(e.target.closest('.cl-popup')) return;
  if(e.target.closest('.link-badge')) return;
  const sel=window.getSelection();
  if(!sel||sel.isCollapsed||sel.rangeCount===0){return;}
  const text=sel.toString().trim();
  if(!text) return;
  const docView=document.getElementById('clDocView');
  if(!docView) return;
  const range=sel.getRangeAt(0);

  // 1. must be fully inside the contents view
  if(!docView.contains(range.commonAncestorContainer)) return;

  // 2. reject selections that sit inside (or are) an existing link
  if(isSelectionAlreadyLinked(sel)){
    toast('This text is already linked','error');
    return;
  }

  // 3. reject selections that partially overlap an existing link
  if(selectionOverlapsLinkedItem(range,docView)){
    toast('Selection overlaps an existing link — please select plain text only','error');
    return;
  }

  clPendingRange=range.cloneRange();
  clPendingText=text;

  const rect=range.getBoundingClientRect();
  openClPopup(rect);
});

function openClPopup(rect){
  clPopupSel.textContent=`"${truncate(clPendingText,40)}"`;
  clPopupSearch.value='';
  renderClPopupList('');
  clPopup.hidden=false;

  const w=clPopup.offsetWidth||280, h=clPopup.offsetHeight||260;
  let x=rect.left, y=rect.bottom+8;
  if(x+w>window.innerWidth-8) x=window.innerWidth-w-8;
  if(x<8) x=8;
  if(y+h>window.innerHeight-8) y=rect.top-h-8;
  if(y<8) y=8;
  clPopup.style.left=x+'px';
  clPopup.style.top=y+'px';
  clPopupSearch.focus();
}

function renderClPopupList(filter){
  const names=Object.keys(fileHandles).filter(n=>
    n.toLowerCase().includes(filter.toLowerCase())).sort();
  if(!names.length){
    clPopupList.innerHTML=`<div class="cl-popup-empty">No matching files</div>`;
    return;
  }
  clPopupList.innerHTML=names.map(n=>
    `<button class="cl-popup-item" data-file="${escAttr(n)}"><i data-lucide="file"></i>${esc(n)}</button>`
  ).join('');
  icons();
}

clPopupSearch.addEventListener('input',()=>renderClPopupList(clPopupSearch.value));
clPopupCancel.addEventListener('click',hideClPopup);

clPopupList.addEventListener('click',e=>{
  const btn=e.target.closest('.cl-popup-item');
  if(!btn) return;
  const file=btn.dataset.file;
  linkPendingSelection(file);
});

document.addEventListener('mousedown',e=>{
  if(clPopup.hidden) return;
  if(e.target.closest('.cl-popup')) return;
  hideClPopup();
});

/* ==========================================================
   CONTENTS LINKER — LINK GENERATION
   ========================================================== */
async function linkPendingSelection(targetFile){
  if(!clPendingRange){hideClPopup();return;}
  clPushUndo();
  const range=clPendingRange, text=clPendingText;
  const docView=document.getElementById('clDocView');

  // safety check
  const tempSel={rangeCount:1,getRangeAt:()=>range};
  if(isSelectionAlreadyLinked(tempSel)||
     (docView&&selectionOverlapsLinkedItem(range,docView))){
    toast('This text is already linked','error');
    hideClPopup();
    window.getSelection().removeAllRanges();
    return;
  }

  // Find all <p> tags inside the docView that overlap the selection
  const paras=docView?Array.from(docView.querySelectorAll('p')):[];
  const overlapping=paras.filter(p=>{
    const pr=document.createRange();
    pr.selectNodeContents(p);
    return range.compareBoundaryPoints(Range.END_TO_START,pr)<0 &&
           range.compareBoundaryPoints(Range.START_TO_END,pr)>0;
  });

  if(overlapping.length<=1){
    // single paragraph — wrap normally
    const a=document.createElement('a');
    a.href=targetFile;
    try{
      range.surroundContents(a);
    }catch(err){
      const frag=range.extractContents();
      a.appendChild(frag);
      range.insertNode(a);
    }
    const span=wrapAnchorAsLinkedItem(a);
    if(docView) docView.normalize();
    clLinks.push({originalText:text,targetFile,node:span,existing:false});
  } else {
    // multi-paragraph with sequential section ID assignment
    const ids = await loadFileIds(targetFile);
    // build ordered pool of section-* IDs only
    let sectionPool = ids.filter(id => /^section-/i.test(id));

    let linked = 0;
    for(const p of overlapping){
      const pr = document.createRange();
      if(p === overlapping[0]){
        pr.setStart(range.startContainer, range.startOffset);
        pr.selectNodeContents(p);
        pr.setStart(range.startContainer, range.startOffset);
      } else if(p === overlapping[overlapping.length-1]){
        pr.selectNodeContents(p);
        pr.setEnd(range.endContainer, range.endOffset);
      } else {
        pr.selectNodeContents(p);
      }
      if(pr.collapsed) continue;
      const testSel = {rangeCount:1, getRangeAt:()=>pr};
      if(isSelectionAlreadyLinked(testSel)||selectionOverlapsLinkedItem(pr,docView)) continue;

      const a = document.createElement('a');
      a.href = targetFile;
      try{ pr.surroundContents(a); }
      catch(err){ const frag=pr.extractContents(); a.appendChild(frag); pr.insertNode(a); }

      const pText = a.textContent.trim();

      // resolve ID before wrapAnchorAsLinkedItem so we can pass it as currentFrag
      let resolvedId = null;
      const kwMatch = resolveSectionId(pText, ids);
      if(kwMatch){
        resolvedId = kwMatch;
        sectionPool = sectionPool.filter(id => id !== resolvedId);
      } else if(sectionPool.length){
        resolvedId = sectionPool.shift();
      }

      // pass resolvedId as currentFrag so populateIdDropdown pre-selects it
      // override wrapAnchorAsLinkedItem's internal populateIdDropdown call by
      // setting the href before wrapping so the fragment is already in the href
      if(resolvedId){
        a.href = `${targetFile}#${resolvedId}`;
      }

      const span = wrapAnchorAsLinkedItem(a);
      clLinks.push({originalText: pText, targetFile, node: span, existing: false});
      linked++;
    }

    if(docView) docView.normalize();
    toast(`Linked ${linked} paragraph${linked===1?'':'s'} -> ${targetFile}`,'success');
    hideClPopup();
    window.getSelection().removeAllRanges();
    syncClContent();
    renderClLog();
    icons();
    return;
  }

  syncClContent();
  renderClLog();
  icons();
  toast(`Linked '${truncate(text,40)}' -> ${targetFile}`,'success');
  hideClPopup();
  window.getSelection().removeAllRanges();
}

/* single source of truth: always re-derive the working/save content
   fresh from the live DOM — never trust a cached string. Badges/UI
   wrapper markup is stripped so the output is plain <a href> only. */
function syncClContent(){
  const docView=document.getElementById('clDocView');
  if(!docView){clDocBody=clRawContent;return clRawContent;}

  // Get all <p> tags from the live DOM in order
  const domParas=Array.from(docView.querySelectorAll('p'));

  // Get all <p> blocks from clRawContent in order
  const rawParaRe=/<p\b[^>]*>[\s\S]*?<\/p>/g;
  const rawParas=[];
  let rm;
  while((rm=rawParaRe.exec(clRawContent))!==null){
    rawParas.push({raw:rm[0], start:rm.index, end:rm.index+rm[0].length});
  }

  if(domParas.length!==rawParas.length){
    // paragraph count mismatch — fall back to raw content unchanged
    clDocBody=clRawContent;
    return clRawContent;
  }

  // Build output by replacing each raw <p> block with the linked version
  let result=clRawContent;
  let offset=0;

  for(let i=0;i<domParas.length;i++){
    const domP=domParas[i];
    const rawP=rawParas[i];

    // Check if this <p> has a linked-item in the DOM
    const linkedItem=domP.querySelector('.linked-item');
    if(!linkedItem){
      // Check if it had a link before (existing link) — keep raw as-is
      continue;
    }

    const a=linkedItem.querySelector('a.linked-text');
    if(!a) continue;
    const href=a.getAttribute('data-href')||a.getAttribute('href')||'';

    // Get the raw <p> opening tag and inner content
    const rawOpenMatch=/^(<p\b[^>]*>)([\s\S]*?)(<\/p>)$/.exec(rawP.raw);
    if(!rawOpenMatch) continue;

    const openTag=rawOpenMatch[1];
    const innerRaw=rawOpenMatch[2];
    const closeTag=rawOpenMatch[3];

    // Wrap inner content with <a href> — preserving raw entities
    const newRaw=`${openTag}<a href="${href}">${innerRaw}</a>${closeTag}`;

    // Replace in result using offset-adjusted positions
    const adjStart=rawP.start+offset;
    const adjEnd=rawP.end+offset;
    result=result.slice(0,adjStart)+newRaw+result.slice(adjEnd);
    offset+=newRaw.length-rawP.raw.length;
  }

  // Handle existing links that were there before (not from linked-items)
  // — they are already in clRawContent so no action needed.

  clDocBody=result;
  return result;
}

/* ==========================================================
   CONTENTS LINKER — UNLINK (inline badge ×)
   ========================================================== */
function unlinkItem(itemEl){
  if(!itemEl||!itemEl.parentNode) return;
  clPushUndo();
  const a=itemEl.querySelector('a.linked-text');
  const text=a?a.textContent:itemEl.firstChild?itemEl.firstChild.textContent:'';
  const idx=clLinks.findIndex(l=>l.node===itemEl);
  const textNode=document.createTextNode(text);
  itemEl.replaceWith(textNode);

  // find the <p> that contained this item (look at the textNode's parent after replacement)
  const parentP = textNode.parentElement && textNode.parentElement.closest('p');
  if(parentP && !parentP.querySelector('.linked-item')){
    parentP.style.backgroundColor = '';
  }

  const docView=document.getElementById('clDocView');
  if(docView) docView.normalize();   // merge the freed text back with its neighbors

  if(idx>-1) clLinks.splice(idx,1);
  syncClContent();                    // re-derive the source of truth from the DOM
  renderClLog();
  toast(`Unlinked '${truncate(text,40)}'`,'success');
}

document.getElementById('clBody').addEventListener('click',e=>{
  const unlinkBtn=e.target.closest('.unlink-btn');
  if(unlinkBtn){
    unlinkItem(unlinkBtn.closest('.linked-item'));
    return;
  }
  if(e.target.closest('a.linked-text')) e.preventDefault();
});

document.getElementById('clBody').addEventListener('change', e => {
  const sel = e.target.closest('.badge-id-select');
  if(!sel) return;
  const span = sel.closest('.linked-item');
  if(!span) return;
  applyFragmentChange(span, sel.value);
});

/* ==========================================================
   CONTENTS LINKER — SAVE / COPY
   ========================================================== */
function buildClOutput(){
  return pagebreakSpansToAnchors(clDocBody||clRawContent);
}

clSaveBtn.addEventListener('click',async()=>{
  if(!clFileHandle){toast('Pick a contents file first','error');return;}
  try{
    syncClContent();
    const out=buildClOutput();
    const writable=await clFileHandle.createWritable();
    await writable.write(out);
    await writable.close();
    toast(`Saved: ${clFileHandle.name}`,'success');
  }catch(e){toast('Save error: '+e.message,'error');}
});

clCopyBtn.addEventListener('click',()=>{
  if(!clFileHandle){toast('Pick a contents file first','error');return;}
  syncClContent();
  navigator.clipboard.writeText(buildClOutput())
    .then(()=>toast('Copied to clipboard','success'))
    .catch(e=>toast('Copy failed: '+e.message,'error'));
});

/* ==========================================================
   ANCHOR LINKER — TAB 3
   Auto-links "Section X.Y" references to same-file id="section-X.Y"
   anchors. All patching happens on the raw string so entities such as
   &#x2013; and &#x2019; survive untouched — the DOM is render-only.
   ========================================================== */
let alFileHandle=null,
    alRawContent='',       // untouched file text — every offset below points here
    alWorkingContent='',   // raw + links, clean — the only thing ever saved
    alDisplayContent='',   // raw + links + preview markers — never saved
    alFileIds=[],          // ids in this file that can be linked to
    alCandidates=[],       // [{start,end,text,num}] detected refs, highlighted only
    alManualLinks=[];      // [{start,end,id,text}] the user's actual links

const alBody=document.getElementById('alBody'),
      alSideBody=document.getElementById('alSideBody'),
      alSideCount=document.getElementById('alSideCount'),
      alFileNameEl=document.getElementById('alFileName'),
      alSaveBtn=document.getElementById('alSaveBtn'),
      alCopyBtn=document.getElementById('alCopyBtn'),
      pickAnchorBtn=document.getElementById('pickAnchor'),
      anchorStatus=document.getElementById('anchorStatus'),
      anchorBtnText=document.getElementById('anchorBtnText');

pickAnchorBtn.addEventListener('click',async()=>{
  try{
    // Tab 3 works on a single self-contained file, so no folder is required
    const opts={
      id:'anchor-file',
      types:[{description:'XHTML/HTML',accept:{'text/html':['.xhtml','.html','.htm']}}],
      multiple:false
    };
    if(dirHandle) opts.startIn=dirHandle;
    const [handle]=await window.showOpenFilePicker(opts);
    alFileHandle=handle;
    const raw=await readFile(handle);
    // Strip existing <a href="#..."> links (same-file fragment links) back
    // to plain text so the file starts clean. Pagebreak anchors and external
    // hrefs are preserved. Self-closing <a id="..."/> markers are untouched.
    alRawContent=raw.replace(
      /<a\b(?![^>]*\/>)([^>]*\bhref="#[^"]*"[^>]*)>([\s\S]*?)<\/a\s*>/gi,
      (match, attrs, inner) => {
        // keep anchors that also have an id= attribute (they are markers)
        if(/\bid=/.test(attrs)) return match;
        return inner;
      }
    );
    alWorkingContent=alRawContent;

    anchorBtnText.textContent=handle.name;
    pickAnchorBtn.classList.add('selected');
    document.getElementById('step2c').classList.add('done');
    anchorStatus.textContent='Ready';
    anchorStatus.className='step-status ok';
    alFileNameEl.textContent=handle.name;
    alSaveBtn.disabled=false;
    alCopyBtn.disabled=false;

    alFileIds=extractAlFileIds(alRawContent,handle.name);
    alManualLinks=[];
    alScanRefs();
    const autoLinked=alAutoLink();
    rebuildAlWorkingFromRaw();
    renderAlBody();
    renderAlSide();

    const remaining=alCandidates.filter(c=>!alManualLinks.some(l=>c.start<l.end&&c.end>l.start)).length;
    toast(`${alCandidates.length} reference(s) detected — ${autoLinked} auto-linked, ${remaining} need manual review`,'success',5000);
  }catch(e){if(e.name!=='AbortError')toast('Error: '+e.message,'error');}
});

/* ids usable as link targets: skip pagebreak markers and the file's own
   name-prefixed ids (same rule the Contents Linker uses) */
function extractAlFileIds(content,fileName){
  const baseName=fileName.replace(/\.[^.]+$/,'');
  const parts=baseName.split(/[_-]/);
  const filePrefix=parts.length>=2
    ? baseName.slice(0,baseName.indexOf(parts[1])+parts[1].length)
    : baseName;
  const ids=[];
  const re=/\bid="([^"]+)"/g;
  let m;
  while((m=re.exec(content))!==null){
    const id=m[1];
    if(/^pagebreak_/i.test(id)) continue;
    if(id.toLowerCase().startsWith(filePrefix.toLowerCase())) continue;
    ids.push(id);
  }
  return [...new Set(ids)];
}

/* Detect "Section X.Y" / "Sections X.Y and X.Z" references that are not
   already inside an <a>…</a>. Detection NEVER links anything — each hit is
   only a candidate the user may click. Offsets point into alRawContent. */

/* Auto-link all candidates whose number matches a known section-X.Y id.
   Populates alManualLinks directly — same as a manual link pick. */
function alAutoLink(){
  let count=0;
  for(const c of alCandidates){
    // Build expected id: "section-" + num (e.g. "7.3")
    const targetId='section-'+c.num;
    // Check if that id exists in the file
    const match=alFileIds.find(id=>id.toLowerCase()===targetId.toLowerCase());
    if(!match) continue;
    // Skip if already covered by a manual link
    if(alManualLinks.some(l=>c.start<l.end&&c.end>l.start)) continue;
    alManualLinks.push({start:c.start,end:c.end,id:match,text:c.text});
    count++;
  }
  alManualLinks.sort((a,b)=>a.start-b.start);
  return count;
}

function alScanRefs(){
  alCandidates=[];
  const content=alRawContent;

  // blank out existing anchors so linked text is never offered again; the
  // replacement is the same length, so offsets stay valid. Self-closing
  // <a id="pagebreak_117"/> is excluded — it has no closing tag, and treating
  // it as an opener would swallow everything up to the next </a>.
  const mask=content.replace(/<a\b(?![^>]*\/>)[^>]*>[\s\S]*?<\/a\s*>/gi,m=>' '.repeat(m.length));

  const SEC_RE=/\bSections?\s+\d+(?:\.\d+)+(?:\s*(?:,|and|or|&amp;|&)\s*\d+(?:\.\d+)+)*/gi;
  let m;
  while((m=SEC_RE.exec(mask))!==null){
    const text=m[0];
    // split into (prefix, number) pairs — the word attaches to the first
    // number only, later numbers keep their joining word as the prefix
    const PAIR_RE=/(\bSections?\s+|\s*(?:,|and|or|&amp;|&)\s*)(\d+(?:\.\d+)+)/gi;
    let pm;
    while((pm=PAIR_RE.exec(text))!==null){
      const prefix=pm[1], num=pm[2];
      const lead=prefix.match(/^\s*/)[0].length;      // leading space stays outside
      const start=m.index+pm.index+lead;
      const end=start+(prefix.length-lead)+num.length;
      alCandidates.push({start,end,text:alRawContent.slice(start,end),num});
    }
  }
}

/* Rebuild from raw. Runs twice: clean (what gets saved) and marked (what the
   preview renders). Marker classes and data-* must never reach the file.
   Patches are applied back-to-front so earlier offsets never shift. */
function rebuildAlWorkingFromRaw(){
  alWorkingContent=alBuild(false);
  alDisplayContent=alBuild(true);
}

function alBuild(withMarkers){
  const patches=[];

  for(const link of alManualLinks){
    const text=alRawContent.slice(link.start,link.end);
    const cls=withMarkers?' class="al-linked al-manual"':'';
    const data=withMarkers?` data-start="${link.start}"`:'';
    patches.push({
      start:link.start,end:link.end,
      replacement:`<a${cls}${data} href="#${link.id}">${text}</a>`
    });
  }

  if(withMarkers){
    for(const cand of alCandidates){
      // a candidate covered by a link is already rendered as that link
      if(alManualLinks.some(l=>cand.start<l.end&&cand.end>l.start)) continue;
      const text=alRawContent.slice(cand.start,cand.end);
      patches.push({
        start:cand.start,end:cand.end,
        replacement:`<mark class="al-cand" data-start="${cand.start}" data-end="${cand.end}">${text}</mark>`
      });
    }
  }

  patches.sort((a,b)=>b.start-a.start);
  let out=alRawContent;
  for(const p of patches) out=out.slice(0,p.start)+p.replacement+out.slice(p.end);
  return out;
}

/* render-only view — never a source of truth */
function renderAlBody(){
  alBody.innerHTML=`<div class="al-doc" id="alDocView">${
    pagebreakAnchorsToSpans(sanitizeDoc(alDisplayContent))}</div>`;
  icons();
}

/* the sidebar lists only candidates that are still unlinked */
function alPendingCandidates(){
  return alCandidates.filter(c=>
    !alManualLinks.some(l=>c.start<l.end&&c.end>l.start));
}

function renderAlSide(){
  const pending=alPendingCandidates();
  if(!pending.length){
    alSideBody.innerHTML='<div class="al-side-empty">No unlinked references.</div>';
    alSideCount.textContent='0';
    return;
  }
  alSideCount.textContent=pending.length;
  alSideBody.innerHTML=pending.map(c=>
    `<div class="al-side-item" data-start="${c.start}" data-end="${c.end}">
       <span class="al-side-text">${esc(c.text)}</span>
       <span class="al-side-status">section-${esc(c.num)}</span>
     </div>`
  ).join('');
}

/* sidebar click — jump to the candidate in the document and blink it */
alSideBody.addEventListener('click',e=>{
  const item=e.target.closest('.al-side-item');
  if(!item) return;
  const target=alBody.querySelector(`mark.al-cand[data-start="${item.dataset.start}"]`);
  if(!target) return;
  target.scrollIntoView({behavior:'smooth',block:'center'});
  target.classList.add('al-blink');
  setTimeout(()=>target.classList.remove('al-blink'),3000);
});

/* ----------------------------------------------------------
   DOCUMENT INTERACTION
   click a candidate  -> pick an id, creating a link
   click a green link -> change its id or unlink it
   select plain text  -> pick an id, creating a link
   select across a link -> shrink or extend that link
   ---------------------------------------------------------- */
alBody.addEventListener('click',e=>{
  const cand=e.target.closest('mark.al-cand');
  if(cand){
    e.preventDefault();
    const start=Number(cand.dataset.start), end=Number(cand.dataset.end);
    openAlCandMenu(start, end, cand.getBoundingClientRect());
    return;
  }

  const link=e.target.closest('a.al-linked');
  if(link){
    e.preventDefault();
    const linkObj=alManualLinks.find(l=>l.start===Number(link.dataset.start));
    if(linkObj) openAlLinkMenu(linkObj,link.getBoundingClientRect());
    return;
  }

  if(e.target.closest('a')) e.preventDefault();   // preview links never navigate
});

alBody.addEventListener('mouseup',()=>{
  setTimeout(()=>{
    if(document.getElementById('alPopup')) return;
    const sel=window.getSelection();
    if(!sel||sel.isCollapsed||sel.rangeCount===0) return;
    const docView=document.getElementById('alDocView');
    if(!docView) return;
    const range=sel.getRangeAt(0);
    if(!docView.contains(range.commonAncestorContainer)) return;

    const selText=sel.toString().trim();
    if(!selText) return;

    // touching an existing link means the user wants to resize it
    const touched=alClosestLinked(range.startContainer)||alClosestLinked(range.endContainer);
    if(touched){
      const linkObj=alManualLinks.find(l=>l.start===Number(touched.dataset.start));
      if(linkObj) openAlShrinkExtend(linkObj,selText,range.getBoundingClientRect());
      return;
    }

    openAlIdPicker(selText,range.getBoundingClientRect(),newId=>{
      if(!newId) return;
      const idx=alFindInRaw(selText);
      if(idx<0){
        toast('Could not locate that selection in the source — it may span a tag or contain an entity','error');
        return;
      }
      if(alManualLinks.some(l=>idx<l.end&&idx+selText.length>l.start)){
        toast('Selection overlaps an existing link','error');
        return;
      }
      alAddLink(idx,idx+selText.length,newId);
      window.getSelection().removeAllRanges();
      toast(`Linked to #${newId}`,'success');
    });
  },10);
});

function alClosestLinked(node){
  if(!node) return null;
  const el=node.nodeType===1?node:node.parentElement;
  return el&&el.closest?el.closest('a.al-linked'):null;
}

/* locate text in the raw source, ignoring anything inside a tag or an
   existing <a>…</a>. The mask keeps every offset aligned with the raw text. */
function alFindInRaw(text,from=0){
  const mask=alRawContent
    .replace(/<a\b(?![^>]*\/>)[^>]*>[\s\S]*?<\/a\s*>/gi,m=>' '.repeat(m.length))
    .replace(/<[^>]*>/g,m=>' '.repeat(m.length));
  return mask.indexOf(text,from);
}

function alAddLink(start,end,id){
  alManualLinks.push({start,end,id,text:alRawContent.slice(start,end)});
  alManualLinks.sort((a,b)=>a.start-b.start);
  setTimeout(()=>alRefresh(),0);
}

function alRefresh(){
  rebuildAlWorkingFromRaw();
  renderAlBody();
  renderAlSide();
}

/* ----------------------------------------------------------
   POPUPS
   ---------------------------------------------------------- */
function openAlCandMenu(start, end, rect){
  closeAlPopup();
  const text=alRawContent.slice(start,end);
  const popup=document.createElement('div');
  popup.className='al-popup';
  popup.id='alPopup';
  popup.innerHTML=`
    <div class="al-popup-head">${esc(truncate(text,50))}</div>
    <div class="al-popup-list">
      <button type="button" class="al-popup-item" data-action="link">
        <i data-lucide="link-2"></i> Link — pick ID
      </button>
      <button type="button" class="al-popup-item" data-action="dismiss" style="color:var(--fail);">
        <i data-lucide="x"></i> Dismiss
      </button>
    </div>`;
  document.body.appendChild(popup);
  positionAlPopup(popup, rect);
  icons();

  popup.addEventListener('click', ev=>{
    const btn=ev.target.closest('.al-popup-item');
    if(!btn) return;
    const action=btn.dataset.action;
    closeAlPopup();
    if(action==='link'){
      openAlIdPicker(text, rect, newId=>{
        if(!newId) return;
        alAddLink(start, end, newId);
        toast(`Linked to #${newId}`,'success');
      });
    } else if(action==='dismiss'){
      alCandidates=alCandidates.filter(c=>!(c.start===start&&c.end===end));
      alRefresh();
      toast('Candidate dismissed','success');
    }
  });
}

function openAlIdPicker(text,rect,onPick){
  closeAlPopup();
  const popup=document.createElement('div');
  popup.className='al-popup';
  popup.id='alPopup';
  const options=['<button type="button" class="al-popup-item" data-id="">(none)</button>']
    .concat(alFileIds.map(id=>
      `<button type="button" class="al-popup-item" data-id="${escAttr(id)}">${esc(id)}</button>`
    )).join('');
  popup.innerHTML=`
    <div class="al-popup-head">${esc(truncate(text,50))}</div>
    <input type="text" class="al-popup-search" placeholder="Filter IDs" autocomplete="off" spellcheck="false"/>
    <div class="al-popup-list">${options}</div>`;
  document.body.appendChild(popup);
  positionAlPopup(popup,rect);

  const search=popup.querySelector('.al-popup-search');
  search.addEventListener('input',()=>{
    const q=search.value.toLowerCase();
    popup.querySelectorAll('.al-popup-item').forEach(btn=>{
      btn.style.display=(!q||btn.dataset.id.toLowerCase().includes(q))?'':'none';
    });
  });
  search.focus();

  popup.addEventListener('click',ev=>{
    const btn=ev.target.closest('.al-popup-item');
    if(!btn) return;
    const id=btn.dataset.id;
    closeAlPopup();
    onPick(id);
  });
}

function openAlLinkMenu(linkObj,rect){
  closeAlPopup();
  const popup=document.createElement('div');
  popup.className='al-popup';
  popup.id='alPopup';
  popup.innerHTML=`
    <div class="al-popup-head">${esc(truncate(linkObj.text,50))}
      <small class="al-popup-sub">#${esc(linkObj.id)}</small></div>
    <div class="al-popup-list">
      <button type="button" class="al-popup-item" data-action="change">Change ID</button>
      <button type="button" class="al-popup-item is-danger" data-action="unlink">Unlink</button>
    </div>`;
  document.body.appendChild(popup);
  positionAlPopup(popup,rect);

  popup.addEventListener('click',ev=>{
    const btn=ev.target.closest('.al-popup-item');
    if(!btn) return;
    const action=btn.dataset.action;
    closeAlPopup();
    if(action==='unlink'){
      const idx=alManualLinks.indexOf(linkObj);
      if(idx>-1) alManualLinks.splice(idx,1);
      alRefresh();
      toast('Unlinked','success');
    }else if(action==='change'){
      openAlIdPicker(linkObj.text,rect,newId=>{
        if(!newId) return;
        linkObj.id=newId;
        alRefresh();
        toast(`Changed to #${newId}`,'success');
      });
    }
  });
}

function openAlShrinkExtend(linkObj,newText,rect){
  closeAlPopup();
  const oldText=linkObj.text;
  if(newText===oldText){window.getSelection().removeAllRanges();return;}
  const isShrink=oldText.includes(newText);
  const btnLabel=isShrink?'Shrink':'Extend';

  const popup=document.createElement('div');
  popup.className='al-popup';
  popup.id='alPopup';
  popup.innerHTML=`
    <div class="al-popup-head">${isShrink?'Shrink Link':'Extend Link'}</div>
    <div class="al-popup-list al-popup-pad">
      <div class="al-popup-diff">
        From <b>${esc(truncate(oldText,40))}</b><br>
        To <b>${esc(truncate(newText,40))}</b>
      </div>
      <button type="button" class="al-popup-item is-primary" data-action="apply">${btnLabel}</button>
      <button type="button" class="al-popup-item" data-action="cancel">Cancel</button>
    </div>`;
  document.body.appendChild(popup);
  positionAlPopup(popup,rect);

  popup.addEventListener('click',ev=>{
    const btn=ev.target.closest('.al-popup-item');
    if(!btn) return;
    const action=btn.dataset.action;
    closeAlPopup();
    window.getSelection().removeAllRanges();
    if(action!=='apply') return;

    // search a window around the link so the same words elsewhere in the
    // file cannot be picked up by mistake
    const from=Math.max(0,linkObj.start-200);
    const area=alRawContent.slice(from,Math.min(alRawContent.length,linkObj.end+200));
    const mask=area.replace(/<[^>]*>/g,m=>' '.repeat(m.length));
    const localIdx=mask.indexOf(newText);
    if(localIdx<0){toast('Could not locate the new selection in the source','error');return;}

    linkObj.start=from+localIdx;
    linkObj.end=linkObj.start+newText.length;
    linkObj.text=newText;
    alRefresh();
    toast(isShrink?'Link shrunk':'Link extended','success');
  });
}

function positionAlPopup(popup,rect){
  let x=Math.min(rect.left,window.innerWidth-popup.offsetWidth-8);
  let y=rect.bottom+6;
  if(y+popup.offsetHeight>window.innerHeight-8) y=Math.max(8,rect.top-popup.offsetHeight-6);
  popup.style.left=Math.max(8,x)+'px';
  popup.style.top=y+'px';
}

function closeAlPopup(){
  const p=document.getElementById('alPopup');
  if(p) p.remove();
}
document.addEventListener('mousedown',e=>{
  if(!document.getElementById('alPopup')) return;
  if(e.target.closest('#alPopup')) return;
  closeAlPopup();
});

/* ==========================================================
   ANCHOR LINKER — SAVE / COPY (always the raw patched string)
   ========================================================== */
alSaveBtn.addEventListener('click',async()=>{
  if(!alFileHandle){toast('Pick a file first','error');return;}
  try{
    const writable=await alFileHandle.createWritable();
    await writable.write(alWorkingContent);
    await writable.close();
    toast(`Saved: ${alFileHandle.name}`,'success');
  }catch(e){toast('Save error: '+e.message,'error');}
});

alCopyBtn.addEventListener('click',()=>{
  if(!alFileHandle){toast('Pick a file first','error');return;}
  navigator.clipboard.writeText(alWorkingContent)
    .then(()=>toast('Copied to clipboard','success'))
    .catch(e=>toast('Copy failed: '+e.message,'error'));
});

document.addEventListener('keydown', e => {
  if(tabPane2.hidden) return;
  if((e.ctrlKey || e.metaKey) && e.key === 'z'){
    e.preventDefault();
    clUndo();
  }
});