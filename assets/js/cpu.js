const ops=['ADD','SUB','AND','OR','LOAD','STORE','BEQ','JUMP'];
function assemble(source){
  const lines=source.trim().toUpperCase().split(/\n/);
  if(lines.length>8)throw Error('The program holds eight instructions.');
  return lines.map((line,i)=>{
    const [name,r,arg,...extra]=line.trim().split(/(?:\s*,\s*|\s+)/);
    const op=ops.indexOf(name);
    if(op===7 && /^[0-7]$/.test(r)&&!arg)return 224+Number(r);
    if(op<0||op===7||extra.length||!/^R[0-3]$/.test(r)||!(op<4?/^R[0-3]$/:/^[0-7]$/).test(arg))
      throw Error('Check instruction '+(i+1)+'. Use R0–R3 and addresses 0–7.');
    return op*32+Number(r[1])*8+(op<4?Number(arg[1])*2:Number(arg));
  });
}
function decode(byte){
  const op=byte>>5,d=(byte>>3)&3,s=(byte>>1)&3,m=byte&7;
  return {op,d,s,m,text:ops[op]+' '+(op===7?m:'R'+d+', '+(op<4?'R'+s:m))};
}
function tick(cpu){
  const {r,mem,pc,rom}=cpu;
  const {op,d,s,m}=decode(rom[pc]||0);
  const a=r[d],b=r[s];
  if(op<5)r[d]=[a+b,a-b,a&b,a|b,mem[m]][op]&255;
  if(op===5)mem[m]=a;
  cpu.pc=op===7||(op===6&&a===0)?m:(pc+1)%8;
}
const examples=[
  'LOAD R0, 0\nLOAD R1, 1\nADD R0, R1\nSTORE R0, 2\nJUMP 4',
  'LOAD R0, 1\nLOAD R1, 0\nSUB R0, R1\nBEQ R0, 6\nSTORE R0, 2\nJUMP 2\nSTORE R0, 3\nJUMP 7'
];
function diagram(cpu){
  const byte=cpu.rom[cpu.pc]||0,{op,d,s,m,text}=decode(byte);
  const next={...cpu,r:[...cpu.r],mem:[...cpu.mem]};tick(next);
  const binary=byte.toString(2).padStart(8,'0');
  const nodes=[
    [22,36,'PC',cpu.pc,true],[209,36,'INSTRUCTION',binary,true],[396,36,'DECODE',text,true],
    [22,176,'DATA MEM','['+m+'] = '+cpu.mem[m],op===4||op===5],
    [209,176,'REGISTERS','R'+d+' = '+cpu.r[d],op!==7],
    [396,176,'ALU',op<4?cpu.r[d]+[' + ',' − ',' & ',' | '][op]+cpu.r[s]+' → '+next.r[d]:'Idle',op<4]
  ];
  const routes=[['M166 72H209',true],['M353 72H396',true],['M468 108V138H281V176',op!==7],
    ['M353 201H396',op<4],['M396 226H353',op<4],['M166 201H209',op===4],['M209 226H166',op===5],
    ['M468 36V14H94V36',op===7||op===6&&cpu.r[d]===0]];
  const result=op<5?'R'+d+' ← '+next.r[d]:op===5?'MEM['+m+'] ← '+cpu.r[d]:'PC ← '+next.pc;
  return `<svg viewBox="0 0 562 302" role="img" aria-label="${text}. Next write ${result}">
    <defs><marker id="tip" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="#404b9f"/></marker></defs>
    ${routes.map(([d,on])=>`<path d="${d}" fill="none" stroke="${on?'#404b9f':'#ced3e5'}" stroke-width="2" ${on?'class="flow" marker-end="url(#tip)"':''}/>`).join('')}
    ${nodes.map(([x,y,name,value,on])=>`<g transform="translate(${x} ${y})"><rect width="144" height="72" rx="7" fill="${on?'#fafaff':'#e4e7f3'}" stroke="${on?'#8a95c3':'#cbd0e3'}"/><text x="72" y="25" text-anchor="middle" font-size="12" fill="#515c80">${name}</text><text x="72" y="51" text-anchor="middle" font-size="16">${value}</text></g>`).join('')}
    <text x="281" y="286" text-anchor="middle" font-size="15">Next edge · ${result} · PC → ${next.pc}</text></svg>`;
}
class CpuDemo extends HTMLElement{
  connectedCallback(){
    const cpu={pc:2,r:[5,7,0,0],mem:[5,7,0,0,0,0,0,0],rom:assemble(examples[0])};
    if(!this.hasAttribute('controls')){this.innerHTML=diagram(cpu);return}
    this.innerHTML=`<div class="console"><section><div class="chart"></div>
      <div class="cells"></div>
      <div class="bar"><button id="play">Run</button><button id="step">Step</button><button id="reset">Reset</button>
      <select aria-label="Clock speed" id="rate"><option value="1500">0.5×</option><option value="750" selected>1×</option><option value="375">2×</option><option value="150">5×</option></select>
      <span id="cycles"></span></div></section>
      <section class="editor"><label for="program">Instruction memory</label>
      <select aria-label="Example program" id="example"><option>Add 5 + 7</option><option>Count down from 7</option></select>
      <textarea id="program" spellcheck="false" rows="8"></textarea><button id="load">Load program</button>
      <p role="status"></p></section></div>`;
    const q=s=>this.querySelector(s);
    let cycles=0,timer,loaded;
    function render(){
      q('.chart').innerHTML=diagram(cpu);
      q('.cells').innerHTML=[cpu.r,cpu.mem].map((values,i)=>'<div>'+values.map((v,j)=>'<span><small>'+(i?'M':'R')+j+'</small>'+v+'</span>').join('')+'</div>').join('');
      q('#cycles').textContent='Cycle '+cycles;
    }
    function pause(){clearInterval(timer);timer=null;q('#play').textContent='Run'}
    function step(){
      const pc=cpu.pc;
      tick(cpu);cycles++;render();
      if(pc===cpu.pc){pause();q('p').textContent='PC loops to itself at address '+pc+'.'}
    }
    function play(){pause();timer=setInterval(step,+q('#rate').value);q('#play').textContent='Pause'}
    function reset(){
      pause();cycles=0;cpu.pc=0;cpu.r=[0,0,0,0];cpu.mem=[5,7,0,0,0,0,0,0];
      if(loaded===examples[1])cpu.mem[0]=1;
      q('p').textContent='M0 = '+cpu.mem[0]+' · M1 = 7';render();
    }
    function load(){
      pause();
      try{cpu.rom=assemble(q('textarea').value);loaded=q('textarea').value;reset()}
      catch(err){q('p').textContent=err.message}
    }
    q('#example').onchange=()=>{q('textarea').value=examples[q('#example').selectedIndex];load()};
    q('#load').onclick=load;q('#reset').onclick=reset;
    q('#play').onclick=()=>timer?pause():play();q('#step').onclick=()=>{pause();step()};
    q('#rate').onchange=()=>{if(timer)play()};
    q('textarea').oninput=()=>{pause();q('p').textContent='Load to apply edits.'};
    document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
    q('#example').onchange();
  }
}
customElements.define('cpu-demo',CpuDemo);
