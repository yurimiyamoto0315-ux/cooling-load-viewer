/* ================= CONFIG ================= */
const ZONE_LABELS = {
  "EASTROOM_NORTH": ["東室(北)","EAST N"],
  "EASTROOM_SOUTH": ["東室(南)","EAST S"],
  "WESTROOM":       ["西室","WEST"],
  "LDKETC":         ["LDK","LDK"],
  "ENTRANCE":       ["玄関","ENTRANCE"],
  "WASHROOM":       ["洗面室","WASH"],
  "BATHROOM":       ["浴室","BATH"],
  "CLOSET":         ["収納","CLOSET"],
};
/* 平面図の室色に対応 */
const ZONE_COLORS = {
  "EASTROOM_NORTH":"#4FC4E4",  /* シアン */
  "EASTROOM_SOUTH":"#54B857",  /* 緑 */
  "WESTROOM":      "#F2A45C",  /* 淡橙 */
  "LDKETC":        "#DD4FDD",  /* マゼンタ */
  "ENTRANCE":      "#ED6A47",  /* 橙赤 */
  "WASHROOM":      "#5D74C7",  /* 青紫 */
  "BATHROOM":      "#3E5ED0",  /* 青 */
  "CLOSET":        "#C2A177",  /* 茶 */
};
/* 床面積デフォルト値[m²](設定パネルで上書き可・localStorageに保存) */
const ZONE_AREA_DEFAULT = {
  "EASTROOM_NORTH": 9.0,
  "EASTROOM_SOUTH": 11.0,
  "WESTROOM":       10.0,
  "LDKETC":         26.0,
  "ENTRANCE":       3.5,
  "WASHROOM":       3.0,
  "BATHROOM":       2.8,
  "CLOSET":         2.0,
};
const PALETTE = ["#4FC4E4","#54B857","#F2A45C","#DD4FDD","#ED6A47","#5D74C7","#3E5ED0","#9AA0A6"];
const COOL_START = "05/08", COOL_END = "10/17";
const EMBED = null;

let DATA=null;
let DATA2=null;
let EPW_MAP=null, EPW_NAME=null;
let state={mode:"stack",res:"daily",metric:"total",rooms:new Set(),single:null,r0:0,r1:0,
  oat:false,density:false,areas:{},floors:{},excludeBuffer:true,
  compareView:"overlay",balZone:"__HOUSE__",balRooms:new Set(),
  balFont:9,balH:220, balW:100, balH1:420, balW1:42, balGap:12, balYMax:null,
  peakFont:12, peakWidth:100, balDensity:false,
  hbSeason:"C", hbUnit1:"kwh", hbUnit2:"kwh",
  chartFont:10, chartH:400, chartW:100, envRegion:6,
  airHour:-1,airPinned:false,acZone:null,served:new Set(),
  tRoom:26,tSupply:16,pathRise:0,dx:null, ztFan:"high",
  airSystems:[], airSysI:0};
let mainChart=null, miniCharts=[];

const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const fmt=(v,dg=0)=>v.toLocaleString("ja-JP",{maximumFractionDigits:dg,minimumFractionDigits:0});
const fmt1=(v)=>v.toLocaleString("ja-JP",{minimumFractionDigits:1,maximumFractionDigits:1});
const escHtml=s=>String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
function mdOnly(s){
  const m=String(s||"").match(/(\d{2}\/\d{2})$/);
  return m?m[1]:String(s||"");
}

Chart.defaults.font.family='"Helvetica Neue",Helvetica,Arial,sans-serif';
Chart.defaults.color="#8C8C8C";

function zoneColor(key,i){ return ZONE_COLORS[key] || PALETTE[i%PALETTE.length]; }
function mkZones(zoneKeys){
  return zoneKeys.map((k,i)=>{
    const lb=ZONE_LABELS[k]||[k,k.slice(0,8)];
    return {key:k, jp:lb[0], en:lb[1], color:zoneColor(k,i)};
  });
}

/* ================= DATA BUILDERS ================= */
function aggregateHouse(zoneKeys, series, daily){
  const n=series[zoneKeys[0]].total.length;
  const ht=new Float64Array(n), hs=new Float64Array(n), hl=new Float64Array(n);
  zoneKeys.forEach(z=>{ const zz=series[z]; for(let i=0;i<n;i++){ht[i]+=zz.total[i];hs[i]+=zz.sensible[i];hl[i]+=zz.latent[i];} });
  series.__HOUSE__={total:ht,sensible:hs,latent:hl};
  const nd=daily.dates.length;
  const dt=new Array(nd).fill(0), ds=new Array(nd).fill(0), dl=new Array(nd).fill(0);
  zoneKeys.forEach(z=>{
    const zz=daily.perZone[z];
    zz.total.forEach((v,i)=>dt[i]+=v); zz.sensible.forEach((v,i)=>ds[i]+=v); zz.latent.forEach((v,i)=>dl[i]+=v);
  });
  daily.perZone.__HOUSE__={total:dt,sensible:ds,latent:dl};
}
function buildOutdoor(oat,dates,dayStart,dayEnd){
  if(!oat)return null;
  const daily=[];
  for(let di=0;di<dates.length;di++){
    let sum=0,cnt=0;
    for(let i=dayStart[di];i<=dayEnd[di];i++){ const v=oat[i]; if(v!=null&&!isNaN(v)){sum+=v;cnt++;} }
    daily.push(cnt?sum/cnt:null);
  }
  return {hourly:oat, daily};
}
/* ---------- EPW(気象データ)読み込み ---------- */
function parseEPW(text){
  const lines=text.split(/\r?\n/);
  const map=new Map(); // "MM/DD|H"(時刻開始) -> 乾球温度[C]
  for(let i=8;i<lines.length;i++){ // EPWはヘッダ8行固定
    const line=lines[i]; if(!line)continue;
    const p=line.split(",");
    if(p.length<7)continue;
    const mo=+p[1], da=+p[2], hr=+p[3], t=parseFloat(p[6]);
    if(!mo||!da||isNaN(hr)||isNaN(t))continue;
    const hb=hr-1; // EPWの時刻は1-24(終端表記) → 開始時=hr-1
    const md=String(mo).padStart(2,"0")+"/"+String(da).padStart(2,"0");
    map.set(md+"|"+hb, t);
  }
  if(!map.size) throw "EPWファイルから気温データを読み取れませんでした(ヘッダー8行+CSV形式のEPWか確認してください)。";
  return map;
}
function applyEpwToData(dataObj, epwMap){
  const n=dataObj.hours.length;
  const hourly=new Float64Array(n);
  let hit=0;
  dataObj.hours.forEach((hh,i)=>{
    const v=epwMap.get(hh.md+"|"+hh.h);
    if(v!=null){ hourly[i]=v; hit++; } else hourly[i]=NaN;
  });
  if(!hit) throw "EPWの気象データと日付が一致しませんでした(同じ気象データ年のEPWか確認してください)。";
  dataObj.outdoor=buildOutdoor(hourly, dataObj.daily.dates, dataObj.daily.dayStart, dataObj.daily.dayEnd);
  dataObj._oatSource="epw";
}
function buildFromArrays({dates, zoneKeys, sens, lat, fileName, colCount, oat, zoneMeta}){
  const hours=[], series={};
  const n = dates.length*24;
  zoneKeys.forEach((z,zi)=>{
    const t=new Float64Array(n), s=new Float64Array(n), l=new Float64Array(n);
    for(let i=0;i<n;i++){ s[i]=sens[zi][i]||0; l[i]=lat[zi][i]||0; t[i]=s[i]+l[i]; }
    series[z]={total:t,sensible:s,latent:l};
  });
  dates.forEach(md=>{ for(let h=0;h<24;h++) hours.push({md,h}); });
  const dayStart=dates.map((_,di)=>di*24), dayEnd=dates.map((_,di)=>di*24+23);
  const daily={dates:[...dates], perZone:{}, dayStart, dayEnd};
  zoneKeys.forEach(z=>{
    const t=[],s=[],l=[];
    for(let di=0;di<dates.length;di++){
      let ts=0,ss=0,ls=0;
      for(let i=dayStart[di];i<=dayEnd[di];i++){ts+=series[z].total[i];ss+=series[z].sensible[i];ls+=series[z].latent[i];}
      t.push(ts/1000);s.push(ss/1000);l.push(ls/1000);
    }
    daily.perZone[z]={total:t,sensible:s,latent:l};
  });
  aggregateHouse(zoneKeys, series, daily);
  const outdoor=buildOutdoor(oat,dates,dayStart,dayEnd);
  return {zones:mkZones(zoneKeys), hours, series, daily, fileName, colCount:colCount||zoneKeys.length*3, outdoor, zoneMeta:zoneMeta||{}};
}

/* ---------- CSV ---------- */
function parseHeader(line){
  const out=[]; let cur="",q=false;
  for(const ch of line){
    if(ch==='"')q=!q;
    else if(ch===','&&!q){out.push(cur);cur="";}
    else cur+=ch;
  }
  out.push(cur); return out.map(s=>s.trim());
}
function zoneFromKey(k){
  /* Ideal Loads はゾーン名_IDEALLOADS…、換気はゾーン名_CONTINUOUS_VENTILATION で来る。 */
  return String(k).toUpperCase()
    .replace(/[_\s]*IDEAL[\s_]*LOADS.*$/,"")
    .replace(/[_\s]*CONTINUOUS[_\s]*VENTILATION.*$/,"")
    .replace(/[_\s]+$/,"");
}
function resolveBalanceZone(kv, zoneSet){
  const z=zoneFromKey(kv);
  if(zoneSet.has(z)) return z;
  const u=String(kv).toUpperCase();
  const keys=[...zoneSet].sort((a,b)=>b.length-a.length);
  for(const zk of keys){
    if(u===zk || u.startsWith(zk+"_") || u.startsWith(zk+" ")) return zk;
  }
  return z;
}
function parseCSV(text, fileName){
  const nl=text.indexOf("\n");
  const header=parseHeader(text.slice(0,nl).replace(/\r$/,""));
  const re=/^(.+?):Zone Ideal Loads Zone (Total|Sensible|Latent) Cooling Rate \[W\]\((Hourly|TimeStep|Detailed)\)/i;
  const oatRe=/Outdoor Air Dry[\s-]?[Bb]ulb Temperature\s*\[C\]\((Hourly|TimeStep|Detailed)\)/i;
  const cols=[];
  let oatIdx=-1;
  header.forEach((h,i)=>{
    const m=h.match(re); if(m)cols.push({idx:i,zone:zoneFromKey(m[1]),kind:m[2].toLowerCase()});
    if(oatIdx<0&&oatRe.test(h))oatIdx=i;
  });
  if(!cols.length) throw "冷房負荷の列が見つかりません(Zone Ideal Loads Zone … Cooling Rate)。";
  const zoneKeys=[...new Set(cols.map(c=>c.zone))];
  const acc={}, order=[];
  const dtRe=/^\s*(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):\d{2}/;
  let pos=nl+1;
  while(pos<text.length){
    let end=text.indexOf("\n",pos); if(end===-1)end=text.length;
    const line=text.slice(pos,end); pos=end+1;
    const dm=line.match(dtRe); if(!dm)continue;
    let h=+dm[3], mi=+dm[4];
    let hb=(mi===0)?h-1:h; if(hb===24)hb=23; if(hb<0)hb=0;
    const key=dm[1]+"/"+dm[2]+"|"+hb;
    let slot=acc[key]; if(!slot){slot=acc[key]={};order.push(key);}
    const parts=line.split(",");
    for(const c of cols){
      const v=parseFloat(parts[c.idx]); if(isNaN(v))continue;
      let zs=slot[c.zone]||(slot[c.zone]={});
      let cell=zs[c.kind]||(zs[c.kind]=[0,0]);
      cell[0]+=v; cell[1]++;
    }
    if(oatIdx>=0){
      const ov=parseFloat(parts[oatIdx]);
      if(!isNaN(ov)){ let os=slot.__oat__||(slot.__oat__=[0,0]); os[0]+=ov; os[1]++; }
    }
  }
  if(!order.length) throw "時刻付きデータ行が見つかりませんでした。";
  const hours=[],series={};
  zoneKeys.forEach(z=>series[z]={total:[],sensible:[],latent:[]});
  const oat=oatIdx>=0?[]:null;
  for(const key of order){
    const [md,hb]=key.split("|");
    hours.push({md,h:+hb});
    const slot=acc[key];
    for(const z of zoneKeys){
      const zs=slot[z]||{};
      const g=k=>zs[k]?zs[k][0]/zs[k][1]:0;
      const s=g("sensible"),l=g("latent");
      series[z].total.push(zs.total?g("total"):s+l);
      series[z].sensible.push(s); series[z].latent.push(l);
    }
    if(oat)oat.push(slot.__oat__?slot.__oat__[0]/slot.__oat__[1]:null);
  }
  const dates=[],dIdx={};
  hours.forEach(hh=>{if(!(hh.md in dIdx)){dIdx[hh.md]=dates.length;dates.push(hh.md);}});
  const dayStart=dates.map(()=>Infinity),dayEnd=dates.map(()=>-1);
  hours.forEach((hh,i)=>{const di=dIdx[hh.md]; if(i<dayStart[di])dayStart[di]=i; if(i>dayEnd[di])dayEnd[di]=i;});
  const daily={dates,perZone:{},dayStart,dayEnd};
  for(const z of zoneKeys){
    const t=[],s=[],l=[];
    for(let di=0;di<dates.length;di++){
      let ts=0,ss=0,ls=0;
      for(let i=dayStart[di];i<=dayEnd[di];i++){ts+=series[z].total[i];ss+=series[z].sensible[i];ls+=series[z].latent[i];}
      t.push(ts/1000);s.push(ss/1000);l.push(ls/1000);
    }
    daily.perZone[z]={total:t,sensible:s,latent:l};
  }
  aggregateHouse(zoneKeys, series, daily);
  const outdoor=buildOutdoor(oat,dates,dayStart,dayEnd);
  return {zones:mkZones(zoneKeys),hours,series,daily,fileName,colCount:cols.length,outdoor,zoneMeta:{}};
}

