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
    outs[i].want=true;
    dev.addEventListener('gattserverdisconnected',()=>{outs[i].chr=null;
      if(!outs[i].want){log(`Лента ${i+1}: отключена.`);return;}
      if(document.visibilityState!=='visible'){log(`Лента ${i+1}: связь потеряна; вкладка в фоне — не переподключаю.`);return;}
      log(`Лента ${i+1}: связь потеряна, переподключаю…`);setTimeout(()=>{if(outs[i].want&&document.visibilityState==='visible')attach(i);},1500);});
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
    if(o.chr){setTimeout(async()=>{try{await writeAll(o,[btInit()]);await new Promise(r=>setTimeout(r,400));await writeAll(o,[btCfgQuery()]);}catch(e){log('  ошибка запроса:',e.message);}},600);}
    o.rx=[];
    // ответы контроллера (ff02): включаем всегда, без них часть контроллеров молчит
    try{const nch=await (await srv.getPrimaryService(0xffff)).getCharacteristic(0xff02);
      await nch.startNotifications();
      o.nrx=0;nch.addEventListener('characteristicvaluechanged',e=>{const bytes=Array.from(new Uint8Array(e.target.value.buffer));if(++o.nrx<=2)log(`  ответ ленты ${i+1}:`,bytes.map(x=>x.toString(16).padStart(2,'0')).join(' '));o.rx.push(...bytes);parseState(i,bytes);parseCfg(i);});
      log(`  лента ${i+1}: уведомления включены`);
    }catch(e){log(`  лента ${i+1}: уведомления не включились:`,e.message);}
  }catch(e){log(`Лента ${i+1}:`,e.message);}
}
$('#c0').onclick=()=>connectBle(0);$('#c1').onclick=()=>connectBle(1);
function releaseAll(why){outs.forEach((o,i)=>{o.want=false;o.chr=null;try{if(o.dev&&o.dev.gatt.connected){o.dev.gatt.disconnect();if(why)log(`Лента ${i+1}: отпустил (${why}).`);}}catch(e){}});}
$('#bleOff').onclick=()=>{releaseAll('кнопка');$('#c0').textContent='Лента 1';$('#c1').textContent='Лента 2';};
// закрыли вкладку или ушли со страницы — сразу отпускаем контроллеры, чтобы их видели другие
addEventListener('pagehide',()=>releaseAll());
let seq=0;
/* ответ контроллера: {"code":0,"payload":"81A3..."}; в 81-кадре байты 11-12 = число точек */
function parseState(i,bytes){
  try{const txt=String.fromCharCode(...bytes.slice(8));const m=txt.match(/"payload":"([0-9A-Fa-f]+)"/);if(!m)return;
    let b=m[1].match(/../g).map(x=>parseInt(x,16));if(b[0]===0&&b[1]===0x63)b=b.slice(1);
    if(b[0]===0x63&&b.length>=9){const o=outs[i];o.cfg=b;o.cfgPts=(b[1]<<8)+b[2];o.cfgSeg=(b[3]<<8)+b[4];
      log(`  лента ${i+1}: настройки ленты — точек ${o.cfgPts}, сегментов ${o.cfgSeg}, всего светодиодов ${o.cfgPts*o.cfgSeg}, микросхема №${b[5]}, порядок цветов №${b[6]}`);
      if(o.cfgSeg>1)log(`  ВНИМАНИЕ: картинка из ${o.cfgPts} точек повторяется ${o.cfgSeg} раз по ленте. Нажмите «Настроить ленты: каждая точка отдельно».`);}
    if(b[0]===0x81&&b.length>=13){const o=outs[i],n=(b[11]<<8)+b[12];
      if(!o.model){o.model=b[1];log(`  лента ${i+1}: модель 0x${b[1].toString(16).toUpperCase()}, точек ${n}`);}
      if(o.mode!==b[3]){o.mode=b[3];log(`  лента ${i+1}: режим контроллера 0x${b[3].toString(16)} (${b[3]===0x61?'один цвет':'другой'}), байты ${b.slice(2,11).map(x=>x.toString(16).padStart(2,'0')).join(' ')}`);}
      if(n>0&&n<=2048&&o.pixels!==n){o.pixels=n;}}
  }catch(e){}
}
function parseCfg(i){const o=outs[i],b=o.rx;if(b.length>400)b.splice(0,b.length-400);
  for(let k=10;k+5<b.length;k++){if(b[k]===0&&b[k+1]===0x63&&b[0]!==undefined){const px=(b[k+2]<<8)+b[k+3];if(px>0&&px<=2048){o.pixels=px;o.segs=b[k+5];log(`  лента ${i+1}: пикселей в сегменте ${px}, сегментов ${b[k+5]}`);b.length=0;return;}}}}
