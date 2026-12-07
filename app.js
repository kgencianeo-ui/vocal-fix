'use strict';
const $=id=>document.getElementById(id);
const NN=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
NN.forEach((n,i)=>$('key').add(new Option(n+' key',i)));
const SC={maj:[0,2,4,5,7,9,11],min:[0,2,3,5,7,8,10],chr:[0,1,2,3,4,5,6,7,8,9,10,11]};
const MAX=120,sl=['strength','speed','gate','verb'];
let ctx,orig,sr,mr,chunks=[],stream,timer,meterFrame,meterSource,busy=false,outBlob,diagnosis,sourceFile;
let originalUrl,resultUrl,videoUrl,videoBlob,videoResultUrl,ffmpegLoading;
const say=t=>$('st').textContent=t;
const lab=()=>sl.forEach((s,i)=>$('v'+(i+1)).textContent=Math.round($(s).value*100)+'%');
const clearPreset=()=>[...$('pre').children].forEach(b=>b.classList.remove('on'));
const pitchLabel=()=>{const n=+$('pitch').value;$('pitchValue').textContent=(n>0?'+':'')+n+' semitone'+(Math.abs(n)===1?'':'s')};
sl.forEach(s=>$(s).oninput=()=>{lab();clearPreset()});
$('pitch').oninput=()=>{pitchLabel();clearPreset()};
lab();pitchLabel();
$('pre').onclick=e=>{const b=e.target.closest('button');if(!b)return;
 [...$('pre').children].forEach(c=>c.classList.toggle('on',c===b));
 const values=b.dataset.p.split(',');
 sl.forEach((s,i)=>$(s).value=values[i]);
 $('pitch').value=values[4]||0;lab();pitchLabel()};

// iOS needs the AudioContext created/resumed inside a tap
function ensure(){ctx=ctx||new(window.AudioContext||window.webkitAudioContext)();if(ctx.state==='suspended')ctx.resume();return ctx}
const decode=ab=>new Promise((ok,no)=>{
 const result=ensure().decodeAudioData(ab,ok,no);
 if(result&&typeof result.then==='function')result.then(ok,no)
});

