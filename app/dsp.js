/* ---------- спектр ---------- */
const N=2048,NB=24,HOPS=0.05,SR=22050;
const win=new Float32Array(N);for(let i=0;i<N;i++)win[i]=.5-.5*Math.cos(2*Math.PI*i/(N-1));
const cosT=new Float32Array(N/2),sinT=new Float32Array(N/2);
for(let i=0;i<N/2;i++){cosT[i]=Math.cos(2*Math.PI*i/N);sinT[i]=-Math.sin(2*Math.PI*i/N);}
const rev=new Uint16Array(N);for(let i=0,b=Math.log2(N);i<N;i++){let r=0;for(let k=0;k<b;k++)if(i>>k&1)r|=1<<(b-1-k);rev[i]=r;}
const re=new Float32Array(N),im=new Float32Array(N);
function fft(){
  for(let i=0;i<N;i++){const j=rev[i];if(j>i){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}
  for(let s=2;s<=N;s<<=1){const h=s>>1,st=N/s;
    for(let i=0;i<N;i+=s)for(let k=0;k<h;k++){
      const c=cosT[k*st],sn=sinT[k*st],a=i+k,b=a+h;
      const tr=re[b]*c-im[b]*sn,ti=re[b]*sn+im[b]*c;
      re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;}}
}
let bands=null;
function setupBands(sr){
  const lo=40,hi=Math.min(10000,sr/2*.95);bands=[];
  for(let k=0;k<NB;k++){
    const e0=lo*Math.pow(hi/lo,k/NB)*N/sr,e1=lo*Math.pow(hi/lo,(k+1)/NB)*N/sr;
    const a=Math.max(1,Math.floor(e0)),b=Math.max(a,Math.floor(e1)-1);bands.push([a,b]);}
}
function feat(src,off,out,o2){
  for(let i=0;i<N;i++){re[i]=src[off+i]*win[i];im[i]=0;}
  fft();
  for(let b=0;b<NB;b++){const [a,z]=bands[b];let e=0;
    for(let k=a;k<=z;k++)e+=re[k]*re[k]+im[k]*im[k];
    out[o2+b]=10*Math.log10(e/(z-a+1)+1e-9);}
  let mx=-1e9;for(let b=0;b<NB;b++)if(out[o2+b]>mx)mx=out[o2+b];
  for(let b=0;b<NB;b++)if(out[o2+b]<mx-40)out[o2+b]=mx-40;
}
setupBands(SR);