/* ---------- SQLite ---------- */
let SQLPromise=null;
function ensureSqlJs(){
  if(!SQLPromise){
    SQLPromise=new Promise((res,rej)=>{
      const s=document.createElement("script");
      s.src="https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.2/sql-wasm.min.js";
      s.onload=()=>initSqlJs({locateFile:f=>"https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.2/"+f}).then(res,rej);
      s.onerror=()=>rej("sql.js を読み込めませんでした(ネットワーク接続を確認してください)");
      document.head.appendChild(s);
    });
  }
  return SQLPromise;
}
function readZoneMeta(db){
  const meta={};
  const apply=(nm,fa,vol)=>{
    const z=zoneFromKey(String(nm));
    if(!z||z==="__OAT__")return;
    const prev=meta[z]||{area:0,volume:0};
    meta[z]={area:Math.max(prev.area,+fa||0), volume:Math.max(prev.volume,+vol||0)};
  };
  try{
    const zres=db.exec("SELECT ZoneName, FloorArea, Volume FROM Zones");
    if(zres.length) for(const row of zres[0].values) apply(row[0],row[1],row[2]);
  }catch(e){
    try{
      const zres=db.exec("SELECT ZoneName FROM Zones");
      if(zres.length) for(const row of zres[0].values) apply(row[0],0,0);
    }catch(e2){}
  }
  return meta;
}
function envPartLabel(cls, ebc, cname){
  const n=String(cname||"").toUpperCase();
  if(cls==="Window") return "窓";
  if(cls==="Door") return "ドア";
  if(ebc===0){
    if(cls==="Wall") return /^FW/.test(n)?"基礎壁":"外壁";
    if(cls==="Roof"||cls==="Ceiling") return /^FR/.test(n)?"小屋裏屋根":"屋根";
    if(cls==="Floor") return "外気床";
    return cls;
  }
  if(ebc<0){
    if(cls==="Floor") return "地盤床";
    return "地盤";
  }
  return null;
}
function readEnvelopeFromSQL(db){
  const cons={};
  const cres=db.exec("SELECT ConstructionIndex, Name, Uvalue FROM Constructions");
  if(!cres.length) return null;
  for(const [i,nm,u] of cres[0].values) cons[i]={name:String(nm), u:+u||0};
  const sres=db.exec("SELECT ConstructionIndex, ClassName, Area, HeatTransferSurf, ExtBoundCond FROM Surfaces");
  if(!sres.length) return null;
  const parts={};
  let uaA=0, uaS=0, skipA=0;
  for(const [ci,cls,area,hts,ebc] of sres[0].values){
    if(!hts) continue;
    const c=cons[ci]; if(!c) continue;
    const part=envPartLabel(cls, ebc, c.name); if(!part) continue;
    const a=+area||0;
    const k=part+"|"+c.name;
    if(!parts[k]) parts[k]={part, cname:c.name, u:c.u, area:0};
    parts[k].area+=a;
    if(ebc===0 && c.u>0.001){ uaA+=c.u*a; uaS+=a; }
    else skipA+=a;
  }
  const list=Object.values(parts).sort((x,y)=>x.part.localeCompare(y.part,"ja")||y.area-x.area);
  if(!list.length) return null;
  return {list, ua:uaS>0?uaA/uaS:null, envA:uaS, skipA, uaA};
}
const UA_GRADE={
  1:{4:0.46,5:0.40,6:0.28,7:0.20},
  2:{4:0.46,5:0.40,6:0.28,7:0.20},
  3:{4:0.56,5:0.50,6:0.28,7:0.20},
  4:{4:0.75,5:0.60,6:0.34,7:0.23},
  5:{4:0.87,5:0.60,6:0.46,7:0.26},
  6:{4:0.87,5:0.60,6:0.46,7:0.26},
  7:{4:0.87,5:0.60,6:0.46,7:0.26}
};
function insulationGrade(ua, region){
  const lim=UA_GRADE[region];
  if(!lim||!(ua>0)) return {grade:null, next:null, lim:null};
  let grade=null;
  for(const g of [7,6,5,4]){ if(ua<=lim[g]){ grade=g; break; } }
  const next=grade==null?4:(grade<7?grade+1:null);
  return {grade, next, lim};
}
function refreshEnvelope(){
  const sec=$("#envSection");
  if(!DATA||!DATA.envelope){ if(sec)sec.style.display="none"; return; }
  if(sec)sec.style.display="";
  const env=DATA.envelope;
  const region=state.envRegion||6;
  const sel=$("#envRegion"); if(sel) sel.value=String(region);
  const g=insulationGrade(env.ua, region);
  const uaTxt=env.ua!=null?fmt(env.ua,3):"—";
  let gradeTxt="—", gradeNote="";
  if(region===8){ gradeTxt="基準なし"; gradeNote="地域8はUA基準なし (ηAC)"; }
  else if(g.grade){ gradeTxt="等級"+g.grade; if(g.next) gradeNote="等級"+g.next+" は UA≤"+fmt(g.lim[g.next],2); }
  else if(env.ua!=null){ gradeTxt="等級4未満"; gradeNote="等級4 は UA≤"+fmt(g.lim[4],2); }
  const kpis=$("#envKpis");
  if(kpis) kpis.innerHTML=`
    <div class="kpi"><div class="lbl">UA<span class="jp">外皮平均 (EP)</span></div>
      <div class="val num">${uaTxt}<small>W/m²K</small></div>
      <div class="note">外気面 ${fmt(env.envA,1)} m²</div></div>
    <div class="kpi"><div class="lbl">Grade<span class="jp">断熱等級 (参考)</span></div>
      <div class="val">${escHtml(gradeTxt)}</div>
      <div class="note">${escHtml(gradeNote||("地域区分 "+region))}</div></div>
    <div class="kpi"><div class="lbl">Omitted<span class="jp">未算入</span></div>
      <div class="val num">${fmt(env.skipA,1)}<small>m²</small></div>
      <div class="note">Kiva地盤・U=0 の面</div></div>`;
  const tbl=$("#envTable");
  if(tbl){
    const body=env.list.map(r=>`<tr>
      <td>${escHtml(r.part)}</td>
      <td>${escHtml(r.cname)}</td>
      <td class="num">${r.u>0.001?fmt(r.u,3):"—"}</td>
      <td class="num">${fmt(r.area,2)}</td>
      <td class="num">${r.u>0.001?fmt(r.u*r.area,2):"—"}</td>
    </tr>`).join("");
    tbl.innerHTML=`<thead><tr><th>部位</th><th>仕様</th><th class="num">U W/m²K</th><th class="num">面積 m²</th><th class="num">U×A</th></tr></thead><tbody>${body}</tbody>`;
  }
  const note=$("#envNote");
  if(note) note.textContent="外気面の面積加重 UA="+uaTxt+" W/m²K · 地域"+region
    +" · 省エネ基準の公式UAではない (温度差係数・線熱貫流率なし)";
}
async function parseSQL(buf, fileName){
  const SQL=await ensureSqlJs();
  setStatus("Parsing SQLite");
  await new Promise(r=>setTimeout(r,30));
  const db=new SQL.Database(new Uint8Array(buf));
  try{
    const dict=db.exec("SELECT ReportDataDictionaryIndex, KeyValue, Name FROM ReportDataDictionary WHERE Name LIKE '%Ideal Loads Zone%Cooling Rate%' AND ReportingFrequency='Hourly'");
    if(!dict.length||!dict[0].values.length) throw "冷房負荷(Zone Ideal Loads … Cooling Rate, Hourly)が見つかりません。";
    const kinds={ "Zone Ideal Loads Zone Total Cooling Rate":"total",
                  "Zone Ideal Loads Zone Sensible Cooling Rate":"sensible",
                  "Zone Ideal Loads Zone Latent Cooling Rate":"latent" };
    const ridInfo={}, zoneKeys=[];
    for(const [rid,key,name] of dict[0].values){
      const kind=kinds[name]; if(!kind)continue;
      const z=zoneFromKey(key);
      if(!zoneKeys.includes(z))zoneKeys.push(z);
      ridInfo[rid]={z,kind};
    }
    let oatRid=null;
    try{
      const oatDict=db.exec("SELECT ReportDataDictionaryIndex, KeyValue FROM ReportDataDictionary WHERE Name LIKE '%Outdoor Air Drybulb Temperature%' AND ReportingFrequency='Hourly'");
      if(oatDict.length&&oatDict[0].values.length){
        const envRow=oatDict[0].values.find(v=>/environment/i.test(v[1]))||oatDict[0].values[0];
        oatRid=envRow[0]; ridInfo[oatRid]={z:"__OAT__",kind:"oat"};
      }
    }catch(e){/* OAT列が無い場合は無視 */}
    let trows, hasYear=false;
    try{
      trows=db.exec("SELECT TimeIndex, Year, Month, Day, Hour FROM Time");
      hasYear=!!(trows.length&&trows[0].values.length&&trows[0].values[0].length===5);
    }catch(e){
      trows=db.exec("SELECT TimeIndex, Month, Day, Hour FROM Time");
    }
    const tmap=new Map();
    for(const row of trows[0].values){
      let ti,y,m,d,h;
      if(hasYear){ [ti,y,m,d,h]=row; }
      else{ [ti,m,d,h]=row; y=null; }
      const md=String(m).padStart(2,"0")+"/"+String(d).padStart(2,"0");
      const dayKey=(y!=null&&String(y)!=="0") ? `${String(y).padStart(4,"0")}/${md}` : md;
      tmap.set(ti,{y,m,d,h,md,dayKey});
    }
    const ids=Object.keys(ridInfo).join(",");
    const rd=db.exec("SELECT TimeIndex, ReportDataDictionaryIndex, Value FROM ReportData WHERE ReportDataDictionaryIndex IN ("+ids+")");
    if(!rd.length) throw "ReportData にデータがありません。";
    const acc=new Map();
    for(const [ti,rid,val] of rd[0].values){
      const t=tmap.get(ti); if(!t)continue;
      let hb=t.h-1; if(hb<0)hb=0; if(hb>23)hb=23;
      let slot=acc.get(ti); if(!slot){slot={ti,md:t.md,dayKey:t.dayKey,h:hb,z:{}}; acc.set(ti,slot);}
      const info=ridInfo[rid];
      let zs=slot.z[info.z]||(slot.z[info.z]={});
      zs[info.kind]=(zs[info.kind]||0)+val;
    }
    const keys=[...acc.keys()].sort((a,b)=>a-b);
    const dates=[]; const dSeen=new Set();
    for(const k of keys){const dk=acc.get(k).dayKey; if(!dSeen.has(dk)){dSeen.add(dk);dates.push(dk);}}
    const n=dates.length*24, dIdx={}; dates.forEach((d,i)=>dIdx[d]=i);
    const sens=zoneKeys.map(()=>new Float64Array(n));
    const lat =zoneKeys.map(()=>new Float64Array(n));
    const oat =oatRid!=null?new Float64Array(n):null;
    for(const k of keys){
      const slot=acc.get(k);
      const i=dIdx[slot.dayKey]*24+slot.h;
      zoneKeys.forEach((z,zi)=>{
        const zs=slot.z[z]||{};
        sens[zi][i]=zs.sensible||0;
        lat[zi][i]=zs.latent|| (zs.total!=null&&zs.sensible!=null ? Math.max(zs.total-zs.sensible,0) : 0);
      });
      if(oat){ const zs=slot.z.__OAT__; if(zs&&zs.oat!=null)oat[i]=zs.oat; }
    }
    const zoneMeta=readZoneMeta(db);
    const data=buildFromArrays({dates, zoneKeys, sens, lat, fileName, colCount:dict[0].values.length, oat, zoneMeta});
    try{ data.balance=buildBalanceFromSQL(db, tmap, dIdx, dates.length, zoneKeys); }
    catch(e){ console.warn("熱収支データの抽出をスキップしました:", e); data.balance=null; }
    try{ data.envelope=readEnvelopeFromSQL(db); }
    catch(e){ console.warn("外皮Uの抽出をスキップしました:", e); data.envelope=null; }
    return data;
  } finally { db.close(); }
}

/* ---------- 熱収支(取得・損失)コンポーネント抽出 ---------- */
function balanceZoneFromKey(k, zoneSet){
  return zoneSet?resolveBalanceZone(k, zoneSet):zoneFromKey(k);
}
/* SQLから冷房期の熱量バランスを室ごとに時別[Wh]で構築。
   カテゴリ: 日射/窓/外壁/屋根/基礎/界壁/換気/内部発熱/暖房全熱/冷房顕熱/冷房潜熱。
   符号は「室に入る=+(取得), 室から出る=-(損失)」。冷房は除去熱=損失(-)。*/
const BAL_CATS=["solar","window","wall","roof","foundation","partition","vent","internal","heating","coolSens","coolLat"];
function buildBalanceFromSQL(db, tmap, dIdx, ndates, zoneKeys){
  const zoneSet=new Set(zoneKeys);
  const zres=db.exec("SELECT ZoneIndex, ZoneName FROM Zones");
  const zoneName={}; if(zres.length) for(const [zi,zn] of zres[0].values) zoneName[zi]=zoneFromKey(zn);
  const sres=db.exec("SELECT SurfaceIndex, SurfaceName, ClassName, ExtBoundCond, ZoneIndex, HeatTransferSurf FROM Surfaces");
  const surf={};
  const idxZone={};
  if(sres.length) for(const [si,nm,cls,ebc,zi,hts] of sres[0].values) idxZone[si]=zi;
  /* 隣接ゾーンを見て分類する。天井/屋根が非居室(小屋裏など)や外気に面していれば屋根、
     床が基礎ゾーンや地盤に面していれば基礎、居室同士の間仕切りのみ界壁とする。*/
  if(sres.length) for(const [si,nm,cls,ebc,zi,hts] of sres[0].values){
    if(!hts) continue;
    const zn=zoneName[zi]; if(!zn) continue;
    const neighbor=(ebc>0)?zoneName[idxZone[ebc]]:null;
    const nbCond=neighbor!=null&&zoneSet.has(neighbor); // 隣が居室(空調)か
    let cat;
    if(cls==="Window") cat="window";
    else if(cls==="Wall"||cls==="Door") cat=(ebc<=0)?"wall":"partition";
    else if(cls==="Roof"||cls==="Ceiling") cat=(ebc<=0)?"roof":(nbCond?"partition":"roof");
    else if(cls==="Floor") cat=(ebc<=0)?"foundation":(nbCond?"partition":"foundation");
    else cat="partition";
    surf[nm]={zone:zn,cat};
    const alt=String(nm).toUpperCase();
    if(alt!==nm) surf[alt]={zone:zn,cat};
  }
  const NAMES=[
    "Surface Window Transmitted Solar Radiation Rate",
    "Surface Window Net Heat Transfer Rate",
    "Surface Inside Face Conduction Heat Transfer Rate",
    "Infiltration Total Heat Gain Energy",
    "Infiltration Total Heat Loss Energy",
    "Zone People Total Heating Rate",
    "Zone Lights Total Heating Rate",
    "Zone Electric Equipment Total Heating Rate",
    "Zone Ideal Loads Zone Sensible Cooling Rate",
    "Zone Ideal Loads Zone Latent Cooling Rate",
    "Zone Ideal Loads Zone Total Heating Rate"
  ];
  const inlist=NAMES.map(n=>"'"+n.replace(/'/g,"''")+"'").join(",");
  const dres=db.exec("SELECT ReportDataDictionaryIndex, Name, KeyValue FROM ReportDataDictionary WHERE ReportingFrequency='Hourly' AND Name IN ("+inlist+")");
  if(!dres.length||!dres[0].values.length) return null;
  const n=ndates*24;
  const perZone={};
  const ensure=z=>{ if(!perZone[z]){ perZone[z]={}; BAL_CATS.forEach(c=>perZone[z][c]=new Float32Array(n)); } return perZone[z]; };
  zoneKeys.forEach(z=>ensure(z));
  const ridMap={};
  for(const [rid,name,kv] of dres[0].values){
    if(name==="Surface Window Transmitted Solar Radiation Rate"){
      const s=surf[kv]||surf[String(kv).toUpperCase()]; if(!s||!zoneSet.has(s.zone))continue; ridMap[rid]={zone:s.zone,kind:"solar"};
    } else if(name==="Surface Window Net Heat Transfer Rate"){
      const s=surf[kv]||surf[String(kv).toUpperCase()]; if(!s||!zoneSet.has(s.zone))continue; ridMap[rid]={zone:s.zone,kind:"windownet"};
    } else if(name==="Surface Inside Face Conduction Heat Transfer Rate"){
      const s=surf[kv]||surf[String(kv).toUpperCase()]; if(!s||!zoneSet.has(s.zone)||s.cat==="window")continue; ridMap[rid]={zone:s.zone,cat:s.cat,sign:1,scale:1};
    } else if(name==="Infiltration Total Heat Gain Energy"){
      const z=balanceZoneFromKey(kv, zoneSet); if(!zoneSet.has(z))continue; ridMap[rid]={zone:z,cat:"vent",sign:1,scale:1/3600};
    } else if(name==="Infiltration Total Heat Loss Energy"){
      const z=balanceZoneFromKey(kv, zoneSet); if(!zoneSet.has(z))continue; ridMap[rid]={zone:z,cat:"vent",sign:-1,scale:1/3600};
    } else if(name==="Zone People Total Heating Rate"||name==="Zone Lights Total Heating Rate"||name==="Zone Electric Equipment Total Heating Rate"){
      const z=balanceZoneFromKey(kv, zoneSet); if(!zoneSet.has(z))continue; ridMap[rid]={zone:z,cat:"internal",sign:1,scale:1};
    } else if(name==="Zone Ideal Loads Zone Sensible Cooling Rate"){
      const z=balanceZoneFromKey(kv, zoneSet); if(!zoneSet.has(z))continue; ridMap[rid]={zone:z,cat:"coolSens",sign:-1,scale:1};
    } else if(name==="Zone Ideal Loads Zone Latent Cooling Rate"){
      const z=balanceZoneFromKey(kv, zoneSet); if(!zoneSet.has(z))continue; ridMap[rid]={zone:z,cat:"coolLat",sign:-1,scale:1};
    } else if(name==="Zone Ideal Loads Zone Total Heating Rate"){
      const z=balanceZoneFromKey(kv, zoneSet); if(!zoneSet.has(z))continue; ridMap[rid]={zone:z,cat:"heating",sign:1,scale:1};
    }
  }
  const rids=Object.keys(ridMap);
  if(!rids.length) return null;
  const rd=db.exec("SELECT TimeIndex, ReportDataDictionaryIndex, Value FROM ReportData WHERE ReportDataDictionaryIndex IN ("+rids.join(",")+")");
  if(!rd.length||!rd[0].values.length) return null;
  for(const [ti,rid,val] of rd[0].values){
    const t=tmap.get(ti); if(!t)continue;
    let hb=t.h-1; if(hb<0)hb=0; if(hb>23)hb=23;
    const dayKey=t.dayKey||(String(t.m).padStart(2,"0")+"/"+String(t.d).padStart(2,"0"));
    const di=dIdx[dayKey]; if(di==null)continue;
    const i=di*24+hb;
    const m=ridMap[rid]; const pz=perZone[m.zone]; if(!pz)continue;
    if(m.kind==="solar"){ pz.solar[i]+=val; pz.window[i]-=val; }
    else if(m.kind==="windownet"){ pz.window[i]+=val; }
    else { pz[m.cat][i]+=m.sign*val*m.scale; }
  }
  const house={}; BAL_CATS.forEach(c=>house[c]=new Float32Array(n));
  zoneKeys.forEach(z=>{ const pz=perZone[z]; BAL_CATS.forEach(c=>{ const a=pz[c],h=house[c]; for(let i=0;i<n;i++)h[i]+=a[i]; }); });
  perZone.__HOUSE__=house;
  /* 時別の符号(取得/損失)を日別に集約して保持(期間ドラッグと同じ日単位で積算)。*/
  const toGL=arr=>{
    const g=new Float32Array(ndates), l=new Float32Array(ndates);
    for(let di=0;di<ndates;di++){ let gg=0,ll=0; const base=di*24;
      for(let hh=0;hh<24;hh++){ const v=arr[base+hh]; if(v>0)gg+=v; else ll-=v; }
      g[di]=gg; l[di]=ll; }
    return {g,l};
  };
  const out={};
  [...zoneKeys,"__HOUSE__"].forEach(z=>{ out[z]={}; BAL_CATS.forEach(c=>out[z][c]=toGL(perZone[z][c])); });
  return {cats:BAL_CATS.slice(), perZone:out, hourly:perZone, zones:zoneKeys.slice()};
}

/* ---------- SAMPLE ---------- */
function makeSample(){
  const zonesDef=["EASTROOM_NORTH","EASTROOM_SOUTH","WESTROOM","LDKETC","ENTRANCE","WASHROOM","BATHROOM"];
  const scale={EASTROOM_NORTH:.9,EASTROOM_SOUTH:1.1,WESTROOM:1,LDKETC:2.6,ENTRANCE:.35,WASHROOM:.3,BATHROOM:.28};
  const west={WESTROOM:1,EASTROOM_SOUTH:.3};
  const dim=[31,28,31,30,31,30,31,31,30,31,30,31];
  const dates=[]; let doy=0;
  const sens=zonesDef.map(()=>[]), lat=zonesDef.map(()=>[]), oat=[];
  for(let m=1;m<=12;m++)for(let d=1;d<=dim[m-1];d++){
    doy++;
    const md=String(m).padStart(2,"0")+"/"+String(d).padStart(2,"0");
    dates.push(md);
    const season=Math.max(0,Math.sin((doy-128)/230*Math.PI));
    const inCool=(md>=COOL_START&&md<=COOL_END)?1:0;
    const seasonT=Math.sin((doy-105)/365*2*Math.PI); // 気温の年間サイクル(最低1月頃, 最高8月頃)
    for(let h=0;h<24;h++){
      const diur=.35+.65*Math.exp(-Math.pow((h-14.5)/4.2,2));
      const westPM=Math.exp(-Math.pow((h-16)/2.2,2));
      const evening=.5*Math.exp(-Math.pow((h-20)/2.5,2));
      zonesDef.forEach((z,zi)=>{
        let base=800*scale[z]*season*diur*inCool;
        base+=500*(west[z]||0)*season*westPM*inCool;
        if(z==="LDKETC")base+=900*season*evening*inCool;
        base*=(0.85+0.3*Math.abs(Math.sin(doy*3.7+h)));
        sens[zi].push(base); lat[zi].push(base*(0.22+0.13*Math.abs(Math.sin(doy*1.3))));
      });
      const diurT=3.5*Math.sin((h-9)/24*2*Math.PI);
      oat.push(16+11*seasonT+diurT);
    }
  }
  return buildFromArrays({dates, zoneKeys:zonesDef, sens, lat, fileName:"sample", oat});
}

/* ================= STATE → RENDER ================= */
const METRIC_JP={total:"全熱",sensible:"顕熱",latent:"潜熱"};
const METRIC_EN={total:"TOTAL",sensible:"SENSIBLE",latent:"LATENT"};

function activeRooms(){return DATA.zones.filter(z=>state.rooms.has(z.key));}
function rangeDates(){return DATA.daily.dates.slice(state.r0,state.r1+1);}
function rangeHourIdx(){return [DATA.daily.dayStart[state.r0],DATA.daily.dayEnd[state.r1]];}
function zoneArea(key){return state.areas[key]||0;}
function areaSum(rooms){return rooms.reduce((a,r)=>a+zoneArea(r.key),0);}
function loadSavedAreas(){ try{return JSON.parse(localStorage.getItem("clv_areas")||"{}");}catch(e){return {};} }
function saveAreas(){ try{localStorage.setItem("clv_areas",JSON.stringify(state.areas));}catch(e){} }
function loadSavedFloors(){ try{return JSON.parse(localStorage.getItem("clv_floors")||"{}");}catch(e){return {};} }
function saveFloors(){ try{localStorage.setItem("clv_floors",JSON.stringify(state.floors));}catch(e){} }

const FLOOR_ORDER=["1F","2F","3F","4F","—","床下","小屋裏"];
function guessFloor(key){
  const k=String(key);
  if(/床下|FOUNDATION|CRAWL|PIT/i.test(k)) return "床下";
  if(/小屋裏|ATTIC|LOFT|ROOFSPACE/i.test(k)) return "小屋裏";
  if(/(?:^|[^0-9])1F|1階|_1F|FIRST/i.test(k)) return "1F";
  if(/(?:^|[^0-9])2F|2階|_2F|SECOND/i.test(k)) return "2F";
  if(/(?:^|[^0-9])3F|3階|_3F|THIRD/i.test(k)) return "3F";
  if(/(?:^|[^0-9])4F|4階|_4F/i.test(k)) return "4F";
  return "—";
}
function lookupMeta(meta, key){
  if(!meta) return null;
  if(meta[key]) return meta[key];
  const norm=s=>String(s).replace(/[_\s]+/g,"").toUpperCase();
  const nk=norm(key);
  for(const k of Object.keys(meta)) if(norm(k)===nk) return meta[k];
  return null;
}
function zoneMetaOf(key){ return lookupMeta(DATA&&DATA.zoneMeta, key); }
function isBufferFloor(fl){ return fl==="床下"||fl==="小屋裏"; }
function zoneFloor(key){ return (state.floors&&state.floors[key])||guessFloor(key); }
function zoneVolume(key){
  const m=zoneMetaOf(key);
  return (m&&m.volume>0)?m.volume:0;
}
function sqlZoneArea(key){
  const m=zoneMetaOf(key);
  return (m&&m.area>0)?m.area:0;
}
function livingZones(){
  if(!DATA)return [];
  return DATA.zones.filter(z=>!(state.excludeBuffer&&isBufferFloor(zoneFloor(z.key))));
}
function floorTotals(zones){
  const map={};
  (zones||(DATA?DATA.zones:[])).forEach(z=>{
    const fl=zoneFloor(z.key);
    if(!map[fl]) map[fl]={area:0,vol:0,n:0};
    map[fl].area+=zoneArea(z.key);
    map[fl].vol+=zoneVolume(z.key);
    map[fl].n++;
  });
  return map;
}
function hourLabel(i){
  if(!DATA||i==null||i<0||!DATA.hours[i]) return "—";
  const hh=DATA.hours[i];
  return `${hh.md} ${hh.h}:00–${hh.h+1}:00`;
}
function housePeakIndex(){
  const [h0,h1]=rangeHourIdx();
  let peak=0, peakI=h0;
  for(let i=h0;i<=h1;i++){
    let hv=0; for(const z of DATA.zones) hv+=DATA.series[z.key].total[i];
    if(hv>peak){peak=hv;peakI=i;}
  }
  return {peak,peakI};
}
function zoneOwnPeak(key){
  const [h0,h1]=rangeHourIdx();
  const arr=DATA.series[key].total;
  let peak=0, peakI=h0;
  for(let i=h0;i<=h1;i++) if(arr[i]>peak){peak=arr[i];peakI=i;}
  return {peak,peakI};
}
function periodKwh(key){
  let s=0;
  for(let di=state.r0;di<=state.r1;di++) s+=DATA.daily.perZone[key].total[di];
  return s;
}
function copyTableTsv(tableSel, extraSel, btn){
  const done=msg=>{ if(btn){ const t=btn.textContent; btn.textContent=msg; setTimeout(()=>btn.textContent=t,1600); } };
  const tbl=$(tableSel); if(!tbl){ done("なし"); return; }
  const rows=[...tbl.querySelectorAll("tr")].map(tr=>[...tr.children].map(td=>td.innerText.replace(/\s+/g," ").trim()).join("\t"));
  const extras=(Array.isArray(extraSel)?extraSel:[extraSel]).filter(Boolean);
  const extra=extras.map(s=>$(s)&&$(s).innerText).filter(Boolean).join("\n");
  const text=[...rows, extra].filter(Boolean).join("\n");
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(()=>done("コピー済")).catch(()=>done("失敗"));
  }else done("失敗");
}
function applyPeakStyle(){
  const wrap=$("#peakWrap"); if(!wrap) return;
  wrap.style.setProperty("--peak-font",(state.peakFont||12)+"px");
  wrap.style.setProperty("--peak-width",(state.peakWidth||100)+"%");
  const fv=$("#peakFontVal"), wv=$("#peakWidthVal");
  const fi=$("#peakFont"), wi=$("#peakWidth");
  if(fv) fv.textContent=String(state.peakFont||12);
  if(wv) wv.textContent=String(state.peakWidth||100);
  if(fi) fi.value=state.peakFont||12;
  if(wi) wi.value=state.peakWidth||100;
}
async function copyBlobPng(canvas, btn, filename){
  const done=msg=>{ if(btn){ const t=btn.textContent; btn.textContent=msg; setTimeout(()=>btn.textContent=t,1600); } };
  const blob=await new Promise(r=>canvas.toBlob(r,"image/png"));
  if(!blob){ done("失敗"); return; }
  try{
    if(navigator.clipboard&&window.ClipboardItem){
      await navigator.clipboard.write([new ClipboardItem({"image/png":blob})]);
      done("コピー済"); return;
    }
  }catch(e){}
  const a=document.createElement("a");
  a.href=URL.createObjectURL(blob); a.download=filename||"copy.png"; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),800);
  done("保存しました");
}
function copyPeakImage(){
  const btn=$("#peakImgCopy");
  const tbl=$("#peakTable"), note=$("#peakNote");
  if(!tbl||!tbl.rows.length){ if(btn){ const t=btn.textContent; btn.textContent="なし"; setTimeout(()=>btn.textContent=t,1600);} return; }
  const fs=state.peakFont||12;
  const rows=[...tbl.querySelectorAll("tr")].map(tr=>[...tr.children].map(td=>td.innerText.replace(/\s+/g," ").trim()));
  const noteTxt=note?note.innerText:"";
  const cv=document.createElement("canvas");
  const g=cv.getContext("2d");
  g.font=`600 ${fs}px "Helvetica Neue",Helvetica,Arial,sans-serif`;
  const colW=rows[0].map((_,ci)=>{
    let w=40;
    rows.forEach(r=>{ w=Math.max(w, g.measureText(r[ci]||"").width); });
    return Math.ceil(w)+22;
  });
  const pad=22, rowH=Math.round(fs*2.05);
  const W=Math.max(colW.reduce((a,b)=>a+b,0)+pad*2, 480);
  const H=pad+rows.length*rowH+ (noteTxt?28:12);
  const dpr=2;
  cv.width=W*dpr; cv.height=H*dpr;
  g.setTransform(dpr,0,0,dpr,0,0);
  g.fillStyle="#FFFFFF"; g.fillRect(0,0,W,H);
  g.strokeStyle="#C9C9C9"; g.beginPath(); g.moveTo(pad,pad+rowH); g.lineTo(W-pad,pad+rowH); g.stroke();
  rows.forEach((r,ri)=>{
    const y=pad+(ri+0.72)*rowH;
    g.font=(ri===0?`600 ${Math.max(9,fs-1)}px`:`500 ${fs}px`)+" \"Helvetica Neue\",Helvetica,Arial,sans-serif";
    g.fillStyle=ri===0?"#8C8C8C":"#3D3D3D";
    let x=pad;
    r.forEach((cell,ci)=>{
      const right=ci>=2;
      g.textAlign=right?"right":"left";
      g.fillText(cell, right?x+colW[ci]-8:x, y);
      x+=colW[ci];
    });
    g.textAlign="left";
  });
  if(noteTxt){
    g.font=`500 ${Math.max(9,fs-2)}px "Helvetica Neue",Helvetica,Arial,sans-serif`;
    g.fillStyle="#8C8C8C";
    g.fillText(noteTxt, pad, H-14);
  }
  copyBlobPng(cv, btn, "peak_by_zone.png");
}

