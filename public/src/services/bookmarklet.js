/**
 * One-click XContest Bookmarklet builder & URL-hash import codec.
 *
 * How it works:
 *   1. Pilot drags the generated bookmarklet onto their browser bookmarks bar once.
 *   2. On XContest "My flights" (or any XContest pilot/league table) where they are
 *      already signed in, clicking the bookmarklet reads the rendered flight rows
 *      from the page DOM, enriches missing airtime via same-origin detail pages if
 *      needed, and opens this dashboard with `#xc-import=v1.<base64url>`.
 *   3. URL fragments (`#...`) stay strictly in the browser and are never sent to
 *      any server, so both public and private flights stay private.
 */

import { getXContestSeason } from '../core/metrics.js';

export const HASH_PREFIX = '#xc-import=v1.';

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url) {
  let b64 = String(b64url || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  if (typeof atob === 'function') {
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

/**
 * Compact tuple wire format to keep URL fragments small even for 200+ flights.
 */
export function encodeBookmarkletPayload({ pilot = '', season = null, flights = [] }) {
  const compact = {
    v: 1,
    p: String(pilot || ''),
    s: season ? Number(season) : null,
    f: (flights || []).map((fl) => {
      const row = [
        fl.id || '',
        fl.date || '',
        fl.gliderName || 'Unknown Glider',
        fl.faiClass || '',
        Math.max(0, Math.round(Number(fl.durationSec) || 0)),
        Math.round((Number(fl.distanceKm) || 0) * 100) / 100,
        Math.round((Number(fl.points) || 0) * 100) / 100,
        fl.routeType || 'Free flight',
        fl.takeoff || 'Unknown Launch',
        fl.country || '',
        fl.url || '',
      ];
      if (Number.isFinite(Number(fl.lat)) && Number.isFinite(Number(fl.lon))) {
        row.push(Math.round(Number(fl.lat) * 10000) / 10000, Math.round(Number(fl.lon) * 10000) / 10000);
      }
      return row;
    }),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  return `${HASH_PREFIX}${bytesToBase64Url(bytes)}`;
}

/**
 * Decode a `#xc-import=v1.<base64url>` hash string into normalized flight records.
 * Returns null if the hash is not an import payload.
 */
export function decodeBookmarkletHash(hashString) {
  if (!hashString || !String(hashString).startsWith(HASH_PREFIX)) {
    return null;
  }
  const encoded = String(hashString).slice(HASH_PREFIX.length).trim();
  if (!encoded) return null;

  const bytes = base64UrlToBytes(encoded);
  const jsonText = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(jsonText);

  if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.f)) {
    throw new Error('Unrecognized bookmarklet import payload.');
  }

  const fallbackSeason = parsed.s ? Number(parsed.s) : null;
  const flights = parsed.f
    .filter((row) => Array.isArray(row) && row.length >= 5 && row[1])
    .map((row, idx) => {
      const date = String(row[1]);
      const rawUrl = String(row[10] || '');
      const fullUrl = rawUrl
        ? rawUrl.startsWith('http')
          ? rawUrl
          : `https://www.xcontest.org${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`
        : null;
      const durationSec = Math.max(0, Math.round(Number(row[4]) || 0));
      const hasCoords =
        row.length >= 13 &&
        row[11] != null &&
        row[12] != null &&
        Number.isFinite(Number(row[11])) &&
        Number.isFinite(Number(row[12])) &&
        (Number(row[11]) !== 0 || Number(row[12]) !== 0);
      return {
        id: String(row[0] || `xcbm-${date.slice(0, 16)}-${idx}`),
        date,
        season: getXContestSeason(date) || fallbackSeason || getXContestSeason(new Date().toISOString()),
        gliderName: String(row[2] || 'Unknown Glider').trim() || 'Unknown Glider',
        faiClass: String(row[3] || '').trim(),
        durationSec,
        durationMissing: durationSec === 0,
        distanceKm: Number(row[5]) || 0,
        points: Number(row[6]) || 0,
        routeType: String(row[7] || 'Free flight'),
        takeoff: String(row[8] || 'Unknown Launch'),
        country: String(row[9] || ''),
        lat: hasCoords ? Number(row[11]) : null,
        lon: hasCoords ? Number(row[12]) : null,
        url: fullUrl,
        source: 'xcontest_bookmarklet',
      };
    });

  return {
    pilot: String(parsed.p || '').trim(),
    season: fallbackSeason,
    flights,
  };
}

/**
 * Self-contained bookmarklet body that executes inside the pilot's XContest tab.
 * Exported separately so unit tests can inspect and execute it against fixture DOMs.
 */
export function buildBookmarkletSource(dashboardUrl) {
  const safeTarget = JSON.stringify(String(dashboardUrl || ''));

  return `(function(){
  var DASH=${safeTarget};
  var HOST=(location.hostname||'').toLowerCase();
  if(HOST.indexOf('xcontest.org')===-1){
    alert('Open your XContest "My flights" page first, then click this bookmark again.');
    return;
  }

  function clean(s){return String(s||'').replace(/\\s+/g,' ').trim();}

  function parseIsoDur(str){
    var m=/^PT(?:(\\d+)H)?(?:(\\d+)M)?(?:(\\d+(?:\\.\\d+)?)S)?$/i.exec(clean(str));
    if(!m)return 0;
    return Math.round((+(m[1]||0))*3600+(+(m[2]||0))*60+(+(m[3]||0)));
  }

  function parseDur(txt){
    var s=clean(txt);
    if(!s)return 0;
    if(/^PT/i.test(s))return parseIsoDur(s);
    var hms=/\\b(\\d{1,2})\\s*:\\s*(\\d{2})\\s*:\\s*(\\d{2})\\b/.exec(s);
    if(hms)return (+hms[1])*3600+(+hms[2])*60+(+hms[3]);
    var hm=/\\b(\\d{1,2})\\s*:\\s*(\\d{2})\\b/.exec(s);
    if(hm)return (+hm[1])*3600+(+hm[2])*60;
    var v=/(?:^|[^:\\d])(\\d{1,2})\\s*h(?:ours?)?\\s*(?:(\\d{1,2})\\s*m(?:in)?)?/i.exec(s);
    if(v)return (+v[1])*3600+(+(v[2]||0))*60;
    return 0;
  }

  function parseDt(dStr,tStr){
    var m=/(\\d{1,2})\\.(\\d{1,2})\\.(\\d{2,4})/.exec(String(dStr||''));
    if(!m)return null;
    var dd=+m[1],mm=+m[2],yy=+m[3];
    if(yy<100)yy+=2000;
    var tm=/(\\d{1,2}):(\\d{2})(?::(\\d{2}))?/.exec(String(tStr||''));
    var hh=tm?+tm[1]:12,mi=tm?+tm[2]:0,ss=tm&&tm[3]?+tm[3]:0;
    var d=new Date(Date.UTC(yy,mm-1,dd,hh,mi,ss));
    return isNaN(d.getTime())?null:d.toISOString();
  }

  function mapCat(cls,innerTxt){
    var t=clean(innerTxt).toUpperCase();
    if(t==='CCC')return 'CCC';
    if(t==='A')return 'EN-A';
    if(t==='B')return 'EN-B';
    if(t==='C')return 'EN-C';
    if(t==='D')return 'EN-D';
    if(t==='T'||t==='BI')return 'Tandem';
    var c=String(cls||'');
    if(/\\bcat-T\\b/i.test(c))return 'Tandem';
    if(/\\bcat-C\\b/i.test(c))return 'EN-D';
    if(/\\bcat-B\\b/i.test(c))return 'EN-C';
    if(/\\bcat-A\\b/i.test(c))return 'EN-B';
    return '';
  }

  function routeType(html){
    if(/closed\\s+fai|fai-closed|fl-c-fai/i.test(html))return 'Closed FAI triangle';
    if(/fai[_\\s]+triangle|fl-fai|disc-ft/i.test(html))return 'FAI triangle';
    if(/flat[_\\s]+triangle|free[_\\s]+triangle|fl-tri/i.test(html))return 'Free triangle';
    return 'Free flight';
  }

  function b64u(obj){
    var bytes=new TextEncoder().encode(JSON.stringify(obj));
    var bin='';
    for(var i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
  }

  var loginUser=document.querySelector('#login strong');
  var pilot=loginUser?clean(loginUser.textContent):'';
  var seasonM=/^\\/(20\\d{2})\\//.exec(location.pathname||'');
  var season=seasonM?+seasonM[1]:null;
  if(!season){
    var selOpt=document.querySelector('#content select option:checked, #content select option[selected]');
    var om=selOpt&&/(20\\d{2})/.exec(selOpt.textContent||'');
    if(om)season=+om[1];
  }

  function makeOverlay(){
    var prev=document.getElementById('pht-xc-overlay');
    if(prev)prev.remove();
    var box=document.createElement('div');
    box.id='pht-xc-overlay';
    box.style.cssText='position:fixed;top:16px;right:16px;z-index:2147483647;width:330px;background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 12px 30px rgba(15,23,42,0.22);font:13px/1.45 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;padding:14px 16px;';
    box.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;"><strong style="font-size:14px;">Paraglider Hours Tracker</strong><button type="button" id="pht-close" style="border:0;background:none;font-size:18px;cursor:pointer;color:#64748b;line-height:1;">&times;</button></div><div id="pht-msg" style="color:#334155;margin-bottom:10px;"></div><div id="pht-actions" style="display:flex;gap:8px;flex-wrap:wrap;"></div>';
    document.body.appendChild(box);
    return box;
  }

  function showReadyInOverlay(box,flights){
    var msgEl=box.querySelector('#pht-msg');
    var actEl=box.querySelector('#pht-actions');
    var totalSec=flights.reduce(function(a,f){return a+(f[4]||0);},0);
    var hrs=(totalSec/3600).toFixed(1);
    var url=DASH+'#xc-import=v1.'+b64u({v:1,p:pilot,s:season,f:flights});
    msgEl.textContent='Ready: '+flights.length+' flights ('+hrs+' h'+(season?' · season '+season:'')+') from XContest.';
    actEl.innerHTML='';
    var a=document.createElement('a');
    a.href=url;
    a.target='_blank';
    a.rel='noopener';
    a.textContent='Open in Wing Tracker \\u2192';
    a.style.cssText='display:inline-block;background:#df6308;color:#fff;text-decoration:none;font-weight:600;padding:8px 12px;border-radius:7px;';
    a.onclick=function(){setTimeout(function(){box.remove();},400);};
    actEl.appendChild(a);
  }

  // Path 1 (Preferred on My flights): Fetch XContest's native same-origin Export JSON directly
  function findJsonExportLink(){
    var links=Array.from(document.querySelectorAll('#content a[href], a[href]'));
    return links.find(function(a){
      var h=(a.getAttribute('href')||'').toLowerCase();
      var t=clean(a.textContent).toLowerCase();
      return (t==='json'&&h&&h.indexOf('javascript:')===-1)
        ||(h.indexOf('json')!==-1&&(h.indexOf('export')!==-1||h.indexOf('flights')!==-1||h.indexOf('format=')!==-1||h.indexOf('download')!==-1))
        ||(t.indexOf('export')!==-1&&t.indexOf('json')!==-1);
    })||null;
  }

  var jsonLink=findJsonExportLink();
  if(jsonLink&&typeof fetch==='function'){
    var jBox=makeOverlay();
    var jMsg=jBox.querySelector('#pht-msg');
    jBox.querySelector('#pht-close').onclick=function(){jBox.remove();};
    jMsg.textContent='Reading official XContest JSON export for '+(season||'current season')+'...';
    fetch(jsonLink.href,{credentials:'same-origin'})
      .then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();})
      .then(function(data){
        var items=Array.isArray(data)?data:(data&&data.items)||[];
        var flights=[];
        items.forEach(function(rec,idx){
          var start=(rec.pointStart&&rec.pointStart.time)||rec.startTime||rec.date;
          if(!start)return;
          var end=(rec.pointEnd&&rec.pointEnd.time)||rec.endTime;
          var dur=parseDur((rec.stats&&rec.stats.duration)||(rec.league&&rec.league.route&&rec.league.route.duration)||'');
          if(!dur&&end){
            var sMs=Date.parse(start),eMs=Date.parse(end);
            if(!isNaN(sMs)&&!isNaN(eMs)&&eMs>sMs)dur=Math.round((eMs-sMs)/1000);
          }
          var gObj=rec.glider||{};
          var gName=clean(gObj.nameCompact||gObj.name||'Unknown Glider')||'Unknown Glider';
          var fai=mapCat('',gObj.subclass||gObj.faiClass||'');
          var link=(rec.league&&rec.league.flight&&rec.league.flight.link)||rec.url||'';
          var relPath=link?link.replace(/^https?:\\/\\/[^/]+/,''):'';
          var id=relPath?('xc:'+relPath):('xcjson:'+(rec.id||idx));
          var dist=Math.round(((rec.league&&rec.league.route&&rec.league.route.distance)||0)*100)/100;
          var pts=Math.round(((rec.league&&rec.league.route&&rec.league.route.points)||0)*100)/100;
          var rt=routeType((rec.league&&rec.league.route&&rec.league.route.type)||'');
          var tk=clean((rec.takeoff&&rec.takeoff.name)||(rec.site&&rec.site.name)||'Unknown Launch');
          var cc=clean((rec.takeoff&&rec.takeoff.countryIso)||'').toUpperCase();
          var rLat=rec.pointStart&&rec.pointStart.latitude;
          var rLon=rec.pointStart&&rec.pointStart.longitude;
          var row=[id,start,gName,fai,dur,dist,pts,rt,tk,cc,relPath];
          if(typeof rLat==='number'&&typeof rLon==='number'&&(rLat||rLon)){
            row.push(Math.round(rLat*10000)/10000,Math.round(rLon*10000)/10000);
          }
          flights.push(row);
        });
        if(!flights.length){
          jMsg.textContent='No flights found in this season on XContest.';
          return;
        }
        showReadyInOverlay(jBox,flights);
      })
      .catch(function(){
        jBox.remove();
        runDomFallback();
      });
    return;
  }

  runDomFallback();

  function runDomFallback(){
  function findTable(){
    var direct=document.querySelector('table.XClist, table.flights, #flights table');
    if(direct&&direct.querySelector('tbody tr'))return direct;
    var all=document.querySelectorAll('table');
    for(var i=0;i<all.length;i++){
      if(all[i].querySelector('a[href*="/flights/detail:"]'))return all[i];
    }
    return null;
  }

  var tbl=findTable();
  if(!tbl){
    alert('No XContest flight table found on this page. Open "My flights" (or a pilot flight list) and wait for the table to finish loading.');
    return;
  }

  var headers=Array.from(tbl.querySelectorAll('thead th')).map(function(th){return clean(th.textContent).toLowerCase();});
  function colIdx(keys){
    return headers.findIndex(function(h){return keys.some(function(k){return h.indexOf(k)!==-1;});});
  }
  var durCol=colIdx(['duration','airtime','doba']);
  var gliderCol=colIdx(['glider','wing','padak','padák']);
  var launchCol=colIdx(['launch','takeoff','site']);
  var distCol=colIdx(['length','dist','km']);
  var ptsCol=colIdx(['points','pts','score']);

  var rows=Array.from(tbl.querySelectorAll('tbody tr'));
  var flights=[];
  var seen={};

  rows.forEach(function(tr,idx){
    var tds=Array.from(tr.querySelectorAll('td'));
    if(tds.length<4)return;
    var rowHtml=tr.innerHTML||'';
    var link=tr.querySelector('a[href*="/flights/detail:"]');
    var href=link?link.getAttribute('href'):'';
    var dateIso=null;
    if(href){
      var lm=/\\/detail:([^/]+)\\/(\\d{1,2}\\.\\d{1,2}\\.\\d{2,4})\\/(\\d{1,2}:\\d{2})/i.exec(href);
      if(lm){
        if(!pilot)pilot=decodeURIComponent(lm[1]);
        dateIso=parseDt(lm[2],lm[3]);
      }
    }
    if(!dateIso){
      for(var i=0;i<tds.length;i++){
        var t=clean(tds[i].textContent);
        var dm=/(\\d{1,2}\\.\\d{1,2}\\.\\d{2,4})/.exec(t);
        if(dm){
          var tm=/(\\d{1,2}:\\d{2})/.exec(t);
          dateIso=parseDt(dm[1],tm?tm[1]:'12:00');
          if(dateIso)break;
        }
      }
    }
    if(!dateIso)return;

    var gTd=(gliderCol!==-1&&tds[gliderCol]?tds[gliderCol]:null)
      ||tds.find(function(c){return /\\bcat-[A-Z0-9]+\\b/i.test(c.className||'');})
      ||tds.find(function(c){return c.querySelector('.single,.tandem,.sponsor');});
    var faiClass=gTd?mapCat(gTd.className,gTd.textContent):'';
    var gEl=gTd?gTd.querySelector('[title]'):null;
    var gliderName=clean((gEl&&gEl.getAttribute('title'))||(gTd&&gTd.getAttribute('title'))||(gTd&&gTd.textContent))||'Unknown Glider';

    var lTd=(launchCol!==-1&&tds[launchCol]?tds[launchCol]:null)
      ||tds.find(function(c){return /\\blaunch\\b/i.test(c.className||'')||c.querySelector('a.lau, a[href*="flights-search"]');});
    var country='';
    var takeoff='Unknown Launch';
    var ptLat=null,ptLon=null;
    if(lTd){
      var cic=lTd.querySelector('.cic');
      if(cic&&/^[A-Z]{2}$/i.test(clean(cic.textContent)))country=clean(cic.textContent).toUpperCase();
      var flag=!country?lTd.querySelector('[title],[alt]'):null;
      var fa=flag?(flag.getAttribute('title')||flag.getAttribute('alt')||''):'';
      if(!country&&/^[A-Z]{2}$/i.test(fa))country=fa.toUpperCase();
      var lauA=lTd.querySelector('a.lau, a[href*="flights-search"]');
      var lauHref=lauA?(lauA.getAttribute('href')||''):'';
      var pmCoord=/filter\\[point\\]=(-?\\d+(?:\\.\\d+)?)(?:%20|\\+|\\s)(-?\\d+(?:\\.\\d+)?)/i.exec(lauHref);
      if(pmCoord){
        ptLon=Math.round(parseFloat(pmCoord[1])*10000)/10000;
        ptLat=Math.round(parseFloat(pmCoord[2])*10000)/10000;
      }
      var lauTitle=lauA?clean(lauA.getAttribute('title')):'';
      var fullLau=(lauTitle&&!/^[A-Z]{2}$/i.test(lauTitle))?lauTitle:(lauA?clean(lauA.textContent):'');
      var lt=fullLau||clean(lTd.textContent).replace(/^[A-Z]{2}\\s+/,'');
      var bm=/\\[([A-Z]{2})\\]/.exec(lt);
      if(!country&&bm)country=bm[1];
      takeoff=lt.replace(/\\[[A-Z]{2}\\]/g,'').trim()||'Unknown Launch';
    }

    var dist=0,pts=0;
    tds.forEach(function(c){
      var tx=clean(c.textContent);
      var km=/(\\d+(?:[.,]\\d+)?)\\s*km\\b/i.exec(tx);
      if(km&&!dist)dist=parseFloat(km[1].replace(',','.'))||0;
      var pm=/(\\d+(?:[.,]\\d+)?)\\s*p\\.?$/i.exec(tx);
      if(pm&&!pts)pts=parseFloat(pm[1].replace(',','.'))||0;
    });
    if(!dist&&distCol!==-1&&tds[distCol]){
      var dn=/(\\d+(?:[.,]\\d+)?)/.exec(clean(tds[distCol].textContent));
      if(dn)dist=parseFloat(dn[1].replace(',','.'))||0;
    }
    if(!pts&&ptsCol!==-1&&tds[ptsCol]){
      var pn=/(\\d+(?:[.,]\\d+)?)/.exec(clean(tds[ptsCol].textContent));
      if(pn)pts=parseFloat(pn[1].replace(',','.'))||0;
    }

    var dur=0;
    var dTd=tds.find(function(c){return /\\b(dur|duration|airtime)\\b/i.test(c.className||'');})
      ||(durCol!==-1&&headers[durCol].indexOf('start')===-1?tds[durCol]:null);
    if(dTd)dur=parseDur(dTd.textContent);
    if(!dur){
      for(var j=0;j<tds.length;j++){
        var tx2=clean(tds[j].textContent);
        if(/\\b\\d{1,2}\\s*:\\s*\\d{2}\\s*:\\s*\\d{2}\\b/.test(tx2)||/\\b\\d{1,2}\\s*:\\s*\\d{2}\\s*h\\b/i.test(tx2)){
          dur=parseDur(tx2);
          if(dur)break;
        }
      }
    }

    var relPath=href?href.replace(/^https?:\\/\\/[^/]+/,''):'';
    var id=relPath?('xc:'+relPath):('xcbm:'+dateIso+':'+idx);
    if(seen[id])return;
    seen[id]=1;
    var row=[id,dateIso,gliderName,faiClass,dur,Math.round(dist*100)/100,Math.round(pts*100)/100,routeType(rowHtml),takeoff,country,relPath];
    if(ptLat!==null&&ptLon!==null&&(ptLat||ptLon))row.push(ptLat,ptLon);
    flights.push(row);
  });

  if(!flights.length){
    alert('Found a table on XContest, but 0 flight rows could be read.');
    return;
  }

  function extractDetailDur(html){
    // Require HH:MM:SS or explicit trailing 'h' to avoid ever capturing a takeoff clock time or MM:SS
    var hms=/(?:airtime|duration|flight\\s*time|doba\\s*letu)[^<\\d]{0,60}(?:<[^>]+>\\s*)*(\\d{1,2}\\s*:\\s*\\d{2}\\s*:\\s*\\d{2})/i.exec(html);
    if(hms)return parseDur(hms[1]);
    var h=/(?:\\u231B|&#8987;)\\s*(\\d{1,2}\\s*:\\s*\\d{2}\\s*:\\s*\\d{2})/i.exec(html);
    if(h)return parseDur(h[1]);
    var hmH=/(?:airtime|duration|flight\\s*time|doba\\s*letu)[^<\\d]{0,60}(?:<[^>]+>\\s*)*(\\d{1,2}\\s*:\\s*\\d{2})\\s*h\\b/i.exec(html);
    if(hmH)return parseDur(hmH[1]);
    return 0;
  }

  var missing=flights.filter(function(f){return f[4]===0&&f[10];});

  if(!missing.length){
    var u=DASH+'#xc-import=v1.'+b64u({v:1,p:pilot,s:season,f:flights});
    var opened=window.open(u,'_blank');
    if(opened)return;
  }

  var box=makeOverlay();
  var msgEl=box.querySelector('#pht-msg');
  var actEl=box.querySelector('#pht-actions');
  var aborted=false;
  box.querySelector('#pht-close').onclick=function(){aborted=true;box.remove();};

  if(!missing.length){
    showReadyInOverlay(box,flights);
    return;
  }

  var done=0;
  var limit=Math.min(missing.length,40);
  msgEl.textContent='Found '+flights.length+' flights. Reading airtime from XContest details (0/'+limit+')...';
  var skipBtn=document.createElement('button');
  skipBtn.type='button';
  skipBtn.textContent='Skip airtime & open now';
  skipBtn.style.cssText='border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;font-weight:600;padding:7px 10px;border-radius:7px;cursor:pointer;';
  skipBtn.onclick=function(){aborted=true;showReadyInOverlay(box,flights);};
  actEl.appendChild(skipBtn);

  (async function(){
    var targets=missing.slice(0,limit);
    var batch=4;
    for(var i=0;i<targets.length&&!aborted;i+=batch){
      var slice=targets.slice(i,i+batch);
      await Promise.all(slice.map(async function(fl){
        try{
          var r=await fetch(fl[10],{credentials:'same-origin'});
          if(r.ok){
            var d=extractDetailDur(await r.text());
            if(d>0)fl[4]=d;
          }
        }catch(e){}
        done++;
      }));
      if(!aborted)msgEl.textContent='Found '+flights.length+' flights. Reading airtime ('+done+'/'+limit+')...';
    }
    if(!aborted)showReadyInOverlay(box,flights);
  })();
  }
})();`;
}

/**
 * Return a ready-to-drag `javascript:...` href for the bookmarks bar.
 */
export function buildBookmarkletHref(dashboardUrl) {
  const src = buildBookmarkletSource(dashboardUrl);
  // Collapse formatting newlines/indentation safely while keeping statements intact
  const compact = src
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
  return `javascript:${encodeURIComponent(compact)}`;
}
