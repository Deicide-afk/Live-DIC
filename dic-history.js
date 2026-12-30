// ── DIC HISTORY ──────────────────────────────────────────────
// Tap the date (top left) to open a calendar. Days with no saved DIC are greyed out. A past day is shown
// read-only: it is drawn in its own tables, never loaded into today's entries, and never saved back.
(function(){
  const el=id=>document.getElementById(id);
  const TABLES=[['cake','🎂 Cakes'],['bread','🍞 Breads & PBDs'],['polv','🍬 Polvoron']];
  const isoOf=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  const dateOf=iso=>{const p=iso.split('-');return new Date(+p[0],+p[1]-1,+p[2]);};
  const label=d=>`${DAYS_SHORT[d.getDay()]} ${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  let cal=null,shownMonth=null,viewing=null,request=0;

  const filled=v=>v!==''&&v!==null&&v!==undefined;
  // A day counts as having data only if something was actually encoded (opening the app alone creates an empty record).
  function hasData(doc){
    const inTables=o=>Object.values(o||{}).some(t=>Object.values(t||{}).some(c=>Object.values(c||{}).some(filled)));
    return inTables(doc.dic)||inTables(doc.sold)||Object.values(doc.delivery||{}).some(t=>Object.values(t||{}).some(filled));
  }

  function close(){if(cal){cal.remove();cal=null;}}
  async function draw(){
    const month=shownMonth,y=month.getFullYear(),m=month.getMonth(),todayIso=isoOf(TODAY),key=isoOf(month).slice(0,7);
    const render=(days,note)=>{
      if(!cal||shownMonth!==month)return;
      let h=`<div class="dh-head"><button type="button" data-step="-1" aria-label="Previous month">‹</button><b>${MONTHS_SHORT[m]} ${y}</b>`+
        `<button type="button" data-step="1" aria-label="Next month"${key>=todayIso.slice(0,7)?' disabled':''}>›</button></div><div class="dh-grid">`+
        DAYS_SHORT.map(d=>`<span class="dh-dow">${d.slice(0,2)}</span>`).join('')+'<span></span>'.repeat(new Date(y,m,1).getDay());
      for(let d=1,n=new Date(y,m+1,0).getDate();d<=n;d++){
        const iso=key+'-'+String(d).padStart(2,'0'),today=iso===todayIso,on=today||(iso<todayIso&&days&&days.has(iso));
        h+=`<button type="button" class="dh-day${today?' today':''}${(viewing||todayIso)===iso?' sel':''}" data-day="${iso}"${on?'':' disabled'}>${d}</button>`;
      }
      cal.innerHTML=h+`</div><div class="dh-note">${note}</div>`;
    };
    render(null,'Checking saved days…');
    try{
      if(!window.RRFB||!window.RRFB.listDays)throw new Error('offline');
      const docs=await window.RRFB.listDays(key);
      render(new Set(docs.filter(x=>hasData(x.data)).map(x=>x.id)),'Greyed-out days have no saved DIC.');
    }catch(e){console.warn('[History] could not list days',e);render(null,'Could not load saved days. Check your connection.');}
  }
  function open(){
    if(cal){close();return;}
    const base=viewing?dateOf(viewing):TODAY;
    shownMonth=new Date(base.getFullYear(),base.getMonth(),1);
    cal=document.createElement('div');cal.className='dh-cal';document.body.appendChild(cal);
    cal.style.top=Math.max(8,el('today-display').getBoundingClientRect().bottom+6)+'px';
    cal.addEventListener('click',e=>{
      e.stopPropagation();
      const b=e.target.closest('button');if(!b||b.disabled)return;
      if(b.dataset.step){shownMonth=new Date(shownMonth.getFullYear(),shownMonth.getMonth()+Number(b.dataset.step),1);draw();}
      else{close();show(b.dataset.day);}
    });
    draw();
  }

  function backToToday(){
    viewing=null;request++;
    el('tab-dic').classList.remove('dh-viewing');
    el('dh-view').innerHTML='';
    el('clear-dic-btn').style.display='';
    el('today-display').textContent=label(TODAY);
  }

  // Draws one saved day with the same table builder as the live DIC, then strips every id and tap action.
  function render(iso,doc){
    const host=el('dh-view'),base=dateOf(iso);
    const src={base,counts:{cake:{},bread:{},polv:{}},adq:doc.adq||{},del:{del1:{},del2:{},del3:{}},mtdVar:doc.mtdVar||{}};
    Object.assign(src.counts,JSON.parse(JSON.stringify(doc.dic||{})));
    Object.assign(src.del,doc.delivery||{});
    host.innerHTML=`<div class="dh-banner"><span>🔒 <b>${label(base)}</b> · saved record, view only</span><button type="button">Back to today</button></div>`+
      TABLES.map(t=>`<div class="section-label" style="margin-top:12px">${t[1]}</div><table class="dic-table" id="dh-${t[0]}-table"><thead id="dh-${t[0]}-thead"></thead><tbody id="dh-${t[0]}-tbody"></tbody></table>`).join('');
    host.querySelector('.dh-banner button').onclick=backToToday;
    buildTable('cake',CAKE_PRODUCTS,CAKE_DAYS,true,src);
    buildTable('bread',BREAD_PRODUCTS,BREAD_DAYS,false,src);
    buildTable('polv',POLV_PRODUCTS,BREAD_DAYS,false,src);
    host.querySelectorAll('[id]:not(table),[onclick]').forEach(n=>{n.removeAttribute('id');n.removeAttribute('onclick');});
  }

  async function show(iso){
    if(iso===isoOf(TODAY)){backToToday();return;}
    const mine=++request;
    switchMain('dic');switchTab('dic');
    try{
      const doc=await window.RRFB.loadDayByKey(iso);
      if(mine!==request)return;
      if(!doc){alert('No saved DIC for that day.');return;}
      viewing=iso;
      el('tab-dic').classList.add('dh-viewing');
      el('clear-dic-btn').style.display='none';
      el('today-display').textContent=label(dateOf(iso));
      render(iso,doc);
    }catch(e){console.warn('[History] load failed',e);alert('Could not load that day. Check your connection and try again.');}
  }

  const date=el('today-display');
  date.setAttribute('role','button');date.tabIndex=0;date.title='View the DIC of another day';
  date.addEventListener('click',e=>{e.stopPropagation();open();});
  date.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open();}});
  document.addEventListener('click',close);
  document.addEventListener('keydown',e=>{if(e.key==='Escape')close();});
})();
