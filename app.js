'use strict';
const $=id=>document.getElementById(id);
const NN=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
NN.forEach((n,i)=>$('key').add(new Option(n+' key',i)));
const SC={maj:[0,2,4,5,7,9,11],min:[0,2,3,5,7,8,10],chr:[0,1,2,3,4,5,6,7,8,9,10,11]};
const MAX=45,sl=['strength','speed','gate','verb'];
let ctx,orig,sr,mr,chunks=[],stream,timer,meterFrame,meterSource,busy=false,outBlob;
const say=t=>$('st').textContent=t;
const lab=()=>sl.forEach((s,i)=>$('v'+(i+1)).textContent=Math.round($(s).value*100)+'%');
sl.forEach(s=>$(s).oninput=lab);lab();
$('pre').onclick=e=>{const b=e.target.closest('button');if(!b)return;
 [...$('pre').children].forEach(c=>c.classList.toggle('on',c===b));
 b.dataset.p.split(',').forEach((v,i)=>$(sl[i]).value=v);lab()};

// iOS needs the AudioContext created/resumed inside a tap
function ensure(){ctx=ctx||new(window.AudioContext||window.webkitAudioContext)();if(ctx.state==='suspended')ctx.resume();return ctx}
const decode=ab=>new Promise((ok,no)=>ensure().decodeAudioData(ab,ok,no));

async function load(ab){
 try{const b=await decode(ab);sr=b.sampleRate;
  const n=Math.min(b.length,sr*MAX),m=new Float32Array(n);
  for(let c=0;c<b.numberOfChannels;c++){const d=b.getChannelData(c);for(let i=0;i<n;i++)m[i]+=d[i]/b.numberOfChannels}
  let sum=0,peak=0;for(let i=0;i<n;i++){sum+=m[i];if(Math.abs(m[i])>peak)peak=Math.abs(m[i])}
  const dc=sum/n;for(let i=0;i<n;i++)m[i]-=dc;
  peak=0;for(let i=0;i<n;i++)if(Math.abs(m[i])>peak)peak=Math.abs(m[i]);
  if(peak>0){const gain=Math.min(4,.8/peak);for(let i=0;i<n;i++)m[i]*=gain}
  orig=m;$('a1').src=URL.createObjectURL(wav(orig,sr));$('a1').hidden=false;$('go').disabled=false;
  say('Loaded '+(n/sr).toFixed(1)+'s'+(b.length>n?' (trimmed to '+MAX+'s)':'')+'. Tap “Fix my voice”.')
 }catch(e){say('Couldn’t read that audio. Try MP3/WAV for uploads, or re-record with a closer microphone.')}}

$('up').onclick=()=>{ensure();$('file').click()};
$('file').onchange=async e=>{const f=e.target.files[0];if(f){say('Reading file…');load(await f.arrayBuffer())}e.target.value=''};

$('rec').onclick=async()=>{
 ensure();
 if(mr&&mr.state==='recording'){mr.stop();return}
 if(!navigator.mediaDevices||!window.MediaRecorder){say('Recording isn’t supported here. Use Upload instead.');return}
 if(!window.isSecureContext){say('Microphone access requires HTTPS or localhost. Open this app through a secure URL, or use Upload.');return}
 try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false})}
 catch(e){
  const msg=e&&e.name==='NotAllowedError'?'Mic blocked. Allow Microphone access in the browser address-bar settings, then retry.'
   :e&&e.name==='NotFoundError'?'No microphone found. Connect one or choose Upload.'
   :e&&e.name==='NotReadableError'?'The microphone is busy. Close other apps using it, then retry.'
   :'Couldn’t start the microphone: '+(e&&e.message?e.message:'unknown error');
  say(msg);return
 }
 const mt=['audio/webm;codecs=opus','audio/mp4','audio/webm','audio/ogg'].find(t=>MediaRecorder.isTypeSupported(t));
 chunks=[];mr=new MediaRecorder(stream,mt?{mimeType:mt}:undefined);
 mr.ondataavailable=e=>e.data.size&&chunks.push(e.data);
 mr.onstop=async()=>{clearInterval(timer);stream.getTracks().forEach(t=>t.stop());
  if(meterFrame)cancelAnimationFrame(meterFrame);meterFrame=null;if(meterSource){meterSource.disconnect();meterSource=null}
  $('meter').hidden=true;$('rec').textContent='● Record';$('rec').classList.remove('rec');
  if(!chunks.length){say('No audio was captured. Speak closer to the microphone and retry.');return}
  say('Processing recording…');const type=mr.mimeType||chunks[0].type||'audio/webm';
  try{await load(await new Blob(chunks,{type}).arrayBuffer())}catch(e){say('Couldn’t decode this recording. Try Upload or re-record in a different browser.')}};
 mr.onerror=()=>{say('Recording stopped unexpectedly. Please retry.');if(mr.state==='recording')mr.stop()};
 mr.start(250);const t0=Date.now();
 $('rec').textContent='■ Stop';$('rec').classList.add('rec');
 $('meter').hidden=false;
 try{const ac=ensure();await ac.resume();meterSource=ac.createMediaStreamSource(stream);const analyser=ac.createAnalyser();analyser.fftSize=512;meterSource.connect(analyser);const data=new Uint8Array(analyser.fftSize);
  const update=()=>{analyser.getByteTimeDomainData(data);let peak=0;for(const v of data){const x=(v-128)/128;peak=Math.max(peak,Math.abs(x))}$('meterFill').style.width=Math.round(Math.min(1,peak*4)*100)+'%';meterFrame=requestAnimationFrame(update)};update()}catch(e){}
 timer=setInterval(()=>{const s=(Date.now()-t0)/1000;say('Recording… '+s.toFixed(0)+'s / '+MAX+'s');if(s>=MAX)mr.stop()},200)};

