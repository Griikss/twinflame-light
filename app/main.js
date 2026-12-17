const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const $=s=>document.querySelector(s);
const logEl=$('#log');
function log(...a){const d=new Date();logEl.textContent+=`[${d.toTimeString().slice(0,8)}] `+a.join(' ')+'\n';logEl.scrollTop=1e9;}
TFShow.init(TRACK);TFShow.setStyle('vivid');
const SECS=TFShow.sections();
const END=TRACK.cues.end;
const L=120;

/* ---------- трек: признаки уже внутри приложения ---------- */
const TR=(()=>{
  const {T,mn,mx,b64}=FEAT,bin=atob(b64),F=new Float32Array(T*NB);
  for(let i=0;i<T*NB;i++)F[i]=mn+bin.charCodeAt(i)/255*(mx-mn);
  const Ft=new Float32Array(T*NB);
  for(let t=0;t<T;t++)for(let b=0;b<NB;b++)Ft[b*T+t]=F[t*NB+b];
  const P1=new Float64Array(NB*(T+1)),P2=new Float64Array(NB*(T+1));
  for(let b=0;b<NB;b++)for(let t=0;t<T;t++){const v=Ft[b*T+t];P1[b*(T+1)+t+1]=P1[b*(T+1)+t]+v;P2[b*(T+1)+t+1]=P2[b*(T+1)+t]+v*v;}
  return{T,Ft,P1,P2,dur:TRACK.dur,sr:SR};
})();
let ctx=null;
function getCtx(){
  if(!ctx){ctx=new (window.AudioContext||window.webkitAudioContext)();log('Аудио: частота микрофона/устройства',ctx.sampleRate,'Гц (пересчитываю в',SR+')');}
  return ctx;
}

/* ---------- распознавание: где мы в треке ---------- */
const HIST=160;let hist=[];
function matchWindow(W,lo,hi){
  const {T,Ft,P1,P2}=TR,n=hist.length;if(n<W)return null;
  const z=new Float32Array(NB*W),act=[];
  for(let b=0;b<NB;b++){
    let m=0;for(let i=0;i<W;i++)m+=hist[n-W+i][b];m/=W;
    let v=0;for(let i=0;i<W;i++){const d=hist[n-W+i][b]-m;v+=d*d;}
    const sd=Math.sqrt(v/W);
    if(sd<.5)continue;
    for(let i=0;i<W;i++)z[b*W+i]=(hist[n-W+i][b]-m)/sd;
    act.push(b);
  }
  if(act.length<8)return{score:0,p:0,second:0};
  lo=Math.max(0,lo);hi=Math.min(T-W,hi);
  const scores=new Float32Array(Math.max(0,hi-lo+1));
  for(let p=lo;p<=hi;p++){
    let sc=0,cnt=0;
    for(const b of act){
      const o=b*(T+1),mt=(P1[o+p+W]-P1[o+p])/W,vt=(P2[o+p+W]-P2[o+p])/W-mt*mt;
      if(vt<.25)continue;
      let d=0;const tb=b*T+p,zb=b*W;
      for(let i=0;i<W;i++)d+=z[zb+i]*Ft[tb+i];
      sc+=d/W/Math.sqrt(vt);cnt++;
    }
    scores[p-lo]=cnt>=8?sc/cnt:0;
  }
  let best=-1,bp=0;for(let i=0;i<scores.length;i++)if(scores[i]>best){best=scores[i];bp=i;}
  let second=-1;for(let i=0;i<scores.length;i++)if(Math.abs(i-bp)>20&&scores[i]>second)second=scores[i];
  return{score:best,p:bp+lo,second:Math.max(0,second),W};
}

/* ---------- состояние ---------- */
const S={armed:false,locked:false,offset:0,lastGood:0,cand:null,frames:0,demo:false,jump:0,quiet:0,level:0};
const lead=()=>$('#lead').value/1000;
function trackTime(now){return S.locked?now/1000+S.offset+lead():null;}
function setStatus(txt,on){$('#st').textContent=txt;$('#dot').className='dot'+(on?' on':'');}
const tEnd=(p,W)=>(p+W-1)*HOPS+N/TR.sr;