const RHO_AIR=1.20, CP_AIR=1006, H_FG=2.45e6;
const ZT_FLOW={high:1310, low:610};
function ztVolume(){ return ZT_FLOW[state.ztFan]||ZT_FLOW.high; }
function volSensible(Qs,dT){ if(!(dT>0)) return NaN; return Qs*3600/(RHO_AIR*CP_AIR*dT); }
function dTfromQV(Qs,Vh){ if(!(Vh>0)) return NaN; return Qs*3600/(RHO_AIR*CP_AIR*Vh); }
function volLatent(Ql,dx_gkg){ if(!(dx_gkg>0)) return NaN; return Ql*3600/(RHO_AIR*H_FG*(dx_gkg/1000)); }

function refreshFloorSummary(){
  const box=$("#floorSummary"); if(!box||!DATA) return;
  const zones=livingZones();
  const tot=floorTotals(zones);
  const parts=[];
  FLOOR_ORDER.forEach(fl=>{
    if(!tot[fl]||tot[fl].area<=0&&tot[fl].n===0) return;
    if(state.excludeBuffer&&isBufferFloor(fl)) return;
    parts.push(`<span class="fl">${fl} <span class="num">${fmt(tot[fl].area,1)}</span> m²<small>${tot[fl].n} rooms</small></span>`);
  });
  const areaAll=zones.reduce((a,z)=>a+zoneArea(z.key),0);
  parts.push(`<span class="fl">合計 <span class="num">${fmt(areaAll,1)}</span> m²<small>${zones.length} rooms</small></span>`);
  box.innerHTML=parts.join("");
}

function refreshPeakTable(){
  const tbl=$("#peakTable"), note=$("#peakNote");
  if(!tbl||!DATA) return;
  const {peak:houseW, peakI}=housePeakIndex();
  const rows=DATA.zones.map(z=>{
    const own=zoneOwnPeak(z.key);
    const atH=DATA.series[z.key].total[peakI]||0;
    return {z, own, atH, kwh:periodKwh(z.key), fl:zoneFloor(z.key), area:zoneArea(z.key)};
  }).sort((a,b)=>b.own.peak-a.own.peak);
  const ownSum=rows.reduce((s,r)=>s+r.own.peak,0);
  const coin=ownSum>0?houseW/ownSum:NaN;
  const houseArea=areaSum(livingZones());
  const houseKwh=DATA.zones.reduce((s,z)=>s+periodKwh(z.key),0);
  const wcell=v=>v>=1000?fmt(v/1000,2)+" kW":fmt(v,1)+" W";
  let html=`<thead><tr>
    <th>室</th><th>階</th><th class="num">面積</th>
    <th class="num">自室年最大</th><th>発生時刻</th>
    <th class="num">家ピーク同時刻</th><th class="num">占有率</th>
    <th class="num">期間積算</th>
  </tr></thead><tbody>`;
  html+=`<tr class="house">
    <td>家全体 WHOLE HOUSE</td><td>—</td>
    <td class="num">${houseArea?fmt(houseArea,1)+" m²":"—"}</td>
    <td class="num">${wcell(houseW)}</td>
    <td>${hourLabel(peakI)}</td>
    <td class="num">${wcell(houseW)}</td>
    <td class="num">100%</td>
    <td class="num">${fmt(houseKwh,1)} kWh</td>
  </tr>`;
  rows.forEach(r=>{
    const share=houseW>0?(r.atH/houseW*100):0;
    const en=escHtml(r.z.en), jp=escHtml(r.z.jp), fl=escHtml(r.fl);
    html+=`<tr>
      <td><span class="sw" style="background:${r.z.color}"></span>${en} <span class="muted">${jp}</span></td>
      <td>${fl}</td>
      <td class="num">${r.area?fmt(r.area,1)+" m²":"—"}</td>
      <td class="num">${wcell(r.own.peak)}</td>
      <td>${hourLabel(r.own.peakI)}</td>
      <td class="num">${wcell(r.atH)}</td>
      <td class="num">${share.toFixed(1)}%</td>
      <td class="num">${fmt(r.kwh,1)} kWh</td>
    </tr>`;
  });
  html+="</tbody>";
  tbl.innerHTML=html;
  note.textContent=`COINCIDENCE ${isNaN(coin)?"—":coin.toFixed(2)}  =  家ピーク ${fmt(houseW,0)} W  /  自室年最大合計 ${fmt(ownSum,0)} W`
    +(coin<0.95?"  · ピーク時刻が室でズレている":"  · ほぼ同時ピーク");
  applyPeakStyle();
}