const formatDuration=s=>{const n=Math.max(0,Math.floor(s));return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')};
const setDuration=s=>{$('duration').textContent=formatDuration(s)+' / 02:00'};
function revoke(url){if(url)URL.revokeObjectURL(url)}
function clearMedia(){
 $('a1').pause();$('a2').pause();$('videoPreview').pause();
 $('a1').removeAttribute('src');$('a2').removeAttribute('src');$('a1').load();$('a2').load();$('a1').hidden=true;$('a2').hidden=true;
 $('videoPreview').removeAttribute('src');$('videoPreview').load();$('videoPreview').hidden=true;
 [originalUrl,resultUrl,videoUrl,videoResultUrl].forEach(revoke);
 originalUrl=resultUrl=videoUrl=videoResultUrl=null;
 orig=null;diagnosis=null;sourceFile=null;videoBlob=null;outBlob=null;
 $('aiBox').hidden=true;$('dl').hidden=true;$('videoDownload').hidden=true;$('share').hidden=true;$('go').disabled=true;
 setDuration(0);
}

function filterCoefficients(type,frequency,q,sampleRate){
 frequency=Math.min(frequency,sampleRate*.49);
 const w=2*Math.PI*frequency/sampleRate,cs=Math.cos(w),alpha=Math.sin(w)/(2*q);
 let b0,b1,b2;
 if(type==='lowpass'){b0=(1-cs)/2;b1=1-cs;b2=(1-cs)/2}
 else{b0=alpha;b1=0;b2=-alpha}
 const a0=1+alpha,a1=-2*cs,a2=1-alpha;
 return [b0/a0,b1/a0,b2/a0,a1/a0,a2/a0]
}
function analyzeAudio(samples,sampleRate){
 const rumble=filterCoefficients('lowpass',100,.707,sampleRate);
 const box=filterCoefficients('bandpass',325,2.2,sampleRate);
 const harsh=filterCoefficients('bandpass',6500,2,sampleRate);
 const states=[[0,0],[0,0],[0,0]],sums=[0,0,0],blocks=[];
 const blockSize=Math.max(1,Math.round(sampleRate*.05));
 let total=0,peak=0,clipped=0,blockSum=0,blockCount=0;
 for(let i=0;i<samples.length;i++){
  const x=samples[i],a=Math.abs(x);total+=x*x;if(a>peak)peak=a;if(a>=.999)clipped++;
  if(i%blockSize===0&&i) {blocks.push(Math.sqrt(blockSum/blockCount));blockSum=0;blockCount=0}
  blockSum+=x*x;blockCount++;
  for(let j=0;j<3;j++){
   const c=j===0?rumble:j===1?box:harsh,z=states[j],y=c[0]*x+z[0];
   z[0]=c[1]*x-c[3]*y+z[1];z[1]=c[2]*x-c[4]*y;sums[j]+=y*y
  }
 }
 if(blockCount)blocks.push(Math.sqrt(blockSum/blockCount));
 blocks.sort((a,b)=>a-b);
 const rms=Math.sqrt(total/Math.max(1,samples.length)),band=sums.map(v=>Math.sqrt(v/Math.max(1,samples.length)));
 const db=v=>20*Math.log10(Math.max(v,1e-8)),noiseFloor=blocks[Math.floor((blocks.length-1)*.2)]||0;
 const ratios=band.map(v=>v/Math.max(rms,1e-8)),noiseRelative=db(noiseFloor)-db(rms);
 const issues=[];
 if(clipped/Math.max(1,samples.length)>.0005||peak>=.999)issues.push('clipping peaks');
 if(db(rms)<-26)issues.push('low loudness');
 if(noiseRelative>-38&&db(noiseFloor)>-60)issues.push('background noise');
 if(ratios[0]>.24)issues.push('low-frequency rumble');
 if(ratios[1]>.19)issues.push('boxiness');
 if(ratios[2]>.13)issues.push('harsh high frequencies');
 return {rmsDb:db(rms),peak,clipRatio:clipped/Math.max(1,samples.length),noiseDb:db(noiseFloor),
  rumbleRatio:ratios[0],boxRatio:ratios[1],harshRatio:ratios[2],issues,
  settings:{highPass:ratios[0]>.24?110:75,gate:noiseRelative>-32?.55:noiseRelative>-42?.35:noiseRelative>-52?.2:.1,
   boxCut:ratios[1]>.19?-4:ratios[1]>.12?-2:0,clarity:db(rms)<-26?3:2,
   deEss:ratios[2]>.13?-5:ratios[2]>.08?-2:0,threshold:db(rms)>-14?-28:-22,ratio:3.5}
 };
}
function describeDiagnosis(d){
 if(!d.issues.length)return 'No major loudness, noise, rumble, boxiness, or harshness issues detected. Suggested edit adds light cleanup and consistent loudness.';
 return 'Detected '+d.issues.join(', ')+'. Suggested edit will reduce noise and tonal buildup, then balance the output level.';
}
async function load(ab){return loadBuffer(await decode(ab))}
function loadBuffer(b){
 if(b.duration>MAX+1)throw new Error('Media is longer than 2 minutes. Choose a clip that is 02:00 or shorter.');
 sr=b.sampleRate;const n=Math.min(b.length,Math.floor(sr*MAX));setDuration(n/sr);
 const m=new Float32Array(n);
 for(let c=0;c<b.numberOfChannels;c++){const d=b.getChannelData(c);for(let i=0;i<n;i++)m[i]+=d[i]/b.numberOfChannels}
 diagnosis=analyzeAudio(m,sr);
 let sum=0,peak=0;for(let i=0;i<m.length;i++){sum+=m[i];if(Math.abs(m[i])>peak)peak=Math.abs(m[i])}
 const dc=sum/m.length;for(let i=0;i<m.length;i++)m[i]-=dc;
 peak=0;for(let i=0;i<m.length;i++)if(Math.abs(m[i])>peak)peak=Math.abs(m[i]);
 if(peak>0){const gain=Math.min(4,.8/peak);for(let i=0;i<m.length;i++)m[i]*=gain}
 orig=m;originalUrl=URL.createObjectURL(wav(orig,sr));$('a1').src=originalUrl;$('a1').hidden=false;
 $('aiText').textContent=describeDiagnosis(diagnosis);$('aiBox').hidden=false;$('go').disabled=false;
 say('Loaded '+formatDuration(b.duration)+' of 02:00. Choose a cleanup or tune setting.');
}

async function mediaDuration(file,isVideo){
 const url=URL.createObjectURL(file),el=document.createElement(isVideo?'video':'audio');
 el.preload='metadata';el.src=url;
 try{return await new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(new Error('Could not read media duration.')),15000);
  el.onloadedmetadata=()=>{clearTimeout(timeout);resolve(el.duration)};
  el.onerror=()=>{clearTimeout(timeout);reject(new Error('This browser cannot read this media format.'))};
 })}
 finally{el.removeAttribute('src');el.load();revoke(url)}
}
async function getFfmpeg(){
 const api=await loadFfmpeg();
 const corePath='https://unpkg.com/@ffmpeg/core-st@0.11.0/dist/ffmpeg-core.js';
 const instance=api.createFFmpeg({log:false,corePath,workerPath:corePath,mainName:'main'});
 await instance.load();return instance
}
async function runFfmpeg(ffmpeg,...args){
 // The single-thread core exits its worker after a successful CLI command.
 try{await ffmpeg.run(...args)}
 catch(e){if(!e||e.message!=='Program terminated with exit(0)')throw e}
}
function cleanupFfmpegFiles(ffmpeg,files){
 if(!files.length)return;
 const existing=ffmpeg.FS('readdir','/');
 files.forEach(name=>{if(existing.includes(name))ffmpeg.FS('unlink',name)})
}
async function extractVideoAudio(file){
 const ffmpeg=await getFfmpeg(),ext=file.name.toLowerCase().split('.').pop()||'mp4';
 const stamp=Date.now(),input='video_input_'+stamp+'.'+ext,output='video_audio_'+stamp+'.wav',files=[input,output];
 try{
  ffmpeg.FS('writeFile',input,new Uint8Array(await file.arrayBuffer()));
  await runFfmpeg(ffmpeg,'-i',input,'-vn','-t','121','-ac','1','-ar','44100','-f','wav',output);
  const data=ffmpeg.FS('readFile',output);
  return decode(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))
 }finally{cleanupFfmpegFiles(ffmpeg,files)}
}

