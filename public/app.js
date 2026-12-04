const rows=document.querySelector('#rows'),statusLine=document.querySelector('#status');
const fmt=(n,d)=>n.toLocaleString('sv-SE',{minimumFractionDigits:d,maximumFractionDigits:d});
const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const names=[['^GSPC','S&P 500'],['ES=F','E-mini S&P 500'],['^GDAXI','DAX'],['^OMX','OMXS30'],['XACT-OMXS30.ST','XACT OMXS30 ESG'],['XACTHDIV.ST','XACT Norden Högutdelande'],['SEK=X','USD/SEK'],['EURSEK=X','EUR/SEK']];
let saved=names.map(([symbol,name])=>({symbol,name})),busy=false;
try{const cached=JSON.parse(localStorage.watch);if(Array.isArray(cached)&&cached.length===8)saved=cached}catch{}
function item(tag,text,parent){const el=document.createElement(tag);el.textContent=text;parent.append(el);return el}
function render(){
 rows.replaceChildren();
 for(const r of saved){
 const row=item('article','',rows),label=item('a','',row);
 label.className='instrument-link';
 label.href='https://finance.yahoo.com/quote/'+encodeURIComponent(r.symbol)+'/';
 label.target='_blank';
 label.rel='noopener noreferrer';
 item('h2',r.name,label);item('em',r.symbol,label);
 const graph=item('div','',row),pts=r.points||[];
 if(pts.length>1){
 // Recover the same previous close used for the displayed daily change.
 const previousClose=r.price/(1+r.change/100);
 const hasReference=Number.isFinite(r.change)&&Number.isFinite(previousClose)&&previousClose>0;
 const series=hasReference?pts.map(([t,y])=>[t,(y/previousClose-1)*100]):pts;
 const values=series.map(p=>p[1]);
 const lo=hasReference?Math.min(-0.25,...values):Math.min(...values);
 const hi=hasReference?Math.max(0.25,...values):Math.max(...values);
 const span=series.at(-1)[0]-series[0][0]||1;
 const plotY=y=>(31-(y-lo)/(hi-lo||1)*28).toFixed(2);
 const path=series.map(([t,y],i)=>(i?'L':'M')+((t-series[0][0])/span*100).toFixed(2)+' '+plotY(y)).join(' ');
 const zeroLine=hasReference?'<path d="M0 '+plotY(0)+' H100" stroke="#8a968e" stroke-width="0.75" vector-effect="non-scaling-stroke"/>':'';
 const labelText=hasReference?'Intradagsutveckling mot föregående stängning, tunn linje vid 0 %':'Intradagskurs';
 graph.innerHTML='<svg role="img" aria-label="'+labelText+'" viewBox="0 0 100 34" preserveAspectRatio="none">'+zeroLine+'<path fill="none" stroke="#528478" stroke-width="1.7" vector-effect="non-scaling-stroke" d="'+path+'"/></svg>';
 }
 const value=item('div','',row);value.className='value';
 item('strong',Number.isFinite(r.price)?fmt(r.price,r.type==='Valuta'?4:2):'—',value);
 if(Number.isFinite(r.change)){const b=item('b',(r.change>0?'+':'')+fmt(r.change,2)+' %',value);b.className=r.change<0?'down':'up'}
 item('time',(r.error?'Hämtfel · ':'')+(r.time?clock.format(r.time*1000):'Kurs saknas'),value);
 }
}
async function refresh(){
 if(busy||document.hidden)return;busy=true;
 if(saved.some(row=>Number.isFinite(row.price)))statusLine.textContent='Sparade kurser · hämtar senaste';
 try{const response=await fetch('./api/quotes',{cache:'no-store',signal:AbortSignal.timeout(90000)});
 if(!response.ok)throw Error();const data=await response.json();
 if(!Array.isArray(data)||data.length!==8)throw Error();
 saved=data.map(r=>r.error&&!r.time?{...saved.find(x=>x.symbol===r.symbol),...r}:r);
 render();try{localStorage.watch=JSON.stringify(saved)}catch{}
 statusLine.textContent=saved.some(r=>r.error)?'Hämtfel · senaste tillgängliga kurser visas':'Yahoo Finance · kurstid i svensk tid';
 }catch{statusLine.textContent='Kunde inte hämta kurser · försöker igen'}finally{busy=false}
}
render();refresh();setInterval(refresh,15000);document.addEventListener('visibilitychange',refresh);
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
