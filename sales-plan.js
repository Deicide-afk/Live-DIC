// ── SALES PLAN: MTD TGT and MTD LY from the monthly DSF workbook ─────────────
// Upload the workbook in Sales → Non Cash. Sheet "TGT" holds this year's daily targets, sheet "LY" last year's sales.
// Saved per month (the TGT month; for LY the same month one year later) in stores/<DIC>/salesPlan/<YYYY-MM>.

// Extra details that must match on the store's row. A store not listed here is matched by its store code only.
var PLAN_STORES={RR7024:{area:'3.02',lyName:'Red Ribbon Walter Mart Plaridel',tgtName:'RR-WALTER MART PLARIDEL',district:'NORTH LUZON',channel:'CBF'}};
var PLAN_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
var PLAN_KINDS={tgt:{sheet:'TGT',input:'s-mtd-tgt',title:'MTD TGT'},ly:{sheet:'LY',input:'s-mtd-ly',title:'MTD LY'}};
// Daily Total Sales Report (POS PDF): Sales Revenue fills Sales and TC fills TC. The other columns are not used.
var PLAN_DAILY={sales:{key:'s',input:'s-sales',title:'Sales'},tc:{key:'tc',input:'s-tc',title:'TC'}};
var planData={},planMonth='',planOpenKind=null,planOpenDay=null;

function planText(v){return String(v==null?'':v).replace(/\s+/g,' ').trim().toUpperCase();}
function planNum(v){var n=typeof v==='number'?v:parseFloat(String(v==null?'':v).replace(/,/g,''));return isFinite(n)?Math.round(n*100)/100:0;}
function planStoreId(){var s=window.RRAUTH&&RRAUTH.store&&RRAUTH.store();return s?s.id:MAT_STORE.code;}
function planCurrentMonth(){return TODAY.getFullYear()+'-'+String(TODAY.getMonth()+1).padStart(2,'0');}
// a header cell that is a date: Excel serial number, or text such as "Dec 1, 2025"
function planDate(v){
  if(typeof v==='number'&&v>40000&&v<80000){var d=new Date(Math.round((v-25569)*864e5));return {y:d.getUTCFullYear(),m:d.getUTCMonth()+1,d:d.getUTCDate()};}
  var x=/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})$/.exec(String(v==null?'':v).trim());
  if(!x)return null;
  var m=PLAN_MON.map(planText).indexOf(planText(x[1]))+1;
  return m?{y:+x[3],m:m,d:+x[2]}:null;
}

// Reads one sheet. Returns {month, year, days:{1:amount,…}, total} or throws with a message the user can act on.
function planParseSheet(kind,rows,store){
  var h=-1,i,j,name=PLAN_KINDS[kind].sheet;
  for(i=0;i<Math.min(rows.length,30);i++){if((rows[i]||[]).some(function(c){return planText(c)==='STORE CODE';})){h=i;break;}}
  if(h<0)throw new Error('sheet '+name+': no “Store Code” header row found');
  var info=PLAN_STORES[store]||null,code=planText(store),codeCol=kind==='ly'?3:1;
  var matches=rows.slice(h+1).filter(function(r){return r&&planText(r[codeCol])===code;});
  if(!matches.length)throw new Error('sheet '+name+': no row for store '+store+' in column '+(kind==='ly'?'D':'B'));
  var checks=kind==='ly'
    ?(info?[['A',0,info.area],['E',4,info.lyName]]:[])
    :[['A',0,store]].concat(info?[['C',2,info.tgtName],['M',12,info.district],['N',13,info.area],['O',14,info.channel]]:[]);
  var bad=[];
  var row=matches.filter(function(r){
    var wrong=checks.filter(function(c){return planText(r[c[1]])!==planText(c[2]);});
    if(wrong.length)bad=wrong;
    return !wrong.length;
  })[0];
  if(!row)throw new Error('sheet '+name+': the '+store+' row does not match – expected '+bad.map(function(c){return 'column '+c[0]+' = '+c[2];}).join(', '));

  // total column: "Grand Total" for LY, "Total <MONTH> <YEAR>" for TGT
  var totalCol=-1,totalHead=null;
  var wanted=kind==='ly'?/^GRAND TOTAL$/:/^TOTAL ([A-Z]+) (\d{4})$/;
  for(i=0;i<=h&&totalCol<0;i++)for(j=0;j<(rows[i]||[]).length;j++){var x=wanted.exec(planText(rows[i][j]));if(x){totalCol=j;totalHead=x;break;}}
  if(totalCol<0)throw new Error('sheet '+name+': no '+(kind==='ly'?'“Grand Total”':'“Total <month> <year>”')+' column found');

  var cols=[];
  if(kind==='ly'){
    rows[h].forEach(function(c,k){var d=planDate(c);if(d&&k<totalCol)cols.push({k:k,d:d});});
  }else{
    var m=PLAN_MON.map(planText).indexOf(totalHead[1].slice(0,3))+1,y=+totalHead[2];
    rows[h].forEach(function(c,k){var n=Number(c);if(m&&k<totalCol&&Number.isInteger(n)&&n>=1&&n<=31)cols.push({k:k,d:{y:y,m:m,d:n}});});
  }
  if(!cols.length)throw new Error('sheet '+name+': no daily columns found');
  var first=cols[0].d,days={};
  cols.forEach(function(c){if(c.d.y===first.y&&c.d.m===first.m)days[c.d.d]=planNum(row[c.k]);});
  return {month:(kind==='ly'?first.y+1:first.y)+'-'+String(first.m).padStart(2,'0'),year:first.y,m:first.m,days:days,total:planNum(row[totalCol])};
}