function currentAirHour(){
  const {peakI}=housePeakIndex();
  const [h0,h1]=rangeHourIdx();
  if(!state.airPinned||state.airHour<0) return peakI;
  return Math.min(h1, Math.max(h0, state.airHour));
}
const AC_ROOT="__AC__";
function escXml(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/"/g,"&quot;"); }
function currentSys(){
  if(!state.airSystems||!state.airSystems.length) return null;
  state.airSysI=Math.max(0, Math.min(state.airSysI, state.airSystems.length-1));
  return state.airSystems[state.airSysI];
}
function zoneSelectOpts(includeAc){
  const rows=includeAc?[`<option value="${AC_ROOT}">AC</option>`]:[];
  DATA.zones.forEach(z=>rows.push(`<option value="${escHtml(z.key)}">${escHtml(z.en)} ${escHtml(z.jp)}</option>`));
  return rows.join("");
}
function pickAc(keys){
  const zs=(keys||[]).map(k=>DATA.zones.find(z=>z.key===k)).filter(Boolean);
  return (zs.find(z=>/LDK/i.test(z.key))||zs[0]||DATA.zones[0]).key;
}
function livingKeys(){
  const liv=DATA.zones.filter(z=>!isBufferFloor(zoneFloor(z.key)));
  return (liv.length?liv:DATA.zones).map(z=>z.key);
}
function makeStarEdges(acZone, servedArr){
  const edges=[], seen=new Set();
  const add=(fr,to)=>{ const id=fr+"|"+to; if(fr===to||seen.has(id))return; seen.add(id); edges.push({from:fr,to}); };
  add(AC_ROOT, acZone);
  (servedArr||[]).forEach(k=>{ if(k!==acZone) add(AC_ROOT,k); });
  return edges;
}
function defaultSystems(n){
  const keys=livingKeys();
  if(n!==2){
    const ac=pickAc(keys);
    return [{name:"全館", acZone:ac, served:new Set(keys), edges:makeStarEdges(ac,keys)}];
  }
  let a=keys.filter(k=>zoneFloor(k)==="1F");
  let b=keys.filter(k=>zoneFloor(k)==="2F");
  if(!a.length||!b.length){
    const mid=Math.max(1, Math.floor(keys.length/2));
    a=keys.slice(0,mid); b=keys.slice(mid);
    if(!b.length) b=keys.slice(0,1);
  }
  const ac1=pickAc(a), ac2=pickAc(b);
  return [
    {name:"1F", acZone:ac1, served:new Set(a), edges:makeStarEdges(ac1,a)},
    {name:"2F", acZone:ac2, served:new Set(b), edges:makeStarEdges(ac2,b)}
  ];
}
function saveAirPaths(){
  if(!state.airSystems) return;
  try{
    localStorage.setItem("clv_air_paths", JSON.stringify({
      n:state.airSystems.length,
      systems:state.airSystems.map(s=>({
        name:s.name, acZone:s.acZone, served:[...s.served],
        edges:(s.edges||[]).map(e=>({from:e.from,to:e.to}))
      }))
    }));
  }catch(e){}
}
function hydrateSystems(saved){
  if(!saved||!Array.isArray(saved.systems)||!saved.systems.length) return null;
  const valid=k=>k===AC_ROOT||DATA.zones.some(z=>z.key===k);
  const systems=saved.systems.map(s=>{
    const served=(s.served||[]).filter(k=>DATA.zones.some(z=>z.key===k));
    const ac=valid(s.acZone)&&s.acZone!==AC_ROOT?s.acZone:pickAc(served.length?served:livingKeys());
    const edges=(s.edges||[]).filter(e=>valid(e.from)&&valid(e.to)&&e.from!==e.to);
    return {name:s.name||"系統", acZone:ac, served:new Set(served.length?served:[ac]), edges:edges.length?edges:makeStarEdges(ac,served)};
  });
  return systems.length?systems.slice(0,2):null;
}
function initAirSystems(){
  const saved=(()=>{ try{return JSON.parse(localStorage.getItem("clv_air_paths")||"null");}catch(e){return null;} })();
  const hyd=hydrateSystems(saved);
  state.airSystems=hyd||defaultSystems((saved&&saved.n===2)?2:1);
  state.airSysI=0;
  const sys=currentSys();
  if(sys){ state.acZone=sys.acZone; state.served=new Set(sys.served); }
}
function setAirCount(n){
  n=+n===2?2:1;
  if(state.airSystems.length===n) return;
  const saved=(()=>{ try{return JSON.parse(localStorage.getItem("clv_air_paths")||"null");}catch(e){return null;} })();
  if(saved&&saved.n===n){
    const hyd=hydrateSystems(saved);
    if(hyd&&hyd.length===n){ state.airSystems=hyd; state.airSysI=0; fillAirSysUI(); refreshAirflow(); saveAirPaths(); return; }
  }
  state.airSystems=defaultSystems(n);
  state.airSysI=0;
  fillAirSysUI(); refreshAirflow(); saveAirPaths();
}
function fillAirSysUI(){
  if(!DATA) return;
  const n=state.airSystems.length;
  $("#segAirN").querySelectorAll("button").forEach(b=>b.classList.toggle("on", +b.dataset.v===n));
  const tabs=$("#airSysTabs");
  if(tabs){
    tabs.style.display=n>1?"flex":"none";
    tabs.innerHTML="";
    state.airSystems.forEach((s,i)=>{
      const c=document.createElement("button");
      c.className="chip"+(i===state.airSysI?" on":" off");
      c.innerHTML=`<span class="sw"></span>${escHtml(s.name||("系統"+(i+1)))}<span class="jp">系統</span>`;
      c.addEventListener("click",()=>{ state.airSysI=i; fillAirSysUI(); refreshAirflow(); });
      tabs.appendChild(c);
    });
  }
  const sys=currentSys(); if(!sys) return;
  const nameEl=$("#airSysName"); if(nameEl) nameEl.value=sys.name||"";
  const sel=$("#airAcZone");
  if(sel){
    sel.innerHTML=DATA.zones.map(z=>`<option value="${escHtml(z.key)}">${escHtml(z.en)} ${escHtml(z.jp)}</option>`).join("");
    sel.value=sys.acZone;
  }
  state.acZone=sys.acZone;
  state.served=sys.served;
  $("#airTRoom").value=state.tRoom;
  $("#airPathRise").value=state.pathRise;
  $("#airDx").value=state.dx==null?"":state.dx;
  const ztSeg=$("#segZtFan");
  if(ztSeg) ztSeg.querySelectorAll("button").forEach(b=>b.classList.toggle("on", b.dataset.v===(state.ztFan||"high")));
  buildAirServedChips();
  buildAirPathTable();
}
function initAirControls(){
  if(!DATA) return;
  initAirSystems();
  fillAirSysUI();
}
function buildAirServedChips(){
  const box=$("#airServedChips"); if(!box||!DATA) return;
  const sys=currentSys(); if(!sys) return;
  box.innerHTML="";
  const all=document.createElement("button");
  all.className="chip all "+(sys.served.size===DATA.zones.length?"on":"off");
  all.innerHTML=`<span class="sw"></span>ALL <span class="jp">送風対象</span>`;
  all.addEventListener("click",()=>{
    sys.served=sys.served.size===DATA.zones.length?new Set():new Set(DATA.zones.map(z=>z.key));
    state.served=sys.served;
    buildAirServedChips(); refreshAirflow(); saveAirPaths();
  });
  box.appendChild(all);
  DATA.zones.forEach(z=>{
    const on=sys.served.has(z.key);
    const c=document.createElement("button");
    c.className="chip"+(on?" on":" off");
    c.style.setProperty("--dc",z.color);
    c.innerHTML=`<span class="sw"></span>${escHtml(z.en)}<span class="jp">${escHtml(z.jp)}</span>`;
    c.addEventListener("click",()=>{
      on?sys.served.delete(z.key):sys.served.add(z.key);
      state.served=sys.served;
      buildAirServedChips(); refreshAirflow(); saveAirPaths();
    });
    box.appendChild(c);
  });
}
function buildAirPathTable(){
  const tbl=$("#airPathTable"); if(!tbl||!DATA) return;
  const sys=currentSys(); if(!sys) return;
  const optsFrom=zoneSelectOpts(true), optsTo=zoneSelectOpts(false);
  let html=`<thead><tr><th>From</th><th></th><th>To</th><th></th></tr></thead><tbody>`;
  (sys.edges||[]).forEach((e,i)=>{
    html+=`<tr>
      <td><select class="flsel" data-edge="${i}" data-k="from">${optsFrom}</select></td>
      <td style="color:var(--ink3);font-size:10px;">→</td>
      <td><select class="flsel" data-edge="${i}" data-k="to">${optsTo}</select></td>
      <td><button type="button" class="btn ghost air-edge-del" data-i="${i}" style="padding:3px 10px;font-size:9px;">削除</button></td>
    </tr>`;
  });
  html+="</tbody>";
  tbl.innerHTML=html;
  $$("#airPathTable select").forEach(sel=>{
    const e=sys.edges[+sel.dataset.edge];
    if(e) sel.value=e[sel.dataset.k];
    sel.addEventListener("change",()=>{
      const ed=sys.edges[+sel.dataset.edge]; if(!ed) return;
      ed[sel.dataset.k]=sel.value;
      saveAirPaths(); refreshAirflow();
    });
  });
  $$("#airPathTable .air-edge-del").forEach(btn=>{
    btn.addEventListener("click",()=>{
      sys.edges.splice(+btn.dataset.i,1);
      buildAirPathTable(); saveAirPaths(); refreshAirflow();
    });
  });
}
function readAirInputs(){
  const tr=parseFloat($("#airTRoom").value);
  state.tRoom=isNaN(tr)?26:tr;
  const pr=parseFloat($("#airPathRise").value);
  state.pathRise=isNaN(pr)?0:Math.max(0,pr);
  const raw=$("#airDx").value.trim();
  const dx=parseFloat(raw);
  state.dx=(raw===""||isNaN(dx))?null:dx;
  const sys=currentSys();
  if(sys&&$("#airAcZone")&&$("#airAcZone").value){
    sys.acZone=$("#airAcZone").value;
    state.acZone=sys.acZone;
  }
  if(sys&&$("#airSysName")) sys.name=$("#airSysName").value||sys.name;
}
function sysSensibleW(sys, hi){
  if(!sys||!sys.served) return 0;
  let q=0;
  sys.served.forEach(k=>{ if(DATA.series[k]) q+=DATA.series[k].sensible[hi]||0; });
  return q;
}
function sysTSupply(sys, hi){
  const qs=sysSensibleW(sys, hi);
  const dt=dTfromQV(qs, ztVolume());
  if(!isFinite(dt)) return state.tRoom;
  return state.tRoom-dt;
}
function roomNeedV(sys, key, hi){
  if(!sys||!sys.served.has(key)||!DATA.series[key]) return 0;
  const qs=DATA.series[key].sensible[hi]||0;
  const ql=DATA.series[key].latent[hi]||0;
  const ts=sysTSupply(sys, hi);
  const dT=(state.tRoom-ts)-(key===sys.acZone?0:state.pathRise);
  const vs=volSensible(qs,dT);
  const vl=(state.dx!=null&&state.dx>0)?volLatent(ql,state.dx):NaN;
  if(state.dx!=null&&state.dx>0){
    const cand=[vs,vl].filter(x=>isFinite(x)&&x>=0);
    return cand.length?Math.max(...cand):NaN;
  }
  return isFinite(vs)&&vs>=0?vs:NaN;
}
function analyzeSys(sys){
  const children={};
  const nodes=new Set([AC_ROOT]);
  (sys.edges||[]).forEach(e=>{
    nodes.add(e.from); nodes.add(e.to);
    if(!children[e.from]) children[e.from]=[];
    children[e.from].push(e.to);
  });
  const vis={}, stack={};
  let cyclic=false;
  function dfs(u){
    vis[u]=true; stack[u]=true;
    (children[u]||[]).forEach(v=>{
      if(!vis[v]) dfs(v);
      else if(stack[v]) cyclic=true;
    });
    stack[u]=false;
  }
  if(nodes.has(AC_ROOT)) dfs(AC_ROOT);
  const reach=new Set();
  const q=[AC_ROOT];
  while(q.length){
    const u=q.shift();
    if(reach.has(u)) continue;
    reach.add(u);
    (children[u]||[]).forEach(v=>q.push(v));
  }
  const unreachable=[...sys.served].filter(k=>!reach.has(k));
  return {children, nodes, cyclic, unreachable, reach};
}
function subtreeServedNeed(sys, node, children, hi, seen){
  if(seen.has(node)) return 0;
  const next=new Set(seen); next.add(node);
  let s=0;
  const self=roomNeedV(sys, node, hi);
  if(isFinite(self)&&self>0) s+=self;
  (children[node]||[]).forEach(c=>{ s+=subtreeServedNeed(sys,c,children,hi,next); });
  return s;
}
function edgeFlowV(sys, from, to, children, hi){
  const sub=subtreeServedNeed(sys, to, children, hi, new Set());
  if(sub>0.05) return sub;
  const own=roomNeedV(sys, from, hi);
  return isFinite(own)&&own>0?own:0;
}
function layoutSys(sys, analysis){
  const {children, nodes}=analysis;
  const rank={}; rank[AC_ROOT]=0;
  const seen=new Set([AC_ROOT]);
  const q=[AC_ROOT];
  while(q.length){
    const u=q.shift();
    (children[u]||[]).forEach(v=>{
      const r=(rank[u]||0)+1;
      if(rank[v]==null) rank[v]=r;
      if(!seen.has(v)){ seen.add(v); q.push(v); }
    });
  }
  [...nodes].forEach(n=>{ if(rank[n]==null) rank[n]=99; });
  const byRank={};
  [...nodes].forEach(n=>{ const r=rank[n]; if(!byRank[r]) byRank[r]=[]; byRank[r].push(n); });
  const ranks=Object.keys(byRank).map(Number).sort((a,b)=>a-b);
  const BW=132, BH=42, YG=82, XG=28, PAD=22;
  let maxW=BW;
  ranks.forEach(r=>{
    const row=byRank[r];
    maxW=Math.max(maxW, row.length*BW+(row.length-1)*XG);
  });
  const pos={}; let maxH=BH;
  ranks.forEach(r=>{
    const row=byRank[r];
    const w=row.length*BW+(row.length-1)*XG;
    let x=PAD+(maxW-w)/2, y=PAD+r*YG;
    row.forEach(n=>{ pos[n]={x,y,w:BW,h:BH}; x+=BW+XG; });
    maxH=Math.max(maxH, y+BH);
  });
  return {pos, W:maxW+PAD*2, H:maxH+PAD+8};
}
function nodeLabel(sys, key){
  if(key===AC_ROOT) return {main:"AC", sub: (DATA.zones.find(z=>z.key===sys.acZone)||{}).jp||""};
  const z=DATA.zones.find(x=>x.key===key);
  return {main:z?z.jp:key, sub:z?zoneFloor(key):""};
}
function renderSysSvg(sys, hi){
  const an=analyzeSys(sys);
  const {pos,W,H}=layoutSys(sys, an);
  const parts=[`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica Neue,Helvetica,Arial,sans-serif">`];
  (sys.edges||[]).forEach(e=>{
    const a=pos[e.from], b=pos[e.to]; if(!a||!b) return;
    const x1=a.x+a.w/2, y1=a.y+a.h, x2=b.x+b.w/2, y2=b.y;
    const midY=(y1+y2)/2;
    const flow=edgeFlowV(sys,e.from,e.to,an.children,hi);
    parts.push(`<path d="M${x1} ${y1} V${midY} H${x2} V${y2}" fill="none" stroke="#3D3D3D" stroke-width="1.35"/>`);
    parts.push(`<polygon points="${x2},${y2} ${x2-4.2},${y2-7.5} ${x2+4.2},${y2-7.5}" fill="#3D3D3D"/>`);
    parts.push(`<text x="${(x1+x2)/2}" y="${midY-5}" text-anchor="middle" font-size="10.5" fill="#8C8C8C">${fmt(flow,0)} m³/h</text>`);
  });
  Object.keys(pos).forEach(n=>{
    const p=pos[n], lb=nodeLabel(sys,n), isAc=n===AC_ROOT;
    parts.push(`<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="#fff" stroke="${isAc?"#DE5A3A":"#3D3D3D"}" stroke-width="${isAc?1.8:1.25}"/>`);
    parts.push(`<text x="${p.x+p.w/2}" y="${p.y+p.h/2+(lb.sub? -5:5)}" text-anchor="middle" font-size="12.5" font-weight="600" fill="#3D3D3D">${escXml(lb.main)}</text>`);
    if(lb.sub) parts.push(`<text x="${p.x+p.w/2}" y="${p.y+p.h/2+12}" text-anchor="middle" font-size="9" fill="#8C8C8C">${escXml(lb.sub)}</text>`);
  });
  parts.push("</svg>");
  const warns=[];
  if(an.cyclic) warns.push("閉路があります。経路を直してください");
  if(an.unreachable.length) warns.push("ACから未到達: "+an.unreachable.map(k=>nodeLabel(sys,k).main).join(", "));
  const outEdges=(sys.edges||[]).filter(e=>e.from===AC_ROOT);
  const vRoot=outEdges.reduce((s,e)=>s+edgeFlowV(sys,e.from,e.to,an.children,hi),0);
  return {svg:parts.join(""), warn:warns.join(" · "), vRoot, an};
}
function drawAirGraphs(hi){
  const box=$("#airGraphs"), warnEl=$("#airGraphWarn");
  if(!box) return {vCarryAll:0, warns:[]};
  box.innerHTML="";
  let vCarryAll=0; const warns=[];
  state.airSystems.forEach((sys,i)=>{
    const r=renderSysSvg(sys, hi);
    vCarryAll+=r.vRoot;
    if(r.warn) warns.push((sys.name||("系統"+(i+1)))+": "+r.warn);
    const card=document.createElement("div");
    card.className="air-graph-card";
    card.innerHTML=`<h4>${escXml(sys.name||("系統"+(i+1)))} · AC ${escXml(nodeLabel(sys,sys.acZone).main)} · ${fmt(ztVolume(),0)} m³/h · Tsupply ${fmt1(sysTSupply(sys,hi))}°C</h4>`;
    card.insertAdjacentHTML("beforeend", r.svg);
    box.appendChild(card);
  });
  if(warnEl) warnEl.textContent=warns.join("  /  ");
  return {vCarryAll, warns};
}
function refreshAirflow(){
  const tbl=$("#airTable"), note=$("#airNote"), kpis=$("#airKpis"), lbl=$("#airHourLbl");
  if(!tbl||!DATA) return;
  if(!state.airSystems||!state.airSystems.length) initAirSystems();
  readAirInputs();
  const hi=currentAirHour();
  if(lbl) lbl.textContent=hourLabel(hi);
  const sys=currentSys();
  const ts=sys?sysTSupply(sys,hi):NaN;
  const dT0=isFinite(ts)?state.tRoom-ts:NaN;
  state.tSupply=isFinite(ts)?ts:state.tRoom;
  const out=$("#airTSupplyOut");
  if(out){
    out.textContent=isFinite(ts)?fmt1(ts):"—";
    out.style.color=(!isFinite(ts)||ts<8||ts>state.tRoom)?"var(--heat)":"var(--ink)";
  }
  const useLat=state.dx!=null&&state.dx>0;
  const acName=sys?nodeLabel(sys,sys.acZone).main:"AC";
  let html=`<thead><tr>
    <th>室</th><th>階</th>
    <th class="num">Qs</th><th class="num">Ql</th>
    <th class="num">分配風量</th>${useLat?"<th class=\"num\">顕 / 潜</th>":""}
    <th>供給元</th><th class="num">ACH</th>
  </tr></thead><tbody>`;
  let vAll=0, qAll=0;
  const served=sys?DATA.zones.filter(z=>sys.served.has(z.key)):[];
  served.forEach(z=>{
    const qs=DATA.series[z.key].sensible[hi]||0;
    const ql=DATA.series[z.key].latent[hi]||0;
    const v=roomNeedV(sys,z.key,hi);
    const vs=volSensible(qs,dT0-(z.key===sys.acZone?0:state.pathRise));
    const vl=useLat?volLatent(ql,state.dx):NaN;
    const ok=isFinite(v);
    if(ok) vAll+=v;
    qAll+=qs;
    const vol=zoneVolume(z.key);
    const ach=(ok&&vol>0)?v/vol:NaN;
    const src=z.key===sys.acZone?"AC室 (現地処理)":`${acName} 系統`;
    const en=escHtml(z.en), jp=escHtml(z.jp), fl=escHtml(zoneFloor(z.key)), srcEsc=escHtml(src);
    html+=`<tr>
      <td><span class="sw" style="background:${z.color}"></span>${en} <span class="muted">${jp}</span></td>
      <td>${fl}</td>
      <td class="num">${fmt(qs,0)} W</td>
      <td class="num">${fmt(ql,0)} W</td>
      <td class="num">${ok?fmt(v,0)+" m³/h":"—"}</td>
      ${useLat?`<td class="num">${isFinite(vs)?fmt(vs,0):"—"} / ${isFinite(vl)?fmt(vl,0):"—"}</td>`:""}
      <td>${srcEsc}</td>
      <td class="num">${isFinite(ach)?ach.toFixed(1):"—"}</td>
    </tr>`;
  });
  html+="</tbody>";
  tbl.innerHTML=html;
  const {vCarryAll}=drawAirGraphs(hi);
  if(kpis){
    const n=state.airSystems.length;
    const fan=state.ztFan==="low"?"弱":"強";
    const V=ztVolume();
    const warn=(!isFinite(ts)||ts<8)?` 吹出が低すぎる(${isFinite(ts)?fmt1(ts):"—"}℃)`:(ts>state.tRoom-0.3?" 負荷がほぼゼロ":"");
    const other=n>1?state.airSystems.map((sy,i)=>`${sy.name||("系統"+(i+1))} ${fmt1(sysTSupply(sy,hi))}℃`).join(" / "):"";
    kpis.innerHTML=`
      <div class="kpi"><div class="lbl">T supply<span class="jp">吹出温度 (自動)</span></div>
        <div class="val num">${isFinite(ts)?fmt1(ts):"—"}<small>°C</small></div>
        <div class="note">ΔT ${isFinite(dT0)?fmt1(dT0):"—"} K · Qs ${fmt(qAll,0)} W${warn}${other&&n>1?" · "+other:""}</div></div>
      <div class="kpi"><div class="lbl">ZT ${fan}<span class="jp">固定風量 / 台</span></div>
        <div class="val num">${fmt(V,0)}<small>m³/h</small></div>
        <div class="note">${n>1?n+"台 × "+fmt(V,0):"ゼネラル ZT シリーズ"}</div></div>
      <div class="kpi"><div class="lbl">Transport<span class="jp">AC直下の辺の合計</span></div>
        <div class="val num">${fmt(vCarryAll,0)}<small>m³/h</small></div>
        <div class="note">${n>1?"全系統の和":"分配の合計 (Path +K=0 なら ZT風量に一致)"}</div></div>`;
  }
  const impossible=served.filter(z=>!isFinite(roomNeedV(sys,z.key,hi))).map(z=>z.jp||z.en);
  note.textContent=`ZT ${state.ztFan==="low"?"弱 610":"強 1310"} m³/h 固定。Tsupply = Troom − Qs/(ρ cp V)。分配風量は各室顕熱に比例 (同じΔTなら合計が V になる)。`
    +`  ρ=1.20  cp=1006  Troom ${state.tRoom}°C`
    +(state.pathRise?`  経路 +${state.pathRise} K (遠隔室のΔTが減り分配が増える)`:"")
    +(impossible.length?`  · 計算不能(ΔT<=0): ${impossible.join(", ")}`:"");
}
function copyAirGraphImage(){
  const btn=$("#airGraphCopy");
  const svgs=[...document.querySelectorAll("#airGraphs svg")];
  if(!svgs.length){ if(btn){ const t=btn.textContent; btn.textContent="なし"; setTimeout(()=>btn.textContent=t,1600);} return; }
  const gap=16, pad=16;
  const dims=svgs.map(s=>({w:+s.getAttribute("width")||s.viewBox.baseVal.width, h:+s.getAttribute("height")||s.viewBox.baseVal.height, el:s}));
  const W=dims.reduce((a,d)=>a+d.w,0)+gap*(dims.length-1)+pad*2;
  const H=Math.max(...dims.map(d=>d.h))+pad*2+22;
  const cv=document.createElement("canvas");
  const dpr=2; cv.width=W*dpr; cv.height=H*dpr;
  const g=cv.getContext("2d"); g.scale(dpr,dpr);
  g.fillStyle="#FFFFFF"; g.fillRect(0,0,W,H);
  g.font='600 11px "Helvetica Neue",Helvetica,Arial,sans-serif';
  g.fillStyle="#8C8C8C";
  g.fillText("SUPPLY AIR  系統図", pad, 16);
  let x=pad, loaded=0;
  const doneOne=()=>{ loaded++; if(loaded===dims.length) copyBlobPng(cv, btn, "air_system.png"); };
  dims.forEach(d=>{
    const xml=new XMLSerializer().serializeToString(d.el);
    const img=new Image();
    const ox=x; x+=d.w+gap;
    img.onload=()=>{ g.drawImage(img, ox, pad+8); doneOne(); };
    img.onerror=doneOne;
    img.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(xml);
  });
}

function shiftAirHour(d){
  const [h0,h1]=rangeHourIdx();
  const cur=currentAirHour();
  state.airHour=Math.min(h1, Math.max(h0, cur+d));
  state.airPinned=true;
  refreshAirflow();
}
function resetAirHour(){
  state.airHour=-1; state.airPinned=false; refreshAirflow();
}

/* ---- 表示設定の永続化 ---- */
function loadPrefs(){ try{return JSON.parse(localStorage.getItem("clv_prefs")||"{}");}catch(e){return {};} }
function savePrefs(){
  if(!DATA)return;
  try{
    localStorage.setItem("clv_prefs",JSON.stringify({
      mode:state.mode==="compare"?"stack":state.mode, // compareは復元しない(2ファイル目が無いため)
      res:state.res,metric:state.metric,
      oat:state.oat,density:state.density,
      rooms:[...state.rooms],
      balZone:state.balZone,
      balRooms:[...state.balRooms],
      balFont:state.balFont,
      balH:state.balH,
      balW:state.balW,
      balH1:state.balH1,
      balW1:state.balW1,
      balGap:state.balGap,
      balYMax:state.balYMax,
      peakFont:state.peakFont,
      peakWidth:state.peakWidth,
      chartFont:state.chartFont,
      chartH:state.chartH,
      chartW:state.chartW,
      envRegion:state.envRegion,
      balDensity:!!state.balDensity,
      hbSeason:state.hbSeason||"C",
      hbUnit1:state.hbUnit1||"kwh",
      hbUnit2:state.hbUnit2||"kwh",
      period:[DATA.daily.dates[state.r0],DATA.daily.dates[state.r1]],
    }));
  }catch(e){}
}
function applyPrefs(){
  const p=loadPrefs();
  if(!p||!Object.keys(p).length)return;
  if(p.mode&&["stack","line","grid","single","house"].includes(p.mode))state.mode=p.mode;
  if(p.res==="hourly"||p.res==="daily")state.res=p.res;
  if(p.metric&&METRIC_JP[p.metric])state.metric=p.metric;
  if(typeof p.oat==="boolean")state.oat=p.oat;
  if(typeof p.density==="boolean")state.density=p.density;
  if(typeof p.balZone==="string"){
    if(p.balZone==="__ALL__")state.balZone="__ALL__";
    else if(DATA.balance&&DATA.balance.perZone[p.balZone])state.balZone=p.balZone;
  }
  if(typeof p.balFont==="number")state.balFont=Math.max(6,Math.min(24,p.balFont));
  if(typeof p.balH==="number")state.balH=Math.max(80,Math.min(720,p.balH));
  if(typeof p.balW==="number")state.balW=Math.max(20,Math.min(100,p.balW));
  if(typeof p.balH1==="number")state.balH1=Math.max(80,Math.min(720,p.balH1));
  if(typeof p.balW1==="number")state.balW1=Math.max(20,Math.min(100,p.balW1));
  if(typeof p.balGap==="number")state.balGap=Math.max(0,Math.min(50,p.balGap));
  if(typeof p.balYMax==="number"&&p.balYMax>0)state.balYMax=p.balYMax;
  else if(p.balYMax==null)state.balYMax=null;
  if(typeof p.peakFont==="number")state.peakFont=Math.max(9,Math.min(16,p.peakFont));
  if(typeof p.peakWidth==="number")state.peakWidth=Math.max(70,Math.min(100,p.peakWidth));
  if(typeof p.chartFont==="number")state.chartFont=Math.max(6,Math.min(24,p.chartFont));
  if(typeof p.chartH==="number")state.chartH=Math.max(160,Math.min(720,p.chartH));
  if(typeof p.chartW==="number")state.chartW=Math.max(30,Math.min(100,p.chartW));
  if(typeof p.envRegion==="number"&&p.envRegion>=1&&p.envRegion<=8)state.envRegion=p.envRegion;
  if(typeof p.balDensity==="boolean")state.balDensity=p.balDensity;
  if(p.hbSeason&&["H","C","M","R"].includes(p.hbSeason))state.hbSeason=p.hbSeason;
  if(p.hbUnit1&&["kwh","m2","m3"].includes(p.hbUnit1))state.hbUnit1=p.hbUnit1;
  if(p.hbUnit2&&["kwh","m2","m3"].includes(p.hbUnit2))state.hbUnit2=p.hbUnit2;
  if(Array.isArray(p.rooms)&&p.rooms.length){
    const valid=p.rooms.filter(k=>DATA.zones.some(z=>z.key===k));
    if(valid.length)state.rooms=new Set(valid);
  }
  if(Array.isArray(p.balRooms)&&p.balRooms.length){
    const valid=p.balRooms.filter(k=>DATA.zones.some(z=>z.key===k));
    if(valid.length)state.balRooms=new Set(valid);
  }
  $("#segRes").querySelectorAll("button").forEach(x=>x.classList.toggle("on",x.dataset.v===state.res));
  $("#segMetric").querySelectorAll("button").forEach(x=>x.classList.toggle("on",x.dataset.v===state.metric));
  $("#segOat").querySelector("button").classList.toggle("on",state.oat);
  $("#segDensity").querySelector("button").classList.toggle("on",state.density);
  if(Array.isArray(p.period)&&p.period.length===2&&DATA.daily.dates.includes(p.period[0])&&DATA.daily.dates.includes(p.period[1])){
    const i0=DATA.daily.dates.indexOf(p.period[0]), i1=DATA.daily.dates.indexOf(p.period[1]);
    state.r0=Math.min(i0,i1); state.r1=Math.max(i0,i1);
  }
  syncBalTools();
  applyPeakStyle();
  applyChartBoxSize();
}
function openAreaModal(){
  const box=$("#areaFields");box.innerHTML="";
  const opt=FLOOR_ORDER.map(f=>`<option value="${f}">${f}</option>`).join("");
  DATA.zones.forEach(z=>{
    const row=document.createElement("div");
    row.style.cssText="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;";
    const vol=zoneVolume(z.key);
    const sql=sqlZoneArea(z.key);
    row.innerHTML=`<span style="font-size:11px;font-weight:600;color:var(--ink);flex:1;min-width:120px;">${escHtml(z.en)} <span class="jp" style="color:var(--ink3);font-weight:500;">${escHtml(z.jp)}</span></span>
      <select class="flsel" data-floor="${escHtml(z.key)}">${opt}</select>
      <span style="display:flex;align-items:baseline;gap:5px;"><input type="number" min="0" step="0.1" data-zone="${escHtml(z.key)}" value="${zoneArea(z.key)||""}" class="din num" style="width:64px;text-align:right;"><span style="font-size:9.5px;color:var(--ink3);">m²</span></span>
      <span style="font-size:9.5px;color:var(--ink3);min-width:72px;text-align:right;">${vol?fmt(vol,1)+" m³":(sql?"SQL "+fmt(sql,1)+" m²":"")}</span>`;
    box.appendChild(row);
    row.querySelector("select").value=zoneFloor(z.key);
  });
  const sync=()=>{
    const tmpA={}, tmpF={};
    $$("#areaFields input[data-zone]").forEach(inp=>{ const v=parseFloat(inp.value); tmpA[inp.dataset.zone]=(!isNaN(v)&&v>=0)?v:0; });
    $$("#areaFields select[data-floor]").forEach(sel=>{ tmpF[sel.dataset.floor]=sel.value; });
    const holdA=state.areas, holdF=state.floors;
    state.areas=tmpA; state.floors=tmpF;
    const zones=livingZones();
    const tot=floorTotals(zones);
    const bits=FLOOR_ORDER.filter(fl=>tot[fl]).map(fl=>`${fl} ${fmt(tot[fl].area,1)} m²`);
    bits.push("合計 "+fmt(zones.reduce((a,z)=>a+zoneArea(z.key),0),1)+" m²");
    $("#areaModalSum").textContent=bits.join("  ·  ");
    state.areas=holdA; state.floors=holdF;
  };
  box.querySelectorAll("input,select").forEach(el=>el.addEventListener("input",sync));
  sync();
  $("#areaModal").style.display="flex";
}
$("#areaSettings").addEventListener("click",openAreaModal);
$("#areaClose").addEventListener("click",()=>{$("#areaModal").style.display="none";});
$("#areaSave").addEventListener("click",()=>{
  $$("#areaFields input[data-zone]").forEach(inp=>{
    const v=parseFloat(inp.value);
    state.areas[inp.dataset.zone]=(!isNaN(v)&&v>=0)?v:0;
  });
  $$("#areaFields select[data-floor]").forEach(sel=>{
    state.floors[sel.dataset.floor]=sel.value;
  });
  saveAreas(); saveFloors();
  $("#areaModal").style.display="none";
  buildChips();renderMain();
});

function updateKPIs(){
  const rooms=state.mode==="single"&&state.single?DATA.zones.filter(z=>z.key===state.single)
    :(state.mode==="house"||state.mode==="compare")?DATA.zones:activeRooms();
  let tot=0,sen=0,lat=0,peak=0,peakI=-1,maxD=0,maxDi=-1;
  const [h0,h1]=rangeHourIdx();
  for(let i=h0;i<=h1;i++){
    let hv=0; for(const r of rooms)hv+=DATA.series[r.key].total[i];
    if(hv>peak){peak=hv;peakI=i;}
  }
  for(let di=state.r0;di<=state.r1;di++){
    let dv=0;
    for(const r of rooms){
      dv+=DATA.daily.perZone[r.key].total[di];
      tot+=DATA.daily.perZone[r.key].total[di];
      sen+=DATA.daily.perZone[r.key].sensible[di];
      lat+=DATA.daily.perZone[r.key].latent[di];
    }
    if(dv>maxD){maxD=dv;maxDi=di;}
  }
  const days=state.r1-state.r0+1;
  const area=areaSum(rooms);
  const useDensity=state.density&&area>0;
  const kD=useDensity?tot/area:tot, sD=useDensity?sen/area:sen, lD=useDensity?lat/area:lat;
  const peakD=useDensity?peak/area:peak, maxDD=useDensity?maxD/area:maxD;
  const kwhUnit=useDensity?"kWh/m²":"kWh", wUnit=useDensity?"W/m²":"W";
  $("#k_total").innerHTML=fmt(kD,useDensity?2:0)+`<small>${kwhUnit}</small>`;
  $("#k_total_n").textContent=`${days} days — avg ${fmt(kD/days,useDensity?3:1)} ${kwhUnit}/d`
    +(state.density&&!useDensity?" · 床面積未設定":"");
  $("#k_sl").innerHTML=fmt(sD,useDensity?2:0)+`<small>${kwhUnit}</small><span style='font-weight:400;color:#B4B4B4'> / </span>`+fmt(lD,useDensity?2:0)+`<small>${kwhUnit}</small>`;
  $("#k_sl_n").textContent=tot>0?`SHF ${(sen/tot).toFixed(2)}`:"—";
  $("#k_peak").innerHTML=(!useDensity&&peak>=1000)?fmt(peak/1000,2)+"<small>kW</small>":fmt(peakD,useDensity?1:0)+`<small>${wUnit}</small>`;
  $("#k_peak_n").textContent=peakI>=0?`${DATA.hours[peakI].md} ${DATA.hours[peakI].h}:00–${DATA.hours[peakI].h+1}:00`:"—";
  $("#k_maxday").innerHTML=fmt(maxDD,useDensity?2:1)+`<small>${kwhUnit}</small>`;
  $("#k_maxday_n").textContent=maxDi>=0?DATA.daily.dates[maxDi]:"—";
  refreshFloorSummary();
  refreshPeakTable();
  refreshAirflow();
}

function destroyCharts(){
  if(mainChart){mainChart.destroy();mainChart=null;}
  miniCharts.forEach(c=>c.destroy());miniCharts=[];
}
function decimate(labels,arr,maxPts,keyArr){
  keyArr=keyArr||arr;
  if(labels.length<=maxPts)return[labels,arr,false];
  const k=Math.ceil(labels.length/maxPts);
  const L=[],A=[];
  for(let i=0;i<labels.length;i+=k){
    let mx=-Infinity,mi=i;
    for(let j=i;j<Math.min(i+k,labels.length);j++)if(keyArr[j]>mx){mx=keyArr[j];mi=j;}
    L.push(labels[mi]);A.push(arr[mi]);
  }
  return[L,A,true];
}
function hourIndexMap(dataObj){
  if(dataObj._hourIdx)return dataObj._hourIdx;
  const m=new Map();
  dataObj.hours.forEach((hh,i)=>m.set(hh.md+"|"+hh.h,i));
  dataObj._hourIdx=m;
  return m;
}
function chartFontPx(){ return state.chartFont||10; }
function applyChartBoxSize(){
  const w=state.chartW||100, h=state.chartH||400, fs=chartFontPx();
  const box=$("#mainbox");
  if(box){
    box.style.setProperty("--chart-w", w+"%");
    box.style.setProperty("--chart-h", h+"px");
    box.style.width=w+"%";
    box.style.height=h+"px";
  }
  const wrap=$("#gridwrap");
  if(wrap){
    wrap.style.setProperty("--mini-h", Math.max(72, Math.round(h*118/400))+"px");
    wrap.style.setProperty("--mini-fs", Math.max(8, fs)+"px");
  }
  const fEl=$("#chartFont"), hEl=$("#chartH"), wEl=$("#chartW");
  if(fEl){ fEl.value=fs; $("#chartFontVal").textContent=fs; }
  if(hEl){ hEl.value=h; $("#chartHVal").textContent=h; }
  if(wEl){ wEl.value=w; $("#chartWVal").textContent=w; }
}
const baseOpts=(unit)=>{
  const isDensity=unit.indexOf("/m²")>=0;
  const digits=unit==="W"?0:unit==="W/m²"?1:isDensity?2:1;
  const yTitle=unit==="W"?"W":unit==="W/m²"?"W/m²":isDensity?"kWh/m² / DAY":"kWh / DAY";
  const fs=chartFontPx();
  return {
  responsive:true,maintainAspectRatio:false,animation:{duration:180},
  interaction:{mode:"index",intersect:false},
  plugins:{
    legend:{display:false},
    tooltip:{
      backgroundColor:"rgba(50,50,50,.95)",titleColor:"#fff",bodyColor:"#E8E8E8",
      titleFont:{weight:"600",size:Math.max(10,fs)},bodyFont:{size:Math.max(10,fs)},
      padding:12,cornerRadius:0,boxPadding:5,displayColors:true,boxWidth:9,boxHeight:9,
      callbacks:{label:c=>c.dataset.yAxisID==="oat"
        ? ` ${c.dataset.label}: ${fmt(c.parsed.y,1)} ℃`
        : ` ${c.dataset.label}: ${fmt(c.parsed.y,digits)} ${unit}`}
    }
  },
  scales:{
    x:{grid:{display:false},border:{color:"#C9C9C9",width:1},
       ticks:{color:"#9C9C9C",font:{size:fs,weight:"500"},maxTicksLimit:14,maxRotation:0}},
    y:{grid:{color:"#F0F0F0"},border:{color:"#C9C9C9",width:1},
       ticks:{color:"#9C9C9C",font:{size:fs,weight:"500"},callback:v=>fmt(v,digits)},
       title:{display:true,text:yTitle,color:"#B4B4B4",font:{size:Math.max(8,fs-1),weight:"600"}}}
  }
  };
};
function legendOpts(){
  const fs=chartFontPx();
  return {display:true,position:"top",align:"end",
    labels:{boxWidth:Math.max(8,fs),boxHeight:Math.max(8,fs),font:{size:fs,weight:"600"},color:"#8C8C8C"}};
}

/* ---- 外気温(OAT)オーバーレイ ---- */
const OAT_COLOR="#3E5ED0";
function oatScaleOpt(){
  const fs=chartFontPx();
  return {oat:{position:"right",grid:{drawOnChartArea:false},border:{color:OAT_COLOR,width:1},
    ticks:{color:OAT_COLOR,font:{size:fs,weight:"500"},callback:v=>fmt(v,0)+"℃"},
    title:{display:true,text:"OAT ℃",color:OAT_COLOR,font:{size:Math.max(8,fs-1),weight:"600"}}}};
}
function oatDataset(data){
  return {label:"OAT 外気温",data,type:"line",yAxisID:"oat",
    borderColor:OAT_COLOR,borderWidth:1.3,borderDash:[2,2],pointRadius:0,tension:.15};
}

/* ================= HEAT BALANCE (取得・損失) ================= */
const BAL_META={
  solar:      {jp:"日射",   color:"#F5A11E"},
  window:     {jp:"窓",     color:"#F4D93E"},
  foundation: {jp:"基礎",   color:"#B5895A"},
  partition:  {jp:"界壁",   color:"#B0B0B0"},
  wall:       {jp:"外壁",   color:"#E7A6DD"},
  roof:       {jp:"屋根",   color:"#8E6FC0"},
  vent:       {jp:"換気",   color:"#5BB85C"},
  internal:   {jp:"内部発熱", color:"#F6C9CC"},
  heating:    {jp:"暖房全熱", color:"#E23B2E"},
  coolSens:   {jp:"冷房顕熱", color:"#2E48A6"},
  coolLat:    {jp:"冷房潜熱", color:"#79C6EA"},
};
const BAL_ORDER=["solar","window","foundation","partition","wall","roof","vent","internal","heating","coolSens","coolLat"];
const BAL_EXPORT_W=2000, BAL_EXPORT_RATIO=10;
let balanceChart=null, $balLast=null;

function balLabelColor(hex){
  const c=hex.replace("#","");
  const r=parseInt(c.slice(0,2),16),g=parseInt(c.slice(2,4),16),b=parseInt(c.slice(4,6),16);
  const lum=(0.299*r+0.587*g+0.114*b)/255;
  return lum<0.55?"#FFFFFF":"#3D3D3D";
}
function balFontPx(){ return state.balFont||9; }
const balanceLabelPlugin={
  id:"balanceLabels",
  beforeUpdate(chart){
    const o=chart.options.plugins.balanceLabels||{};
    chart.$balDigits=o.digits||0;
    chart.$balAll=!!o.all;
    chart.$balJp=o.jp||[];
    chart.$balFont=o.font||balFontPx();
  },
  afterDatasetsDraw(chart){
    const ctx=chart.ctx;
    const dg=chart.$balDigits||0;
    const all=!!chart.$balAll;
    const fs=chart.$balFont||9;
    const totals={};
    chart.data.datasets.forEach(ds=>{
      ds.data.forEach((v,i)=>{
        const k=all?`${i}|${ds.stack}`:String(i);
        totals[k]=(totals[k]||0)+v;
      });
    });
    const peak=Math.max(1,...Object.values(totals));
    const thr=peak*(all?0.03:0.015);
    ctx.save();
    ctx.textAlign="center"; ctx.textBaseline="middle";
    ctx.font=`600 ${fs}px "Helvetica Neue",Helvetica,Arial,sans-serif`;
    chart.data.datasets.forEach((ds,di)=>{
      const meta=chart.getDatasetMeta(di);
      meta.data.forEach((bar,i)=>{
        const v=ds.data[i]; if(!v||v<thr)return;
        const p=bar.getProps(["x","y","base","width"],true);
        const h=Math.abs(p.base-p.y); if(h<8)return;
        const txt=fmt(v,dg);
        let use=fs;
        ctx.font=`600 ${use}px "Helvetica Neue",Helvetica,Arial,sans-serif`;
        while(use>7&&ctx.measureText(txt).width>Math.abs(p.width)-2){
          use--; ctx.font=`600 ${use}px "Helvetica Neue",Helvetica,Arial,sans-serif`;
        }
        if(h<use+1||ctx.measureText(txt).width>Math.abs(p.width)-2)return;
        ctx.fillStyle=balLabelColor(ds.backgroundColor);
        ctx.fillText(txt,p.x,(p.y+p.base)/2);
      });
    });
    ctx.fillStyle="#3D3D3D"; ctx.textBaseline="bottom";
    ctx.font=`600 ${fs+1}px "Helvetica Neue",Helvetica,Arial,sans-serif`;
    const ys=chart.scales.y;
    const drawSigma=(t,bar)=>{
      if(t<=0||!bar)return;
      const txt="Σ"+fmt(t,dg);
      const y=ys.getPixelForValue(t)-3;
      if(y<chart.chartArea.top-2)return;
      ctx.fillText(txt, bar.x, y);
    };
    if(all){
      const seen={};
      chart.data.datasets.forEach((ds,di)=>{
        const meta=chart.getDatasetMeta(di);
        meta.data.forEach((bar,i)=>{
          const k=`${i}|${ds.stack}`;
          if(seen[k])return; seen[k]=true;
          drawSigma(totals[k]||0, bar);
        });
      });
    }else{
      [0,1].forEach(i=>drawSigma(totals[String(i)]||0, chart.getDatasetMeta(0).data[i]));
    }
    ctx.restore();
  },
  afterDraw(chart){
    if(!chart.$balAll)return;
    const ctx=chart.ctx, xs=chart.scales.x, n=chart.data.labels.length;
    const fs=chart.$balFont||9;
    let gainMeta=null, lossMeta=null;
    chart.data.datasets.forEach((ds,i)=>{
      if(ds.stack==="gain"&&!gainMeta)gainMeta=chart.getDatasetMeta(i);
      if(ds.stack==="loss"&&!lossMeta)lossMeta=chart.getDatasetMeta(i);
    });
    ctx.save();
    ctx.textAlign="center"; ctx.textBaseline="top";
    ctx.fillStyle="#8C8C8C";
    ctx.font=`500 ${Math.max(7,fs-1)}px "Helvetica Neue",Helvetica,Arial,sans-serif`;
    const y1=xs.bottom+3;
    for(let i=0;i<n;i++){
      if(gainMeta&&gainMeta.data[i]) ctx.fillText("取得", gainMeta.data[i].x, y1);
      if(lossMeta&&lossMeta.data[i]) ctx.fillText("損失", lossMeta.data[i].x, y1);
    }
    const jp=chart.$balJp||[];
    const compact=(chart.canvas.clientHeight||chart.height)<190;
    for(let i=0;i<n;i++){
      const x=xs.getPixelForValue(i);
      ctx.fillStyle="#3D3D3D";
      ctx.font=`600 ${fs}px "Helvetica Neue",Helvetica,Arial,sans-serif`;
      ctx.fillText(chart.data.labels[i], x, y1+fs+2);
      if(!compact&&jp[i]){
        ctx.fillStyle="#B4B4B4";
        ctx.font=`500 ${Math.max(7,fs-1)}px "Helvetica Neue",Helvetica,Arial,sans-serif`;
        ctx.fillText(jp[i], x, y1+fs*2+4);
      }
    }
    ctx.strokeStyle="#E4E4E4"; ctx.lineWidth=1;
    const top=chart.chartArea.top, bot=chart.chartArea.bottom;
    for(let i=1;i<n;i++){
      const x=(xs.getPixelForValue(i-1)+xs.getPixelForValue(i))/2;
      ctx.beginPath(); ctx.moveTo(x,top); ctx.lineTo(x,bot); ctx.stroke();
    }
    ctx.restore();
  }
};

function balZoneLabel(bz){
  if(bz==="__ALL__")return "全室比較";
  if(bz==="__HOUSE__")return "建物全体";
  const z=DATA.zones.find(z=>z.key===bz);
  return z?`${z.en} ${z.jp}`:bz;
}
function isBalAll(){ return state.balZone==="__ALL__"; }
function currentBalSize(){
  return isBalAll()
    ? {w:state.balW||100, h:state.balH||220}
    : {w:state.balW1||42, h:state.balH1||420};
}
function parseBalYMax(){
  const n=+state.balYMax;
  return (n>0&&isFinite(n))?n:null;
}
function balBarGeom(all){
  if(all) return {categoryPercentage:0.78, barPercentage:0.9};
  const gap=Math.max(0,Math.min(50, state.balGap==null?12:state.balGap));
  return {categoryPercentage:Math.max(0.45, 1-gap/100), barPercentage:0.98};
}
function syncBalTools(){
  const all=isBalAll();
  const {w,h}=currentBalSize();
  const fontEl=$("#balFont"), hEl=$("#balH"), wEl=$("#balW"), gapEl=$("#balGap"), yEl=$("#balYMax");
  if(fontEl){ fontEl.value=state.balFont; $("#balFontVal").textContent=state.balFont; }
  if(hEl){ hEl.value=h; $("#balHVal").textContent=h; }
  if(wEl){ wEl.value=w; $("#balWVal").textContent=String(w); }
  if(gapEl){ gapEl.value=state.balGap==null?12:state.balGap; $("#balGapVal").textContent=gapEl.value; }
  if(yEl) yEl.value=parseBalYMax()||"";
  const hCtl=$("#balHCtl"), wCtl=$("#balWCtl"), gapCtl=$("#balGapCtl"), ratioEl=$("#balRatio");
  if(hCtl) hCtl.style.display="flex";
  if(wCtl) wCtl.style.display="flex";
  if(gapCtl) gapCtl.style.display=all?"none":"flex";
  if(ratioEl) ratioEl.style.display="inline";
  const unitSeg=$("#segBalUnit");
  if(unitSeg) unitSeg.querySelectorAll("button").forEach(b=>b.classList.toggle("on", (b.dataset.v==="dens")===!!state.balDensity));
}
function applyBalBoxSize(){
  const box=$("#balancebox"); if(!box) return;
  const all=isBalAll();
  const {w,h}=currentBalSize();
  box.classList.toggle("wide", all);
  box.style.setProperty("--bal-w", w+"%");
  box.style.setProperty("--bal-h", h+"px");
  box.style.width=w+"%";
  box.style.height=h+"px";
  const ratioEl=$("#balRatio");
  if(ratioEl){
    const cw=box.clientWidth||1;
    ratioEl.textContent=`${(cw/h).toFixed(1)} : 1`;
  }
}
function buildBalanceLegend(){
  const box=$("#balanceLegend"); if(!box)return; box.innerHTML="";
  BAL_ORDER.forEach(cat=>{
    const m=BAL_META[cat];
    const it=document.createElement("span"); it.className="it";
    it.innerHTML=`<span class="sw" style="background:${m.color}"></span>${m.jp}`;
    box.appendChild(it);
  });
}
function isMinorBalanceRoom(z){
  const s=(z.key+" "+(z.en||"")+" "+(z.jp||"")).toUpperCase();
  return /RESTROOM|TOILET|(^|[^A-Z])WC([^A-Z]|$)|WASHROOM|CLOSET|便所|トイレ|洗面|収納/.test(s);
}
function candidateBalRooms(){
  if(!DATA||!DATA.balance)return [];
  return DATA.zones.filter(z=>DATA.balance.perZone[z.key] && !(state.excludeBuffer&&isBufferFloor(zoneFloor(z.key))));
}
function defaultBalRoomKeys(){
  const cand=candidateBalRooms();
  const major=cand.filter(z=>!isMinorBalanceRoom(z));
  return (major.length?major:cand).map(z=>z.key);
}
function initBalRooms(){
  const cand=new Set(candidateBalRooms().map(z=>z.key));
  const keep=[...(state.balRooms||[])].filter(k=>cand.has(k));
  state.balRooms=new Set(keep.length?keep:defaultBalRoomKeys());
}
function balCompareRooms(){
  const cand=candidateBalRooms();
  const sel=cand.filter(z=>state.balRooms&&state.balRooms.has(z.key));
  return sel.length?sel:cand;
}
function buildBalanceZones(){
  const box=$("#balZoneChips"); if(!box)return; box.innerHTML="";
  const mk=(key,en,jp,color)=>{
    const on=state.balZone===key;
    const c=document.createElement("button");
    c.className="chip"+(on?" on":" off");
    c.style.setProperty("--dc",color);
    c.innerHTML=`<span class="sw"></span>${escHtml(en)}<span class="jp">${escHtml(jp)}</span>`;
    c.addEventListener("click",()=>{ state.balZone=key; buildBalanceZones(); refreshBalance(); savePrefs(); });
    box.appendChild(c);
  };
  mk("__ALL__","ALL ROOMS","全室比較","#3D3D3D");
  mk("__HOUSE__","HOUSE","建物全体","#3D3D3D");
  DATA.zones.forEach(z=>mk(z.key,z.en,z.jp,z.color));
  buildBalRoomChips();
}
function buildBalRoomChips(){
  const box=$("#balRoomChips"); if(!box)return;
  const show=!!(DATA&&DATA.balance&&state.balZone==="__ALL__");
  box.style.display=show?"":"none";
  if(!show){ box.innerHTML=""; return; }
  initBalRooms();
  const cand=candidateBalRooms();
  box.innerHTML="";
  const allOn=cand.length>0&&cand.every(z=>state.balRooms.has(z.key));
  const all=document.createElement("button");
  all.className="chip all"+(allOn?" on":" off");
  all.innerHTML=`<span class="sw"></span>ALL<span class="jp">すべて</span>`;
  all.addEventListener("click",()=>{
    if(allOn){
      const major=cand.filter(z=>!isMinorBalanceRoom(z));
      state.balRooms=new Set((major.length?major:cand.slice(0,1)).map(z=>z.key));
    }else{
      state.balRooms=new Set(cand.map(z=>z.key));
    }
    buildBalRoomChips(); refreshBalance(); savePrefs();
  });
  box.appendChild(all);
  cand.forEach(z=>{
    const on=state.balRooms.has(z.key);
    const c=document.createElement("button");
    c.className="chip"+(on?" on":" off");
    c.style.setProperty("--dc",z.color);
    c.innerHTML=`<span class="sw"></span>${escHtml(z.en)}<span class="jp">${escHtml(z.jp)}</span>`;
    c.addEventListener("click",()=>{
      if(on){
        if(state.balRooms.size<=1)return;
        state.balRooms.delete(z.key);
      }else state.balRooms.add(z.key);
      buildBalRoomChips(); refreshBalance(); savePrefs();
    });
    box.appendChild(c);
  });
}
function balPeriod(pz, area){
  const useDensity=!!state.balDensity&&area>0;
  const cats={}; let gTot=0,lTot=0;
  BAL_ORDER.forEach(cat=>{
    const gl=pz[cat]||{g:[],l:[]};
    let g=0,l=0;
    for(let di=state.r0;di<=state.r1;di++){ g+=gl.g[di]||0; l+=gl.l[di]||0; }
    g/=1000; l/=1000;
    if(useDensity){ g/=area; l/=area; }
    cats[cat]={g,l}; gTot+=g; lTot+=l;
  });
  return {cats,gTot,lTot,useDensity};
}
function periodIdealKwh(key){
  if(!DATA||!DATA.daily.perZone[key]) return 0;
  let s=0;
  for(let di=state.r0;di<=state.r1;di++) s+=DATA.daily.perZone[key].total[di]||0;
  return s;
}
function balCoolKwh(p){
  return (p.cats.coolSens?p.cats.coolSens.l:0)+(p.cats.coolLat?p.cats.coolLat.l:0);
}
function balChartOptions({unit,dg,all,jp,yTitle,tooltipTitle,exporting}){
  const fs=balFontPx();
  const padB=all?(fs*3+18):0;
  return {
    responsive:!exporting,maintainAspectRatio:false,animation:{duration:exporting?0:180},
    devicePixelRatio:exporting?2:undefined,
    interaction:{mode:all?"nearest":"index",intersect:!!all},
    layout:{padding:{top:fs+16,bottom:padB}},
    plugins:{
      legend:{display:false},
      balanceLabels:{digits:dg, all:!!all, jp:jp||[], font:fs},
      tooltip:{
        enabled:!exporting,
        backgroundColor:"rgba(50,50,50,.95)",titleColor:"#fff",bodyColor:"#E8E8E8",
        titleFont:{weight:"600",size:11},bodyFont:{size:11},
        padding:12,cornerRadius:0,boxPadding:5,boxWidth:9,boxHeight:9,
        filter:it=>Math.abs(it.parsed.y)>0.05,
        callbacks:{
          title:items=>{
            if(!tooltipTitle||!items.length)return items[0]?items[0].label:"";
            return tooltipTitle(items[0]);
          },
          label:it=>` ${it.dataset.label}: ${fmt(it.parsed.y,dg)} ${unit}`
        }
      }
    },
    scales:{
      x:{stacked:true,grid:{display:false},border:{color:"#C9C9C9",width:1},
         ticks:all
           ?{display:false}
           :{color:"#3D3D3D",font:{size:Math.max(9,fs),weight:"600"}}},
      y:{stacked:true,beginAtZero:true,grid:{color:"#F0F0F0"},border:{color:"#C9C9C9",width:1},
         ticks:{color:"#9C9C9C",font:{size:Math.max(8,fs),weight:"500"},
           maxTicksLimit:all?6:8,callback:v=>fmt(v,dg)},
         title:{display:!all,text:yTitle,color:"#B4B4B4",font:{size:Math.max(9,fs),weight:"600"}},
         ...(parseBalYMax()?{max:parseBalYMax(), grace:0}:{})}
    }
  };
}
function makeBalanceChart(opts){
  $balLast=opts;
  const ctx=$("#balanceChart").getContext("2d");
  if(balanceChart)balanceChart.destroy();
  balanceChart=new Chart(ctx,{
    type:"bar",
    data:{labels:opts.labels,datasets:opts.datasets},
    options:balChartOptions(opts),
    plugins:[balanceLabelPlugin]
  });
}
function refreshBalance(){
  const sec=$("#balanceSection");
  if(!DATA||!DATA.balance){
    if(sec)sec.style.display="none";
    if(balanceChart){balanceChart.destroy();balanceChart=null;}
    return;
  }
  if(sec)sec.style.display="block";
  if(typeof hbRedraw==="function"){ hbRedraw(); return; }
  syncBalTools();
  if(state.balZone==="__ALL__"){ refreshBalanceAll(); return; }
  const hideRooms=$("#balRoomChips"); if(hideRooms){ hideRooms.style.display="none"; hideRooms.innerHTML=""; }
  const box=$("#balancebox");
  applyBalBoxSize();
  let bz=state.balZone;
  if(!DATA.balance.perZone[bz]) bz=state.balZone="__HOUSE__";
  const area=bz==="__HOUSE__"?areaSum(DATA.zones):zoneArea(bz);
  const {cats,gTot,lTot,useDensity}=balPeriod(DATA.balance.perZone[bz], area);
  const geom=balBarGeom(false);
  const datasets=BAL_ORDER.map(cat=>({
    label:BAL_META[cat].jp, data:[cats[cat].g,cats[cat].l], backgroundColor:BAL_META[cat].color,
    borderWidth:0, stack:"bal", categoryPercentage:geom.categoryPercentage, barPercentage:geom.barPercentage
  }));
  const unit=useDensity?"kWh/m²":"kWh";
  const dg=(useDensity||(state.r1-state.r0)<3)?1:0;
  makeBalanceChart({
    labels:["取得","損失"], datasets, unit, dg, all:false,
    yTitle:useDensity?"期間熱量 kWh/m²":"期間熱量 kWh"
  });
  buildBalanceLegend();
  const period=`${DATA.daily.dates[state.r0]}–${DATA.daily.dates[state.r1]} (${state.r1-state.r0+1}日)`;
  const il=bz==="__HOUSE__"?DATA.zones.reduce((s,z)=>s+periodIdealKwh(z.key),0):periodIdealKwh(bz);
  $("#balanceNote").textContent=`${balZoneLabel(bz)} — ${period} · 取得 Σ${fmt(gTot,dg)}${unit} / 損失 Σ${fmt(lTot,dg)}${unit}`
    +(state.balDensity&&!useDensity?" · 床面積未設定":"")
    +` · Ideal Loads 冷房 ${fmt(il,1)} kWh`;
}
function refreshBalanceAll(){
  buildBalRoomChips();
  const rooms=balCompareRooms();
  if(!rooms.length){ state.balZone="__HOUSE__"; buildBalanceZones(); refreshBalance(); return; }
  const box=$("#balancebox");
  applyBalBoxSize();
  const useDensity=!!state.balDensity&&rooms.every(z=>zoneArea(z.key)>0);
  const per=rooms.map(z=>balPeriod(DATA.balance.perZone[z.key], useDensity?zoneArea(z.key):0));
  const geom=balBarGeom(true);
  const datasets=[];
  ["gain","loss"].forEach(stk=>{
    BAL_ORDER.forEach(cat=>{
      datasets.push({
        label:BAL_META[cat].jp,
        data:per.map(p=>p.cats[cat][stk==="gain"?"g":"l"]),
        backgroundColor:BAL_META[cat].color,
        borderWidth:0, stack:stk, categoryPercentage:geom.categoryPercentage, barPercentage:geom.barPercentage
      });
    });
  });
  const unit=useDensity?"kWh/m²":"kWh";
  const dg=useDensity?1:1;
  makeBalanceChart({
    labels:rooms.map(z=>z.en), datasets, unit, dg, all:true,
    jp:rooms.map(z=>z.jp),
    yTitle:useDensity?"期間熱量 kWh/m²":"期間熱量 kWh",
    tooltipTitle:it=>{
      const room=rooms[it.dataIndex];
      const side=it.dataset.stack==="loss"?"損失":"取得";
      return room?`${room.en} ${room.jp} · ${side}`:side;
    }
  });
  buildBalanceLegend();
  const period=`${DATA.daily.dates[state.r0]}–${DATA.daily.dates[state.r1]} (${state.r1-state.r0+1}日)`;
  const gHouse=per.reduce((s,p)=>s+p.gTot,0), lHouse=per.reduce((s,p)=>s+p.lTot,0);
  const il=rooms.reduce((s,z)=>s+periodIdealKwh(z.key),0);
  const hbCool=per.reduce((s,p)=>s+balCoolKwh(p),0);
  const mismatch=il>0.05&&Math.abs(hbCool-il)/il>0.15;
  const nCand=candidateBalRooms().length;
  const roomBit=rooms.length<nCand?`${rooms.length}/${nCand}室`: `${rooms.length}室`;
  $("#balanceNote").textContent=`全室比較 — ${period} · ${roomBit} · 取得 Σ${fmt(gHouse,dg)}${unit} / 損失 Σ${fmt(lHouse,dg)}${unit}`
    +(useDensity?"  · 面積あたり(室の大小は消える)":"  · 絶対値 kWh(GrasshopperのW積算と比較可)")
    +(state.balDensity&&!useDensity?" · 床面積未設定":"")
    +`  · Ideal Loads 冷房 Σ${fmt(il,1)} kWh`
    +(mismatch?`  · 熱収支の冷房除去 ${fmt(hbCool,1)} kWh と差あり(面のゾーン名を確認)`:"");
}
function drawBalLegendRow(g,x,y,fs){
  g.textBaseline="middle";
  g.font=`600 ${fs}px "Helvetica Neue",Helvetica,Arial,sans-serif`;
  BAL_ORDER.forEach(cat=>{
    const m=BAL_META[cat];
    g.fillStyle=m.color; g.fillRect(x,y-6,11,11);
    g.fillStyle="#3D3D3D"; g.fillText(m.jp, x+15, y);
    x+=g.measureText(m.jp).width+30;
  });
}
function composeBalancePng(srcCanvas, all, W, chartH){
  const dpr=2;
  const legendH=36;
  const H=legendH+chartH;
  const out=document.createElement("canvas");
  out.width=W*dpr; out.height=H*dpr;
  const g=out.getContext("2d");
  g.scale(dpr,dpr);
  g.fillStyle="#FFFFFF"; g.fillRect(0,0,W,H);
  drawBalLegendRow(g, 16, 18, 11);
  g.drawImage(srcCanvas, 0, legendH, W, chartH);
  return out;
}
function copyBalanceImage(){
  const btn=$("#balCopy");
  const done=msg=>{ if(btn){ const t=btn.textContent; btn.textContent=msg; setTimeout(()=>btn.textContent=t,1600); } };
  if(!balanceChart||!$balLast){ done("データなし"); return; }
  const all=!!$balLast.all;
  const box=$("#balancebox");
  const {h}=currentBalSize();
  const W=Math.max(400, Math.round((box&&box.clientWidth)|| (all?1200:560)));
  const chartH=Math.max(120, h);
  const hold=document.createElement("div");
  hold.style.cssText=`position:fixed;left:-9999px;top:0;width:${W}px;height:${chartH}px;`;
  const cv=document.createElement("canvas");
  cv.width=W; cv.height=chartH;
  cv.style.width=W+"px"; cv.style.height=chartH+"px";
  hold.appendChild(cv); document.body.appendChild(hold);
  const ch=new Chart(cv.getContext("2d"),{
    type:"bar",
    data:{labels:$balLast.labels,datasets:$balLast.datasets},
    options:balChartOptions({...$balLast, exporting:true}),
    plugins:[balanceLabelPlugin]
  });
  const finish=async()=>{
    const composed=composeBalancePng(cv, all, W, chartH);
    ch.destroy(); hold.remove();
    const blob=await new Promise(r=>composed.toBlob(r,"image/png"));
    if(!blob){ done("失敗"); return; }
    try{
      if(navigator.clipboard&&window.ClipboardItem){
        await navigator.clipboard.write([new ClipboardItem({"image/png":blob})]);
        done("コピー済"); return;
      }
    }catch(e){}
    const a=document.createElement("a");
    a.href=URL.createObjectURL(blob);
    a.download="heat_balance.png"; a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),800);
    done("保存しました");
  };
  requestAnimationFrame(()=>requestAnimationFrame(finish));
}
function bindBalTools(){
  const fontEl=$("#balFont"), hEl=$("#balH"), wEl=$("#balW"), gapEl=$("#balGap");
  const yEl=$("#balYMax"), yAuto=$("#balYAuto"), copyEl=$("#balCopy");
  if(fontEl) fontEl.addEventListener("input",()=>{
    state.balFont=+fontEl.value; $("#balFontVal").textContent=state.balFont;
    if(DATA&&DATA.balance)refreshBalance(); savePrefs();
  });
  if(hEl) hEl.addEventListener("input",()=>{
    const v=+hEl.value;
    if(isBalAll()) state.balH=v; else state.balH1=v;
    $("#balHVal").textContent=v;
    if(DATA&&DATA.balance)refreshBalance(); savePrefs();
  });
  if(wEl) wEl.addEventListener("input",()=>{
    const v=+wEl.value;
    if(isBalAll()) state.balW=v; else state.balW1=v;
    $("#balWVal").textContent=v;
    if(DATA&&DATA.balance)refreshBalance(); savePrefs();
  });
  if(gapEl) gapEl.addEventListener("input",()=>{
    state.balGap=+gapEl.value; $("#balGapVal").textContent=state.balGap;
    if(DATA&&DATA.balance)refreshBalance(); savePrefs();
  });
  const applyY=()=>{
    const n=yEl?+yEl.value:NaN;
    state.balYMax=(n>0&&isFinite(n))?n:null;
    if(DATA&&DATA.balance)refreshBalance(); savePrefs();
  };
  if(yEl){
    yEl.addEventListener("change",applyY);
    yEl.addEventListener("keydown",e=>{ if(e.key==="Enter"){ yEl.blur(); applyY(); } });
  }
  if(yAuto) yAuto.addEventListener("click",()=>{
    state.balYMax=null; if(yEl) yEl.value="";
    if(DATA&&DATA.balance)refreshBalance(); savePrefs();
  });
  if(copyEl) copyEl.addEventListener("click",copyBalanceImage);
}
bindBalTools();