const sumb=a=>a.reduce((x,y)=>x+y,0)&255;
const wrap=P=>{const l=P.length;return Uint8Array.of(0,(seq=(seq+1)&255),0x80,0,0,l,l+1,...P);};
function hsv(r,g,b){r/=255;g/=255;b/=255;const mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn;let h=0;
  if(d){h=mx===r?((g-b)/d)%6:mx===g?(b-r)/d+2:(r-g)/d+4;h*=60;if(h<0)h+=360;}
  return[Math.round(h),Math.round(mx?d/mx*100:0),Math.round(mx*100)];}
const cls=(a)=>Uint8Array.from([...a,sumb(a)]);
/* Zengge LEDnetWF A3 (адресуемые SPI-ленты): формат из открытой библиотеки flux_led */
const withSum=a=>[...a,sumb(a)];
function outer(inner){const m=[0xb0,0xb1,0xb2,0xb3,0,1,1,(seq=(seq+1)%255,seq-1<0?254:seq-1),(inner.length>>8)&255,inner.length&255,...inner];m.push(sumb(m));return Uint8Array.from(m);}
/* транспорт BLE у LEDnetWF: 00 seq 80 00 00 len len+1 type payload (type 0x0a — запрос, 0x0b — команда) */
const tr=(type,P)=>Uint8Array.from([0,(seq=(seq+1)%255),0x80,0,0,P.length,P.length+1,type,...P]);
const btInit=()=>tr(0x0a,[0x81,0x8a,0x8b,0x96]);
const btPower=()=>tr(0x0b,[0x71,0x23,0x0f,0xa3]);
const a3Power=()=>outer(withSum([0x71,0x23,0x0f]));
const a3Color=(r,g,b)=>outer(withSum([0x41,1,r,g,b,0,0,0,0x60,0xff,0,0]));
const a3Query=()=>outer(withSum([0x63,0x12,0x21,0x0f]));
const btCfgQuery=()=>tr(0x0a,withSum([0x63,0x12,0x21,0xf0]));
function a3Zones(list,points){ // list: [[r,g,b],...] -> points цветов по ленте
  const body=[0x59,((9+points*3)>>8)&255,(9+points*3)&255];
  const size=Math.max(1,Math.floor(points/list.length));let rem=points,last=list[0];
  for(const c of list){for(let k=0;k<size&&rem>0;k++){body.push(c[0],c[1],c[2]);rem--;}last=c;}
  while(rem>0){body.push(last[0],last[1],last[2]);rem--;}
  body.push(0,0x1e,1,0x64,0);return outer(withSum(body));
}
const classicPow=[0x71,0x23,0x0f];
// варианты команд для контроллеров LEDnetWF (Zengge): какой сработает, подбираем кнопкой
const CAND=[
 {id:'bt3b',label:'LEDnetWF BLE: 3B HSV',pow:()=>[btPower()],col:(r,g,b)=>{const[h,s,v]=hsv(r,g,b);return[tr(0x0b,[0x3b,0xa1,Math.round(h/2),s,v,0,0,0,0,0,0,0,0])];}},
 {id:'bt41',label:'LEDnetWF BLE: 41 (адресуемая лента)',pow:()=>[btPower()],col:(r,g,b)=>[tr(0x0b,withSum([0x41,1,r,g,b,0,0,0,0x60,0xff,0,0]))]},
 {id:'bt3bc',label:'LEDnetWF BLE: 3B HSV + сумма',pow:()=>[btPower()],col:(r,g,b)=>{const[h,s,v]=hsv(r,g,b);return[tr(0x0b,withSum([0x3b,0xa1,Math.round(h/2),s,v,0,0,0,0,0,0,0]))];}},
 {id:'bt3bh',label:'LEDnetWF BLE: 3B HSV (оттенок 0–255)',pow:()=>[btPower()],col:(r,g,b)=>{const[h,s,v]=hsv(r,g,b);return[tr(0x0b,[0x3b,0xa1,Math.round(h/360*255),s,v,0,0,0,0,0,0,0,0])];}},
 {id:'bt31',label:'LEDnetWF BLE: 31 RGB',pow:()=>[btPower()],col:(r,g,b)=>[tr(0x0b,withSum([0x31,r,g,b,0,0,0xf0,0x0f]))]},
 {id:'a3',label:'LEDnetWF A3 (протокол Zengge)',pow:()=>[a3Power()],col:(r,g,b)=>[a3Color(r,g,b)]},
 {id:'wf3b',label:'LEDnetWF 0x3B (HSV)',pow:()=>[wrap([0x0b,...classicPow,sumb(classicPow)])],col:(r,g,b)=>{const[h,s,v]=hsv(r,g,b);const P=[0x0b,0x3b,0xa1,Math.round(h/2),s,v,0,0,0,0,0,0];P.push(sumb(P));return[wrap(P)];}},
 {id:'wf31',label:'LEDnetWF обёртка + 0x31',pow:()=>[wrap([0x0b,...classicPow,sumb(classicPow)])],col:(r,g,b)=>{const c=[0x31,r,g,b,0,0xf0,0x0f];return[wrap([0x0b,...c,sumb(c)])];}},
 {id:'wf31b',label:'LEDnetWF обёртка без 0x0B',pow:()=>[wrap([...classicPow,sumb(classicPow)])],col:(r,g,b)=>{const c=[0x31,r,g,b,0,0xf0,0x0f];return[wrap([...c,sumb(c)])];}},
 {id:'raw31',label:'Классика 0x31 (8 байт)',pow:()=>[cls(classicPow)],col:(r,g,b)=>[cls([0x31,r,g,b,0,0xf0,0x0f])]},
 {id:'raw31x',label:'Классика 0x31 (9 байт)',pow:()=>[cls(classicPow)],col:(r,g,b)=>[cls([0x31,r,g,b,0,0,0xf0,0x0f])]},
 {id:'triones',label:'Triones 0x56',pow:()=>[Uint8Array.of(0xcc,0x23,0x33)],col:(r,g,b)=>[Uint8Array.of(0x56,r,g,b,0,0xf0,0xaa)]},
 {id:'elk',label:'ELK-BLEDOM 0x7E',pow:()=>[Uint8Array.of(0x7e,0x04,0x04,0x01,0xff,0x00,0xef)],col:(r,g,b)=>[Uint8Array.of(0x7e,0x07,0x05,0x03,r,g,b,0x10,0xef)]},
];
function curCand(){
  const p=$('#proto').value;
  if(p==='raw'){return{pow:()=>[],col:(r,g,b)=>{const t=$('#rawTpl').value.replace(/\s/g,'').toLowerCase(),h=n=>n.toString(16).padStart(2,'0');
    const a=t.replace(/rr/g,h(r)).replace(/gg/g,h(g)).replace(/bb/g,h(b)).match(/../g)||[];return[Uint8Array.from(a.map(x=>parseInt(x,16)||0))];}};}
  return CAND.find(c=>c.id===(p==='auto'?'bt3b':p))||CAND[0];
}
$('#proto').innerHTML='<option value="auto">Авто</option>'+CAND.map(c=>`<option value="${c.id}">${c.label}</option>`).join('')+'<option value="raw">Свой шаблон (hex)</option>';
/* все записи в одну ленту идут строго по очереди: иначе «GATT operation already in progress» */
function writeAll(o,pk,resp){const run=()=>writeRaw(o,pk,resp);const p=(o.q||Promise.resolve()).then(run,run);o.q=p.catch(()=>{});return p;}
async function writeRaw(o,pk,resp){
  for(let k=0;k<pk.length;k++){const d=pk[k];
    // длинный кадр: части без подтверждения, последнюю — с подтверждением (так не копится очередь)
    try{if(resp&&k===pk.length-1&&o.chr.properties.write)await o.chr.writeValueWithResponse(d);else if(o.chr.properties.writeWithoutResponse)await o.chr.writeValueWithoutResponse(d);else await o.chr.writeValue(d);}catch(e){o.last='';throw e;}
  }
}
/* длинная команда -> пакеты транспорта LEDnetWF (как в приложении ZENGGE):
   один пакет: 00 SS 80 00 TH TL (n+1) 0B data
   несколько:  40 SS 00 00 TH TL (max-7) 0B data… / 40 SS IH IL LL data… (последний с флагом 0x8000) */