function globalSearch(wins){
  // поиск по всему треку; окно должно быть целиком музыкой (без тихого хвоста до её начала)
  const n=hist.length;let found=null,info='';
  for(const [W,minScore,minGap] of wins){
    if(n<W)continue;
    let mean=0,mn=1e9;for(let i=n-W;i<n;i++){mean+=hist[i].tot/W;if(hist[i].tot<mn)mn=hist[i].tot;}
    if(mn<mean-22)continue;
    const r=matchWindow(W,0,TR.T-W);if(!r)continue;
    info+=` · ${(W*HOPS).toFixed(0)}с ${r.score.toFixed(2)}/${r.second.toFixed(2)}`;
    if(r.score>=minScore&&r.score-r.second>=minGap){found={p:r.p,W,score:r.score};break;}
  }
  return{found,info};
}
function onLive(frame,now){
  if(!S.armed||S.demo)return;
  let s2=0,pk=0;for(let i=0;i<frame.length;i+=8){s2+=frame[i]*frame[i];const a=Math.abs(frame[i]);if(a>pk)pk=a;}
  const rms=Math.sqrt(s2/(frame.length/8)),db=20*Math.log10(rms+1e-9);
  S.level=db;S.frames++;S.peak=Math.max(S.peak||0,pk);
  if(db<-55)S.quiet++;else S.quiet=0;
  const v=new Float32Array(NB);feat(frame,0,v,0);v.tot=db;
  if(S.frames<3)return;
  hist.push(v);if(hist.length>HIST)hist.shift();
  const n=hist.length;
  const warn=()=>{const w=S.quiet>40?' · ТИХО: поднесите ближе или добавьте громкость':(S.peak>0.98?' · СЛИШКОМ ГРОМКО: отодвиньте телефон':'');S.peak=0;return w;};

  /* быстрый старт: заметный рост громкости -> сразу запускаем шоу с начала (потом проверяем и поправляем по звуку) */
  if(!S.locked&&n>=30){
    let base=1e9;for(let i=n-30;i<n-8;i++)base=Math.min(base,hist[i].tot);
    let rec=0;for(let i=n-8;i<n;i++)rec+=hist[i].tot/8;
    if(rec-base>=14&&rec>-50&&now-(S.lostAt||-1e9)>4000){
      S.locked=true;S.tent=true;S.tentAt=now;S.offset=.8-now/1000;S.lastGood=now;S.cand=null;S.candN=0;
      log('Музыка началась (по громкости): запускаю шоу, проверяю по звуку…');setStatus('Музыка началась, проверяю…',true);
    }
  }
  if(S.frames%10!==0)return;

  if(!S.locked){
    let found=null,info='';
    // 1) музыка началась m кадров назад, трек с самого начала
    let bm=null;
    for(const m of [16,24,32,40,56,72,100]){
      if(n<m+10)continue;
      let pre=0,cur=0;for(let i=0;i<10;i++)pre+=hist[n-m-10+i].tot/10;for(let i=n-m+4;i<n;i++)cur+=hist[i].tot/(m-4);
      if(cur-pre<10)continue;
      const r=matchWindow(m,0,0);if(r&&(!bm||r.score>bm.score))bm={...r,W:m};
    }
    if(bm){info=`старт ${bm.score.toFixed(2)}`;if(bm.score>=.45)found={off:tEnd(0,bm.W)-now/1000,score:bm.score,how:'с начала'};}
    // 2) поиск по всему треку (если вошли в середину)
    if(!found){const g=globalSearch([[30,.55,.15],[40,.42,.1],[60,.33,.07],[100,.3,.06],[160,.28,.05]]);info+=g.info;
      if(g.found)found={off:tEnd(g.found.p,g.found.W)-now/1000,score:g.found.score,how:'в середине'};}
    $('#conf').textContent=`Слышу ${db.toFixed(0)} дБ · Похожесть на трек: `+info+warn();
    if(S.frames%100===0)log(`слышу ${db.toFixed(0)} дБ, кадров ${S.frames}, ${info||'ещё мало звука'}`);
    if(found){
      const need=found.how==='с начала'?1:2;
      if(S.cand!==null&&Math.abs(S.cand-found.off)<.4&&(S.candN=(S.candN||0)+1)>=need){
        S.locked=true;S.tent=false;S.offset=found.off;S.lastGood=now;S.jump=0;
        log(`Нашёл трек (${found.how}): позиция ${(S.offset+now/1000).toFixed(1)} с, сходство ${found.score.toFixed(2)}`);setStatus('Свет идёт по сценарию',true);
      }
      if(S.cand===null||Math.abs(S.cand-found.off)>=.4)S.candN=0;
      S.cand=found.off;
    }else{S.cand=null;S.candN=0;}
    return;
  }

  /* уже идём по сценарию: сверяем позицию */
  const exp=Math.round((trackTime(now)-lead()-N/TR.sr)/HOPS)-59;
  let okLocal=false;
  if(n>=40){
    const W=S.tent?40:60,e2=Math.round((trackTime(now)-lead()-N/TR.sr)/HOPS)-(W-1);
    const r=matchWindow(Math.min(W,n),S.tent?e2-80:e2-40,S.tent?e2+80:e2+40);
    if(r){
      $('#conf').textContent=`Сходство ${r.score.toFixed(2)}${S.tent?' (проверяю)':''}`+warn();
      const thr=S.tent?.35:.22;
      if(r.score>=thr){
        okLocal=true;S.lastGood=now;
        const off=tEnd(r.p,Math.min(W,n))-now/1000,d=off-S.offset;
        if(S.tent){S.offset=off;S.tent=false;log('Подтвердил по звуку, позиция',(off+now/1000).toFixed(1),'с');setStatus('Свет идёт по сценарию',true);}
        else if(Math.abs(d)<.3){S.offset+=d*.2;S.jump=0;}
        else{
          if(S.jumpTo!==undefined&&Math.abs(S.jumpTo-off)<.25)S.jump++;else S.jump=1;
          S.jumpTo=off;if(S.jump>=3){S.offset=off;S.jump=0;log('Подстроил позицию на',d.toFixed(2),'с');}
        }
      }
    }
  }
  if(!okLocal){
    const quietFor=now-S.lastGood;
    if(S.tent&&now-S.tentAt>9000){S.locked=false;S.tent=false;S.lostAt=now;S.cand=null;setStatus('Слушаю… (это была не она)',false);log('Ложный старт: звук не похож на трек, жду снова.');return;}
    // долго нет совпадения рядом с ожидаемым местом: ищем по всему треку и перескакиваем, если уверены
    if(!S.tent&&quietFor>4000){
      const g=globalSearch([[60,.4,.1],[100,.35,.08],[160,.3,.06]]);
      if(g.found){
        const off=tEnd(g.found.p,g.found.W)-now/1000;
        if(S.reTo!==undefined&&Math.abs(S.reTo-off)<.4){S.reN++;}else S.reN=1;S.reTo=off;
        if(S.reN>=2){S.offset=off;S.lastGood=now;S.reN=0;log('Снова нашёл позицию:',(off+now/1000).toFixed(1),'с, сходство',g.found.score.toFixed(2));}
      }
    }
    if(S.quiet>400)loseLock('музыка пропала');
  }
}
function loseLock(why){S.locked=false;S.tent=false;S.cand=null;S.lostAt=performance.now();setStatus('Слушаю… ('+why+')',false);log('Сопровождение прервано:',why);}