function renderMain(){
  destroyCharts();
  applyChartBoxSize();
  if(DATA&&DATA.balance)refreshBalance();
  const grid=$("#gridwrap"),box=$("#mainbox"),note=$("#note");
  const isGrid=state.mode==="grid";
  grid.style.display=isGrid?"grid":"none";
  box.style.display=isGrid?"none":"block";
  note.textContent="";
  const metric=state.metric, rooms=activeRooms();
  if(isGrid){renderGrid();updateKPIs();return;}
  const ctx=$("#mainChart").getContext("2d");

  if(state.mode==="compare"){
    if(!DATA2){
      note.textContent="ヘッダーの「Compareに読み込む」から比較対象の2ファイル目を読み込んでください";
      updateKPIs();return;
    }
    const CA="#DE5A3A", CB="#2F6FD6";
    const labelA=DATA.srcLabel||"FILE A", labelB=DATA2.srcLabel||"FILE B";
    if(state.res==="daily"){
      const labels=rangeDates();
      const idxB={}; DATA2.daily.dates.forEach((d,i)=>idxB[d]=i);
      const a=DATA.daily.perZone.__HOUSE__[metric].slice(state.r0,state.r1+1);
      const b=labels.map(md=>{ const i=idxB[md]; return i!=null?DATA2.daily.perZone.__HOUSE__[metric][i]:0; });
      if(state.compareView==="overlay"){
        mainChart=new Chart(ctx,{type:"line",
          data:{labels,datasets:[
            {label:labelA,data:a,borderColor:CA,backgroundColor:CA+"18",fill:true,borderWidth:1.8,pointRadius:0,tension:0},
            {label:labelB,data:b,borderColor:CB,backgroundColor:CB+"18",fill:false,borderWidth:1.8,pointRadius:0,tension:0,borderDash:[5,3]},
          ]},
          options:{...baseOpts("kWh"),plugins:{...baseOpts("kWh").plugins,legend:legendOpts()}}
        });
      }else{
        const diff=a.map((v,i)=>v-b[i]);
        mainChart=new Chart(ctx,{type:"bar",
          data:{labels,datasets:[{label:`${labelA} − ${labelB}`,data:diff,
            backgroundColor:diff.map(v=>v>=0?CA:CB)}]},
          options:{...baseOpts("kWh"),plugins:{...baseOpts("kWh").plugins,legend:legendOpts()}}
        });
      }
      const sumA=a.reduce((s,v)=>s+v,0), sumB=b.reduce((s,v)=>s+v,0);
      note.textContent=`COMPARE ${state.compareView.toUpperCase()} — DAILY, ${METRIC_EN[metric]} ${METRIC_JP[metric]} · `
        +`A[${labelA}] Σ${fmt(sumA)}kWh vs B[${labelB}] Σ${fmt(sumB)}kWh (A−B ${fmt(sumA-sumB)}kWh)`;
    }else{
      const [h0,h1]=rangeHourIdx();
      const labels0=[];for(let i=h0;i<=h1;i++)labels0.push(DATA.hours[i].md+" "+DATA.hours[i].h+"時");
      const mapB=hourIndexMap(DATA2);
      const a0=[...DATA.series.__HOUSE__[metric].slice(h0,h1+1)];
      const b0=[];for(let i=h0;i<=h1;i++){ const hh=DATA.hours[i]; const bi=mapB.get(hh.md+"|"+hh.h); b0.push(bi!=null?DATA2.series.__HOUSE__[metric][bi]:0); }
      if(state.compareView==="overlay"){
        const [labels,a,dec]=decimate(labels0,a0,1200);
        const b=dec?decimate(labels0,b0,1200)[1]:b0;
        mainChart=new Chart(ctx,{type:"line",
          data:{labels,datasets:[
            {label:labelA,data:a,borderColor:CA,backgroundColor:CA+"18",fill:true,borderWidth:1.6,pointRadius:0,tension:0},
            {label:labelB,data:b,borderColor:CB,backgroundColor:CB+"18",fill:false,borderWidth:1.6,pointRadius:0,tension:0,borderDash:[5,3]},
          ]},
          options:{...baseOpts("W"),plugins:{...baseOpts("W").plugins,legend:legendOpts()}}
        });
        note.textContent=`COMPARE OVERLAY — HOURLY, ${METRIC_EN[metric]} ${METRIC_JP[metric]} · A[${labelA}] vs B[${labelB}]`+(dec?" · PEAK-PRESERVING DECIMATION":"");
      }else{
        const diffRaw=a0.map((v,i)=>v-b0[i]);
        const [labels,diff,dec]=decimate(labels0,diffRaw,1200,diffRaw.map(Math.abs));
        mainChart=new Chart(ctx,{type:"bar",
          data:{labels,datasets:[{label:`${labelA} − ${labelB}`,data:diff,
            backgroundColor:diff.map(v=>v>=0?CA:CB)}]},
          options:{...baseOpts("W"),plugins:{...baseOpts("W").plugins,legend:legendOpts()}}
        });
        note.textContent=`COMPARE DIFF — HOURLY, ${METRIC_EN[metric]} ${METRIC_JP[metric]} · A[${labelA}] − B[${labelB}]`+(dec?" · PEAK-PRESERVING DECIMATION(絶対値優先)":"");
      }
    }
    updateKPIs();return;
  }

  if(state.mode==="single"||state.mode==="house"){
    const isHouse=state.mode==="house";
    const z=isHouse?{key:"__HOUSE__",en:"WHOLE HOUSE",jp:"家全体",color:"#DE5A3A"}
      :(DATA.zones.find(x=>x.key===state.single)||rooms[0]||DATA.zones[0]);
    if(!isHouse)state.single=z.key;
    const showOat=state.oat&&DATA.outdoor;
    const areaVal=isHouse?areaSum(DATA.zones):zoneArea(z.key);
    const useDensity=state.density&&areaVal>0;
    const noAreaNote=state.density&&!useDensity?" · 床面積未設定":"";
    if(state.res==="daily"){
      const labels=rangeDates();
      let s=DATA.daily.perZone[z.key].sensible.slice(state.r0,state.r1+1);
      let l=DATA.daily.perZone[z.key].latent.slice(state.r0,state.r1+1);
      if(useDensity){ s=s.map(v=>v/areaVal); l=l.map(v=>v/areaVal); }
      const unitK=useDensity?"kWh/m²":"kWh";
      const ds=[
        {label:"SENSIBLE 顕熱",data:s,backgroundColor:z.color,stack:"a"},
        {label:"LATENT 潜熱",data:l,backgroundColor:z.color+"55",stack:"a"},
      ];
      let scalesExtra={};
      if(showOat){ ds.push(oatDataset(DATA.outdoor.daily.slice(state.r0,state.r1+1))); scalesExtra=oatScaleOpt(); }
      mainChart=new Chart(ctx,{type:"bar",
        data:{labels,datasets:ds},
        options:{...baseOpts(unitK),
          plugins:{...baseOpts(unitK).plugins,legend:legendOpts()},
          scales:{...baseOpts(unitK).scales,
            x:{...baseOpts(unitK).scales.x,stacked:true},
            y:{...baseOpts(unitK).scales.y,stacked:true},
            ...scalesExtra}}
      });
      note.textContent=(isHouse
        ?`家全体 WHOLE HOUSE — DAILY, SENSIBLE + LATENT (ALL ${DATA.zones.length} ZONES合計)`
        :`${z.en} ${z.jp} — DAILY, SENSIBLE + LATENT`)+noAreaNote;
    }else{
      const [h0,h1]=rangeHourIdx();
      const labels0=[];for(let i=h0;i<=h1;i++)labels0.push(DATA.hours[i].md+" "+DATA.hours[i].h+"時");
      const tot0=[...DATA.series[z.key].total.slice(h0,h1+1)];
      const sen0=[...DATA.series[z.key].sensible.slice(h0,h1+1)];
      const lat0=[...DATA.series[z.key].latent.slice(h0,h1+1)];
      const [labels,tot,dec]=decimate(labels0,tot0,1200);
      let sen=dec?decimate(labels0,sen0,1200)[1]:sen0;
      let lat=dec?decimate(labels0,lat0,1200)[1]:lat0;
      let totF=tot;
      if(useDensity){ totF=tot.map(v=>v/areaVal); sen=sen.map(v=>v/areaVal); lat=lat.map(v=>v/areaVal); }
      const unitW=useDensity?"W/m²":"W";
      const ds=[
        {label:"TOTAL 全熱",data:totF,borderColor:z.color,backgroundColor:z.color+"18",fill:true,borderWidth:1.8,pointRadius:0,tension:0},
        {label:"SENSIBLE 顕熱",data:sen,borderColor:"#8C8C8C",borderWidth:1,pointRadius:0,tension:0},
        {label:"LATENT 潜熱",data:lat,borderColor:"#B4B4B4",borderDash:[3,3],borderWidth:1,pointRadius:0,tension:0},
      ];
      let scalesExtra={};
      if(showOat){
        const oat0=[...DATA.outdoor.hourly.slice(h0,h1+1)];
        const oatArr=dec?decimate(labels0,oat0,1200)[1]:oat0;
        ds.push(oatDataset(oatArr)); scalesExtra=oatScaleOpt();
      }
      mainChart=new Chart(ctx,{type:"line",
        data:{labels,datasets:ds},
        options:{...baseOpts(unitW),plugins:{...baseOpts(unitW).plugins,
          legend:{...legendOpts(),labels:{...legendOpts().labels,boxWidth:14,boxHeight:2}}},
          scales:{...baseOpts(unitW).scales,...scalesExtra}}
      });
      note.textContent=(isHouse?`家全体 WHOLE HOUSE — HOURLY (ALL ${DATA.zones.length} ZONES合計)`:`${z.en} ${z.jp} — HOURLY`)+noAreaNote
        +(dec?" · PEAK-PRESERVING DECIMATION":"");
    }
    updateKPIs();return;
  }

  const showOat=state.oat&&DATA.outdoor;
  let anyNoArea=false;
  const roomLabel=z=>{
    if(!state.density)return z.en+" "+z.jp;
    if(zoneArea(z.key)<=0){anyNoArea=true;return z.en+" "+z.jp+" *";}
    return z.en+" "+z.jp;
  };
  const roomVal=(z,v)=>(state.density&&zoneArea(z.key)>0)?v/zoneArea(z.key):v;
  if(state.res==="daily"){
    const labels=rangeDates();
    const ds=rooms.map(z=>({
      label:roomLabel(z),
      data:DATA.daily.perZone[z.key][metric].slice(state.r0,state.r1+1).map(v=>roomVal(z,v)),
      backgroundColor:state.mode==="stack"?z.color:"transparent",
      borderColor:z.color,borderWidth:state.mode==="stack"?0:1.8,
      pointRadius:0,tension:0,stack:state.mode==="stack"?"a":undefined,fill:false,
    }));
    let scalesExtra={};
    if(showOat){ ds.push(oatDataset(DATA.outdoor.daily.slice(state.r0,state.r1+1))); scalesExtra=oatScaleOpt(); }
    const unitK=state.density?"kWh/m²":"kWh";
    mainChart=new Chart(ctx,{type:state.mode==="stack"?"bar":"line",
      data:{labels,datasets:ds},
      options:{...baseOpts(unitK),
        scales:{...baseOpts(unitK).scales,
          x:{...baseOpts(unitK).scales.x,stacked:state.mode==="stack"},
          y:{...baseOpts(unitK).scales.y,stacked:state.mode==="stack"},
          ...scalesExtra}}
    });
    note.textContent=(state.mode==="stack"
      ?`ALL ROOMS — DAILY STACK, ${METRIC_EN[metric]} ${METRIC_JP[metric]}`
      :`ALL ROOMS — DAILY LINES, ${METRIC_EN[metric]} ${METRIC_JP[metric]}`)
      +(anyNoArea?" · *床面積未設定(素値表示)":"");
  }else{
    const [h0,h1]=rangeHourIdx();
    const labels0=[];for(let i=h0;i<=h1;i++)labels0.push(DATA.hours[i].md+" "+DATA.hours[i].h+"時");
    let decNote=false;
    const ds=rooms.map(z=>{
      const arr0=[...DATA.series[z.key][metric].slice(h0,h1+1)].map(v=>roomVal(z,v));
      const [lab,arr,dec]=decimate(labels0,arr0,1100);
      if(dec)decNote=true;
      return {label:roomLabel(z),data:arr,_lab:lab,borderColor:z.color,borderWidth:1.5,pointRadius:0,tension:0};
    });
    const labels=ds.length?ds[0]._lab:labels0;
    let scalesExtra={};
    if(showOat){
      const oat0=[...DATA.outdoor.hourly.slice(h0,h1+1)];
      const oatArr=decNote?decimate(labels0,oat0,1100)[1]:oat0;
      ds.push(oatDataset(oatArr)); scalesExtra=oatScaleOpt();
    }
    const unitW=state.density?"W/m²":"W";
    mainChart=new Chart(ctx,{type:"line",data:{labels,datasets:ds},options:{...baseOpts(unitW),scales:{...baseOpts(unitW).scales,...scalesExtra}}});
    note.textContent=`ALL ROOMS — HOURLY, ${METRIC_EN[metric]} ${METRIC_JP[metric]}`
      +(decNote?" · PEAK-PRESERVING DECIMATION":"")+(anyNoArea?" · *床面積未設定(素値表示)":"");
  }
  updateKPIs();
}

