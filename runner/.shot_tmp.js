const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:390,height:844}});p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>{if(m.type()!='log')console.log(m.text())});
for(const d of process.argv.slice(2)){await p.goto('file://'+'/tmp/claude-0/s/969270771502/scratchpad/world/p.html?d='+d);await p.waitForFunction(()=>window.info);console.log(d,JSON.stringify(await p.evaluate(()=>info)));await p.screenshot({path:'/tmp/claude-0/s/969270771502/scratchpad/world/z'+d+'.png'});}
await b.close();})();