function segPackets(P,type){
  const max=+$('#seg').value||180,total=P.length;seq=(seq+1)&255;const s=seq;
  if(total<=max-8)return[Uint8Array.from([0,s,0x80,0,(total>>8)&255,total&255,(total+1)&255,type,...P])];
  const first=max-8,out=[Uint8Array.from([0x40,s,0,0,(total>>8)&255,total&255,(first+1)&255,type,...P.slice(0,first)])];
  const step=max-5,offs=[];for(let k=first;k<total;k+=step)offs.push(k);
  offs.forEach((st,ix)=>{const c=P.slice(st,st+step),fr=(ix+1)|(ix===offs.length-1?0x8000:0);out.push(Uint8Array.from([0x40,s,fr>>8,fr&255,c.length,...c]));});
  return out;
}
/* картинка по всем точкам ленты (A3 «static colourful»): 59 LH LL {R G B}×N NH NL режим скорость направление сумма */
function frame59(list,mode=1,speed=100,dir=1){
  list=list.slice();limitCurrent([list]);
  const n=list.length,len=3*n+9,P=[0x59,(len>>8)&255,len&255];
  for(const c of list)P.push(c[0]&255,c[1]&255,c[2]&255);
  P.push((n>>8)&255,n&255,mode,speed,dir);P.push(sumb(P));
  return segPackets(P,0x0b);
}
function sendBle(i,rgb){
  const o=outs[i];if(!o.chr||o.busy)return;
  const key=rgb.join();if(key===o.last)return;o.last=key;o.busy=true;
  writeAll(o,curCand().col(...rgb)).catch(()=>{}).finally(()=>o.busy=false);
}
async function powerOn(){for(const o of outs){if(o.chr){try{await writeAll(o,curCand().pow());}catch(e){}}}}
/* подбор команды: перебираем варианты, человек говорит, какой сработал */
let probe=null;
$('#probe').onclick=async()=>{
  if(!outs[0].chr&&!outs[1].chr){log('Сначала подключите ленты кнопками «Лента 1» и «Лента 2».');return;}
  if(probe){probe.stop=true;return;}
  probe={stop:false,hit:false};$('#probe').textContent='Подбираю… (нажмите, чтобы остановить)';$('#probeOk').style.display='block';
  for(const c of CAND){
    if(probe.stop)break;
    $('#probeInfo').textContent=`Вариант «${c.label}»: смотрите на ленты. Если горят красным, нажмите «ЗАГОРЕЛОСЬ».`;
    log('Проба команды:',c.label);
    probe.cur=c;
    for(const o of outs){if(o.chr){o.last='';try{await writeAll(o,c.pow());await new Promise(r=>setTimeout(r,150));await writeAll(o,c.col(255,0,0));}catch(e){log('  ошибка записи:',e.message);}}}
    for(let k=0;k<40&&!probe.stop;k++)await new Promise(r=>setTimeout(r,100));
    if(probe.hit)break;
  }
  $('#probeOk').style.display='none';
  if(!probe.hit){$('#probeInfo').textContent='Ни один вариант не сработал. Нажмите «Скопировать журнал» и пришлите мне.';log('Подбор: ни один вариант не сработал.');}
  $('#probe').textContent='Подобрать команду для лент';probe=null;
};
$('#probeOk').onclick=()=>{if(!probe)return;probe.hit=true;probe.stop=true;const id=probe.cur.id;$('#proto').value=id;$('#proto').dispatchEvent(new Event('input'));
  $('#probeInfo').textContent='Запомнил: '+probe.cur.label+'. Теперь нажмите «Тест цветов».';log('Сработал вариант:',probe.cur.id,probe.cur.label);};