$('go').onclick=()=>{
 if(busy||!orig)return;busy=true;$('go').disabled=true;say('Starting…');
 const w=new Worker('worker.js');
 w.onerror=()=>{say('Something went wrong while tuning. Try a shorter clip.');busy=false;$('go').disabled=false};
 w.onmessage=async e=>{
  if(e.data.p!==undefined){say('Tuning… '+Math.round(e.data.p*100)+'%');return}
  w.terminate();say('Polishing…');
  const out=await render(e.data.y,+$('verb').value,+$('gate').value),o=out.getChannelData(0);
  let pk=0;for(let i=0;i<o.length;i++)pk=Math.max(pk,Math.abs(o[i]));
  const k=pk?.9/pk:1;for(let i=0;i<o.length;i++)o[i]*=k;
  outBlob=wav(o,sr);$('a2').src=URL.createObjectURL(outBlob);$('a2').hidden=false;
  $('dl').href=$('a2').src;$('dl').hidden=false;
  const f=new File([outBlob],'fixed-voice.wav',{type:'audio/wav'});
  $('share').hidden=!(navigator.canShare&&navigator.canShare({files:[f]}));
  plot(e.data.mo,e.data.mc);say('Done! Compare the original with the fixed version.');busy=false;$('go').disabled=false};
 w.postMessage({x:orig,sr,key:+$('key').value,scale:SC[$('scale').value],str:+$('strength').value,spd:+$('speed').value,gt:+$('gate').value})};

$('share').onclick=()=>navigator.share({files:[new File([outBlob],'fixed-voice.wav',{type:'audio/wav'})],title:'Fixed voice'}).catch(()=>{});

function render(y,mix,warm){
 const oc=new OfflineAudioContext(1,y.length+Math.floor(sr*1.5),sr),b=oc.createBuffer(1,y.length,sr);
 b.copyToChannel(y,0);const s=oc.createBufferSource();s.buffer=b;
 const hp=oc.createBiquadFilter();hp.type='highpass';hp.frequency.value=90;
 const ws=oc.createBiquadFilter();ws.type='lowshelf';ws.frequency.value=220;ws.gain.value=warm*4;
 const pr=oc.createBiquadFilter();pr.type='peaking';pr.frequency.value=3200;pr.gain.value=2.5;
 const cp=oc.createDynamicsCompressor();cp.threshold.value=-24;cp.ratio.value=3;
 const dry=oc.createGain(),wet=oc.createGain(),cv=oc.createConvolver();
 const il=Math.floor(sr*1.4),ib=oc.createBuffer(1,il,sr),d=ib.getChannelData(0);
 for(let i=0;i<il;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/il,3);
 cv.buffer=ib;wet.gain.value=mix*.8;
 s.connect(hp);hp.connect(ws);ws.connect(pr);pr.connect(cp);cp.connect(dry);cp.connect(cv);cv.connect(wet);
 dry.connect(oc.destination);wet.connect(oc.destination);s.start();
 return new Promise((ok,no)=>{const p=oc.startRendering();p.then?p.then(ok,no):(oc.oncomplete=e=>ok(e.renderedBuffer))})}

function wav(f,rate){const n=f.length,b=new ArrayBuffer(44+n*2),v=new DataView(b);
 const w=(o,s)=>[...s].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));
 w(0,'RIFF');v.setUint32(4,36+n*2,true);w(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
 v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,n*2,true);
 for(let i=0;i<n;i++){const s=Math.max(-1,Math.min(1,f[i]));v.setInt16(44+i*2,s<0?s*32768:s*32767,true)}
 return new Blob([b],{type:'audio/wav'})}

function plot(a,b){const c=$('cv'),g=c.getContext('2d'),w=c.width,h=c.height;g.clearRect(0,0,w,h);
 const v=a.filter(z=>z===z);
 if(!v.length){g.fillStyle='#888';g.font='16px sans-serif';g.fillText('No clear pitch found – sing louder or closer.',16,h/2);return}
 const lo=Math.min(...v)-2,hi=Math.max(...v)+2,Y=m=>h-(m-lo)/(hi-lo)*h;
 const line=(arr,col,lw)=>{g.strokeStyle=col;g.lineWidth=lw;g.beginPath();let on=false;
  arr.forEach((m,i)=>{const x=i/(arr.length-1||1)*w;if(m!==m){on=false;return}on?g.lineTo(x,Y(m)):g.moveTo(x,Y(m));on=true});g.stroke()};
 line(a,'#9a93b0',2);const gr=g.createLinearGradient(0,0,w,0);gr.addColorStop(0,'#7c3aed');gr.addColorStop(1,'#db2777');line(b,gr,3)}

if('serviceWorker'in navigator)addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