function mediaBusy(){return busy||mr&&mr.state==='recording'}
$('up').onclick=()=>{if(mediaBusy()){say('Wait for the current recording or edit to finish first.');return}ensure();$('file').click()};
async function uploadFile(file){
 if(mediaBusy()){say('Wait for the current recording or edit to finish first.');return}
 clearMedia();setDuration(0);
 const ext=file.name.toLowerCase().split('.').pop();
 const allowed=['wav','mp3','m4a','mp4','mov','webm'];
 if(!allowed.includes(ext)){say('Choose a WAV, MP3, M4A, MP4, MOV, or WebM file.');return}
 const isVideo=['mp4','mov','webm'].includes(ext)||file.type.startsWith('video/');
 sourceFile=isVideo?file:null;
 try{
  if(isVideo){videoUrl=URL.createObjectURL(file);$('videoPreview').src=videoUrl;$('videoPreview').hidden=false}
  let duration=null;
  try{duration=await mediaDuration(file,isVideo)}catch(e){if(!isVideo)throw e}
  if(duration!==null){
   if(!Number.isFinite(duration))throw new Error('Could not read media duration.');
   setDuration(duration);
   if(duration>MAX+.05)throw new Error('Media is longer than 2 minutes. Choose a clip that is 02:00 or shorter.')
  }
  say('Reading '+file.name+'…');
  try{await load(await file.arrayBuffer())}
  catch(e){
   if(!isVideo)throw e;
   say('Extracting audio from video…');
   const audio=await extractVideoAudio(file);
   if(audio.duration>MAX+.05)throw new Error('Media is longer than 2 minutes. Choose a clip that is 02:00 or shorter.');
   await loadBuffer(audio)
  }
 }catch(e){say(e&&e.message?e.message:'Couldn’t read this file. Try another supported audio or video format.')}
}
$('file').onchange=async e=>{const f=e.target.files[0];if(f)await uploadFile(f);e.target.value=''};
const dz=$('dropzone');
['dragenter','dragover'].forEach(name=>dz.addEventListener(name,e=>{e.preventDefault();e.stopPropagation();dz.classList.add('dragover')}));
['dragleave','drop'].forEach(name=>dz.addEventListener(name,e=>{e.preventDefault();e.stopPropagation();dz.classList.remove('dragover')}));
dz.addEventListener('drop',e=>{const f=e.dataTransfer&&e.dataTransfer.files[0];if(f)uploadFile(f)});