function pointsFor(i){const v=+$('#pts').value;return v>0?v:(outs[i].pixels||30);}
function sendPix(i,list){
  const o=outs[i];if(!o.chr||o.busy)return;
  const key=list.map(c=>c.join()).join('|');if(key===o.last)return;o.last=key;o.busy=true;
  writeAll(o,frame59(list),$('#wmode').value==='resp').then(()=>{o.nOk=(o.nOk||0)+1;}).catch(e=>{o.nErr=(o.nErr||0)+1;if(o.nErr<=3)log(`лента ${i+1}: ошибка кадра:`,e.message);}).finally(()=>o.busy=false);
}
setInterval(()=>{outs.forEach((o,i)=>{if(o.chr&&(o.nOk||o.nErr)){log(`лента ${i+1}: за 5 с кадров ${o.nOk||0}, ошибок ${o.nErr||0}`);o.nOk=0;o.nErr=0;}});},5000);
let pixHold=false; // во время пиксельных тестов главный цикл не пишет
async function pixTest(frames,ms){pixHold=true;try{for(const fr of frames){for(let i=0;i<2;i++){const o=outs[i];if(o.chr){o.last='';try{await writeAll(o,frame59(fr(i,pointsFor(i))),true);}catch(e){log('ошибка:',e.message);}}}await new Promise(r=>setTimeout(r,ms));}}finally{pixHold=false;outs.forEach(o=>o.last='');}}
$('#testFlash').onclick=async()=>{log('Тест вспышек: 8 раз полная яркость / полная темнота.');const A=[255,140,0],K=[0,0,0];const fr=[];for(let k=0;k<16;k++)fr.push((i,P)=>new Array(P).fill(k%2?K:A));await pixTest(fr,300);log('Тест вспышек закончен. Были чёткие вспышки до полной темноты?');};
$('#testHalf').onclick=async()=>{log('Тест половин: на каждой ленте первая половина красная, вторая синяя, 1-я точка белая.');await pixTest([(i,P)=>Array.from({length:P},(_,k)=>k===0?[255,255,255]:k<P/2?[255,0,0]:[0,0,255])],4000);log('Сколько раз чередуются красный и синий по одной ленте? Одна красная и одна синяя часть, или много?');};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let diagRun=false;
$('#diag').onclick=async()=>{
  if(diagRun){log('Диагностика уже идёт, дождитесь конца.');return;}
  const act=outs.filter(o=>o.chr);if(!act.length){log('Сначала подключите ленты.');return;}
  diagRun=true;pixHold=true;
  try{
    log('=== ДИАГНОСТИКА ===');
    for(const o of act){o.cfg=null;await writeAll(o,[btCfgQuery()]);await sleep(500);await writeAll(o,[btInit()]);await sleep(500);}
    for(let i=0;i<2;i++){const o=outs[i];if(!o.chr)continue;log(`лента ${i+1}: модель 0x${(o.model||0).toString(16)}, точек в кадре ${pointsFor(i)}`+(o.cfg?'':' (настройки лента не прислала)'));}
    // скорость: 30 кадров подряд
    for(let i=0;i<2;i++){const o=outs[i];if(!o.chr)continue;const P=pointsFor(i);let ok=0;const t0=performance.now();
      for(let k=0;k<30;k++){const v=k%2?255:0;try{await writeAll(o,frame59(new Array(P).fill([v,0,0])),true);ok++;}catch(e){}}
      const dt=(performance.now()-t0)/1000;log(`лента ${i+1}: скорость — ${ok} кадров по ${P} точек за ${dt.toFixed(1)} с = ${(ok/dt).toFixed(1)} кадров в секунду`);}
    log('Сейчас: красный плавно от темноты до полной яркости (5 с). Смотрите, видно ли плавное нарастание.');
    for(let k=0;k<=25;k++){const v=Math.round(255*Math.pow(k/25,2));for(const o of act){o.last='';try{await writeAll(o,frame59(new Array(pointsFor(outs.indexOf(o))).fill([v,0,0])),true);}catch(e){}}await sleep(200);}
    const SW=[['чистый красный',[255,0,0]],['рубиново-оранжевый',[255,25,0]],['огненно-оранжевый',[255,60,0]],['янтарный',[255,100,0]],['жёлтый (как в «насыщенной» палитре)',[255,170,0]],['жёлтый поглубже',[255,120,0]]];
    for(const [nm,c] of SW){log('Цвет: '+nm+' ('+c.join(',')+')');for(const o of act){try{await writeAll(o,frame59(new Array(pointsFor(outs.indexOf(o))).fill(c)),true);}catch(e){}}await sleep(2500);}
    log('Сейчас: бегущая комета по каждой ленте (5 с).');
    for(let k=0;k<50;k++){for(let i=0;i<2;i++){const o=outs[i];if(!o.chr)continue;const P=pointsFor(i),h=Math.round(k/50*P*2)%P,list=[];for(let q=0;q<P;q++){const d=(h-q+P)%P;list.push(d<P/8?[255,Math.round(60*(1-d/(P/8))),0].map(x=>Math.round(x*(1-d/(P/8)))):[0,0,0]);}try{await writeAll(o,frame59(list),true);}catch(e){}}await sleep(100);}
    log('=== ДИАГНОСТИКА ЗАКОНЧЕНА. Скопируйте журнал и напишите: было ли плавное нарастание красного, какие цвета понравились, была ли видна одна комета. ===');
  }finally{pixHold=false;diagRun=false;outs.forEach(o=>o.last='');}
};
$('#fixCfg').onclick=async()=>{
  for(let i=0;i<2;i++){const o=outs[i];if(!o.chr)continue;
    if(!o.cfg){await writeAll(o,[btCfgQuery()]);await sleep(800);}
    if(!o.cfg){log(`лента ${i+1}: не получил её настройки, менять не буду. Поставьте в ZENGGE points ${'=' } 300, segments = 1.`);continue;}
    const total=Math.min(2048,Math.max(1,o.cfgPts*o.cfgSeg)),P=Math.min(total,+$('#fixPts').value||total);
    const c=o.cfg,cmd=[0x62,(P>>8)&255,P&255,0,1,c[5],c[6],c[7]||30,c[8]||10,0xf0];
    log(`лента ${i+1}: ставлю ${P} точек × 1 сегмент (микросхема и порядок цветов прежние)`);
    try{await writeAll(o,[tr(0x0b,withSum(cmd))]);await sleep(800);o.cfg=null;await writeAll(o,[btCfgQuery()]);await sleep(500);await writeAll(o,[btInit()]);}catch(e){log('ошибка:',e.message);}
  }
  log('Готово. Если лента пишет «точек 300, сегментов 1», запускайте «Тест: половины ленты».');
};
let force=null; // тестовые цвета
async function runTest(seq){
  for(const c of seq){force=c;await new Promise(r=>setTimeout(r,1200));}
  force=null;
}
$('#testCol').onclick=()=>runTest([[[255,0,0],[255,0,0]],[[0,255,0],[0,255,0]],[[0,0,255],[0,0,255]],[[0,0,0],[0,0,0]]]);
$('#testZones').onclick=async()=>{
  const sw=[];for(let i=0;i<2;i++)sw.push(i);
  log('Тест по пикселям: точек',pointsFor(0),'и',pointsFor(1));for(let rep=0;rep<24;rep++){
    for(const i of sw){const P=pointsFor(i),list=[];for(let k=0;k<P;k++){const on=Math.abs(k-((rep*P/24)|0))<Math.max(1,P/20);list.push(on?[255,40,0]:[0,0,40]);}
      const o=outs[i];if(o.chr){o.last='';try{await writeAll(o,frame59(list));}catch(e){log('ошибка записи кадра:',e.message);}}}
    await new Promise(r=>setTimeout(r,250));
  }
  log('Тест по пикселям закончен. Бегала красная точка по синему фону? Если нет, напишите, что видели.');
};
$('#testDir').onclick=()=>runTest([[[255,0,0],[0,0,255]],[[0,0,0],[0,0,0]]]);
$('#copyLog').onclick=async()=>{try{await navigator.clipboard.writeText(logEl.textContent);log('Журнал скопирован.');}catch(e){log('Не удалось скопировать: выделите текст журнала вручную.');}};