// pages = [[{s,x,y}]] as returned by dscReadPdf. Returns null when this is some other PDF.
function planParseReport(pages,store){
  var lines=[];
  pages.forEach(function(items){
    var rows=[];
    items.filter(function(i){return i.s.trim();}).sort(function(a,b){return b.y-a.y;}).forEach(function(i){
      var r=rows[rows.length-1];
      if(r&&Math.abs(r.y-i.y)<3)r.items.push(i);else rows.push({y:i.y,items:[i]});
    });
    rows.forEach(function(r){lines.push(r.items.sort(function(a,b){return a.x-b.x;}).map(function(i){return i.s.trim();}).join(' '));});
  });
  var text=lines.join('\n');
  if(!/Daily Total Sales Report/i.test(text))return null;
  var code=/\b(RR\d{3,})\s*-/i.exec(text);
  if(!code||planText(code[1])!==planText(store))throw new Error('this report is for '+(code?code[1]:'an unknown store')+', not '+store);
  var months={},total=null,count=0,tc=0,sales=0;
  lines.forEach(function(l){
    var p=l.split(/\s+/);
    if(/^Total:?$/i.test(p[0])&&p.length===8){total={tc:planNum(p[1]),s:planNum(p[6])};return;}
    var d=/^(\d\d)\/(\d\d)\/(\d{4})$/.exec(p[0]);
    if(!d||p.length!==8)return; // Date, TC, Gross, Discounts, Free, Ave. Check, Sales Revenue, VAT
    var month=d[3]+'-'+d[1];
    if(!months[month])months[month]={year:+d[3],m:+d[1],days:{}};
    months[month].days[+d[2]]={s:planNum(p[6]),tc:planNum(p[1])};
    count++;tc+=planNum(p[1]);sales+=planNum(p[6]);
  });
  if(!count)throw new Error('no daily rows found in the report');
  // the rows must add up to the report's own Total line, otherwise something was misread
  if(!total||total.tc!==tc||Math.abs(total.s-sales)>count*0.01)throw new Error('the days do not add up to the report’s Total line, so nothing was imported');
  return {months:months,count:count,tc:tc,sales:Math.round(sales*100)/100,total:total.s};
}