$('rec').onclick=async()=>{
 if(busy){say('Wait for the current edit to finish first.');return}
 ensure();
 if(mr&&mr.state==='recording'){mr.stop();return}
 if(!navigator.mediaDevices||!window.MediaRecorder){say('Recording isn’t supported here. Use Upload instead.');return}
 if(!window.isSecureContext){say('Microphone access requires HTTPS or localhost. Open this app through a secure URL, or use Upload.');return}
 clearMedia();setDuration(0);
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
  try{await load(await new Blob(chunks,{type}).arrayBuffer())}catch(e){say(e&&e.message?e.message:'Couldn’t decode this recording. Try Upload or re-record in a different browser.')}};
 mr.onerror=()=>{say('Recording stopped unexpectedly. Please retry.');if(mr.state==='recording')mr.stop()};
 mr.start(250);const t0=Date.now();
 $('rec').textContent='■ Stop';$('rec').classList.add('rec');
 $('meter').hidden=false;
 try{const ac=ensure();await ac.resume();meterSource=ac.createMediaStreamSource(stream);const analyser=ac.createAnalyser();analyser.fftSize=512;meterSource.connect(analyser);const data=new Uint8Array(analyser.fftSize);
  const update=()=>{analyser.getByteTimeDomainData(data);let peak=0;for(const v of data){const x=(v-128)/128;peak=Math.max(peak,Math.abs(x))}$('meterFill').style.width=Math.round(Math.min(1,peak*4)*100)+'%';meterFrame=requestAnimationFrame(update)};update()}catch(e){}
 timer=setInterval(()=>{const s=(Date.now()-t0)/1000;setDuration(s);say('Recording… '+formatDuration(s)+' / 02:00');if(s>=MAX)mr.stop()},100)};

function processWorker(options,label){
 return new Promise((resolve,reject)=>{
  const w=new Worker('worker.js');
  w.onerror=e=>{w.terminate();reject(new Error(e.message||'Audio analysis failed.'))};
  w.onmessage=e=>{
   if(e.data.p!==undefined){say(label+' '+Math.round(e.data.p*100)+'%');return}
   w.terminate();resolve(e.data)
  };
  w.postMessage({x:orig,sr,key:+$('key').value,scale:SC[$('scale').value],...options});
 })
}
function publishResult(buffer,mo,mc,message,targetRms=0){
 const o=buffer.getChannelData(0);let pk=0,sum=0;
 for(let i=0;i<o.length;i++){const a=Math.abs(o[i]);if(a>pk)pk=a;sum+=o[i]*o[i]}
 const rms=Math.sqrt(sum/Math.max(1,o.length));
 const gain=targetRms
  ?Math.min(pk?.95/pk:1,rms?targetRms/rms:1)
  :pk?Math.min(4,.9/pk):1;
 for(let i=0;i<o.length;i++)o[i]*=gain;
 outBlob=wav(o,sr);$('a2').pause();$('a2').removeAttribute('src');$('a2').load();revoke(resultUrl);resultUrl=URL.createObjectURL(outBlob);
 $('a2').src=resultUrl;$('a2').hidden=false;$('dl').href=resultUrl;$('dl').hidden=false;
 $('videoDownload').hidden=!sourceFile;$('videoDownload').disabled=false;
 videoBlob=null;revoke(videoResultUrl);videoResultUrl=null;
 const f=new File([outBlob],'fixed-audio.wav',{type:'audio/wav'});
 $('share').hidden=!(navigator.canShare&&navigator.canShare({files:[f]}));
 plot(mo,mc);say(message)
}
$('go').onclick=async()=>{
 if(busy||!orig)return;busy=true;$('go').disabled=true;$('aiApply').disabled=true;say('Starting…');
 try{
  const e=await processWorker({str:+$('strength').value,spd:+$('speed').value,gt:+$('gate').value,transpose:+$('pitch').value},'Tuning…');
  say('Polishing…');const out=await render(e.y,+$('verb').value,+$('gate').value);
  publishResult(out,e.mo,e.mc,'Done! Compare the original with the fixed version.');
 }catch(e){say('Couldn’t process this audio: '+e.message)}
 finally{busy=false;$('go').disabled=false;$('aiApply').disabled=false}
};
$('aiApply').onclick=async()=>{
 if(busy||!orig||!diagnosis)return;busy=true;$('go').disabled=true;$('aiApply').disabled=true;say('Applying AI suggested edit…');
 try{
  $('strength').value=0;$('speed').value=1;$('gate').value=diagnosis.settings.gate;$('verb').value=0;$('pitch').value=0;
  lab();pitchLabel();clearPreset();
  const e=await processWorker({str:0,spd:1,gt:diagnosis.settings.gate,transpose:0,scale:SC.chr},'Cleaning audio…');
  say('Applying filters and balancing loudness…');
  const out=await renderSuggested(e.y,diagnosis.settings);
  publishResult(out,e.mo,e.mc,'AI suggested edit applied. Download the fixed audio or video below.',.18);
 }catch(e){say('Couldn’t apply the suggested edit: '+e.message)}
 finally{busy=false;$('go').disabled=false;$('aiApply').disabled=false}
};

