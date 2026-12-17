// Сборка: app/index.src.html + dsp.js + main.js + show/engine.js + track.json + признаки трека -> ../index.html
const fs=require('fs'),cp=require('child_process'),vm=require('vm'),path=require('path');
const root=path.join(__dirname,'..');
const mp3=process.argv[2];
const dsp=fs.readFileSync(path.join(__dirname,'dsp.js'),'utf8');
let featB64;
const cache=path.join(__dirname,'feat.b64.json');
if(mp3){
  const raw=cp.execFileSync('ffmpeg',['-v','error','-i',mp3,'-ac','1','-ar','22050','-f','f32le','-'],{maxBuffer:1<<30});
  const x=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4);
  const ctx=vm.createContext({Math,Float32Array,Uint16Array,out:null});
  vm.runInContext(dsp+';this.api={N,NB,HOPS,feat};',ctx);
  const {N,NB,HOPS,feat}=ctx.api,hop=Math.round(22050*HOPS),T=Math.floor((x.length-N)/hop);
  const F=new Float32Array(T*NB);for(let t=0;t<T;t++)feat(x,t*hop,F,t*NB);
  let mn=1e9,mx=-1e9;for(const v of F){if(v<mn)mn=v;if(v>mx)mx=v;}
  const q=Buffer.alloc(T*NB);for(let i=0;i<F.length;i++)q[i]=Math.round((F[i]-mn)/(mx-mn)*255);
  featB64={T,mn,mx,b64:q.toString('base64'),dur:x.length/22050};
  fs.writeFileSync(cache,JSON.stringify(featB64));
}else featB64=JSON.parse(fs.readFileSync(cache,'utf8'));
const src=fs.readFileSync(path.join(__dirname,'index.src.html'),'utf8');
const rep=(s,k,v)=>{if(!s.includes(k))throw new Error('нет '+k);return s.split(k).join(v);};
let out=src;
out=rep(out,'/*DSP*/',dsp);
out=rep(out,'/*ENGINE*/',fs.readFileSync(path.join(root,'show/engine.js'),'utf8'));
out=rep(out,'/*TRACKJSON*/',fs.readFileSync(path.join(root,'show/track.json'),'utf8'));
out=rep(out,'/*FEAT*/',JSON.stringify({T:featB64.T,mn:featB64.mn,mx:featB64.mx,b64:featB64.b64}));
out=rep(out,'/*MAIN*/',fs.readFileSync(path.join(__dirname,'main.js'),'utf8'));
fs.writeFileSync(path.join(root,'index.html'),out);
console.log('index.html',out.length,'байт; кадров',featB64.T);
