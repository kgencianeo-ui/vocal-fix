// Heavy DSP runs here so the phone UI never freezes.
self.onmessage=e=>{
const {x:src,sr,key,scale,str,spd,gt}=e.data;
const transpose=Number.isFinite(e.data.transpose)?e.data.transpose:0;
const x=Float32Array.from(src),N=x.length;
// 1) noise gate
let env=0;const thr=.004+gt*.02;
for(let i=0;i<N;i++){const a=Math.abs(x[i]);env+=(a-env)*(a>env?.01:.0006);
 const g=env>thr?1:Math.max(0,env/thr);x[i]*=g*g+(1-gt)*(1-g*g)}
// 2) pitch detection on a 2x-decimated copy (4x faster)
const M=N>>1,xd=new Float32Array(M),s2=sr/2;
for(let i=0;i<M;i++)xd[i]=(x[2*i]+x[2*i+1])/2;
const F=768,Hd=512,H=1024,minL=Math.floor(s2/800),maxL=Math.floor(s2/80);
const nf=Math.max(1,Math.floor((M-F)/Hd)+1);
function detect(s){let e0=0;for(let j=0;j<F;j++)e0+=xd[s+j]*xd[s+j];
 if(Math.sqrt(e0/F)<.012)return 0;
 const L=F-maxL,c=new Float32Array(maxL+2);let best=0;
 for(let lag=minL;lag<=maxL;lag++){let a=0,b=0,d=0;
  for(let j=0;j<L;j++){const p=xd[s+j],q=xd[s+j+lag];a+=p*q;b+=p*p;d+=q*q}
  c[lag]=a/Math.sqrt(b*d+1e-9);if(c[lag]>best)best=c[lag]}
 if(best<.6)return 0;
 for(let lag=minL+1;lag<maxL;lag++)if(c[lag]>=.9*best&&c[lag]>=c[lag-1]&&c[lag]>=c[lag+1])return s2/lag;
 return 0}
const R=new Float32Array(nf+1).fill(1),mo=[],mc=[];let r=1;
for(let i=0;i<nf;i++){
 const f=i*Hd+F<=M?detect(i*Hd):0;let rt=Math.pow(2,transpose/12);
 if(f){const m=69+12*Math.log2(f/440);let t=Math.round(m),bd=99;
  for(let c=Math.round(m)-6;c<=Math.round(m)+6;c++)
   if(scale.includes(((c-key)%12+12)%12)&&Math.abs(c-m)<bd){bd=Math.abs(c-m);t=c}
  rt=Math.pow(2,(transpose+str*(t-m))/12);mo.push(m);mc.push(m+transpose+str*(t-m))}
 else{mo.push(NaN);mc.push(NaN)}
 r+=(rt-r)*spd;R[i]=r;
 if(i%40===0)self.postMessage({p:i/nf*.7})}
R[nf]=r;
// 3) pitch shift: two crossfading delay taps
const W=2048,y=new Float32Array(N);let d=0;
const rd=(p)=>{if(p<0)return 0;const i=p|0,f=p-i;return x[i]*(1-f)+(x[i+1]||0)*f};
for(let n=0;n<N;n++){
 const p=n/H,i=Math.min(p|0,nf-1),fr=p-i,rr=R[i]+(R[i+1]-R[i])*fr;
 d+=1-rr;if(d<0)d+=W;if(d>=W)d-=W;
 const d2=(d+W/2)%W,g1=1-Math.abs(2*d/W-1);
 y[n]=g1*rd(n-d)+(1-g1)*rd(n-d2);
 if(n%200000===0)self.postMessage({p:.7+n/N*.3})}
self.postMessage({done:true,y,mo,mc},[y.buffer]);
};
