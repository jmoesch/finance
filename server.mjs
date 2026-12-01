import http from 'node:http';
import {readFile} from 'node:fs/promises';
const instruments = [
 ['^GSPC','S&P 500','Index'],['ES=F','E-mini S&P 500','Termin'],
 ['^GDAXI','DAX','Index'],['^OMX','OMXS30','Index'],
 ['XACT-OMXS30.ST','XACT OMXS30 ESG','ETF'],['XACTHDIV.ST','XACT Norden Högutdelande','ETF'],
 ['SEK=X','USD/SEK','Valuta'],['EURSEK=X','EUR/SEK','Valuta']
];
const last = new Map();
async function quote([symbol,name,type]){
 const base={symbol,name,type};
 try {
  const url=new URL('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol));
  url.search=new URLSearchParams({range:'1d',interval:'1m'});
  const response=await fetch(url,{signal:AbortSignal.timeout(7500),headers:{'User-Agent':'Mozilla/5.0'}});
  if(!response.ok) throw Error(response.status);
  const data=(await response.json()).chart.result[0], m=data.meta;
  if(!Number.isFinite(m.regularMarketPrice)||!Number.isFinite(m.regularMarketTime)) throw Error('missing quote');
  const previous=m.previousClose??m.chartPreviousClose;
  const points=(data.timestamp??[]).map((t,i)=>[t,data.indicators.quote[0].close[i]]).filter(p=>Number.isFinite(p[1]));
  const row={...base,price:m.regularMarketPrice,time:m.regularMarketTime,change:previous>0?(m.regularMarketPrice/previous-1)*100:null,points};
  last.set(symbol,row);return row;
 }catch{return {...(last.get(symbol)??base),error:true}}
}
let snapshot,expires=0,pending;
async function quotes(){
 if(snapshot&&Date.now()<expires)return snapshot;
 pending??=Promise.all(instruments.map(quote)).then(rows=>{snapshot=rows;expires=Date.now()+14000;return rows}).finally(()=>pending=null);
 return pending;
}
const assets={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/manifest.webmanifest':'manifest.webmanifest','/sw.js':'sw.js','/icon.png':'icon.png','/icon192.png':'icon192.png'};
const mime={html:'text/html',js:'application/javascript',css:'text/css',webmanifest:'application/manifest+json',png:'image/png'};
http.createServer(async(req,res)=>{
 try{
 if(req.url==='/api/quotes'){res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');return res.end(JSON.stringify(await quotes()))}
 const file=Object.hasOwn(assets,req.url)?assets[req.url]:null;
 if(!file){res.writeHead(404);return res.end()}
 res.setHeader('Content-Type',mime[file.split('.').pop()]);res.end(await readFile(new URL('./public/'+file,import.meta.url)));
 }catch{res.writeHead(503);res.end()}
}).listen(process.env.PORT||3000,'0.0.0.0');