/* ---------- микрофон ---------- */
let node=null,stream=null,wake=null;
$('#arm').onclick=async()=>{
  if(S.armed){stopAll();return;}
  const c=getCtx();await c.resume();
  try{
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1}});
  }catch(e){log('Нет доступа к микрофону:',e.message,'— разрешите микрофон для этой страницы в Chrome.');return;}
  try{const st=stream.getAudioTracks()[0].getSettings();log('Микрофон:',stream.getAudioTracks()[0].label||'?','· эхоподавление',st.echoCancellation,'· шумодав',st.noiseSuppression,'· АРУ',st.autoGainControl);}catch(e){}
  const code=`class P extends AudioWorkletProcessor{constructor(o){super();const q=o.processorOptions;this.r=q.ratio;this.n=q.n;this.hop=q.hop;this.b=new Float32Array(this.n);this.w=0;this.c=0;this.pos=0;this.x0=0;}
emit(y){this.b[this.w]=y;this.w=(this.w+1)%this.n;if(++this.c>=this.hop){this.c=0;const o=new Float32Array(this.n);for(let k=0;k<this.n;k++)o[k]=this.b[(this.w+k)%this.n];this.port.postMessage(o,[o.buffer]);}}
process(ins){const ch=ins[0]&&ins[0][0];if(!ch)return true;for(let i=0;i<ch.length;i++){const x1=(this.x0+ch[i])*.5;
while(this.pos<1){this.emit(this.x0+(x1-this.x0)*this.pos);this.pos+=this.r;}this.pos-=1;this.x0=x1;}return true;}}
registerProcessor('cap',P);`;
  await c.audioWorklet.addModule('data:text/javascript;base64,'+btoa(code));
  node=new AudioWorkletNode(c,'cap',{processorOptions:{ratio:c.sampleRate/SR,n:N,hop:Math.round(SR*HOPS)}});
  node.port.onmessage=e=>onLive(e.data,performance.now());
  const src=c.createMediaStreamSource(stream);src.connect(node);
  const mute=c.createGain();mute.gain.value=0;node.connect(mute).connect(c.destination);
  Object.assign(S,{armed:true,locked:false,cand:null,frames:0,demo:false,quiet:0,peak:0});hist=[];
  setTimeout(()=>{if(S.armed&&!S.demo&&S.frames===0){log('За 3 секунды от микрофона не пришло ни одного кадра звука. Закройте другие приложения, использующие микрофон (запись, звонок), и нажмите СТОП/СЛУШАТЬ снова.');$('#conf').textContent='Микрофон не отдаёт звук.';}},3000);
  $('#arm').textContent='СТОП';setStatus('Слушаю… жду вашу музыку',false);
  try{wake=await navigator.wakeLock.request('screen');}catch(e){}
  document.addEventListener('visibilitychange',async()=>{if(S.armed&&document.visibilityState==='visible'){try{wake=await navigator.wakeLock.request('screen');}catch(e){}}});
  log('Слушаю микрофон. Экран не погаснет. Держите это окно открытым и на переднем плане.');
};
function stopAll(){
  S.armed=false;S.locked=false;S.demo=false;
  if(stream)stream.getTracks().forEach(t=>t.stop());
  if(node){node.disconnect();node=null;}
  if(wake){try{wake.release();}catch(e){}wake=null;}
  $('#arm').textContent='СЛУШАТЬ';setStatus('Не запущено',false);$('#conf').textContent='';
}
/* ручной запуск: с начала или с выбранной части (для репетиции и как запасной вариант) */
$('#jump').innerHTML='<option value="0">с начала</option>'+SECS.filter(s=>!/^(hit|reset)/.test(s.id)).map(s=>`<option value="${s.t0}">${Math.floor(s.t0/60)}:${String(Math.floor(s.t0%60)).padStart(2,'0')} ${s.name}</option>`).join('');
$('#demo').onclick=()=>{
  stopAll();S.armed=true;S.demo=true;S.locked=true;
  S.offset=-performance.now()/1000+(+$('#jump').value)-lead();
  $('#arm').textContent='СТОП';setStatus('Шоу идёт вручную',true);
};

