#!/usr/bin/env python3
"""Inline vendor/three.min.js + src/*.js into a single offline HTML: dist/dvory.html"""
import pathlib
R = pathlib.Path(__file__).parent
order = ['bus.js','audio.js','meta.js','ui.js','chars.js','skate.js','world.js','obstacles.js','fx.js','core.js']
scripts = [(R/'vendor'/'three.min.js').read_text()]
for f in order:
    p = R/'src'/f
    if p.exists():
        scripts.append(f"/* ==== {f} ==== */\ntry{{\n{p.read_text()}\n}}catch(e){{console.error('module {f} failed',e);}}")
body = '\n'.join(f'<script>\n{s}\n</script>' for s in scripts)
html = f'''<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<meta name="theme-color" content="#2b2d33"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="ДВОРЫ">
<link rel="apple-touch-icon" href="icon-180.png"><link rel="icon" href="icon-180.png"><link rel="manifest" href="manifest.json">
<title>ДВОРЫ</title>
<style>html,body{{margin:0;height:100%;overflow:hidden;background:#2b2d33;overscroll-behavior:none;touch-action:none;
-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}}
canvas#game{{position:fixed;inset:0;width:100%;height:100%;display:block;touch-action:none}}</style>
</head><body><canvas id="game"></canvas>
{body}
</body></html>'''
(R/'dist').mkdir(exist_ok=True)
(R/'dist'/'dvory.html').write_text(html)
(R/'dist'/'index.html').write_text(html)
print('built dist/dvory.html', len(html)//1024, 'KB')