function renderGrid(){
  const wrap=$("#gridwrap");wrap.innerHTML="";
  const rooms=activeRooms(), labels=rangeDates();
  let gmax=0,anyNoArea=false;
  const gArr=z=>{
    const raw=DATA.daily.perZone[z.key][state.metric].slice(state.r0,state.r1+1);
    if(state.density&&zoneArea(z.key)>0)return raw.map(v=>v/zoneArea(z.key));
    if(state.density)anyNoArea=true;
    return raw;
  };
  rooms.forEach(z=>{ gArr(z).forEach(v=>{if(v>gmax)gmax=v;}); });
  gmax=gmax*1.05||1;
  const unit=state.density?"kWh/m²":"kWh";
  rooms.forEach(z=>{
    const useD=state.density&&zoneArea(z.key)>0;
    const arr=gArr(z);
    const sum=arr.reduce((a,b)=>a+b,0);
    const pk=Math.max(...arr,0), pkI=arr.indexOf(pk);
    const div=document.createElement("div");div.className="mini";
    div.innerHTML=`<div class="t"><span class="sw" style="background:${z.color}"></span>${escHtml(z.en)}<span class="jp">${escHtml(z.jp)}</span>${state.density&&!useD?" *":""}</div>
      <div class="s num">Σ ${fmt(sum,useD?1:0)} ${useD?unit:"kWh"} · MAX ${fmt(pk,useD?2:1)} ${useD?unit:"kWh"}/d (${labels[pkI]||"—"})</div>
      <div class="cv"><canvas></canvas></div>`;
    wrap.appendChild(div);
    const c=new Chart(div.querySelector("canvas").getContext("2d"),{
      type:"line",
      data:{labels,datasets:[{data:arr,borderColor:z.color,backgroundColor:z.color+"22",fill:true,borderWidth:1.3,pointRadius:0,tension:0}]},
      options:{responsive:true,maintainAspectRatio:false,animation:false,
        plugins:{legend:{display:false},tooltip:{enabled:true,backgroundColor:"rgba(50,50,50,.95)",cornerRadius:0,
          callbacks:{label:c=>` ${fmt(c.parsed.y,useD?2:1)} ${useD?unit:"kWh"}`}}},
        scales:{x:{display:false},y:{min:0,max:gmax,grid:{color:"#F4F4F4"},border:{display:false},
          ticks:{color:"#C4C4C4",font:{size:Math.max(7,chartFontPx()-1)},maxTicksLimit:3}}}}
    });
    miniCharts.push(c);
    div.addEventListener("click",()=>{state.single=z.key;setMode("single");});
  });
  $("#note").textContent=`GRID — DAILY ${METRIC_EN[state.metric]} ${METRIC_JP[state.metric]}, SHARED SCALE · CLICK TO OPEN ROOM`
    +(anyNoArea?" · *床面積未設定(素値表示)":"");
}