$('share').onclick=()=>navigator.share({files:[new File([outBlob],'fixed-voice.wav',{type:'audio/wav'})],title:'Fixed voice'}).catch(()=>{});
$('videoDownload').onclick=async()=>{
 if(busy||!sourceFile||!outBlob)return;
 if(videoBlob){downloadVideo();return}
 busy=true;$('go').disabled=true;$('aiApply').disabled=true;$('videoDownload').disabled=true;say('Preparing video download…');
 let tempFiles=[],ffmpeg;
 try{
  ffmpeg=await getFfmpeg();
  const ext=sourceFile.name.toLowerCase().split('.').pop()||'mp4',input='input_video.'+ext,audio='fixed_audio.wav',output='output.mp4';
  tempFiles=[input,audio,output];
  ffmpeg.FS('writeFile',input,new Uint8Array(await sourceFile.arrayBuffer()));
  ffmpeg.FS('writeFile',audio,new Uint8Array(await outBlob.arrayBuffer()));
  await runFfmpeg(ffmpeg,'-i',input,'-i',audio,'-c:v','copy','-c:a','aac','-map','0:v:0','-map','1:a:0','-shortest',output);
  videoBlob=new Blob([ffmpeg.FS('readFile',output)],{type:'video/mp4'});
  videoResultUrl=URL.createObjectURL(videoBlob);downloadVideo();say('Fixed video ready. If it did not download, click the video button again.');
 }catch(e){say('Couldn’t prepare the video: '+e.message+'. Use Download Fixed Audio (.wav) instead.')}
 finally{if(ffmpeg)cleanupFfmpegFiles(ffmpeg,tempFiles);busy=false;$('go').disabled=!orig;$('aiApply').disabled=!orig;$('videoDownload').disabled=false}
};

function downloadVideo(){
 const a=document.createElement('a');a.href=videoResultUrl;a.download='fixed-video.mp4';document.body.appendChild(a);a.click();a.remove()
}
function loadFfmpeg(){
 if(window.FFmpeg&&window.FFmpeg.createFFmpeg)return Promise.resolve(window.FFmpeg);
 if(ffmpegLoading)return ffmpegLoading;
 ffmpegLoading=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='https://unpkg.com/@ffmpeg/ffmpeg@0.11.6/dist/ffmpeg.min.js';
  script.onload=()=>window.FFmpeg&&window.FFmpeg.createFFmpeg?resolve(window.FFmpeg):reject(new Error('FFmpeg library did not load.'));
  script.onerror=()=>reject(new Error('Could not load FFmpeg. Check your internet connection.'));
  document.head.appendChild(script)
 }).catch(e=>{ffmpegLoading=null;throw e});
 return ffmpegLoading
}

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

function renderSuggested(y,settings){
 const oc=new OfflineAudioContext(1,y.length,sr),b=oc.createBuffer(1,y.length,sr);
 b.copyToChannel(y,0);const s=oc.createBufferSource();s.buffer=b;
 const hp=oc.createBiquadFilter();hp.type='highpass';hp.frequency.value=settings.highPass;
 const box=oc.createBiquadFilter();box.type='peaking';box.frequency.value=325;box.Q.value=1.2;box.gain.value=settings.boxCut;
 const clarity=oc.createBiquadFilter();clarity.type='peaking';clarity.frequency.value=3200;clarity.Q.value=1;clarity.gain.value=settings.clarity;
 const deEsser=oc.createBiquadFilter();deEsser.type='peaking';deEsser.frequency.value=6500;deEsser.Q.value=1.4;deEsser.gain.value=settings.deEss;
 const compressor=oc.createDynamicsCompressor();compressor.threshold.value=settings.threshold;compressor.ratio.value=settings.ratio;
 compressor.knee.value=18;compressor.attack.value=.004;compressor.release.value=.18;
 s.connect(hp);hp.connect(box);box.connect(clarity);clarity.connect(deEsser);deEsser.connect(compressor);compressor.connect(oc.destination);s.start();
 return oc.startRendering()
}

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