/* ---------- настройки: сохранение ---------- */
const SET=['lead','bri','swap','rev','off','proto','rawTpl','outmode3','seg','pts','fps','wmode','ledpal','fixPts','amps'];
try{const s=JSON.parse(localStorage.tfset||'{}');SET.forEach(k=>{if(s[k]!==undefined)$('#'+k).value=s[k];});}catch(e){}
function syncLabels(){$('#leadV').textContent=$('#lead').value;$('#briV').textContent=$('#bri').value;$('#offV').textContent=$('#off').value;$('#fpsV').textContent=$('#fps').value;}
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
/* кольцо из n0+n1 точек: первая половина — лента 1 (или 2 при «поменять»), вторая — другая */
function ringToPix(t,bri){
  const sw=$('#swap').value==='1',n=[pointsFor(sw?1:0),pointsFor(sw?0:1)],R=n[0]+n[1];
  const pal=$('#ledpal').value;if(pal!=='vivid')TFShow.setStyle(pal);const f=TFShow.frame(t,R).rgb;if(pal!=='vivid')TFShow.setStyle('vivid');const rev=$('#rev').value==='1',sh=Math.round($('#off').value/360*R);
  const zs=[new Array(n[0]),new Array(n[1])];
  for(let i=0;i<R;i++){
    let j=rev?R-1-i:i;j=(j+sh)%R;
    const z=j<n[0]?0:1,k=z?j-n[0]:j;
    zs[z][k]=[Math.round(clamp(f[i*3]*bri,0,255)),Math.round(clamp(f[i*3+1]*bri,0,255)),Math.round(clamp(f[i*3+2]*bri,0,255))];
  }
  limitCurrent(zs);
  return sw?[zs[1],zs[0]]:zs;
}
/* ограничение тока: WS2812B берёт до ~20 мА на каждый канал при 255. Повербанк даёт около 2–3 А,
   поэтому кадр, который потянет больше заданного, приглушаем целиком (форма картинки остаётся) */