/* ================= PROGRAM BAR ================= */
const strip=$("#strip");
let stripTotals=null,dragging=false,dragStart=-1;
function stripDayTotals(){
  const n=DATA.daily.dates.length,out=new Array(n).fill(0);
  for(const z of DATA.zones)for(let i=0;i<n;i++)out[i]+=DATA.daily.perZone[z.key].total[i];
  return out;
}
function hatch(g,x,y,w,h){
  g.save();g.beginPath();g.rect(x,y,w,h);g.clip();
  g.strokeStyle="rgba(0,0,0,.18)";g.lineWidth=1;
  for(let xx=x-h;xx<x+w;xx+=7){
    g.beginPath();g.moveTo(xx,y+h);g.lineTo(xx+h,y);g.stroke();
  }
  g.restore();
}
function heatRGBA(a){ return `rgba(222,90,58,${a.toFixed(3)})`; }
function drawStrip(){
  const dpr=window.devicePixelRatio||1;
  const w=strip.clientWidth,h=72;
  strip.width=w*dpr;strip.height=h*dpr;
  const g=strip.getContext("2d");g.scale(dpr,dpr);
  const n=DATA.daily.dates.length,bw=w/n;
  const max=Math.max(...stripTotals,1e-6);
  g.clearRect(0,0,w,h);
  g.fillStyle="#fff";g.fillRect(0,0,w,h);
  for(let i=0;i<n;i++){
    const t=stripTotals[i]/max;
    if(t<=0.001){g.fillStyle="#F6F6F6";}
    else g.fillStyle=heatRGBA(0.10+0.88*Math.pow(t,0.65));
    g.fillRect(i*bw,0,Math.ceil(bw)+0.5,h);
  }
  const x0=state.r0*bw,x1=(state.r1+1)*bw;
  g.fillStyle="rgba(255,255,255,.75)";
  g.fillRect(0,0,x0,h);g.fillRect(x1,0,w-x1,h);
  if(x0>2)hatch(g,0,0,x0,h);
  if(w-x1>2)hatch(g,x1,0,w-x1,h);
  g.strokeStyle="#3D3D3D";g.lineWidth=1.5;
  g.strokeRect(x0+0.75,0.75,x1-x0-1.5,h-1.5);
  g.fillStyle="#3D3D3D";
  g.fillRect(x0-1,0,3,h);g.fillRect(x1-2,0,3,h);
  // 手入力欄・件数の同期
  const i0=$("#d0"), i1=$("#d1");
  if(document.activeElement!==i0) i0.value=mdOnly(DATA.daily.dates[state.r0]);
  if(document.activeElement!==i1) i1.value=mdOnly(DATA.daily.dates[state.r1]);
  $("#dCount").textContent=`(${state.r1-state.r0+1}D)`;
}
function stripAxisLabels(){
  const el=$("#stripAxis");el.innerHTML="";
  const seen=new Set();
  DATA.daily.dates.forEach(d=>{
    const m=mdOnly(d).slice(0,2);
    if(!seen.has(m)){seen.add(m);const s=document.createElement("span");s.textContent=("0"+parseInt(m)).slice(-2);el.appendChild(s);}
  });
}
function stripIdx(e){
  const r=strip.getBoundingClientRect();
  const x=(e.touches?e.touches[0].clientX:e.clientX)-r.left;
  return Math.min(DATA.daily.dates.length-1,Math.max(0,Math.floor(x/r.width*DATA.daily.dates.length)));
}
function stripDown(e){dragging=true;dragStart=stripIdx(e);state.r0=dragStart;state.r1=dragStart;drawStrip();e.preventDefault();}
function stripMove(e){if(!dragging)return;const i=stripIdx(e);state.r0=Math.min(dragStart,i);state.r1=Math.max(dragStart,i);drawStrip();}
function stripUp(){if(!dragging)return;dragging=false;renderMain();savePrefs();}
strip.addEventListener("mousedown",stripDown);window.addEventListener("mousemove",stripMove);window.addEventListener("mouseup",stripUp);
strip.addEventListener("touchstart",stripDown,{passive:false});strip.addEventListener("touchmove",stripMove,{passive:false});strip.addEventListener("touchend",stripUp);

