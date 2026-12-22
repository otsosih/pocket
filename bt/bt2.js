const fs=require('fs'),z=require('zlib');const {Strategy}=require('../strategy.js');
const D=JSON.parse(z.gunzipSync(fs.readFileSync('data.json.gz')));
const pct=a=>a[1]?`${(100*a[0]/a[1]).toFixed(1)}% (${a[1]})`:'-';
const C=k=>D[k].map(r=>({time:r[0],open:r[1],high:r[2],low:r[3],close:r[4]}));
for(const mk of['crypto','forex'])for(const tf of[1,5,15]){
  const S={},per={},V={};let bars=0,gap=0,gn=0;
  for(const k of Object.keys(D).filter(k=>k.endsWith('|'+tf)&&k.includes('/')===(mk==='forex'))){
    const c=C(k),I=Strategy.indicators(c),n=c.length;
    for(let i=60;i<n-2;i++){if(c[i+1].time-c[i].time!==tf*60)continue;bars++;
      gap+=Math.abs(c[i+1].open-c[i].close);gn+=Math.abs(c[i+1].close-c[i+1].open);
      const d=Strategy.decide(c,I,i),r=Math.sign(c[i+1].close-c[i+1].open),h=Math.floor((i-60)/(n-62)*4);if(!r)continue;
      const w=d.dir===r?1:0;const o=S[Math.abs(d.score)]??=[[0,0],[0,0],[0,0],[0,0],[0,0]];o[h][0]+=w;o[h][1]++;o[4][0]+=w;o[4][1]++;
      if(d.level===2){const p=per[k]??=[0,0];p[0]+=w;p[1]++;}
      for(const q in d.votes)if(d.votes[q]){const a=V[q]??=[0,0];a[1]++;if(d.votes[q]===r)a[0]++;}
    }}
  console.log(`\n=== ${mk} ${tf}m, свечей ${bars}, разрыв open/close ${(100*gap/gn).toFixed(1)}% хода`);
  console.log(' голоса',Object.entries(V).map(([q,a])=>q+' '+pct(a)).join(' | '));
  for(const q in S)console.log(' счёт',q,'всего',pct(S[q][4]).padEnd(16),'по четвертям:',S[q].slice(0,4).map(pct).join(' / '));
  for(const[n,f]of[['слабый',x=>x<3],['средний',x=>x>=3&&x<5],['сильный',x=>x>=5]]){const a=[0,0];for(const q in S)if(f(+q)){a[0]+=S[q][4][0];a[1]+=S[q][4][1];}console.log(' '+n,pct(a));}
  console.log(' сильный по парам:',Object.entries(per).map(([k,a])=>k+' '+pct(a)).join(' | '));
}
console.log('\n=== опоздание входа, крипта, из минуток');
for(const tf of[5,15]){const R={};for(const k of Object.keys(D).filter(k=>k.endsWith('USDT|1'))){const m=C(k),g=[];let i0=0;while(m[i0].time%(tf*60))i0++;
  for(let i=i0;i+tf<=m.length;i+=tf){const q=m.slice(i,i+tf);g.push({time:q[0].time,open:q[0].open,high:Math.max(...q.map(x=>x.high)),low:Math.min(...q.map(x=>x.low)),close:q[tf-1].close,e:i+tf});}
  const I=Strategy.indicators(g);for(let i=60;i<g.length-3;i++){const d=Strategy.decide(g,I,i);if(d.level<1)continue;for(const dl of[0,1,2]){const a=m[g[i].e+dl],b=m[g[i].e+dl+tf-1];if(!a||!b)continue;const r=Math.sign(b.close-a.open);if(!r)continue;const o=(R[d.level+'|'+dl]??=[0,0]);o[1]++;if(r===d.dir)o[0]++;}}}
  console.log(tf+'m',Object.entries(R).sort().map(([k,a])=>'уровень|мин опоздания '+k+': '+pct(a)).join('\n    '));}