/* ---------- ленты по Bluetooth ---------- */
const outs=[{dev:null,chr:null,busy:false,last:'',name:''},{dev:null,chr:null,busy:false,last:'',name:''}];
const SERVICES=[0xffff,0xffe0,0xffe5,0xfff0,0xff00,0xfe00,0xfd00,0xffd0,0xffd5,0xffb0,0xffc0,0xfee0,0x1827,0x1828,0xae00,0xaf00];
const WRITE_PREF=['0000fff3','0000ffd9','0000ffe9','0000ffe1','0000ff01','0000ff02','0000ae01','0000fff1'];
async function connectBle(i){
  if(!navigator.bluetooth){log('Этот браузер не умеет Bluetooth. Откройте страницу в Chrome на Android.');return;}
  try{
    const dev=await navigator.bluetooth.requestDevice({acceptAllDevices:true,optionalServices:SERVICES});
    log(`Лента ${i+1}: ${dev.name||'без имени'} (${dev.id.slice(0,8)})`);
    outs[i].dev=dev;
    dev.addEventListener('gattserverdisconnected',()=>{log(`Лента ${i+1}: связь потеряна, переподключаю…`);outs[i].chr=null;setTimeout(()=>attach(i),1500);});
    await attach(i);
  }catch(e){log(`Лента ${i+1}:`,e.message);}
}
async function attach(i){
  const o=outs[i];if(!o.dev)return;
  try{
    const srv=await o.dev.gatt.connect();const cands=[];
    for(const s of await srv.getPrimaryServices()){
      log('  сервис',s.uuid);
      for(const ch of await s.getCharacteristics()){
        const p=Object.entries(ch.properties).filter(([,v])=>v).map(([k])=>k).join(',');
        log('    характеристика',ch.uuid,p);
        if(ch.properties.write||ch.properties.writeWithoutResponse)cands.push(ch);
      }
    }
    cands.sort((a,b)=>{const ra=WRITE_PREF.findIndex(x=>a.uuid.startsWith(x)),rb=WRITE_PREF.findIndex(x=>b.uuid.startsWith(x));return (ra<0?99:ra)-(rb<0?99:rb);});
    o.chr=cands[0]||null;o.last='';
    $('#c'+i).textContent=`Лента ${i+1}: ${o.dev.name||'подключена'}`;
    $('#bleInfo').textContent=o.chr?`Подключено. Пишу в ${o.chr.uuid.slice(0,8)}. Нажмите «Тест цветов» в настройках.`:'Подключено, но подходящей для записи характеристики нет — скопируйте журнал и пришлите.';
    log(o.chr?`Лента ${i+1}: пишу в ${o.chr.uuid}`:`Лента ${i+1}: нет записываемой характеристики`);
  }catch(e){log(`Лента ${i+1}:`,e.message);}
}
$('#c0').onclick=()=>connectBle(0);$('#c1').onclick=()=>connectBle(1);
const hex2=n=>Math.round(n);
function encode(r,g,b){
  const p=$('#proto').value;
  if(p==='triones')return Uint8Array.of(0x56,r,g,b,0x00,0xf0,0xaa);
  if(p==='raw'){
    const t=$('#rawTpl').value.replace(/\s/g,'').toLowerCase();
    const h=n=>n.toString(16).padStart(2,'0');
    const s=t.replace(/rr/g,h(r)).replace(/gg/g,h(g)).replace(/bb/g,h(b));
    const a=s.match(/../g)||[];return Uint8Array.from(a.map(x=>parseInt(x,16)||0));
  }
  return Uint8Array.of(0x7e,0x07,0x05,0x03,r,g,b,0x10,0xef); // ELK-BLEDOM и совместимые
}
function sendBle(i,rgb){
  const o=outs[i];if(!o.chr||o.busy)return;
  const key=rgb.join();if(key===o.last)return;o.last=key;o.busy=true;
  const data=encode(...rgb);
  const w=o.chr.properties.writeWithoutResponse?o.chr.writeValueWithoutResponse(data):o.chr.writeValue(data);
  w.catch(()=>{o.last='';}).finally(()=>o.busy=false);
}
let force=null; // тестовые цвета
async function runTest(seq){
  for(const c of seq){force=c;await new Promise(r=>setTimeout(r,1200));}
  force=null;
}
$('#testCol').onclick=()=>runTest([[[255,0,0],[255,0,0]],[[0,255,0],[0,255,0]],[[0,0,255],[0,0,255]],[[0,0,0],[0,0,0]]]);
$('#testDir').onclick=()=>runTest([[[255,0,0],[0,0,255]],[[0,0,0],[0,0,0]]]);
$('#copyLog').onclick=async()=>{try{await navigator.clipboard.writeText(logEl.textContent);log('Журнал скопирован.');}catch(e){log('Не удалось скопировать: выделите текст журнала вручную.');}};