function setRangeByMD(a,b){
  const d=DATA.daily.dates;
  let i0=d.findIndex(x=>mdOnly(x)>=a); if(i0<0)i0=d.length-1;
  let i1=-1;for(let i=d.length-1;i>=0;i--)if(mdOnly(d[i])<=b){i1=i;break;} if(i1<0)i1=0;
  state.r0=Math.min(i0,i1);state.r1=Math.max(i0,i1);
  drawStrip();renderMain();
}
$$(".presets button").forEach(b=>b.addEventListener("click",()=>{
  const p=b.dataset.p;
  if(p==="cool")setRangeByMD(COOL_START,COOL_END);
  else if(p==="jul")setRangeByMD("07/01","07/31");
  else if(p==="aug")setRangeByMD("08/01","08/31");
  else if(p==="mid")setRangeByMD("07/20","08/31");
  else{state.r0=0;state.r1=DATA.daily.dates.length-1;drawStrip();renderMain();}
  savePrefs();
}));

/* ---- 期間の手入力 ---- */
function normMD(s){
  s=(s||"").trim().replace(/[.\-月]/g,"/").replace(/日/g,"");
  let m,d;
  if(/^\d{3,4}$/.test(s)){ m=s.length===3?s.slice(0,1):s.slice(0,2); d=s.slice(-2); }
  else{
    const p=s.split("/").filter(x=>x!=="");
    if(p.length!==2)return null;
    [m,d]=p;
  }
  m=parseInt(m,10); d=parseInt(d,10);
  if(isNaN(m)||isNaN(d)||m<1||m>12||d<1||d>31)return null;
  return String(m).padStart(2,"0")+"/"+String(d).padStart(2,"0");
}
function applyManualRange(){
  if(!DATA)return;
  let a=normMD($("#d0").value), b=normMD($("#d1").value);
  if(!a||!b){drawStrip();return;} // 無効入力は現状復帰
  if(a>b)[a,b]=[b,a];
  setRangeByMD(a,b);
  savePrefs();
}
["d0","d1"].forEach(id=>{
  const el=document.getElementById(id);
  el.addEventListener("change",applyManualRange);
  el.addEventListener("keydown",e=>{if(e.key==="Enter"){el.blur();}});
});

/* ================= CONTROLS ================= */
function seg(el,cb){
  el.addEventListener("click",e=>{
    const b=e.target.closest("button");if(!b)return;
    el.querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b));
    cb(b.dataset.v);
  });
}
function setMode(v){
  state.mode=v;
  $("#segMode").querySelectorAll("button").forEach(x=>x.classList.toggle("on",x.dataset.v===v));
  const hourlyBtn=$("#segRes").querySelector('[data-v="hourly"]');
  const allowHourly=(v==="line"||v==="single"||v==="house"||v==="compare");
  hourlyBtn.disabled=!allowHourly;
  if(!allowHourly&&state.res==="hourly"){
    state.res="daily";
    $("#segRes").querySelectorAll("button").forEach(x=>x.classList.toggle("on",x.dataset.v==="daily"));
  }
  $("#metricCtl").style.display=(v==="single"||v==="house")?"none":"flex";
  $("#compareCtl").style.display=v==="compare"?"flex":"none";
  buildChips();renderMain();savePrefs();
}
seg($("#segMode"),setMode);
seg($("#segRes"),v=>{state.res=v;renderMain();savePrefs();});
seg($("#segMetric"),v=>{state.metric=v;renderMain();savePrefs();});
$("#segOat").querySelector("button").addEventListener("click",function(){
  state.oat=!state.oat;
  this.classList.toggle("on",state.oat);
  renderMain();savePrefs();
});
$("#segDensity").querySelector("button").addEventListener("click",function(){
  state.density=!state.density;
  this.classList.toggle("on",state.density);
  if(state.density&&state.mode==="stack")setMode("line");
  buildChips();renderMain();savePrefs();
});

function buildChips(){
  const box=$("#chips");box.innerHTML="";
  if(state.mode==="compare"){
    const aLabel=escHtml(DATA.srcLabel||"FILE A");
    const bLabel=escHtml((DATA2&&DATA2.srcLabel)||"FILE B");
    box.innerHTML=DATA2
      ?`<span class="ctl-lbl" style="letter-spacing:.18em;color:${"#DE5A3A"}">● A: ${aLabel}</span>
         <span class="ctl-lbl" style="letter-spacing:.18em;margin-left:14px;color:${"#2F6FD6"}">● B: ${bLabel}</span>`
      :`<span class="ctl-lbl" style="letter-spacing:.18em;">比較対象の2ファイル目が未読込です</span>`;
    return;
  }
  if(state.mode==="house"){
    box.innerHTML=`<span class="ctl-lbl" style="letter-spacing:.18em;">全ゾーン合計 — ${DATA.zones.map(z=>escHtml(z.en)).join(" + ")}</span>`;
    return;
  }
  if(state.mode==="single"){
    DATA.zones.forEach(z=>{
      const c=document.createElement("button");
      c.className="chip"+(state.single===z.key?" on":" off");
      c.style.setProperty("--dc",z.color);
      c.innerHTML=`<span class="sw"></span>${escHtml(z.en)}<span class="jp">${escHtml(z.jp)}</span>`;
      c.addEventListener("click",()=>{state.single=z.key;buildChips();renderMain();savePrefs();});
      box.appendChild(c);
    });
    return;
  }
  const all=document.createElement("button");
  const allOn=state.rooms.size===DATA.zones.length;
  all.className="chip all"+(allOn?" on":" off");
  all.innerHTML=`<span class="sw"></span>ALL<span class="jp">すべて</span>`;
  all.addEventListener("click",()=>{
    if(allOn)state.rooms.clear();else DATA.zones.forEach(z=>state.rooms.add(z.key));
    if(!state.rooms.size)DATA.zones.forEach(z=>state.rooms.add(z.key));
    buildChips();renderMain();savePrefs();
  });
  box.appendChild(all);
  DATA.zones.forEach(z=>{
    const on=state.rooms.has(z.key);
    const c=document.createElement("button");
    c.className="chip"+(on?" on":" off");
    c.style.setProperty("--dc",z.color);
    c.innerHTML=`<span class="sw"></span>${escHtml(z.en)}<span class="jp">${escHtml(z.jp)}</span>`;
    c.addEventListener("click",()=>{
      if(on&&state.rooms.size===1)return;
      on?state.rooms.delete(z.key):state.rooms.add(z.key);
      buildChips();renderMain();savePrefs();
    });
    box.appendChild(c);
  });
}

/* ================= BOOT / IO ================= */
function boot(data,isSample,srcLabel){
  DATA=data;
  DATA.srcLabel=srcLabel||data.fileName;
  DATA2=null;
  state.rooms=new Set(data.zones.map(z=>z.key));
  state.single=data.zones[0].key;
  const saved=loadSavedAreas();
  const savedF=loadSavedFloors();
  state.areas={};
  state.floors={};
  data.zones.forEach(z=>{
    const sqlA=lookupMeta(data.zoneMeta,z.key);
    const sqlArea=sqlA&&sqlA.area>0?sqlA.area:0;
    state.areas[z.key]=(saved[z.key]!=null)?saved[z.key]:(sqlArea||ZONE_AREA_DEFAULT[z.key]||0);
    state.floors[z.key]=savedF[z.key]||guessFloor(z.key);
  });
  state.airHour=-1; state.airPinned=false;
  state.airSystems=[]; state.airSysI=0;
  stripTotals=stripDayTotals();
  $("#dropStage").style.display="none";
  $("#app").style.display="block";
  $("#sampleBadge").style.display=isSample?"inline-block":"none";
  $("#srcLbl").style.display="inline-block";
  $("#srcLbl").textContent=srcLabel||data.fileName;
  $("#reopen").style.display="inline-block";
  $("#loadCompare").style.display="inline-block";
  $("#compareLbl").style.display="none";
  $("#clearCompare").style.display="none";
  $("#compareBtn").disabled=true;
  if(EPW_MAP&&!data.outdoor){ try{applyEpwToData(data,EPW_MAP);}catch(e){/* ignore */} }
  $("#oatCtl").style.display="flex";
  updateOatUI();
  $("#densityCtl").style.display="flex";
  $("#colsFound").textContent=`${data.zones.length} ZONES × ${data.colCount} SERIES (${data.zones.map(z=>z.en).join(", ")})`;
  if(data.balance){
    $("#balanceSection").style.display="";
    if(state.balZone!=="__ALL__"&&!data.balance.perZone[state.balZone])state.balZone="__HOUSE__";
  }else{
    $("#balanceSection").style.display="none";
  }
  const ex=$("#excludeBuffer"); if(ex) ex.checked=state.excludeBuffer;
  initAirControls();
  stripAxisLabels();
  setRangeByMD(COOL_START,COOL_END);
  applyPrefs();
  if(data.balance){ initBalRooms(); buildBalanceZones(); }
  if(data.envelope) refreshEnvelope();
  else { const es=$("#envSection"); if(es) es.style.display="none"; }
  drawStrip();
  setMode(state.mode||"stack");
}
function updateOatUI(){
  const has=!!(DATA&&DATA.outdoor);
  $("#segOat").style.display=has?"inline-flex":"none";
  $("#loadEpw").style.display=has?"none":"inline-block";
  $("#epwLbl").style.display=(has&&DATA._oatSource==="epw"&&EPW_NAME)?"inline-block":"none";
  if(has&&DATA._oatSource==="epw"&&EPW_NAME)$("#epwLbl").textContent="WEATHER: "+EPW_NAME;
}
window.addEventListener("resize",()=>{if(DATA)drawStrip();});

function setStatus(msg){const s=$("#status");if(!msg){s.style.display="none";return;}s.textContent=msg;s.style.display="block";}
function showErr(msg){setStatus(null);const e=$("#err");e.textContent=typeof msg==="string"?msg:"解析に失敗しました: "+msg;e.style.display="block";}

async function parseFile(f){
  const isSql=/\.(sql|sqlite|sqlite3|db)$/i.test(f.name);
  if(isSql){
    setStatus(`Reading ${(f.size/1048576).toFixed(0)} MB`);
    const buf=await f.arrayBuffer();
    const head=new TextDecoder().decode(new Uint8Array(buf,0,15));
    if(!head.startsWith("SQLite format 3")) throw "SQLiteファイルではありません(EnergyPlusの Output:SQLite 出力を指定してください)。";
    return await parseSQL(buf,f.name);
  }
  setStatus("Reading CSV");
  const text=await f.text();
  if(text.startsWith("SQLite format 3")){
    const buf=await f.arrayBuffer();
    return await parseSQL(buf,f.name);
  }
  return parseCSV(text,f.name);
}
async function handleFile(f){
  $("#err").style.display="none";
  try{
    const data=await parseFile(f);
    setStatus(null);
    boot(data,false,f.name.toUpperCase());
  }catch(e){showErr(e);}
}
async function handleCompareFile(f){
  $("#err").style.display="none";
  try{
    const data=await parseFile(f);
    setStatus(null);
    data.srcLabel=f.name.toUpperCase();
    if(EPW_MAP&&!data.outdoor){ try{applyEpwToData(data,EPW_MAP);}catch(e){/* ignore */} }
    DATA2=data;
    $("#compareLbl").style.display="inline-block";
    $("#compareLbl").textContent="VS "+data.srcLabel;
    $("#clearCompare").style.display="inline-block";
    $("#compareBtn").disabled=false;
    setMode("compare");
  }catch(e){showErr(e);}
}

const ds=$("#dropStage");
["dragenter","dragover"].forEach(ev=>ds.addEventListener(ev,e=>{e.preventDefault();ds.classList.add("drag");}));
["dragleave","drop"].forEach(ev=>ds.addEventListener(ev,e=>{e.preventDefault();ds.classList.remove("drag");}));
ds.addEventListener("drop",e=>{const f=e.dataTransfer.files[0];if(f)handleFile(f);});
$("#pick").addEventListener("click",()=>$("#fileinput").click());
$("#fileinput").addEventListener("change",e=>{if(e.target.files[0])handleFile(e.target.files[0]);e.target.value="";});
$("#sample").addEventListener("click",()=>boot(makeSample(),true,"SAMPLE"));
$("#reopen").addEventListener("click",()=>{
  destroyCharts();DATA=null;DATA2=null;
  $("#app").style.display="none";
  $("#srcLbl").style.display="none";$("#reopen").style.display="none";
  $("#sampleBadge").style.display="none";
  $("#loadCompare").style.display="none";$("#compareLbl").style.display="none";$("#clearCompare").style.display="none";
  $("#dropStage").style.display="block";
});
$("#loadEpw").addEventListener("click",()=>$("#fileinputEpw").click());
$("#fileinputEpw").addEventListener("change",async e=>{
  const f=e.target.files[0]; e.target.value="";
  if(!f)return;
  $("#err").style.display="none";
  try{
    setStatus("Reading EPW");
    const text=await f.text();
    EPW_MAP=parseEPW(text);
    EPW_NAME=f.name.toUpperCase();
    applyEpwToData(DATA,EPW_MAP);
    if(DATA2)applyEpwToData(DATA2,EPW_MAP);
    setStatus(null);
    updateOatUI();
    renderMain();
  }catch(err){ setStatus(null); showErr(err); }
});
$("#loadCompare").addEventListener("click",()=>$("#fileinputCompare").click());
$("#fileinputCompare").addEventListener("change",e=>{if(e.target.files[0])handleCompareFile(e.target.files[0]);e.target.value="";});
$("#clearCompare").addEventListener("click",()=>{
  DATA2=null;
  $("#compareLbl").style.display="none";$("#clearCompare").style.display="none";
  $("#compareBtn").disabled=true;
  if(state.mode==="compare")setMode("stack");
});
seg($("#segCompare"),v=>{state.compareView=v;renderMain();});
if($("#segBalUnit")) seg($("#segBalUnit"),v=>{
  state.hbUnit1=v; state.balDensity=v==="m2";
  if(DATA&&DATA.balance)refreshBalance(); savePrefs();
});

$("#peakCopy").addEventListener("click",e=>copyTableTsv("#peakTable","#peakNote",e.currentTarget));
$("#envCopy").addEventListener("click",e=>copyTableTsv("#envTable",["#envKpis","#envNote"],e.currentTarget));
$("#envRegion").addEventListener("change",()=>{
  state.envRegion=+$("#envRegion").value; refreshEnvelope(); savePrefs();
});
$("#peakImgCopy").addEventListener("click",copyPeakImage);
$("#peakFont").addEventListener("input",()=>{
  state.peakFont=+$("#peakFont").value; applyPeakStyle(); savePrefs();
});
$("#peakWidth").addEventListener("input",()=>{
  state.peakWidth=+$("#peakWidth").value; applyPeakStyle(); savePrefs();
});
$("#chartFont").addEventListener("input",()=>{
  state.chartFont=+$("#chartFont").value; if(DATA)renderMain(); savePrefs();
});
$("#chartH").addEventListener("input",()=>{
  state.chartH=+$("#chartH").value; if(DATA)renderMain(); savePrefs();
});
$("#chartW").addEventListener("input",()=>{
  state.chartW=+$("#chartW").value; if(DATA)renderMain(); savePrefs();
});
$("#airCopy").addEventListener("click",e=>copyTableTsv("#airTable",["#airKpis","#airNote"],e.currentTarget));
$("#airGraphCopy").addEventListener("click",copyAirGraphImage);
$("#excludeBuffer").addEventListener("change",()=>{
  state.excludeBuffer=$("#excludeBuffer").checked;
  refreshFloorSummary(); refreshPeakTable();
  if(DATA&&DATA.balance){ initBalRooms(); buildBalRoomChips(); refreshBalance(); }
});
$("#airPrev").addEventListener("click",()=>shiftAirHour(-1));
$("#airNext").addEventListener("click",()=>shiftAirHour(1));
$("#airPeakBtn").addEventListener("click",resetAirHour);
["airTRoom","airPathRise","airDx"].forEach(id=>{
  const el=$("#"+id); if(!el)return;
  el.addEventListener("change",refreshAirflow);
  el.addEventListener("keydown",e=>{if(e.key==="Enter"){el.blur();}});
});
seg($("#segZtFan"),v=>{ state.ztFan=v==="low"?"low":"high"; refreshAirflow(); });
$("#airAcZone").addEventListener("change",()=>{ readAirInputs(); saveAirPaths(); refreshAirflow(); });
$("#airSysName").addEventListener("change",()=>{
  const sys=currentSys(); if(!sys) return;
  sys.name=$("#airSysName").value||sys.name;
  saveAirPaths(); fillAirSysUI(); refreshAirflow();
});
seg($("#segAirN"), v=>setAirCount(+v));
$("#airPathAdd").addEventListener("click",()=>{
  const sys=currentSys(); if(!sys) return;
  const to=(DATA.zones.find(z=>z.key!==sys.acZone)||DATA.zones[0]).key;
  sys.edges.push({from:AC_ROOT, to});
  buildAirPathTable(); saveAirPaths(); refreshAirflow();
});
$("#airPathStar").addEventListener("click",()=>{
  const sys=currentSys(); if(!sys) return;
  sys.edges=makeStarEdges(sys.acZone, [...sys.served]);
  buildAirPathTable(); saveAirPaths(); refreshAirflow();
});

async function bootEmbed(obj){
  const sens=obj.zones.map((_,zi)=>obj.sens[zi]);
  const lat=obj.zones.map((_,zi)=>obj.lat[zi]);
  const embData=buildFromArrays({dates:obj.dates,zoneKeys:obj.zones,sens,lat,fileName:"eplusout.sql",oat:obj.oat||null});
  if(obj.balance)embData.balance=obj.balance;
  boot(embData,false,obj.label||"EPLUSOUT.SQL");
}
async function tryLoadEmbed(){
  $("#err").style.display="none";
  try{
    setStatus("Loading bundled extract");
    const obj=await (await fetch("data/embed.json")).json();
    setStatus(null);
    await bootEmbed(obj);
  }catch(e){
    showErr("バンドルデータの読み込みに失敗しました。eplusout.sql をドロップするか、フォルダごとローカルサーバで開いてください。");
  }
}
const loadEmbedBtn=$("#loadEmbed");
if(loadEmbedBtn) loadEmbedBtn.addEventListener("click", tryLoadEmbed);
if(location.protocol!=="file:") tryLoadEmbed();

