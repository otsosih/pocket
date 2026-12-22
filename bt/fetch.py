import os,time,json,gzip,requests
S=requests.Session(); out={}
now=int(time.time()*1000)
for tf,days in ((1,40),(5,150),(15,365)):
    for s in ["BTCUSDT","ETHUSDT","SOLUSDT","XRPUSDT","BNBUSDT","DOGEUSDT"]:
        t=now-days*86400000; rows=[]
        while True:
            d=S.get("https://data-api.binance.vision/api/v3/klines",params=dict(symbol=s,interval=f"{tf}m",startTime=t,limit=1000),timeout=20).json()
            if not isinstance(d,list): print(s,tf,d); break
            rows+=[[k[0]//1000]+[float(x) for x in k[1:5]] for k in d]
            if len(d)<1000: break
            t=d[-1][0]+1
        out[f"{s}|{tf}"]=rows[:-1]; print(s,tf,len(rows),flush=True)
key=os.environ.get("TWELVE_KEY","")
from datetime import datetime,timezone
if key:
    for tf in (1,5,15):
        for s in ["EUR/CHF","USD/CHF","CAD/JPY","EUR/GBP","AUD/JPY","USD/CAD"]:
            time.sleep(8.5)
            d=S.get("https://api.twelvedata.com/time_series",params=dict(symbol=s,interval=f"{tf}min",outputsize=5000,timezone="UTC",apikey=key),timeout=30).json()
            if "values" not in d: print(s,tf,str(d.get("message")).replace(key,"***")); continue
            r=[[int(datetime.fromisoformat(v["datetime"]).replace(tzinfo=timezone.utc).timestamp())]+[float(v[k]) for k in("open","high","low","close")] for v in d["values"]][::-1]
            out[f"{s}|{tf}"]=r[:-1]; print(s,tf,len(r),r[0][0],flush=True)
with gzip.open("data.json.gz","wt") as f: json.dump(out,f)
print(os.path.getsize("data.json.gz"))
