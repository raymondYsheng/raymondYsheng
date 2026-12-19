const cameraWorkerURL=new URL('camera.js',document.currentScript.src);
const classes=['Fist','Open hand','Other','Pointing'];
function infer(input){
  // JS numbers represent every integer in the RTL's signed 48-bit range exactly.
  const dot=(a,b,bias)=>a.reduce((sum,v,i)=>sum+v*b[i],bias);
  const hidden=network.w.map((w,i)=>Math.min(32767,Math.max(0,Math.floor(dot(w,input,network.b[i])/1024))));
  const scores=network.v.map((v,i)=>dot(v,hidden,network.c[i]));
  return {hidden,scores,winner:scores.indexOf(Math.max(...scores))};
}
function normalize(points){
  const delta=points.flatMap(p=>['x','y','z'].map(k=>p[k]-points[0][k]));
  const scale=Math.hypot(...delta.slice(27,30));
  if(scale<1e-6)return null;
  return delta.map(v=>{
    const f=v*1024/scale,n=Math.floor(f);
    return Math.max(-32768,Math.min(32767,f-n===.5?n+(n&1):Math.round(f)));
  });
}
function handPlot(){
  const paths=[[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]];
  const repeat=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
  return `<svg viewBox="0 0 600 336" role="img" aria-label="Hand landmarks, hidden activations and four raw classifier scores">
    <defs><pattern id="grid" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".9" fill="#afb7db"/></pattern></defs>
    <rect x="12" y="35" width="239" height="270" rx="10" fill="url(#grid)"/>
    <g font-size="12" fill="#545f7c"><text x="24" y="23">21 LANDMARKS</text><text x="275" y="23">16 RELU</text><text x="411" y="23">OUTPUT / 2²⁰</text></g>
    <g fill="none" stroke="#404b9f" stroke-linecap="round" stroke-linejoin="round" stroke-width="4">${paths.map(ids=>'<polyline data-points="'+ids.join(',')+'"/>').join('')}</g>
    ${repeat(21,i=>'<circle class="joint" r="5" stroke="#404b9f" stroke-width="2" fill="'+(i%4===0?'#404b9f':'#fafaff')+'"/>')}
    ${repeat(16,i=>`<g class="neuron">${repeat(4,j=>`<path d="M310 ${52+16*i} L393 ${77+61*j}" stroke="#6470b7" stroke-width=".9"/>`)}<circle cx="310" cy="${52+i*16}" r="5.8" fill="#313982"/></g>`)}
    ${classes.map((label,i)=>`<g class="score" transform="translate(394 ${77+61*i})"><circle r="5"/><text x="16" y="-2" font-size="15">${label}</text><text text-anchor="end" x="185" y="-2" font-size="14"></text><rect x="16" y="9" height="5" width="168" rx="2" fill="#d3d9ea"/><rect y="9" height="5" rx="2"/></g>`).join('')}
    <text class="result" x="24" y="323" font-size="16" fill="#313982"></text></svg>`;
}
customElements.define('gesture-demo',class extends HTMLElement{
  connectedCallback(){
    const full=this.hasAttribute('controls');
    this.innerHTML=handPlot()+(full?`<div class="bar">${['Open hand','Fist','Pointing','Other'].map(label=>'<button class="sample">'+label+'</button>').join('')}<button id="camera">Use camera</button></div><p role="status"></p>`:'');
    const all=s=>Array.from(this.querySelectorAll(s));
    const joints=all('.joint'),paths=all('polyline'),neurons=all('.neuron'),labels=all('.score'),result=all('.result')[0];
    const buttons=all('.sample'),cam=this.querySelector('#camera'),status=this.querySelector('p');
    let pose,animation;
    function drawPose(points){
      pose=points;
      const pts=points.map(([x,y],i)=>{
        joints[i].setAttribute('cx',x);joints[i].setAttribute('cy',y);
        return x+','+y;
      });
      paths.forEach(p=>p.setAttribute('points',p.dataset.points.split(',').map(i=>pts[i]).join(' ')));
    }
    function display(input,animate=false){
      const {hidden,scores,winner}=infer(input);
      const xs=joints.map((_,i)=>input[i*3]),ys=joints.map((_,i)=>input[i*3+1]);
      const minX=Math.min(...xs),minY=Math.min(...ys),w=Math.max(...xs)-minX,h=Math.max(...ys)-minY;
      const scale=Math.min(208/(w||1),236/(h||1));
      const target=joints.map((_,i)=>[131+(xs[i]-minX-w/2)*scale,171+(ys[i]-minY-h/2)*scale]);
      cancelAnimationFrame(animation);
      if(animate && pose && !matchMedia('(prefers-reduced-motion: reduce)').matches){
        const from=pose,start=performance.now();
        function transition(now){
          const t=Math.min(1,Math.max(0,(now-start)/220));
          drawPose(target.map((pt,i)=>pt.map((v,k)=>v+(from[i][k]-v)*(1-t)**3)));
          if(t<1)animation=requestAnimationFrame(transition);
        }
        animation=requestAnimationFrame(transition);
      }else drawPose(target);
      const peak=Math.max(...hidden,1),limit=Math.max(...scores.map(Math.abs),1);
      neurons.forEach((n,i)=>n.style.opacity=.09+.91*hidden[i]/peak);
      labels.forEach((l,i)=>{
        l.setAttribute('fill',i===winner?'#323a91':'#606980');
        l.style.fontWeight=i===winner?'bold':'normal';
        l.children[2].textContent=(scores[i]/1048576).toFixed(2);
        const bar=l.lastElementChild,width=84*Math.abs(scores[i])/limit;
        bar.setAttribute('width',width);bar.setAttribute('x',scores[i]<0?100-width:100);
      });
      result.textContent='Prediction → '+classes[winner];
    }
    display(network.samples[0]);
    if(!full)return;
    let worker,stream,frame,session=0;
    const video=document.createElement('video');video.muted=true;video.playsInline=true;
    const host=this;
    function stop(){
      host.classList.remove("live");
      session++;worker?.terminate();worker=null;cancelAnimationFrame(frame);
      stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;
      cam.textContent='Use camera';status.textContent='';
    }
    function sample(i){
      stop();buttons.forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
      display(network.samples[i],true);status.textContent='Recorded sample · '+buttons[i].textContent;
    }
    buttons.forEach((b,i)=>b.onclick=()=>sample(i));sample(0);
    cam.onclick=async()=>{
      if(worker||stream){stop();sample(0);return}
      const id=++session;
      function fail(){
        if(id!==session)return;
        sample(0);status.textContent='Camera unavailable. Check permissions, HTTPS and network access. Recorded samples still work.';
      }
      try{
        cam.textContent='Cancel';status.textContent='Loading hand tracking…';
        worker=new Worker(cameraWorkerURL);
        worker.onerror=fail;
        let last=0;
        async function capture(time){
          if(id!==session)return;
          if(time-last<66){frame=requestAnimationFrame(capture);return}
          last=time;
          try{
            const bitmap=await createImageBitmap(video);
            if(id!==session){bitmap.close();return}
            worker.postMessage({bitmap,time},[bitmap]);
          }catch{fail()}
        }
        worker.onmessage=async({data})=>{
          if(id!==session)return;
          if(data.error){fail();return}
          if(data.ready){
            try{
              status.textContent='Waiting for camera permission…';
              const input=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480},audio:false});
              if(id!==session){input.getTracks().forEach(t=>t.stop());return}
              stream=input;video.srcObject=input;await video.play();
              if(id!==session)return;
              buttons.forEach(b=>b.setAttribute('aria-pressed','false'));cam.textContent='Stop camera';host.classList.add('live');
            }catch{fail();return}
          }else{
            const input=data.points&&normalize(data.points);
            if(input)display(input);
            status.textContent=input?'Live · processed on this device':'Show one hand to the camera. Last prediction held.';
          }
          frame=requestAnimationFrame(capture);
        };
      }catch{fail()}
    };
    window.addEventListener('pagehide',()=>sample(0));
    document.addEventListener('visibilitychange',()=>{if(document.hidden)sample(0)});
  }
});
