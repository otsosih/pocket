const fs=require('fs'),z=require('zlib');const {Strategy}=require('../strategy.js');
const D=JSON.parse(z.gunzipSync(fs.readFileSync('data.json.gz')));
const pct=(w,n)=>n?`${(100*w/n).toFixed(1)}% (${n})`:'-';
function solve(A,b){const n=b.length;for(let i=0;i<n;i++){let p=i;for(let j=i;j<n;j++)if(Math.abs(A[j][i])>Math.abs(A[p][i]))p=j;[A[i],A[p]]=[A[p],A[i]];[b[i],b[p]]=[b[p],b[i]];for(let j=i+1;j<n;j++){const f=A[j][i]/A[i][i];for(let k=i;k<n;k++)A[j][k]-=f*A[i][k];b[j]-=f*b[i];}}const x=Array(n).fill(0);for(let i=n-1;i>=0;i--){let s=b[i];for(let k=i+1;k<n;k++)s-=A[i][k]*x[k];x[i]=s/A[i][i];}return x;}
function logit(X,Y){const m=X[0].length;let w=Array(m).fill(0);for(let it=0;it<6;it++){const H=Array.from({length:m},(_,i)=>{const r=Array(m).fill(0);r[i]=20;return r}),g=w.map(v=>-20*v);for(let q=0;q<X.length;q++){const x=X[q];let t=0;for(let k=0;k<m;k++)t+=w[k]*x[k];const p=1/(1+Math.exp(-t)),v=p*(1-p),e=Y[q]-p;for(let a=0;a<m;a++){g[a]+=e*x[a];for(let b=0;b<=a;b++)H[a][b]+=v*x[a]*x[b];}}for(let a=0;a<m;a++)for(let b=a+1;b<m;b++)H[a][b]=H[b][a];const d=solve(H,g);w=w.map((v,k)=>v+d[k]);}return w;}
const REV=['bbOut','bbBack','rsi','stoch','cci','streak'],TR=['ema','ema50','macd','ao','sar'];
const cl=(v,a)=>Math.max(-a,Math.min(a,v||0));
for(const mk of['crypto','forex'])for(const tf of[1,5,15]){
  const keys=Object.keys(D).filter(k=>k.endsWith('|'+tf)&&(k.includes('/')===(mk==='forex')));if(!keys.length)continue;
  const S={},add=(n,te,w)=>{const o=S[n]??=[0,0,0,0];o[te*2+1]++;if(w)o[te*2]++;};
  const Xt=[],Yt=[],Xe=[],Ye=[];let ties=0,all=0;
  for(const k of keys){const c=D[k].map(r=>({time:r[0],open:r[1],high:r[2],low:r[3],close:r[4]}));const I=Strategy.indicators(c),n=c.length,cut=Math.floor(n*.6);let pr=null;
    for(let i=60;i<n-2;i++){const v=Strategy.votes(c,I,i);
      if(c[i+2].time-c[i].time!==tf*120)continue;
      const r=Math.sign(c[i+1].close-c[i+1].open),r2=Math.sign(c[i+2].close-c[i+2].open),te=i>=cut?1:0;all++;if(!r)ties++;
      const dirs={};for(const q in v)dirs[q]=v[q];
      const R=REV.reduce((a,q)=>a+v[q],0),T=TR.reduce((a,q)=>a+v[q],0);
      for(const m of[2,3,4,5])if(Math.abs(R)>=m)dirs['rev>='+m]=Math.sign(R);
      for(const m of[3,5])if(Math.abs(T)>=m)dirs['trend>='+m]=Math.sign(T);
      const A=R+T;for(const m of[1,3,5])if(Math.abs(A)>=m)dirs['all>='+m]=Math.sign(A);
      const o=I.rsi;dirs.oldBot=c[i].close>I.e50[i]&&o[i-1]<40&&o[i]>=40?1:c[i].close<I.e50[i]&&o[i-1]>60&&o[i]<=60?-1:0;
      for(const q in dirs)if(dirs[q]){if(r)add(q,te,dirs[q]===r);if(r2&&(q.startsWith('rev')||q==='bbBack'))add(q+' (вход через свечу)',te,dirs[q]===r2);}
      if(r){const a=I.atr[i]||1e-9,b=I.bb,x=[1,cl((c[i].close-b.mid[i])/((b.up[i]-b.mid[i])||1e-9),2),(I.rsi[i]-50)/20,(I.k[i]-50)/40,cl(I.cci[i]/100,3),cl((c[i].close-c[i].open)/a,3),cl((c[i].close-c[i-3].close)/a/2,3),cl((c[i].close-I.e50[i])/a/4,3),cl(I.hist[i]/a*3,3),v.bbOut,v.bbBack,v.streak,v.ema,v.sar,v.ao];(te?Xe:Xt).push(x);(te?Ye:Yt).push(r>0?1:0);}
    }}
  console.log(`\n=== ${mk} ${tf}m | без движения ${(100*ties/all).toFixed(1)}% | метод: старая часть -> новая часть`);
  for(const[q,o]of Object.entries(S))console.log(q.padEnd(30),pct(o[0],o[1]).padEnd(18),'->',pct(o[2],o[3]));
  const w=logit(Xt,Yt);const P=Xe.map((x,i)=>[1/(1+Math.exp(-x.reduce((s,v,k)=>s+v*w[k],0))),Ye[i]]).map(([p,y])=>[Math.abs(p-.5),(p>.5)===(y===1)]).sort((a,b)=>b[0]-a[0]);
  console.log('МОДЕЛЬ веса',w.map(v=>+v.toFixed(3)).join(','));
  for(const f of[.01,.02,.05,.1,.25,1]){const n=Math.floor(P.length*f),q=P.slice(0,n);console.log('  модель, самые уверенные',f*100+'%',pct(q.filter(a=>a[1]).length,n),'порог',n?q[n-1][0].toFixed(3):'');}
}