async function planImportReport(file,notes){
  var p=planParseReport(await dscReadPdf(file),planStoreId());
  if(!p){notes.push('⚠ '+file.name+': not a “Daily Total Sales Report”');return;}
  var where='';
  for(var month in p.months){
    var data=await planLoad(month),m=p.months[month];
    // days from an earlier upload are kept, days in this report are replaced
    var entry={year:m.year,m:m.m,days:Object.assign({},data.daily&&data.daily.days,m.days),file:file.name,updatedMs:Date.now()};
    // the Total line only stands for this month when the report holds a single month
    entry.mtd=planMtd(entry.days,Object.keys(p.months).length===1?m.days:null,p.total);
    if(entry.mtd===null)notes.push('⚠ MTD not filled: some days from the 1st are missing. Upload a report that starts on the 1st.');
    data.daily=entry;
    try{LS.set('rr_plan_'+month,JSON.stringify(data));}catch(e){}
    try{await window.RRFB.saveSalesPlan(month,{daily:entry});}
    catch(e){console.warn('[Plan] cloud save failed',e);where=' (saved on this device only)';}
  }
  notes.push('✓ Sales and TC: '+p.count+' days · sales ₱'+p.sales.toLocaleString('en-PH')+' · TC '+p.tc.toLocaleString('en-PH')+where);
  await planSync();
}

// MTD = Sales Revenue from day 1 to the last day uploaded, or null when a day in between is missing.
// The report's own Total line is used when it covers exactly that stretch (adding rounded days can differ by a few centavos).
function planMtd(days,report,reportTotal){
  var last=Math.max.apply(null,Object.keys(days).map(Number)),sum=0;
  for(var d=1;d<=last;d++){if(!days[d])return null;sum+=days[d].s;}
  var whole=report&&Object.keys(report).length===last&&report[1]&&report[last];
  return whole?reportTotal:Math.round(sum*100)/100;
}

// Called by the Non Cash upload. Returns false when the workbook has no LY / TGT sheet.
async function planImport(sheets,fileName,notes){
  var found=false,store=planStoreId();
  for(var kind in PLAN_KINDS){
    var sheet=sheets.filter(function(s){return planText(s.name)===PLAN_KINDS[kind].sheet;})[0];
    if(!sheet)continue;
    found=true;
    try{
      var p=planParseSheet(kind,sheet.rows,store);
      await planLoad(p.month);
      var entry={year:p.year,m:p.m,days:p.days,total:p.total,file:fileName,updatedMs:Date.now()};
      planData[p.month][kind]=entry;
      try{LS.set('rr_plan_'+p.month,JSON.stringify(planData[p.month]));}catch(e){}
      var where='';
      try{var part={};part[kind]=entry;await window.RRFB.saveSalesPlan(p.month,part);}
      catch(e){console.warn('[Plan] cloud save failed',e);where=' (saved on this device only)';}
      notes.push('✓ '+PLAN_KINDS[kind].title+' '+PLAN_MON[p.m-1]+' '+p.year+': total ₱'+p.total.toLocaleString('en-PH')+' · '+Object.keys(p.days).length+' days'+where+
        (p.month===planCurrentMonth()?'':' · shows on the Sales screen when that month is current'));
    }catch(e){console.warn('[Plan]',e);notes.push('⚠ '+fileName+' – '+e.message);}
  }
  if(found)await planSync();
  return found;
}

async function planLoad(month){
  var local=null,remote=null;
  try{local=JSON.parse(LS.get('rr_plan_'+month)||'null');}catch(e){}
  try{if(window.RRFB&&window.RRFB.loadSalesPlan)remote=await window.RRFB.loadSalesPlan(month);}catch(e){console.warn('[Plan] cloud load failed',e);}
  var out={};
  [local,remote].forEach(function(src){for(var k of Object.keys(PLAN_KINDS).concat('daily')){var v=src&&src[k];if(v&&(!out[k]||(v.updatedMs||0)>=(out[k].updatedMs||0)))out[k]=v;}});
  planData[month]=out;
  return out;
}

