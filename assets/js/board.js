// Each mesh is a gzip stream of a uint32 vertex count, 10-byte XYZ16/RGB8/pad
// vertices and uint32 indices. One indexed draw, no scene graph or idle loop.
const boardAssets = new URL('../', document.currentScript.src);
const meshes = new Map();
async function mesh(name) {
  // Classic scripts also load from disk when the site is opened offline.
  const tag=document.createElement('script');
  tag.src=new URL('models/'+name+'.js',boardAssets).href;
  try {
    await new Promise((resolve,reject)=>{
      tag.onload=resolve; tag.onerror=reject; document.head.append(tag);
    });
    const response=await fetch('data:application/octet-stream;base64,'+tag.mesh);
    return await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  } finally { tag.remove(); tag.mesh=null; }
}
function renderer(canvas, data) {
  const gl = canvas.getContext('webgl2', {alpha:true, antialias:true});
  if (!gl) throw Error('WebGL 2 unavailable');
  const program = gl.createProgram();
  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s,'#version 300 es\n'+src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program,s);
    gl.deleteShader(s);
  }
  shader(gl.VERTEX_SHADER,`
    layout(location=0) in vec3 position;
    layout(location=1) in vec3 color;
    uniform vec4 spin;
    uniform vec4 frame;
    out vec3 rgb;
    out vec3 p;
    void main(){
      vec3 v=position/56000.;
      float k=v.z*spin.x-v.x*spin.y;
      p=vec3(v.x*spin.x+v.z*spin.y,v.y*spin.z-k*spin.w,k*spin.z+v.y*spin.w);
      gl_Position=vec4(p.xy*frame.xy+frame.zw,-p.z,1.);
      rgb=color;
    }`);
  shader(gl.FRAGMENT_SHADER,`
    precision highp float;
    in vec3 rgb;
    in vec3 p;
    out vec4 frag;
    void main(){
      vec3 n=normalize(cross(dFdx(p),dFdy(p)));
      vec3 light=normalize(vec3(-.38,.55,.76));
      float diffuse=.49+.61*max(0.,dot(n,light))+.13*max(0.,dot(n,vec3(.8,-.3,.4)));
      float gloss=pow(max(0.,dot(n,normalize(light+vec3(0,0,1)))),26.);
      frag=vec4(rgb*diffuse+.12*gloss,1.);
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const count = new DataView(data).getUint32(0,true);
  const indices = (data.byteLength-4-count*10)/4;
  for (const [type,bytes] of [[gl.ARRAY_BUFFER,new Uint8Array(data,4,count*10)],
    [gl.ELEMENT_ARRAY_BUFFER,new Uint8Array(data,4+count*10)]]) {
    gl.bindBuffer(type, gl.createBuffer());
    gl.bufferData(type,bytes,gl.STATIC_DRAW);
  }
  gl.enableVertexAttribArray(0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(0,3,gl.SHORT,false,10,0);
  gl.vertexAttribPointer(1,3,gl.UNSIGNED_BYTE,true,10,6);
  gl.enable(gl.DEPTH_TEST);
  const spin=gl.getUniformLocation(program,'spin'), frame=gl.getUniformLocation(program,'frame');
  return (a,b,zoom,x,y) => {
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if (!w || !h) return;
    const d=Math.min(devicePixelRatio,2,Math.sqrt(1600000/(w*h)));
    if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){
      canvas.width=Math.round(w*d); canvas.height=Math.round(h*d);
    }
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const scale=1.54*zoom*Math.min(w,h);
    gl.uniform4f(spin,Math.cos(a),Math.sin(a),Math.cos(b),Math.sin(b));
    gl.uniform4f(frame,scale/w,scale/h,2*x/w,-2*y/h);
    gl.drawElements(gl.TRIANGLES,indices,gl.UNSIGNED_INT,0);
  };
}
customElements.define('pcb-view',class extends HTMLElement{
  connectedCallback(){
    if(this.firstChild)return;
    const name=this.dataset.model, full=this.hasAttribute('controls');
    this.innerHTML=`<canvas tabindex="0" aria-label="${name.toUpperCase()} board. Drag or use arrow keys to rotate. Plus and minus zoom. Home resets."></canvas><span class="hint">Loading 3D…</span>
      <div class="tools" hidden>${(full?['Front','Back','Top edge','−','+','Reset','Expand']:['Reset']).map(label=>'<button type="button">'+label+'</button>').join('')}</div>`;
    const canvas=this.querySelector('canvas'), hint=this.querySelector('.hint'), tools=this.querySelector('.tools');
    tools.querySelectorAll('button').forEach(btn=>{
      const label=btn.textContent;
      if(label==='+'||label==='−')btn.setAttribute('aria-label',label==='+'?'Zoom in':'Zoom out');
    });
    const help=full?'Drag to rotate · Shift + drag to pan':'Tap to open / drag to rotate';
    let draw, raf, a=.38,b=.48,z=1,x=0,y=0;
    function render(){
      if(!raf && draw)raf=requestAnimationFrame(()=>{raf=0;draw?.(a,b,z,x,y)});
    }
    const zoom=value=>{z=Math.max(.6,Math.min(5,value)); if(z<=1)x=y=0;render()};
    function preset(A,B){a=A;b=B;x=y=0;zoom(1)}
    tools.onclick=async e=>{
      if(e.target.tagName!=='BUTTON')return;
      switch(e.target.textContent){
        case 'Front':preset(0,0);break;
        case 'Back':preset(Math.PI,0);break;
        case 'Top edge':preset(0,1.43);break;
        case 'Reset':preset(.38,.48);break;
        case '+':zoom(z*1.25);break;
        case '−':zoom(z/1.25);break;
        default: if(document.fullscreenElement)await document.exitFullscreen();else await this.requestFullscreen();
      }
    };
    if(full){
      const expand=tools.lastElementChild;
      expand.hidden=!document.fullscreenEnabled;
      this.onfullscreenchange=()=>expand.textContent=document.fullscreenElement?'Exit':'Expand';
    }
    const project = !full && this.closest('.project-row')?.querySelector('a.proj-info');
    if(project) canvas.setAttribute('aria-label',canvas.getAttribute('aria-label')+' Press Enter to open project.');
    const fingers=new Map();
    let tap=null;
    const nearStart=e=>tap && tap.pointerId===e.pointerId &&
      Math.hypot(e.clientX-tap.clientX,e.clientY-tap.clientY)<(tap.pointerType==='touch'?9:5);
    this.onpointerdown=e=>{
      if(e.button!==0||tools.contains(e.target)||(!draw&&!project))return;
      e.target.setPointerCapture(e.pointerId);
      tap=project && !fingers.size && e.isPrimary && !e.shiftKey ? e : null;
      fingers.set(e.pointerId,e);
    };
    this.onpointermove=e=>{
      const prev=fingers.get(e.pointerId);
      if(!prev)return;
      // Once a gesture becomes a drag, returning to the start cannot open a page.
      if(nearStart(e))return;
      tap=null;
      if(!draw)return;
      const dx=e.clientX-prev.clientX,dy=e.clientY-prev.clientY;
      if(fingers.size===2){
        const other=[...fingers.values()].find(v=>v!==prev);
        const distance=v=>Math.hypot(v.clientX-other.clientX,v.clientY-other.clientY);
        zoom(z*distance(e)/Math.max(1,distance(prev)));
        x+=dx/2;y+=dy/2;
      }else if(e.shiftKey){x+=dx;y+=dy}
      else {a+=dx*.012;b+=dy*.012}
      fingers.set(e.pointerId,e);render();
    };
    this.onlostpointercapture=this.onpointercancel=this.onpointerup=e=>{
      if(!fingers.delete(e.pointerId))return;
      const open=e.type==='pointerup' && e.button===0 && nearStart(e) && e.timeStamp-tap.timeStamp<600;
      tap=null;
      if(open)project.click();
    };
    canvas.onkeydown=e=>{
      if(e.altKey || e.ctrlKey || e.metaKey)return;
      if(project && e.key==='Enter'){e.preventDefault();project.click();return}
      switch(e.key){
        case 'ArrowLeft':a-=.18;break;case 'ArrowRight':a+=.18;break;
        case 'ArrowDown':b+=.18;break;case 'ArrowUp':b-=.18;break;
        case '+':case '=':zoom(z*1.2);break;case '-':zoom(z/1.2);break;
        case 'Home':preset(.38,.48);break;default:return;
      }
      e.preventDefault();render();
    };
    const fallback=()=>{
      draw=null; tools.hidden=true;canvas.hidden=true;
      hint.textContent=project?'Tap to open':'Static preview';
      this.style.backgroundImage=`url("${new URL('images/'+name+'-preview.png',boardAssets)}")`;
    };
    async function start(){
      try{
        if(!meshes.has(name))meshes.set(name,mesh(name));
        draw=renderer(canvas,await meshes.get(name));
        canvas.hidden=false;tools.hidden=false;hint.textContent=help;
        canvas.parentElement.style.backgroundImage='none';render();
      }catch(err){console.warn(err);fallback()}
    }
    canvas.onwebglcontextlost=e=>{e.preventDefault();fallback()};
    canvas.onwebglcontextrestored=start;
    new ResizeObserver(render).observe(canvas);
    this.style.backgroundImage=`url("${new URL('images/'+name+'-preview.png',boardAssets)}")`;
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)){observer.disconnect();start()}
    },{rootMargin:'300px'});
    observer.observe(this);
  }
});
