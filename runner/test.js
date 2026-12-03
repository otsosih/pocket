// node test.js "<query e.g. auto=1>" /out/prefix [seconds]
const { execSync } = require('child_process'); const path=require('path');
const { chromium } = require('playwright');
const q = process.argv[2] ?? 'auto=1', prefix = process.argv[3] || '/tmp/dvory', secs = +(process.argv[4]||14);
execSync('python3 '+path.join(__dirname,'build.py'),{stdio:'inherit'});
(async()=>{
  const b = await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const ctx = await b.newContext({viewport:{width:390,height:844},hasTouch:true,deviceScaleFactor:1});
  const p = await ctx.newPage(); const errs=[];
  p.on('pageerror',e=>errs.push('pageerror: '+e.message));
  p.on('console',m=>{ if((m.type()==='error'||m.type()==='warning')&&!/GL Driver|GPU stall/.test(m.text())) errs.push(m.type()+': '+m.text()); });
  await p.goto('file://'+path.join(__dirname,'dist','dvory.html')+'?'+q);
  await p.waitForTimeout(1500);
  await p.screenshot({path:prefix+'-0.png'});
  // press start (tap centre) — UI start button or core auto-start
  await p.mouse.click(195,600); await p.keyboard.press('Space');
  const shots=4;
  for(let i=1;i<=shots;i++){ await p.waitForTimeout(secs*1000/shots); await p.screenshot({path:`${prefix}-${i}.png`}); }
  const fps = await p.evaluate(()=>window.G&&G.debug?JSON.stringify(G.debug()):'n/a').catch(()=>'n/a');
  console.log('debug:', fps);
  console.log(errs.length?'ERRORS:\n  '+[...new Set(errs)].slice(0,30).join('\n  '):'no errors');
  await b.close();
})();