/* ---------- настройки: сохранение ---------- */
const SET=['lead','bri','swap','rev','off','proto','rawTpl'];
try{const s=JSON.parse(localStorage.tfset||'{}');SET.forEach(k=>{if(s[k]!==undefined)$('#'+k).value=s[k];});}catch(e){}
function syncLabels(){$('#leadV').textContent=$('#lead').value;$('#briV').textContent=$('#bri').value;$('#offV').textContent=$('#off').value;}
SET.forEach(k=>$('#'+k).addEventListener('input',()=>{syncLabels();try{localStorage.tfset=JSON.stringify(Object.fromEntries(SET.map(k=>[k,$('#'+k).value])));}catch(e){}}));
syncLabels();

/* ---------- кольцо -> две ленты ---------- */
function ringToStrips(rgb){
  const rev=$('#rev').value==='1',sh=Math.round($('#off').value/360*L),sw=$('#swap').value==='1';
  const sums=[[0,0,0],[0,0,0]];
  for(let i=0;i<L;i++){
    let j=rev?L-1-i:i;j=(j+sh)%L;
    let z=j<L/2?0:1;if(sw)z=1-z;
    for(let k=0;k<3;k++)sums[z][k]+=rgb[i*3+k];
  }
  return sums.map(s=>s.map(v=>v/(L/2)));
}
/* ---------- главный цикл ---------- */
const cv=$('#prev'),g=cv.getContext('2d');
let lastSend=0,lastSec='';
function frame(){
  const now=performance.now(),bri=$('#bri').value/100;
  let rgb=new Float32Array(L*3),label='',sec=null;
  const t=trackTime(now);
  if(S.armed&&S.locked){
    if(t>=0){const f=TFShow.frame(Math.min(t,END),L);rgb=f.rgb;label=f.label;sec=f.section;}
    if(t>END){if(S.demo)stopAll();else{log('Шоу закончилось, жду снова.');loseLock('шоу закончилось');}}
  }
  // экран
  g.fillStyle='#000';g.fillRect(0,0,460,460);
  for(let i=0;i<L;i++){const a=2*Math.PI*i/L,x=230+190*Math.sin(a),y=230-190*Math.cos(a);
    g.fillStyle=`rgb(${Math.round(rgb[i*3]*bri)},${Math.round(rgb[i*3+1]*bri)},${Math.round(rgb[i*3+2]*bri)})`;g.beginPath();g.arc(x,y,8,0,7);g.fill();}
  g.fillStyle='#8A8A8F';g.font='15px sans-serif';g.textAlign='center';
  g.fillText(sec?sec.name:(S.armed?'ждём музыку':''),230,225);g.fillText(label,230,248);
  $('#meterBar').style.width=S.armed&&!S.demo?clamp((S.level+70)/55)*100+'%':'0';
  // ленты
  let zc=force||ringToStrips(rgb);
  zc=zc.map(c=>c.map(x=>Math.round(clamp(x*bri,0,255))));
  if(now-lastSend>40){lastSend=now;zc.forEach((c,i)=>sendBle(i,c));}
  window.__tf={zc,t,locked:S.locked};
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
log('Версия 3. Трек и сценарий уже внутри приложения.');
