// usage: node test-mode.js modes/x.js /out/prefix
const fs=require('fs'), path=require('path');
const { chromium } = require('playwright');
const modeFile=process.argv[2], prefix=process.argv[3]||'/tmp/mode';
const shell=fs.readFileSync(path.join(__dirname,'shell.html'),'utf8');
const html=shell.replace('<!--MODES-->',`<script>(function(){\n${fs.readFileSync(modeFile,'utf8')}\n})();</script>`);
const tmp=prefix+'-test.html'; fs.writeFileSync(tmp,html);
(async()=>{
  const b=await chromium.launch();
  for (const [name,vp,touch] of [['phone',{width:390,height:844},true],['desk',{width:1280,height:800},false]]) {
    const ctx=await b.newContext({viewport:vp,hasTouch:touch,deviceScaleFactor:1});
    const p=await ctx.newPage(); const errs=[];
    p.on('pageerror',e=>errs.push('pageerror: '+e.message));
    p.on('console',m=>{ if(m.type()==='error') errs.push('console: '+m.text()); });
    await p.goto('file://'+tmp); await p.waitForTimeout(800);
    const W=vp.width,H=vp.height, m=p.mouse;
    // taps
    for(let i=0;i<8;i++){ await m.click(W*(0.2+0.6*Math.random()), H*(0.2+0.5*Math.random())); await p.waitForTimeout(80); }
    // drags
    for(let k=0;k<3;k++){ await m.move(W*0.15,H*(0.3+0.15*k)); await m.down();
      for(let i=0;i<=30;i++){ await m.move(W*(0.15+0.7*i/30), H*(0.3+0.15*k)+Math.sin(i/4)*40); await p.waitForTimeout(16);} await m.up(); }
    // hold
    await m.move(W/2,H/2); await m.down(); await p.waitForTimeout(1500); await m.up();
    await p.waitForTimeout(1200);
    // resize robustness
    await p.setViewportSize({width:vp.height>vp.width?vp.height:vp.width-200,height:vp.height>vp.width?vp.width:vp.height-100}); await p.waitForTimeout(300);
    await p.setViewportSize(vp); await p.waitForTimeout(600);
    await p.screenshot({path:`${prefix}-${name}.png`});
    // reopen (persistence)
    await p.reload(); await p.waitForTimeout(800);
    console.log(name, errs.length? 'ERRORS:\n  '+errs.join('\n  ') : 'no errors');
    await ctx.close();
  }
  await b.close();
})();