function limitCurrent(zs){
  const A=+$('#amps').value||0;if(!A)return;
  for(const z of zs){let sum=0;for(const c of z)if(c)sum+=c[0]+c[1]+c[2];
    const amps=sum/255*0.02+z.length*0.001;
    if(amps>A){const k=Math.max(0,(A-z.length*0.001))/(amps-z.length*0.001);for(let q=0;q<z.length;q++){const c=z[q];if(c)z[q]=[Math.round(c[0]*k),Math.round(c[1]*k),Math.round(c[2]*k)];}}}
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
  const pix=$('#outmode3').value==='pix'&&!force&&['bt3b','auto'].includes($('#proto').value);
  if(pixHold){}
  else if(pix){
    if(now-lastSend>1000/(+$('#fps').value||20)){lastSend=now;
      const zs=(S.armed&&S.locked&&t>=0)?ringToPix(Math.min(t,END),bri):[0,1].map(i=>new Array(pointsFor(i)).fill([0,0,0]));
      zs.forEach((z,i)=>sendPix(i,z));}
  }else if(now-lastSend>40){lastSend=now;zc.forEach((c,i)=>sendBle(i,c));}
  window.__tf={zc,t,locked:S.locked};
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
log('Версия 13. Трек и сценарий уже внутри приложения.');