// Puts this month's totals into the MTD TGT / MTD LY boxes and locks them.
async function planSync(){
  var month=planCurrentMonth(),data=await planLoad(month),changed=false;
  planMonth=month;
  for(var kind in PLAN_KINDS){
    var p=data[kind],el=document.getElementById(PLAN_KINDS[kind].input);
    if(!el||!p)continue;
    if(getSalesVal(el.id)!==p.total)changed=true;
    el.dataset.raw=String(p.total);el.value=p.total.toLocaleString('en-PH',{maximumFractionDigits:2});
    el.readOnly=true;el.title='From the uploaded '+PLAN_KINDS[kind].sheet+' sheet. Tap to see each day.';
  }
  // today's Sales and TC, when the uploaded report includes today
  var today=data.daily&&data.daily.days[TODAY.getDate()];
  for(var name in PLAN_DAILY){
    var box=document.getElementById(PLAN_DAILY[name].input);
    if(!box||!today)continue;
    var v=today[PLAN_DAILY[name].key];
    if(getSalesVal(box.id)!==v)changed=true;
    box.dataset.raw=String(v);box.value=v.toLocaleString('en-PH',{maximumFractionDigits:2});
    box.readOnly=true;box.title='From the uploaded Daily Total Sales Report. Tap to see each day.';
  }
  // month-to-date sales
  var mtd=data.daily&&data.daily.mtd,mtdBox=document.getElementById('s-mtd');
  if(mtdBox&&mtd!=null){
    if(getSalesVal('s-mtd')!==mtd)changed=true;
    mtdBox.dataset.raw=String(mtd);mtdBox.value=mtd.toLocaleString('en-PH',{maximumFractionDigits:2});
    mtdBox.readOnly=true;mtdBox.title='From the uploaded Daily Total Sales Report';
  }
  updateMTD();
  if(changed&&firebaseHydrated){saveSalesKeep();autoSaveFirebase(false);}
  planRender();
}

function planRender(){
  var box=document.getElementById('plan-days');if(!box)return;
  document.querySelectorAll('[data-plan]').forEach(function(c){c.classList.toggle('open',c.dataset.plan===planOpenKind);c.setAttribute('aria-expanded',c.dataset.plan===planOpenKind);});
  if(!planOpenKind){box.style.display='none';box.innerHTML='';return;}
  box.style.display='block';
  // show the list right under the group of boxes that was tapped
  document.querySelector('[data-plan="'+planOpenKind+'"]').parentElement.after(box);
  var daily=PLAN_DAILY[planOpenKind],kind=daily||PLAN_KINDS[planOpenKind];
  var p=(planData[planMonth]||{})[daily?'daily':planOpenKind],t=kind.title;
  if(!p){box.innerHTML='<div class="plan-empty">No '+t+' for this month yet. Upload '+(daily?'the Daily Total Sales Report (PDF)':'the workbook with the “'+kind.sheet+'” sheet')+' in Sales → Non Cash.</div>';return;}
  var show=function(v){return planOpenKind==='tc'?v.tc.toLocaleString('en-PH'):'₱'+(daily?v.s:v).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});};
  box.innerHTML='<div class="plan-title">'+t+' · pick a date</div>'+Object.keys(p.days).map(Number).sort(function(a,b){return a-b;}).map(function(d){
    var on=d===planOpenDay;
    return '<button type="button" class="plan-day'+(on?' on':'')+'" data-planday="'+d+'"><span>'+(on?'▾':'▸')+' '+PLAN_MON[p.m-1]+' '+d+', '+p.year+'</span>'+
      (on?'<b>'+show(p.days[d])+'</b>':'')+'</button>';
  }).join('');
}

(function(){
  function toggle(kind){
    planOpenKind=planOpenKind===kind?null:kind;planOpenDay=null;
    if(planOpenKind&&planMonth!==planCurrentMonth())planSync();else planRender();
  }
  document.querySelectorAll('[data-plan]').forEach(function(card){
    card.addEventListener('click',function(e){
      // an empty box with no upload yet can still be typed in by hand
      var input=card.querySelector('input');
      if(e.target===input&&!input.readOnly)return;
      toggle(card.dataset.plan);
    });
    card.addEventListener('keydown',function(e){if((e.key==='Enter'||e.key===' ')&&(e.target===card||e.target.readOnly)){e.preventDefault();toggle(card.dataset.plan);}});
  });
  document.getElementById('plan-days').addEventListener('click',function(e){
    var b=e.target.closest('[data-planday]');if(!b)return;
    var d=Number(b.dataset.planday);planOpenDay=planOpenDay===d?null:d;planRender();
  });
})();
