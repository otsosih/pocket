/* «ДВОРЫ» — G.UI : DOM overlay (menu, HUD, pause, game over, toast, tutorial).
   Pure DOM + injected CSS; no external assets. */
window.G = window.G || {};
(function () {
  'use strict';
  var FONT = 'Impact,Haettenschweiler,"Oswald","Arial Narrow Bold","Arial Narrow","Roboto Condensed","Liberation Sans Narrow","DejaVu Sans Condensed","Liberation Sans",Arial,sans-serif';
  var MONO = '"VT323","Courier New","Liberation Mono","DejaVu Sans Mono",monospace';
  var HAND = '"Comic Sans MS","Segoe Print","Marker Felt","Bradley Hand","Liberation Sans Narrow","Arial Narrow",sans-serif';

  // ---------- inline SVG ----------
  var SVG = {
    coin: '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14.5" fill="#6b4410"/><circle cx="16" cy="16" r="13" fill="#d9a640"/><path d="M6 12a11 11 0 0 1 14-7" fill="none" stroke="#ffe9a8" stroke-width="2.5" stroke-linecap="round" opacity=".8"/><circle cx="16" cy="16" r="10" fill="none" stroke="#8a5a18" stroke-width="1.2" stroke-dasharray="1.5 1.5"/><text x="16" y="21.5" text-anchor="middle" font-family="Impact,Arial Black,sans-serif" font-weight="900" font-size="15" fill="#7a4c12">5</text></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>',
    music: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17.5V5.5l11-2.5v12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><ellipse cx="6.5" cy="17.8" rx="3" ry="2.4" fill="currentColor"/><ellipse cx="17.5" cy="15.3" rx="3" ry="2.4" fill="currentColor"/></svg>',
    sfx: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h4l5-4.5v15L7 15H3z" fill="currentColor"/><path d="M15.5 8.5c1.6 1.8 1.6 5.2 0 7M18.3 6c3 3.2 3 8.8 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    slash: '<svg class="dv-slash" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21L21 3" stroke="#c8302a" stroke-width="3.2" stroke-linecap="round"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h13M12 5.5l7 6.5-7 6.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    redo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.5 8.5A7.5 7.5 0 1 0 19.5 14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M20 3.5v6h-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    // power-ups (VIBE: walkman = magnet, «Турбо» gum = jump, skateboard = board, 9999-in-1 cartridge = x2)
    magnet: '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="5" y="6" width="22" height="21" rx="2.5" fill="#2f5d8a" stroke="#0e1d2c" stroke-width="1.5"/><rect x="8" y="9" width="16" height="9" rx="1.5" fill="#1a1a1a"/><circle cx="12" cy="13.5" r="2.6" fill="#e9e4d6"/><circle cx="20" cy="13.5" r="2.6" fill="#e9e4d6"/><circle cx="12" cy="13.5" r="1" fill="#1a1a1a"/><circle cx="20" cy="13.5" r="1" fill="#1a1a1a"/><rect x="8" y="21" width="5" height="3" fill="#c8302a"/><rect x="15" y="21" width="4" height="3" fill="#e9e4d6"/><rect x="21" y="21" width="3" height="3" fill="#e9e4d6"/><path d="M9 6C9 1.5 23 1.5 23 6" fill="none" stroke="#1a1a1a" stroke-width="2"/></svg>',
    jump: '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="4" y="8" width="24" height="16" rx="1.5" fill="#f2a541" stroke="#5c3008" stroke-width="1.5" transform="rotate(-8 16 16)"/><rect x="4" y="13" width="24" height="6" fill="#c8302a" transform="rotate(-8 16 16)"/><text x="16" y="19.4" text-anchor="middle" font-family="Impact,Arial Black,sans-serif" font-size="7.5" font-weight="900" fill="#fff" transform="rotate(-8 16 16)">ТУРБО</text><path d="M16 1.5l3 4h-6z" fill="#fff"/></svg>',
    board: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2.5 14.5c1 3 2.5 3.5 5 3.5h17c2.5 0 4-.5 5-3.5" fill="none" stroke="#1a1a1a" stroke-width="5" stroke-linecap="round"/><path d="M2.5 14.5c1 3 2.5 3.5 5 3.5h17c2.5 0 4-.5 5-3.5" fill="none" stroke="#d9b53a" stroke-width="2.6" stroke-linecap="round"/><circle cx="9" cy="23" r="3.2" fill="#e9e4d6" stroke="#1a1a1a" stroke-width="1.5"/><circle cx="23" cy="23" r="3.2" fill="#e9e4d6" stroke="#1a1a1a" stroke-width="1.5"/></svg>',
    x2: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M6 4h20v20l-3 4H9l-3-4z" fill="#3a3936" stroke="#111" stroke-width="1.5"/><rect x="8.5" y="6.5" width="15" height="12" fill="#e9e4d6"/><rect x="8.5" y="6.5" width="15" height="3.5" fill="#c8302a"/><text x="16" y="17.6" text-anchor="middle" font-family="Impact,Arial Black,sans-serif" font-size="8" font-weight="900" fill="#111">×2</text><path d="M10 24h12" stroke="#d9b53a" stroke-width="2"/></svg>',
    head: '<svg viewBox="0 0 120 130" aria-hidden="true"><path d="M20 130c2-26 14-38 40-40 26 2 38 14 40 40z" fill="#efeae0"/><path d="M20 130c2-26 14-38 40-40 26 2 38 14 40 40h-14c-3-14-12-22-26-22s-23 8-26 22z" fill="#3a3936" opacity=".35"/><path d="M60 6c-22 0-33 17-33 40 0 18 6 33 13 42 6 7 14 10 20 10s14-3 20-10c7-9 13-24 13-42 0-23-11-40-33-40z" fill="#16171a"/><path d="M33 44c8-3 18-4 27-4s19 1 27 4l-2 12c-8-2-17-3-25-3s-17 1-25 3z" fill="#c9a07e"/><ellipse cx="47" cy="48.5" rx="5" ry="2.8" fill="#2a1a10"/><ellipse cx="73" cy="48.5" rx="5" ry="2.8" fill="#2a1a10"/><path d="M40 92c-6 6-8 14-8 22M80 92c6 6 8 14 8 22" stroke="#16171a" stroke-width="8"/></svg>',
    fly: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M14 22q2 9 2 9q0 0 2-9z" fill="#ffb02e"/><path d="M15 22q1 5 1 6q0 0 1-6z" fill="#fff6c0"/><path d="M16 1.5c4 3.5 5.2 9 5.2 15.5H10.8C10.8 10.5 12 5 16 1.5z" fill="#c8302a" stroke="#3a0d0a" stroke-width="1.2"/><rect x="11" y="9" width="10" height="3.2" fill="#efeae0"/><path d="M11 15l-4.5 7h4.5zM21 15l4.5 7H21z" fill="#d9b53a" stroke="#5c3008" stroke-width="1"/><path d="M12 17h8l-1 5h-6z" fill="#3a3936"/></svg>',
    pie: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M10 7c0-2 2-2 2-4M16 6c0-2 2-2 2-4M22 7c0-2 2-2 2-4" fill="none" stroke="#efeae0" stroke-width="1.4" stroke-linecap="round" opacity=".7"/><path d="M2.5 20c0-6.5 6-10.5 13.5-10.5S29.5 13.5 29.5 20c0 3.5-5 5.5-13.5 5.5S2.5 23.5 2.5 20z" fill="#c98a3a" stroke="#4f2a08" stroke-width="1.5"/><path d="M5.5 16.5c2.5-3 6-4.6 10.5-4.6s8 1.6 10.5 4.6" fill="none" stroke="#f3cd84" stroke-width="2.2" stroke-linecap="round"/><path d="M8 21.5l2-3M13.5 22l2-3M19 22l2-3M24 21l1.5-2.5" stroke="#7a4a14" stroke-width="1.5" stroke-linecap="round"/></svg>',
    box: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3.5 10.5L16 5.5l12.5 5v15L16 30.5 3.5 25.5z" fill="#b98a4e" stroke="#3e2812" stroke-width="1.4" stroke-linejoin="round"/><path d="M3.5 10.5L16 15.5l12.5-5M16 15.5v15" fill="none" stroke="#3e2812" stroke-width="1.4"/><path d="M9.5 8l12.5 5v5" fill="none" stroke="#e2d6a8" stroke-width="3"/><path d="M16 15.5l12.5-5v15L16 30.5z" fill="#000" opacity=".18"/><text x="9.6" y="26" text-anchor="middle" font-family="Impact,Arial Black,sans-serif" font-size="10" font-weight="900" fill="#2a1a0a">?</text></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13l5 5L20 6" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H7M12 5.5L5 12l7 6.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><path d="M3.5 6l1.2 1.2L6.8 5M3.5 12l1.2 1.2 2.1-2.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="5" cy="18" r="1.6" fill="currentColor"/></svg>',
    kiosk: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9l2-5h14l2 5z" fill="currentColor"/><path d="M4 9v11h16V9" fill="none" stroke="currentColor" stroke-width="2.2"/><rect x="7" y="12" width="10" height="5" fill="currentColor" opacity=".55"/></svg>'
  };
  var POWER_NAMES = { magnet: 'МАГНИТ', jump: 'ТУРБО', board: 'СКЕЙТ', x2: '×2', fly: 'САЛЮТ' };

  // ---------- CSS ----------
  var CSS = [
    '#dv-ui{position:fixed;inset:0;z-index:20;pointer-events:none;font-family:' + FONT + ';color:#efeae0;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;overflow:hidden;line-height:1.05;',
    '--sat:env(safe-area-inset-top,0px);--sab:env(safe-area-inset-bottom,0px);--sal:env(safe-area-inset-left,0px);--sar:env(safe-area-inset-right,0px)}',
    '#dv-ui *{box-sizing:border-box}',
    ':where(#dv-ui) button{font-family:inherit;border:0;margin:0;padding:0;background:none;color:inherit;cursor:pointer;-webkit-appearance:none;appearance:none;touch-action:manipulation}',
    '#dv-ui [data-ui-hit]{pointer-events:auto}',
    '.dv-scr{position:absolute;inset:0;display:none;pointer-events:none}',
    '.dv-scr.on{display:block}',
    /* ---- shared: spray text ---- */
    '.dv-spray{color:#efeae0;text-shadow:0 0 1px #efeae0,0 0 6px rgba(239,234,224,.45),0 0 18px rgba(239,234,224,.15),3px 4px 0 rgba(0,0,0,.55)}',
    '.dv-cond{font-stretch:condensed;letter-spacing:-.02em}',
    /* ---- enamel sign button ---- */
    '.dv-enamel{position:relative;display:flex;align-items:center;justify-content:center;gap:.4em;min-height:56px;padding:.35em 1.1em;border-radius:12px;',
    'background:radial-gradient(ellipse at 30% 20%,#3f74b8 0%,#24539a 45%,#173d78 100%);color:#fff;font-weight:900;text-transform:uppercase;letter-spacing:.04em;',
    'box-shadow:inset 0 0 0 3px #173d78,inset 0 0 0 6px #f4f1e8,inset 0 2px 0 7px rgba(255,255,255,.12),0 6px 0 #0d2448,0 10px 18px rgba(0,0,0,.55);',
    'text-shadow:0 2px 0 rgba(0,0,0,.35);transition:transform .08s ease,box-shadow .08s ease}',
    '.dv-enamel::before,.dv-enamel::after{content:"";position:absolute;top:50%;width:7px;height:7px;margin-top:-3.5px;border-radius:50%;',
    'background:radial-gradient(circle at 35% 35%,#e8e4da,#7d7a72 60%,#3d3b36);box-shadow:0 1px 1px rgba(0,0,0,.6)}',
    '.dv-enamel::before{left:12px}.dv-enamel::after{right:12px}',
    '.dv-enamel .dv-chip{position:absolute;border-radius:40% 60% 55% 45%;background:radial-gradient(circle,#2a2622 0%,#4b3a2a 55%,#7a4b2a 100%);opacity:.85;pointer-events:none}',
    '.dv-enamel:active,.dv-enamel.dv-press{transform:translateY(4px);box-shadow:inset 0 0 0 3px #173d78,inset 0 0 0 6px #f4f1e8,0 2px 0 #0d2448,0 4px 8px rgba(0,0,0,.5)}',
    '.dv-enamel svg{width:1em;height:1em;flex:none}',
    '.dv-enamel.dv-white{background:radial-gradient(ellipse at 30% 20%,#ffffff 0%,#ece8de 50%,#cfc9bb 100%);color:#1e4a8c;text-shadow:none;',
    'box-shadow:inset 0 0 0 3px #cfc9bb,inset 0 0 0 5px #1e4a8c,0 5px 0 #7d786c,0 9px 16px rgba(0,0,0,.5)}',
    '.dv-enamel.dv-white:active,.dv-enamel.dv-white.dv-press{box-shadow:inset 0 0 0 3px #cfc9bb,inset 0 0 0 5px #1e4a8c,0 1px 0 #7d786c,0 3px 6px rgba(0,0,0,.5)}',
    '.dv-sq{width:56px;height:56px;min-height:56px;padding:0;border-radius:10px;font-size:28px}',
    '.dv-sq::before,.dv-sq::after{top:6px;margin-top:0;width:5px;height:5px}.dv-sq::before{left:6px}.dv-sq::after{right:6px}',
    '.dv-sq .dv-slash{position:absolute;inset:8px;width:auto;height:auto;display:none}',
    '.dv-sq.off{filter:saturate(.25) brightness(.8)}.dv-sq.off .dv-slash{display:block}',
    /* ---- price tag (kiosk) ---- */
    '.dv-tag{position:relative;background:#f6f0cf;color:#1a1a1a;border-radius:3px 3px 4px 4px;padding:20px 12px 8px;text-align:center;',
    'box-shadow:0 3px 0 rgba(0,0,0,.25),0 8px 16px rgba(0,0,0,.45);background-image:repeating-linear-gradient(0deg,transparent 0 13px,rgba(60,90,160,.12) 13px 14px)}',
    '.dv-tag::before{content:attr(data-h);position:absolute;left:0;right:0;top:0;height:17px;background:#b8352e;color:#fff;font-size:12px;line-height:17px;letter-spacing:.14em;border-radius:3px 3px 0 0}',
    '.dv-tag::after{content:"";position:absolute;top:4px;right:7px;width:9px;height:9px;border-radius:50%;background:#2b2d33;box-shadow:inset 0 1px 2px #000}',
    '.dv-tag b{display:block;font-size:30px;font-weight:900;letter-spacing:-.01em;font-family:' + HAND + ';color:#1b2d6e;transform:rotate(-2deg)}',
    '.dv-tag small{display:block;font-size:10px;letter-spacing:.12em;color:#5d574a;margin-top:2px}',
    /* ---- torn paper ---- */
    '.dv-paper{position:relative;background-color:#e8e0c8;color:#2a2622;',
    'background-image:radial-gradient(ellipse at 20% 15%,rgba(140,110,50,.18),transparent 45%),radial-gradient(ellipse at 85% 80%,rgba(120,90,40,.22),transparent 40%),radial-gradient(circle at 70% 30%,rgba(255,255,255,.35),transparent 30%),repeating-linear-gradient(90deg,rgba(0,0,0,.025) 0 2px,transparent 2px 5px);',
    '}'+
    '.dv-poster{filter:drop-shadow(0 8px 14px rgba(0,0,0,.55))}',
    '.dv-tape{position:absolute;width:74px;height:22px;background:rgba(222,210,170,.72);box-shadow:0 1px 2px rgba(0,0,0,.25);z-index:2}',
    /* ---- VHS OSD ---- */
    '.dv-osd{font-family:' + MONO + ';font-weight:700;color:#f4f4f4;letter-spacing:.06em;text-shadow:2px 0 rgba(255,40,60,.65),-2px 0 rgba(40,140,255,.65),0 0 6px rgba(255,255,255,.4)}',
    '.dv-rec{color:#ff3b30}.dv-blink{animation:dvBlink 1s steps(1) infinite}',
    '@keyframes dvBlink{50%{opacity:0}}',
    '.dv-scan{position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(0,0,0,.22) 0 1px,transparent 1px 3px);mix-blend-mode:multiply}',
    '.dv-trk{position:absolute;left:0;right:0;height:14px;pointer-events:none;background:linear-gradient(rgba(255,255,255,0),rgba(255,255,255,.12),rgba(255,255,255,0));animation:dvTrk 5s linear infinite}',
    '@keyframes dvTrk{0%{top:-5%}100%{top:105%}}',
    /* ---- drips ---- */
    '.dv-drip{position:absolute;width:5px;border-radius:0 0 3px 3px;background:currentColor;transform-origin:top;animation:dvDrip 2.8s ease-in forwards}',
    '.dv-drip::after{content:"";position:absolute;left:-1px;bottom:-3px;width:calc(100% + 2px);height:6px;border-radius:50%;background:currentColor}',
    '@keyframes dvDrip{0%{transform:scaleY(0)}100%{transform:scaleY(1)}}',
    /* ================= MENU ================= */
    '#dv-menu{background:radial-gradient(ellipse at 50% 38%,rgba(30,32,38,.15) 0%,rgba(20,21,26,.55) 55%,rgba(10,10,14,.88) 100%),linear-gradient(180deg,rgba(20,22,28,.65) 0%,rgba(20,22,28,0) 35%,rgba(20,22,28,0) 60%,rgba(12,12,16,.8) 100%)}',
    '#dv-menu .dv-col{position:absolute;inset:0;padding:calc(14px + var(--sat)) calc(16px + var(--sar)) calc(16px + var(--sab)) calc(16px + var(--sal));display:flex;flex-direction:column;align-items:center}',
    '.dv-osdbar{width:100%;display:flex;justify-content:space-between;font-size:17px}',
    '.dv-titlewrap{position:relative;margin-top:5vh;transform:rotate(-4deg);text-align:center}',
    '.dv-title{position:relative;font-size:clamp(70px,22vw,150px);font-weight:900;line-height:.9;letter-spacing:-.02em;transform:scaleY(1.18);color:#efeae0;',
    'text-shadow:0 0 2px #efeae0,0 0 10px rgba(239,234,224,.5),0 0 28px rgba(239,234,224,.18),5px 6px 0 rgba(0,0,0,.6);-webkit-text-stroke:1px rgba(255,255,255,.4)}',
    '.dv-title .dv-drip{color:#e3ddcd;top:78%}',
    '.dv-under{display:block;width:100%;height:30px;margin-top:-4px}',
    '.dv-sub{display:inline-block;margin-top:4px;padding:8px 18px 9px;font-family:' + HAND + ';font-size:clamp(17px,5vw,24px);font-weight:700;color:#1a1a1a;transform:rotate(2.5deg);',
    'background:#d9b53a;clip-path:polygon(0 8%,4% 0,12% 6%,22% 1%,35% 5%,47% 0,60% 6%,72% 1%,85% 5%,96% 0,100% 12%,98% 55%,100% 92%,93% 100%,80% 95%,66% 100%,52% 95%,38% 100%,24% 96%,12% 100%,2% 95%,1% 50%);',
    'box-shadow:0 4px 10px rgba(0,0,0,.4)}',
    '.dv-tags{display:flex;gap:18px;margin-top:auto;justify-content:center;align-items:flex-start}',
    '.dv-tags .dv-tag{min-width:124px}',
    '.dv-tags .dv-tag:nth-child(1){transform:rotate(-4deg)}.dv-tags .dv-tag:nth-child(2){transform:rotate(3deg) translateY(6px)}',
    '.dv-tag .dv-ci{display:inline-block;width:24px;height:24px;vertical-align:-3px;margin-right:5px}',
    '.dv-start{margin-top:26px;width:min(84vw,360px);min-height:84px;font-size:44px;animation:dvPulse 1.8s ease-in-out infinite}',
    '.dv-start svg{width:.85em;height:.85em}',
    '@keyframes dvPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.035)}}',
    '.dv-start:active{animation:none}',
    '.dv-mrow{display:flex;gap:14px;margin-top:22px;align-items:center}',
    '.dv-foot{margin-top:14px;font-size:11px;letter-spacing:.18em;color:rgba(239,234,224,.4)}',
    /* ================= HUD ================= */
    '#dv-hud .dv-tl{position:absolute;top:calc(10px + var(--sat));left:calc(10px + var(--sal));display:flex;flex-direction:column;align-items:flex-start;gap:8px}',
    '#dv-hud .dv-tr{position:absolute;top:calc(10px + var(--sat));right:calc(10px + var(--sar));display:flex;flex-direction:column;align-items:flex-end;gap:8px}',
    '.dv-pausebtn{width:52px;height:52px;min-height:52px;font-size:26px;border-radius:10px}',
    '.dv-odo{position:relative;display:flex;margin-top:12px;padding:5px 6px 6px;border-radius:6px;',
    'background:radial-gradient(circle at 15% 80%,rgba(138,75,42,.85),transparent 35%),radial-gradient(circle at 90% 20%,rgba(138,75,42,.7),transparent 30%),linear-gradient(180deg,#6e6d68,#4a4844 60%,#3a3936);',
    'box-shadow:inset 0 1px 0 rgba(255,255,255,.25),inset 0 -2px 0 rgba(0,0,0,.4),0 4px 10px rgba(0,0,0,.5)}',
    '.dv-odo::before{content:"ОЧКИ";position:absolute;top:-13px;right:4px;font-size:11px;letter-spacing:.2em;color:#efeae0;text-shadow:0 1px 2px #000}',
    '.dv-dig{position:relative;width:22px;height:34px;margin:0 1px;overflow:hidden;border-radius:2px;background:linear-gradient(180deg,#000 0%,#1c1c1c 22%,#2a2a2a 50%,#1c1c1c 78%,#000 100%)}',
    '.dv-dig i{position:absolute;left:0;right:0;top:0;display:flex;flex-direction:column;font-style:normal;transition:transform .18s ease-out;will-change:transform}',
    '.dv-dig i span{display:block;height:34px;line-height:34px;text-align:center;font-size:27px;font-family:' + FONT + ';font-weight:900;color:#f2ede0}',
    '.dv-dig.lead i span{color:#5f5c55}',
    '.dv-dig::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.6),transparent 30%,transparent 70%,rgba(0,0,0,.6));pointer-events:none}',
    '.dv-coins{display:flex;align-items:center;gap:6px;padding:4px 12px 4px 6px;background:#f6f0cf;color:#1b2d6e;border-radius:3px;transform:rotate(-2deg);',
    'box-shadow:0 3px 8px rgba(0,0,0,.45);border-left:6px solid #b8352e;font-family:' + HAND + ';font-weight:900;font-size:24px}',
    '.dv-coins svg{width:26px;height:26px}',
    '.dv-coins.bump{animation:dvBump .2s ease-out}',
    '@keyframes dvBump{50%{transform:rotate(-2deg) scale(1.12)}}',
    '.dv-mult{font-size:30px;font-weight:900;color:#d9b53a;transform:rotate(-6deg);text-shadow:0 0 1px #d9b53a,0 0 8px rgba(217,181,58,.45),2px 3px 0 #000,-1px -1px 0 #000;transition:opacity .2s}',
    '.dv-mult.hot{color:#ff5a3c;text-shadow:0 0 1px #ff5a3c,0 0 10px rgba(255,90,60,.6),2px 3px 0 #000,-1px -1px 0 #000}',
    '.dv-dist{font-size:22px;font-weight:900;letter-spacing:.02em}',
    '.dv-dist small{font-size:.7em;margin-left:2px;opacity:.85}',
    '.dv-pws{display:flex;flex-direction:column;gap:8px;margin-top:2px}',
    '.dv-pw{position:relative;width:60px;height:60px;border-radius:50%;background:radial-gradient(circle at 40% 35%,rgba(70,70,74,.92),rgba(24,24,28,.92));box-shadow:0 3px 8px rgba(0,0,0,.5);animation:dvIn .25s ease-out}',
    '.dv-pw svg.ring{position:absolute;inset:0;width:60px;height:60px;transform:rotate(-90deg)}',
    '.dv-pw .ico{position:absolute;left:13px;top:13px;width:34px;height:34px}',
    '.dv-pw .ico svg{width:34px;height:34px}',
    '.dv-pw .lbl{position:absolute;left:64px;top:20px;font-size:15px;letter-spacing:.06em;white-space:nowrap;text-shadow:1px 2px 0 #000}',
    '.dv-pw.low .ring{animation:dvLow .5s ease-in-out infinite alternate}',
    '@keyframes dvLow{to{opacity:.35}}',
    '@keyframes dvIn{from{transform:scale(.3);opacity:0}to{transform:none;opacity:1}}',
    /* ================= TOAST ================= */
    '#dv-toast{position:absolute;left:0;right:0;top:27%;display:flex;justify-content:center;pointer-events:none}',
    '.dv-tst{font-size:clamp(40px,12vw,64px);font-weight:900;letter-spacing:.02em;color:#d9b53a;transform:rotate(-5deg);padding:4px 18px;',
    'text-shadow:0 0 2px #d9b53a,0 0 12px rgba(217,181,58,.5),3px 4px 0 #111,-2px -2px 0 #111,2px -2px 0 #111,-2px 2px 0 #111;animation:dvToast 1.3s ease-out forwards}',
    '@keyframes dvToast{0%{transform:rotate(-5deg) scale(2.2);opacity:0}12%{transform:rotate(-5deg) scale(.92);opacity:1}20%{transform:rotate(-5deg) scale(1)}78%{opacity:1;transform:rotate(-5deg) translateY(0)}100%{opacity:0;transform:rotate(-5deg) translateY(-26px)}}',
    /* ================= PAUSE ================= */
    '#dv-pause{background:rgba(14,15,20,.72)}',
    '#dv-pause .dv-col,#dv-over .dv-col{position:absolute;inset:0;padding:calc(16px + var(--sat)) calc(16px + var(--sar)) calc(18px + var(--sab)) calc(16px + var(--sal));display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px}',
    '.dv-ptitle{font-size:clamp(56px,17vw,96px);display:flex;align-items:center;gap:14px}',
    '.dv-ptitle svg{width:.7em;height:.7em}',
    '.dv-ptime{font-size:20px;margin-top:-8px;margin-bottom:18px;opacity:.85}',
    '.dv-wide{width:min(80vw,320px);min-height:64px;font-size:30px}',
    '.dv-wide2{width:min(64vw,250px);min-height:56px;font-size:24px}',
    /* ================= GAME OVER ================= */
    '#dv-over{background:radial-gradient(ellipse at 50% 40%,rgba(30,20,20,.55),rgba(8,8,10,.9))}',
    '.dv-pbg{position:absolute;inset:0;z-index:0}.dv-pin{position:relative;z-index:1}.dv-poster>.dv-pbg{position:absolute;z-index:0}',
    '.dv-poster{position:relative;width:min(84vw,340px);padding:26px 22px 20px;transform:rotate(-1.5deg);animation:dvSlide .45s cubic-bezier(.2,1.3,.4,1) both}',
    '@keyframes dvSlide{from{transform:translateY(-60vh) rotate(-8deg)}to{transform:rotate(-1.5deg)}}',
    '.dv-poster h3{margin:0;font-size:15px;letter-spacing:.32em;text-align:center;color:#2a2622;font-weight:900}',
    '.dv-poster h2{margin:2px 0 8px;font-size:38px;letter-spacing:.04em;text-align:center;color:#2a2622;transform:scaleY(1.15);font-weight:900}',
    '.dv-mug{display:block;margin:0 auto 8px;width:96px;height:104px;background:#bdb5a0;border:3px solid #2a2622;filter:grayscale(1) contrast(1.1)}',
    '.dv-stats{font-family:' + MONO + ';font-size:17px;font-weight:700;color:#2a2622}',
    '.dv-stats div{display:flex;justify-content:space-between;border-bottom:1.5px dotted rgba(42,38,34,.5);padding:5px 0 3px}',
    '.dv-stats div b{font-family:' + FONT + ';font-size:22px;font-weight:900;color:#1b2d6e}',
    '.dv-stamp{position:absolute;left:50%;top:36%;padding:4px 14px;border:5px solid #c8302a;border-radius:8px;color:#c8302a;font-size:clamp(40px,12.5vw,58px);font-weight:900;white-space:nowrap;letter-spacing:.03em;',
    'transform:translate(-50%,-50%) rotate(-14deg);opacity:.88;mix-blend-mode:multiply;box-shadow:inset 0 0 0 2px rgba(200,48,42,.5);',
    '-webkit-mask-image:radial-gradient(circle at 30% 40%,#000 55%,rgba(0,0,0,.65) 56%,#000 60%),repeating-linear-gradient(35deg,#000 0 6px,rgba(0,0,0,.7) 6px 8px);-webkit-mask-composite:source-in;mask-composite:intersect;',
    'animation:dvStamp .35s .45s cubic-bezier(.3,1.6,.5,1) both}',
    '@keyframes dvStamp{0%{transform:translate(-50%,-50%) rotate(-14deg) scale(3.2);opacity:0}70%{opacity:.95}100%{transform:translate(-50%,-50%) rotate(-14deg) scale(1);opacity:.88}}',
    '.dv-reason{margin-top:8px;text-align:center;font-family:' + HAND + ';font-size:17px;font-weight:700;color:#8a2a20;transform:rotate(-1deg)}',
    '.dv-rec-badge{position:absolute;right:-18px;top:-22px;width:108px;height:108px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:17px;line-height:1;color:#b8352e;font-weight:900;',
    'background:#ffd84a;clip-path:polygon(50% 0,59% 13%,75% 7%,77% 23%,93% 25%,87% 40%,100% 50%,87% 60%,93% 75%,77% 77%,75% 93%,59% 87%,50% 100%,41% 87%,25% 93%,23% 77%,7% 75%,13% 60%,0 50%,13% 40%,7% 25%,23% 23%,25% 7%,41% 13%);',
    'transform:rotate(14deg);animation:dvBadge .5s .8s cubic-bezier(.3,1.8,.5,1) both;z-index:3}',
    '.dv-rec-badge span{display:block;transform:rotate(-4deg)}',
    '@keyframes dvBadge{from{transform:rotate(-40deg) scale(0)}to{transform:rotate(14deg) scale(1)}}',
    '.dv-obtns{display:flex;flex-direction:column;align-items:center;gap:14px;margin-top:8px;animation:dvUp .4s .6s ease-out both}',
    '@keyframes dvUp{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}',
    /* ================= TUTORIAL ================= */
    '#dv-tut{transition:opacity .35s}',
    '#dv-tut.fade{opacity:0}',
    '.dv-tutbox{position:absolute;left:50%;bottom:calc(16% + var(--sab));transform:translateX(-50%);width:min(88vw,360px);display:flex;flex-direction:column;align-items:center;gap:10px}',
    '.dv-pad{position:relative;width:170px;height:170px}',
    '.dv-pad .ar{position:absolute;font-size:38px;font-weight:900;color:#efeae0;opacity:.35;text-shadow:2px 3px 0 #000;animation:dvAr 4s infinite}',
    '.dv-pad .l{left:0;top:62px}.dv-pad .r{right:0;top:62px}.dv-pad .u{left:69px;top:-4px}.dv-pad .d{left:69px;bottom:-4px}',
    '.dv-pad .r{animation-delay:1s}.dv-pad .u{animation-delay:2s}.dv-pad .d{animation-delay:3s}',
    '@keyframes dvAr{0%,24%{opacity:1;color:#d9b53a}25%,100%{opacity:.35;color:#efeae0}}',
    '.dv-finger{position:absolute;left:61px;top:61px;width:48px;height:48px;border-radius:50%;background:rgba(239,234,224,.9);box-shadow:0 0 0 6px rgba(239,234,224,.25),0 4px 10px rgba(0,0,0,.5);animation:dvFinger 4s ease-in-out infinite}',
    '@keyframes dvFinger{0%{transform:translate(0,0)}4%{transform:translate(0,0) scale(.85)}18%{transform:translate(-52px,0) scale(.85)}25%{transform:translate(0,0)}29%{transform:translate(0,0) scale(.85)}43%{transform:translate(52px,0) scale(.85)}50%{transform:translate(0,0)}54%{transform:translate(0,0) scale(.85)}68%{transform:translate(0,-52px) scale(.85)}75%{transform:translate(0,0)}79%{transform:translate(0,0) scale(.85)}93%{transform:translate(0,52px) scale(.85)}100%{transform:translate(0,0)}}',
    '.dv-tutxt{padding:10px 14px;text-align:center;font-size:19px;letter-spacing:.02em;line-height:1.35;color:#1a1a1a;background:#efeae0;transform:rotate(-1.5deg);',
    'clip-path:polygon(0 4%,8% 0,20% 5%,33% 0,48% 4%,62% 0,77% 5%,90% 0,100% 6%,99% 50%,100% 95%,88% 100%,74% 95%,60% 100%,45% 96%,30% 100%,15% 95%,0 100%,1% 50%)}',
    '.dv-tuh{display:block;font-size:28px;letter-spacing:.12em;color:#b8352e}.dv-tul{display:block;font-size:22px}',
    '.dv-tutxt small{display:block;font-size:12px;letter-spacing:.1em;color:#6e6d68}',
    /* ================= LANDSCAPE / SHORT ================= */
    '@media (max-height:560px){',
    '.dv-titlewrap{margin-top:0}.dv-title{font-size:clamp(60px,19vh,110px)}.dv-sub{font-size:16px;padding:5px 12px}',
    '.dv-tags{margin-top:8px}.dv-tags .dv-tag{padding:18px 10px 4px}.dv-tag b{font-size:22px}',
    '.dv-start{margin-top:10px;min-height:64px;font-size:34px}.dv-mrow{margin-top:10px}.dv-foot{display:none}',
    '.dv-mug{display:none}.dv-poster{padding:14px 18px 12px}.dv-poster h2{font-size:28px;margin:0 0 4px}.dv-stamp{top:50%}',
    '#dv-over .dv-col{flex-direction:row;gap:30px}.dv-osdbar{font-size:14px}',
    '.dv-tutbox{bottom:calc(6% + var(--sab))}.dv-pad{transform:scale(.7);margin:-25px}',
    '}'
  ].join('\n');


  // ---------- CSS: meta layer (missions, shop, continue, gift, box, HUD extras) ----------
  var CSS2 = [
    /* menu extras */
    '.dv-word{display:flex;gap:6px;margin-top:14px;transform:rotate(-1.5deg)}',
    '.dv-wl{position:relative;width:38px;height:44px;display:flex;align-items:center;justify-content:center;font-size:32px;font-weight:900;border-radius:4px;',
    'color:rgba(239,234,224,.22);background:rgba(10,10,14,.45);box-shadow:inset 0 0 0 2px rgba(239,234,224,.16);-webkit-text-stroke:1px rgba(239,234,224,.35)}',
    '.dv-wl.on{color:var(--c);-webkit-text-stroke:1.5px #0d0d10;background:rgba(10,10,14,.6);box-shadow:inset 0 0 0 2px var(--c),0 0 14px var(--c);text-shadow:0 0 10px var(--c),0 0 2px var(--c)}',
    '.dv-wl.pop{animation:dvWl .6s cubic-bezier(.3,1.8,.5,1)}',
    '@keyframes dvWl{0%{transform:scale(2.4) rotate(-12deg)}100%{transform:none}}',
    '.dv-wcap{font-size:11px;letter-spacing:.22em;color:rgba(239,234,224,.55);margin-top:6px;text-align:center}',
    '.dv-mnav{display:flex;gap:12px;margin-top:16px;width:min(84vw,360px)}',
    '.dv-mnav .dv-enamel{flex:1;min-height:52px;font-size:21px;padding:.3em .6em}',
    '.dv-badge{position:absolute;top:-10px;right:-8px;min-width:30px;height:30px;padding:0 6px;border-radius:15px;display:flex;align-items:center;justify-content:center;',
    'background:#c8302a;color:#fff;font-size:17px;font-weight:900;letter-spacing:0;box-shadow:0 0 0 2px #f4f1e8,0 3px 6px rgba(0,0,0,.5);text-shadow:none;z-index:2}',
    '.dv-badge.y{background:#d9b53a;color:#1a1a1a}',
    '.dv-boxbtn svg{width:38px;height:38px}',
    '.dv-boxbtn{animation:dvWob 2.4s ease-in-out infinite}',
    '@keyframes dvWob{0%,80%,100%{transform:none}84%{transform:rotate(-8deg)}88%{transform:rotate(7deg)}92%{transform:rotate(-5deg)}96%{transform:rotate(3deg)}}',
    /* ---- full pages ---- */
    '.dv-page{background:radial-gradient(ellipse at 50% 0%,rgba(40,42,50,.92),rgba(12,12,16,.97) 70%)}',
    '.dv-page .dv-pcol{position:absolute;inset:0;display:flex;flex-direction:column;padding:calc(12px + var(--sat)) calc(14px + var(--sar)) calc(12px + var(--sab)) calc(14px + var(--sal))}',
    '.dv-phead{position:relative;display:flex;align-items:center;justify-content:space-between;min-height:70px;flex:none}',
    '.dv-ph1{font-size:46px;font-weight:900;transform:rotate(-3deg) scaleY(1.12);letter-spacing:.01em}',
    '.dv-pbody{flex:1;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;touch-action:pan-y;margin:6px -14px 0;padding:6px 18px 18px;pointer-events:auto;overscroll-behavior:contain}',
    '.dv-pbody::-webkit-scrollbar{display:none}',
    '.dv-pfoot{flex:none;display:flex;justify-content:center;padding-top:10px}',
    '.dv-sec{margin:16px 2px 8px;font-size:15px;letter-spacing:.26em;color:#d9b53a;text-shadow:1px 2px 0 #000}',
    /* multiplier starburst */
    '.dv-burst{position:relative;width:92px;height:92px;flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#b8352e;font-weight:900;',
    'background:#ffd84a;clip-path:polygon(50% 0,59% 13%,75% 7%,77% 23%,93% 25%,87% 40%,100% 50%,87% 60%,93% 75%,77% 77%,75% 93%,59% 87%,50% 100%,41% 87%,25% 93%,23% 77%,7% 75%,13% 60%,0 50%,13% 40%,7% 25%,23% 23%,25% 7%,41% 13%);transform:rotate(10deg)}',
    '.dv-burst b{font-size:36px;line-height:.9;letter-spacing:-.02em}.dv-burst small{font-size:8px;letter-spacing:.06em;color:#5c3008}',
    /* mission notes (school notebook) */
    '.dv-note{position:relative;margin:0 0 14px;padding:12px 14px 12px 40px;color:#1d2a5c;font-family:' + HAND + ';font-weight:700;font-size:19px;line-height:1.15;',
    'background-color:#f3efe2;background-image:linear-gradient(90deg,transparent 30px,rgba(200,48,42,.55) 30px,rgba(200,48,42,.55) 32px,transparent 32px),linear-gradient(rgba(70,110,190,.18) 1px,transparent 1px),linear-gradient(90deg,rgba(70,110,190,.18) 1px,transparent 1px);',
    'background-size:100% 100%,12px 12px,12px 12px;box-shadow:0 4px 0 rgba(0,0,0,.25),0 8px 16px rgba(0,0,0,.45);border-radius:2px}',
    '.dv-note:nth-child(odd){transform:rotate(-.8deg)}.dv-note:nth-child(even){transform:rotate(.9deg)}',
    '.dv-note .n{position:absolute;left:6px;top:10px;width:20px;text-align:center;font-family:' + FONT + ';font-size:22px;color:#b8352e}',
    '.dv-note .t{display:block;min-height:22px;padding-right:4px}',
    '.dv-note .tg{display:inline-block;margin-left:6px;padding:1px 5px;font-family:' + FONT + ';font-size:10px;letter-spacing:.1em;color:#fff;background:#3a3936;border-radius:2px;vertical-align:2px}',
    '.dv-bar{position:relative;margin-top:9px;height:16px;border-radius:2px;background:#d8d2c0;box-shadow:inset 0 0 0 1.5px #1d2a5c;overflow:hidden}',
    '.dv-bar i{position:absolute;left:0;top:0;bottom:0;background:repeating-linear-gradient(-45deg,#d9b53a 0 8px,#c99c22 8px 16px);box-shadow:inset -1.5px 0 0 #1d2a5c;transition:width .5s ease-out}',
    '.dv-bar span{position:absolute;right:6px;top:0;font-family:' + MONO + ';font-size:14px;line-height:16px;color:#1d2a5c;font-weight:700}',
    '.dv-note.done{color:#6b6a62}.dv-note.done .t{text-decoration:line-through;text-decoration-color:rgba(200,48,42,.7);text-decoration-thickness:2px}',
    '.dv-note.done .dv-bar i{background:repeating-linear-gradient(-45deg,#6aa84f 0 8px,#548a3c 8px 16px)}',
    '.dv-done{position:absolute;right:8px;top:4px;padding:1px 8px;border:3px solid #c8302a;border-radius:6px;color:#c8302a;font-family:' + FONT + ';font-size:20px;font-weight:900;',
    'transform:rotate(-12deg);opacity:.85;mix-blend-mode:multiply;letter-spacing:.04em}',
    '.dv-mhint{margin:4px 4px 0;font-size:15px;line-height:1.3;color:rgba(239,234,224,.75);text-align:center}',
    '.dv-mhint b{color:#d9b53a}',
    /* stats OSD */
    '.dv-statbox{position:relative;margin-top:6px;padding:12px 14px;background:#0b0c10;border-radius:6px;box-shadow:inset 0 0 0 2px #2a2b30,inset 0 0 30px rgba(60,90,255,.12);overflow:hidden}',
    '.dv-statbox div{display:flex;justify-content:space-between;font-size:17px;padding:2px 0}',
    '.dv-statbox div b{color:#d9f0ff}',
    /* ---- shop «ЛАРЁК» ---- */
    '.dv-awn{position:absolute;left:-14px;right:-14px;top:calc(-12px - var(--sat));height:calc(34px + var(--sat));',
    'background:repeating-linear-gradient(90deg,#c8302a 0 26px,#f4f1e8 26px 52px);box-shadow:0 4px 8px rgba(0,0,0,.5)}',
    '.dv-awn::after{content:"";position:absolute;left:0;right:0;bottom:-10px;height:10px;background:radial-gradient(circle at 13px 0,#c8302a 12px,transparent 13px) 0 0/52px 10px,radial-gradient(circle at 39px 0,#f4f1e8 12px,transparent 13px) 0 0/52px 10px}',
    '.dv-kiosk{margin-top:30px}',
    '.dv-ksign{position:relative;padding:4px 16px 6px;background:#173d78;color:#fff;border-radius:8px;font-size:40px;font-weight:900;letter-spacing:.06em;transform:rotate(-2deg);',
    'box-shadow:inset 0 0 0 3px #173d78,inset 0 0 0 5px #f4f1e8,0 5px 0 #0d2448,0 8px 14px rgba(0,0,0,.5)}',
    '.dv-ksign small{position:absolute;right:-10px;bottom:-14px;padding:2px 6px;font-size:12px;letter-spacing:.1em;background:#d9b53a;color:#1a1a1a;transform:rotate(6deg);border-radius:2px}',
    '.dv-wallet{min-width:0;margin-right:4px;padding:20px 8px 6px;transform:rotate(3deg)}',
    '.dv-wallet b{font-size:22px!important;white-space:nowrap}.dv-wallet .dv-ci{width:20px;height:20px;margin-right:3px}',
    '.dv-srow{position:relative;display:flex;align-items:center;gap:10px;margin-bottom:10px;padding:10px 10px 10px 10px;border-radius:6px;',
    'background:linear-gradient(180deg,rgba(255,255,255,.06),rgba(255,255,255,.02));box-shadow:inset 0 0 0 1.5px rgba(239,234,224,.12)}',
    '.dv-srow.flash{animation:dvFl .5s ease-out}',
    '@keyframes dvFl{0%{background:rgba(217,181,58,.55)}100%{background:rgba(255,255,255,.04)}}',
    '.dv-sico{position:relative;width:54px;height:54px;flex:none;border-radius:50%;background:radial-gradient(circle at 40% 35%,#4a4a50,#1a1a1e);box-shadow:0 3px 6px rgba(0,0,0,.5)}',
    '.dv-sico svg{position:absolute;left:10px;top:10px;width:34px;height:34px}',
    '.dv-sico .dv-badge{top:-6px;right:-8px;min-width:24px;height:24px;font-size:14px}',
    '.dv-sinf{flex:1;min-width:0}',
    '.dv-sinf b{display:block;font-size:21px;letter-spacing:.03em}',
    '.dv-sinf small{display:block;font-family:' + HAND + ';font-size:13px;color:rgba(239,234,224,.7);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.dv-sinf .dur{font-family:' + MONO + ';font-size:15px;color:#d9b53a;margin-top:3px}',
    '.dv-pips{display:flex;gap:3px;margin-top:5px}',
    '.dv-pips i{width:16px;height:8px;border-radius:1px;background:rgba(239,234,224,.15);box-shadow:inset 0 0 0 1px rgba(239,234,224,.25)}',
    '.dv-pips i.on{background:#d9b53a;box-shadow:0 0 6px rgba(217,181,58,.6)}',
    '.dv-pbtn{position:relative;flex:none;width:84px;min-height:58px;padding:17px 4px 5px;border-radius:3px;background:#f6f0cf;color:#1b2d6e;text-align:center;',
    'box-shadow:0 3px 0 rgba(0,0,0,.3),0 6px 10px rgba(0,0,0,.45);transform:rotate(2deg);transition:transform .08s}',
    '.dv-pbtn::before{content:attr(data-h);position:absolute;left:0;right:0;top:0;height:14px;background:#b8352e;color:#fff;font-size:10px;line-height:14px;letter-spacing:.14em;border-radius:3px 3px 0 0}',
    '.dv-pbtn::after{content:"";position:absolute;top:3px;right:5px;width:7px;height:7px;border-radius:50%;background:#2b2d33}',
    '.dv-pbtn b{display:flex;align-items:center;justify-content:center;gap:3px;font-family:' + HAND + ';font-size:20px;font-weight:900;transform:rotate(-2deg);white-space:nowrap}',
    '.dv-pbtn b svg{width:16px;height:16px;flex:none}',
    '.dv-pbtn:active,.dv-pbtn.dv-press{transform:rotate(2deg) translateY(3px)}',
    '.dv-pbtn.no{filter:grayscale(.85) brightness(.75)}',
    '.dv-pbtn.max{background:#6aa84f;color:#fff}.dv-pbtn.max::before{background:#2f5d2a}',
    '.dv-pbtn.max b{font-family:' + FONT + ';font-size:20px}',
    /* ---- modals ---- */
    '.dv-mod{position:absolute;inset:0;display:none;align-items:center;justify-content:center;flex-direction:column;gap:14px;pointer-events:auto;',
    'background:rgba(8,8,12,.9);padding:calc(16px + var(--sat)) 16px calc(16px + var(--sab));z-index:5}',
    '.dv-mod.on{display:flex}',
    '.dv-mt{font-size:clamp(42px,13vw,62px);font-weight:900;transform:rotate(-4deg);text-align:center}',
    /* continue */
    '.dv-ring{position:relative;width:190px;height:190px}',
    '.dv-ring svg.r{position:absolute;inset:0;width:190px;height:190px;transform:rotate(-90deg)}',
    '.dv-ring .pie{position:absolute;left:50px;top:22px;width:90px;height:90px;animation:dvBreath 1s ease-in-out infinite}',
    '.dv-ring .pie svg{width:90px;height:90px}',
    '.dv-ring .sec{position:absolute;left:0;right:0;bottom:26px;text-align:center;font-size:44px;line-height:1}',
    '@keyframes dvBreath{50%{transform:scale(1.07)}}',
    '.dv-cinfo{font-family:' + HAND + ';font-size:18px;font-weight:700;color:#1a1a1a;background:#efeae0;padding:6px 14px;transform:rotate(1.5deg);',
    'clip-path:polygon(0 6%,10% 0,25% 5%,40% 0,55% 5%,70% 0,85% 5%,100% 0,99% 50%,100% 100%,85% 95%,70% 100%,55% 95%,40% 100%,25% 95%,10% 100%,0 95%,1% 50%)}',
    '.dv-cinfo b{color:#b8352e}',
    '.dv-eat{width:min(86vw,340px);min-height:72px;font-size:26px;background:radial-gradient(ellipse at 30% 20%,#e0503f 0%,#b8352e 50%,#7d1d16 100%);',
    'box-shadow:inset 0 0 0 3px #7d1d16,inset 0 0 0 6px #f4f1e8,0 6px 0 #4a0f0a,0 10px 18px rgba(0,0,0,.55)}',
    '.dv-eat svg{width:1.4em;height:1.4em}',
    '.dv-eat.no{filter:grayscale(.9) brightness(.6);pointer-events:none}',
    /* toasts: mission / letter */
    '#dv-mts{position:absolute;left:0;right:0;top:calc(124px + var(--sat));display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;z-index:4}',
    '.dv-mtst{max-width:84vw;padding:8px 16px 9px 44px;position:relative;background:#f3efe2;color:#1d2a5c;font-family:' + HAND + ';font-weight:700;font-size:16px;line-height:1.15;',
    'box-shadow:0 6px 14px rgba(0,0,0,.55);transform:rotate(-1.5deg);animation:dvMt 2.8s ease-out forwards;',
    'background-image:linear-gradient(90deg,transparent 34px,rgba(200,48,42,.55) 34px,rgba(200,48,42,.55) 36px,transparent 36px),linear-gradient(rgba(70,110,190,.18) 1px,transparent 1px);background-size:100% 100%,10px 10px}',
    '.dv-mtst h4{margin:0 0 2px;font-family:' + FONT + ';font-size:19px;letter-spacing:.05em;color:#b8352e;font-weight:900}',
    '.dv-mtst svg{position:absolute;left:8px;top:50%;width:22px;height:22px;margin-top:-11px;color:#3a8a2a}',
    '@keyframes dvMt{0%{transform:translateY(-60px) rotate(-1.5deg);opacity:0}10%{transform:translateY(4px) rotate(-1.5deg);opacity:1}16%{transform:rotate(-1.5deg)}85%{opacity:1;transform:rotate(-1.5deg)}100%{opacity:0;transform:translateY(-20px) rotate(-1.5deg)}}',
    '#dv-lfl{position:absolute;left:0;right:0;top:38%;display:flex;flex-direction:column;align-items:center;pointer-events:none;z-index:4}',
    '#dv-lfl .big{font-size:120px;font-weight:900;color:var(--c);-webkit-text-stroke:3px #0d0d10;text-shadow:0 0 24px var(--c),0 0 4px var(--c),5px 6px 0 rgba(0,0,0,.6);animation:dvLbig 1.1s ease-out forwards}',
    '@keyframes dvLbig{0%{transform:scale(3) rotate(-20deg);opacity:0}18%{transform:scale(.9) rotate(-6deg);opacity:1}28%{transform:scale(1) rotate(-6deg)}75%{opacity:1}100%{opacity:0;transform:scale(.5) translateY(-260px) rotate(-6deg)}}',
    '#dv-hword{position:absolute;left:50%;top:calc(74px + var(--sat));transform:translateX(-50%) scale(.72);transform-origin:top center;opacity:0;transition:opacity .3s;pointer-events:none}',
    '#dv-hword.on{opacity:1}',
    '#dv-hword .dv-word{margin-top:0}',
    /* HUD skate button */
    '.dv-skbtn{position:absolute;right:calc(14px + var(--sar));bottom:calc(22px + var(--sab));width:74px;height:74px;min-height:74px;padding:0;border-radius:50%;font-size:40px}',
    '.dv-skbtn::before,.dv-skbtn::after{display:none}',
    '.dv-skbtn svg{width:46px;height:46px}',
    '.dv-skbtn.hide{display:none}',
    '.dv-skbtn .dv-badge{top:-4px;right:-4px}',
    '.dv-skbtn .k{position:absolute;bottom:-20px;left:-10px;right:-10px;text-align:center;font-size:12px;letter-spacing:.12em;text-shadow:1px 1px 0 #000}',
    /* daily gift: tear-off calendar */
    '.dv-cal{position:relative;width:200px;padding-top:26px;background:#f4f1e8;color:#1a1a1a;text-align:center;box-shadow:0 8px 18px rgba(0,0,0,.6);transform:rotate(-2deg)}',
    '.dv-cal::before{content:"";position:absolute;left:0;right:0;top:0;height:22px;background:#2b2d33;border-bottom:3px solid #b8352e}',
    '.dv-cal::after{content:"";position:absolute;left:30px;right:30px;top:-6px;height:14px;background:radial-gradient(circle,#c9c4b8 4px,transparent 5px) 0 0/28px 14px repeat-x}',
    '.dv-cal .m{font-size:17px;letter-spacing:.3em;margin-top:6px}',
    '.dv-cal .d{font-size:110px;font-weight:900;line-height:.95;color:#c8302a;transform:scaleY(1.1)}',
    '.dv-cal .w{font-family:' + MONO + ';font-size:15px;letter-spacing:.14em;color:#5d574a;padding-bottom:8px;border-bottom:1.5px dashed #b5ad98}',
    '.dv-cal .g{padding:8px 6px 12px;font-family:' + HAND + ';font-weight:700;font-size:19px;color:#1b2d6e}',
    '.dv-cal.tear{animation:dvTear .7s ease-in forwards}',
    '@keyframes dvTear{0%{transform:rotate(-2deg)}30%{transform:rotate(-6deg) translateY(-8px)}100%{transform:rotate(-40deg) translate(-120px,500px);opacity:0}}',
    '.dv-days{display:flex;gap:5px;flex-wrap:nowrap}',
    '.dv-day{position:relative;width:42px;padding:3px 0 4px;background:#d9d3c2;color:#2a2622;text-align:center;font-size:11px;letter-spacing:.06em;border-radius:2px;box-shadow:0 2px 4px rgba(0,0,0,.4)}',
    '.dv-day svg{display:block;width:26px;height:26px;margin:2px auto 0}',
    '.dv-day.past{opacity:.5}.dv-day.past::after{content:"✓";position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:30px;color:#3a8a2a;font-weight:900}',
    '.dv-day.today{background:#ffd84a;transform:translateY(-6px) scale(1.12);box-shadow:0 0 0 2px #b8352e,0 6px 10px rgba(0,0,0,.5)}',
    '.dv-gotr{min-height:28px;font-family:' + HAND + ';font-size:22px;font-weight:700;color:#d9b53a;text-align:center;text-shadow:2px 2px 0 #000}',
    /* mystery box */
    '.dv-bxw{position:relative;width:240px;height:250px;display:flex;align-items:flex-end;justify-content:center}',
    '.dv-rays{position:absolute;left:50%;top:44%;width:520px;height:520px;margin:-260px 0 0 -260px;border-radius:50%;opacity:0;transition:opacity .4s;',
    'background:repeating-conic-gradient(rgba(255,216,74,.35) 0 10deg,transparent 10deg 22deg);-webkit-mask-image:radial-gradient(circle,#000 20%,transparent 68%);mask-image:radial-gradient(circle,#000 20%,transparent 68%);animation:dvSpin 9s linear infinite}',
    '@keyframes dvSpin{to{transform:rotate(360deg)}}',
    '.dv-crate{position:relative;width:180px;height:130px;margin-bottom:10px;border-radius:3px;',
    'background:linear-gradient(90deg,transparent 78px,rgba(226,214,168,.95) 78px,rgba(226,214,168,.95) 102px,transparent 102px),radial-gradient(ellipse at 30% 30%,#c9995a,#a77a40 60%,#8a6230);',
    'box-shadow:inset 0 -10px 0 rgba(0,0,0,.18),inset 0 0 0 2px #4a3018,0 10px 16px rgba(0,0,0,.6)}',
    '.dv-crate .st{position:absolute;left:8px;right:8px;top:44px;text-align:center;font-size:26px;color:rgba(40,22,8,.75);letter-spacing:.12em;transform:rotate(-3deg)}',
    '.dv-crate .st2{position:absolute;left:8px;right:8px;bottom:12px;text-align:center;font-size:11px;color:rgba(40,22,8,.65);letter-spacing:.2em}',
    '.dv-crate .q{position:absolute;right:10px;top:8px;font-size:30px;color:#b8352e;transform:rotate(14deg)}',
    '.dv-flap{position:absolute;top:-2px;width:92px;height:26px;background:linear-gradient(180deg,#b88a4c,#9c7038);box-shadow:inset 0 0 0 2px #4a3018;transition:transform .45s cubic-bezier(.3,1.6,.5,1)}',
    '.dv-flap.l{left:-2px;transform-origin:0 100%;transform:translateY(-24px)}.dv-flap.r{right:-2px;transform-origin:100% 100%;transform:translateY(-24px)}',
    '.dv-flap.l::after,.dv-flap.r::after{content:"";position:absolute;top:0;bottom:0;width:12px;background:rgba(226,214,168,.95)}',
    '.dv-flap.l::after{right:0}.dv-flap.r::after{left:0}',
    '.dv-bxw.shake .dv-crate{animation:dvShake .5s ease-in-out infinite}',
    '@keyframes dvShake{0%,100%{transform:none}20%{transform:rotate(-4deg) translateY(-3px)}40%{transform:rotate(4deg)}60%{transform:rotate(-3deg) translateY(-2px)}80%{transform:rotate(2deg)}}',
    '.dv-bxw.open .dv-flap.l{transform:translateY(-24px) rotate(-130deg)}.dv-bxw.open .dv-flap.r{transform:translateY(-24px) rotate(130deg)}',
    '.dv-bxw.open .dv-rays{opacity:1}',
    '.dv-prize{position:absolute;left:50%;bottom:90px;width:190px;margin-left:-95px;opacity:0;transform:translateY(60px) scale(.3);transition:transform .6s .15s cubic-bezier(.3,1.7,.5,1),opacity .3s .15s;z-index:3}',
    '.dv-bxw.open .dv-prize{opacity:1;transform:translateY(-40px) scale(1) rotate(-3deg)}',
    '.dv-prize .ic{display:flex;justify-content:center;gap:4px}.dv-prize .ic svg{width:44px;height:44px}',
    '.dv-prize b{font-size:24px!important;line-height:1.05}',
    '.dv-prize.jack{background:#ffd84a}',
    '@media (max-height:700px){.dv-word{margin-top:8px}.dv-wl{width:32px;height:36px;font-size:26px}.dv-mnav{margin-top:10px}.dv-mnav .dv-enamel{min-height:46px;font-size:19px}.dv-start{margin-top:16px}.dv-wcap{display:none}}',
    '@media (max-height:560px){.dv-word{display:none}.dv-mnav{margin-top:6px}.dv-ring{transform:scale(.7);margin:-30px}}'
  ].join('\n');

  // ---------- helpers ----------
  function el(tag, cls, html, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    if (parent) parent.appendChild(e);
    return e;
  }
  function fmt(n) {
    n = Math.max(0, Math.floor(+n || 0));
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
  function sfx(n) { try { if (G.Audio && G.Audio.sfx) G.Audio.sfx(n); } catch (e) {} }
  function stop(e) { e.stopPropagation(); }
  var seed = 7;
  function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  // jagged torn-paper clip polygon
  function torn(amp) {
    var p = [], i, n = 14;
    for (i = 0; i <= n; i++) p.push((i / n * 100).toFixed(1) + '% ' + (rnd() * amp).toFixed(1) + '%');
    for (i = 1; i <= 8; i++) p.push((100 - rnd() * amp * 0.5).toFixed(1) + '% ' + (i / 9 * 100).toFixed(1) + '%');
    for (i = n; i >= 0; i--) p.push((i / n * 100).toFixed(1) + '% ' + (100 - rnd() * amp).toFixed(1) + '%');
    for (i = 8; i >= 1; i--) p.push((rnd() * amp * 0.5).toFixed(1) + '% ' + (i / 9 * 100).toFixed(1) + '%');
    return 'polygon(' + p.join(',') + ')';
  }
  function chips(btn, n) { // rust chips on enamel
    for (var i = 0; i < n; i++) {
      var c = el('i', 'dv-chip', null, btn), s = 3 + rnd() * 7;
      c.style.width = s + 'px'; c.style.height = s * (0.6 + rnd() * 0.6) + 'px';
      var edge = rnd() < 0.5;
      c.style.left = (edge ? (rnd() < 0.5 ? 1 + rnd() * 4 : 92 + rnd() * 5) : 8 + rnd() * 84) + '%';
      c.style.top = (edge ? 10 + rnd() * 75 : (rnd() < 0.5 ? 1 + rnd() * 6 : 86 + rnd() * 8)) + '%';
    }
  }

  var H = {}, root, scr = {}, R = {}, state = { music: true, sfx: true }, last = {}, powers = {}, toastT = 0, tutT = 0, tutOn = false, tutSeen = false;

  function button(cls, html, fn, parent, sound) {
    var b = el('button', 'dv-enamel ' + (cls || ''), html, parent);
    b.setAttribute('data-ui-hit', '1');
    b.type = 'button';
    ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup'].forEach(function (ev) {
      b.addEventListener(ev, stop, { passive: true });
    });
    b.addEventListener('pointerdown', function () { b.classList.add('dv-press'); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { b.addEventListener(ev, function () { b.classList.remove('dv-press'); }); });
    b.addEventListener('click', function (e) {
      e.stopPropagation(); e.preventDefault();
      try { if (G.Audio && G.Audio.unlock) G.Audio.unlock(); } catch (er) {}
      if (sound !== false) sfx('click');
      b.blur();
      fn && fn(e);
    });
    b.addEventListener('keydown', function (e) { e.stopPropagation(); });
    return b;
  }
  function call(name, arg) { var f = H[name]; if (typeof f === 'function') { try { return f(arg); } catch (e) { console.error(e); } } }

  function toggles(parent) {
    var m = button('dv-sq', SVG.music + SVG.slash, function () {
      state.music = !state.music; var r = call('onToggleMusic', state.music);
      if (typeof r === 'boolean') state.music = r; syncToggles();
    }, parent);
    var s = button('dv-sq', SVG.sfx + SVG.slash, function () {
      state.sfx = !state.sfx; var r = call('onToggleSfx', state.sfx);
      if (typeof r === 'boolean') state.sfx = r; syncToggles();
    }, parent);
    m.setAttribute('aria-label', 'Музыка'); s.setAttribute('aria-label', 'Звуки');
    chips(m, 2); chips(s, 2);
    (R.tg = R.tg || []).push([m, s]);
  }
  function syncToggles() {
    (R.tg || []).forEach(function (p) {
      p[0].classList.toggle('off', !state.music);
      p[1].classList.toggle('off', !state.sfx);
    });
  }

  // ---------- build ----------
  function build() {
    var st = document.createElement('style'); st.id = 'dv-ui-css'; st.textContent = CSS + '\n' + CSS2; document.head.appendChild(st);
    root = el('div', null, null, document.body); root.id = 'dv-ui';
    ['menu', 'hud', 'pause', 'over', 'tut'].forEach(function (k) { scr[k] = el('div', 'dv-scr', null, root); scr[k].id = 'dv-' + k; });
    R.toast = el('div', null, null, root); R.toast.id = 'dv-toast';

    // MENU
    var c = el('div', 'dv-col', null, scr.menu);
    el('div', 'dv-osdbar dv-osd', '<span><span class="dv-rec dv-blink">●</span> REC</span><span>SP&nbsp;&nbsp;ОКТ.1996</span>', c);
    var tw = el('div', 'dv-titlewrap', null, c);
    var t = el('div', 'dv-title dv-cond', 'ДВОРЫ', tw);
    [[9, 26, 0.2], [24, 44, 0.9], [41, 18, 0.5], [57, 36, 1.4], [73, 22, 0.1], [87, 32, 1.1]].forEach(function (d) {
      var dr = el('i', 'dv-drip', null, t); dr.style.left = d[0] + '%'; dr.style.height = d[1] + 'px'; dr.style.animationDelay = d[2] + 's';
      dr.style.width = (3 + (d[1] % 4)) + 'px';
    });
    el('div', null, '<svg class="dv-under" viewBox="0 0 300 30" preserveAspectRatio="none" aria-hidden="true"><path d="M8 18 C60 8,110 24,160 14 S250 10,292 16" fill="none" stroke="#b8352e" stroke-width="9" stroke-linecap="round" opacity=".9"/><path d="M14 22 C80 14,150 26,288 19" fill="none" stroke="#b8352e" stroke-width="3" stroke-linecap="round" opacity=".55"/></svg>', tw);
    el('div', 'dv-sub', 'беги, не оглядывайся', c);
    R.mWord = wordRow(c);
    R.mWcap = el('div', 'dv-wcap', 'СОБЕРИ СЛОВО — ПОЛУЧИ ТАЙНИК', c);
    var tags = el('div', 'dv-tags', null, c);
    R.mBest = el('b', null, '0', el('div', 'dv-tag', null, tags)); R.mBest.parentNode.setAttribute('data-h', 'РЕКОРД');
    el('small', null, 'ОЧКОВ', R.mBest.parentNode);
    var ct = el('div', 'dv-tag', null, tags); ct.setAttribute('data-h', 'КОПИЛКА');
    R.mCoins = el('b', null, '0', ct);
    el('small', null, 'МОНЕТ', ct);
    R.mCoins.insertAdjacentHTML('beforebegin', '');
    var nav = el('div', 'dv-mnav', null, c);
    R.mMiss = button('dv-white', SVG.list + 'ЗАДАНИЯ', function () { H_.showMissions(); }, nav);
    R.mMissB = el('span', 'dv-badge y', '×1', R.mMiss);
    R.mShop = button('dv-white', SVG.kiosk + 'ЛАРЁК', function () { H_.showShop(); }, nav);
    chips(R.mMiss, 2); chips(R.mShop, 2);
    var bs = button('dv-start', 'БЕЖАТЬ ' + SVG.arrow, function () { call('onStart'); }, c);
    chips(bs, 5);
    var mr = el('div', 'dv-mrow', null, c);
    toggles(mr);
    R.mBox = button('dv-sq dv-boxbtn', SVG.box, function () { H_.showBox(); }, mr);
    R.mBox.setAttribute('aria-label', 'Тайник');
    R.mBoxB = el('span', 'dv-badge', '1', R.mBox);
    el('div', 'dv-foot', '© ТОО «ДВОРЫ» · 1996 · ВСЕ ПРАВА ЗАЩИЩЕНЫ', c);

    // HUD
    var tl = el('div', 'dv-tl', null, scr.hud);
    var pb = button('dv-sq dv-pausebtn', SVG.pause, function () { call('onPause'); }, tl);
    pb.setAttribute('aria-label', 'Пауза'); chips(pb, 2);
    R.dist = el('div', 'dv-dist dv-spray', '0<small>м</small>', tl);
    R.pws = el('div', 'dv-pws', null, tl);
    var tr = el('div', 'dv-tr', null, scr.hud);
    R.odo = el('div', 'dv-odo', null, tr); R.digs = [];
    setDigits(6);
    R.coins = el('div', 'dv-coins', SVG.coin + '<span>0</span>', tr); R.coinsN = R.coins.lastChild;
    R.mult = el('div', 'dv-mult', '×1', tr);
    R.sk = button('dv-skbtn hide', SVG.board + '<span class="dv-badge">0</span><span class="k">СКЕЙТ</span>', function () { call('onSkate'); }, scr.hud);
    R.sk.setAttribute('aria-label', 'Скейт'); R.skB = R.sk.querySelector('.dv-badge');
    R.hword = el('div', null, null, scr.hud); R.hword.id = 'dv-hword'; R.hWord = wordRow(R.hword);

    // PAUSE
    el('div', 'dv-scan', null, scr.pause); el('div', 'dv-trk', null, scr.pause);
    var pc = el('div', 'dv-col', null, scr.pause);
    el('div', 'dv-ptitle dv-osd', SVG.pause + '<span>ПАУЗА</span>', pc);
    R.pTime = el('div', 'dv-ptime dv-osd', '', pc);
    button('dv-wide', SVG.play + ' ПРОДОЛЖИТЬ', function () { call('onResume'); }, pc);
    button('dv-white dv-wide2', 'В МЕНЮ', function () { call('onMenu'); if (!H.onMenu) { call('onRestart', 'menu'); } }, pc);
    var pr = el('div', 'dv-mrow', null, pc); toggles(pr);
    chips(pc.children[2], 4);

    // GAME OVER
    var oc = el('div', 'dv-col', null, scr.over);
    R.poster = el('div', 'dv-poster', null, oc);
    var pbg = el('i', 'dv-paper dv-pbg', null, R.poster); pbg.style.clipPath = torn(2.2);
    var tp1 = el('div', 'dv-tape', null, R.poster); tp1.style.cssText += 'left:-14px;top:-6px;transform:rotate(-32deg)';
    var tp2 = el('div', 'dv-tape', null, R.poster); tp2.style.cssText += 'right:-14px;bottom:-4px;transform:rotate(-28deg)';
    var inner = el('div', 'dv-pin', null, R.poster);
    el('h3', null, 'ВНИМАНИЕ!', inner);
    el('h2', null, 'РОЗЫСК', inner);
    el('div', 'dv-mug', SVG.head, inner);
    R.oStats = el('div', 'dv-stats', null, inner);
    R.oReason = el('div', 'dv-reason', '', inner);
    R.oStamp = el('div', 'dv-stamp', 'ПОЙМАЛИ!', R.poster);
    R.oBadge = el('div', 'dv-rec-badge', '<span>НОВЫЙ<br>РЕКОРД!</span>', R.poster);
    var ob = el('div', 'dv-obtns', null, oc);
    var rb = button('dv-wide', SVG.redo + ' ЕЩЁ РАЗ', function () { call('onRestart'); }, ob); chips(rb, 4);
    button('dv-white dv-wide2', 'МЕНЮ', function () { call('onMenu'); if (!H.onMenu) call('onRestart', 'menu'); }, ob);

    // TUTORIAL
    var tb = el('div', 'dv-tutbox', null, scr.tut);
    el('div', 'dv-pad', '<span class="ar l">←</span><span class="ar r">→</span><span class="ar u">↑</span><span class="ar d">↓</span><div class="dv-finger"></div>', tb);
    el('div', 'dv-tutxt', '<b class="dv-tuh">СВАЙП</b><span class="dv-tul">← → — полосы</span><span class="dv-tul">↑ — прыжок &nbsp; ↓ — подкат</span><small>НА КЛАВИАТУРЕ: СТРЕЛКИ / WASD / ПРОБЕЛ</small>', tb);
    buildMeta();
  }

  function setDigits(n) {
    while (R.digs.length < n) {
      var d = el('div', 'dv-dig', null, null), s = '';
      for (var k = 0; k < 10; k++) s += '<span>' + k + '</span>';
      var strip = el('i', null, s, d);
      R.odo.insertBefore(d, R.odo.firstChild);
      R.digs.unshift({ d: d, s: strip, v: -1 });
    }
  }
  function setScore(v) {
    v = Math.max(0, Math.floor(v));
    var str = String(v); if (str.length > R.digs.length) setDigits(str.length);
    var n = R.digs.length; str = ('0000000000' + str).slice(-n);
    var lead = true;
    for (var i = 0; i < n; i++) {
      var dg = +str[i], o = R.digs[i];
      if (dg !== 0 || i === n - 1) lead = false;
      if (o.v !== dg) { o.v = dg; o.s.style.transform = 'translateY(' + (-34 * dg) + 'px)'; }
      if (o.lead !== lead) { o.lead = lead; o.d.classList.toggle('lead', lead); }
    }
  }

  function only(k) { // show exactly one main screen (plus hud for pause)
    for (var s in scr) if (s !== 'tut') scr[s].classList.toggle('on', s === k || (k === 'pause' && s === 'hud'));
  }

  // ---------- tutorial ----------
  function tutKey(e) {
    var k = e.key || '';
    if (/^(Arrow|w|a|s|d|W|A|S|D| )/.test(k)) H_.tutorial(false);
  }
  var tx0 = 0, ty0 = 0, tdown = false;
  function tutDown(e) { var p = e.touches ? e.touches[0] : e; tx0 = p.clientX; ty0 = p.clientY; tdown = true; }
  function tutMove(e) {
    if (!tdown) return; var p = e.touches ? e.touches[0] : e;
    if (Math.abs(p.clientX - tx0) + Math.abs(p.clientY - ty0) > 30) { tdown = false; H_.tutorial(false); }
  }
  function tutUp() { tdown = false; }


  // ================= META LAYER (missions / shop / continue / gift / box) =================
  var LCOL = { 'Д': '#ff3fa4', 'В': '#38e8ff', 'О': '#ffd43a', 'Р': '#7dff4a', 'Ы': '#ff7a2a' }, WORD = ['Д', 'В', 'О', 'Р', 'Ы'];
  var MONTHS = ['ЯНВАРЬ', 'ФЕВРАЛЬ', 'МАРТ', 'АПРЕЛЬ', 'МАЙ', 'ИЮНЬ', 'ИЮЛЬ', 'АВГУСТ', 'СЕНТЯБРЬ', 'ОКТЯБРЬ', 'НОЯБРЬ', 'ДЕКАБРЬ'];
  var WDAYS = ['ВОСКРЕСЕНЬЕ', 'ПОНЕДЕЛЬНИК', 'ВТОРНИК', 'СРЕДА', 'ЧЕТВЕРГ', 'ПЯТНИЦА', 'СУББОТА'];
  var mod = {}, lastMenu = {}, mtsN = 0, hwT = 0, cont = null, skVis = null, skN = -1;
  function M() { return G.Meta || null; }
  function mcall(n, a) { var m = M(); if (!m || typeof m[n] !== 'function') return null; try { return m[n](a); } catch (e) { console.error(e); return null; } }
  function wordRow(parent) {
    var w = el('div', 'dv-word dv-cond', null, parent); w._l = [];
    WORD.forEach(function (ch) { var l = el('span', 'dv-wl', ch, w); l.style.setProperty('--c', LCOL[ch]); w._l.push(l); });
    return w;
  }
  function setWord(w, have, pop) {
    if (!w) return; have = have || [];
    w._l.forEach(function (l, i) {
      l.classList.toggle('on', !!have[i]);
      if (i === pop) { l.classList.remove('pop'); void l.offsetWidth; l.classList.add('pop'); }
    });
  }
  function hitBtn(cls, html, fn, parent, sound) { // non-enamel clickable (price tags)
    var b = button(cls, html, fn, parent, sound); b.classList.remove('dv-enamel'); return b;
  }
  function rIcon(r) {
    if (!r) return '';
    var a = [];
    if (r.coins) a.push(SVG.coin); if (r.skate) a.push(SVG.board); if (r.pie) a.push(SVG.pie); if (r.box) a.push(SVG.box);
    if (r.letter) a.push('<svg viewBox="0 0 32 32"><text x="16" y="27" text-anchor="middle" font-family="Impact,Arial Black,sans-serif" font-size="28" font-weight="900" fill="' + (LCOL[r.ch] || '#ff3fa4') + '" stroke="#000" stroke-width="1.2">' + (r.ch || '?') + '</text></svg>');
    return a.join('');
  }
  function rLabel(r) {
    if (!r) return '';
    var m = M(); if (m && m.rewardLabel) return m.rewardLabel(r);
    return r.coins ? fmt(r.coins) + ' монет' : '';
  }
  function anyOpen() {
    if (!root) return false;
    for (var k in mod) if (mod[k].classList.contains('on')) return k;
    if (scr.miss && scr.miss.classList.contains('on')) return 'miss';
    if (scr.shop && scr.shop.classList.contains('on')) return 'shop';
    return false;
  }
  function page(id) {
    var p = el('div', 'dv-scr dv-page', null, root); p.id = 'dv-' + id; scr[id] = p;
    ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove', 'touchend'].forEach(function (ev) { p.addEventListener(ev, stop, { passive: true }); });
    p.setAttribute('data-ui-hit', '1');
    p.style.pointerEvents = 'auto';
    return el('div', 'dv-pcol', null, p);
  }
  function modal(id) {
    var d = el('div', 'dv-mod', null, root); d.id = 'dv-' + id; d.setAttribute('data-ui-hit', '1'); mod[id] = d;
    ['pointerdown', 'pointerup', 'touchstart', 'touchmove', 'touchend', 'click'].forEach(function (ev) { d.addEventListener(ev, stop, { passive: true }); });
    return d;
  }
  function buildMeta() {
    // missions page
    var mc = page('miss');
    var mh = el('div', 'dv-phead', null, mc);
    el('div', 'dv-ph1 dv-spray dv-cond', 'ЗАДАНИЯ', mh);
    R.mBurst = el('div', 'dv-burst', '<small>МНОЖИТЕЛЬ</small><b>×1</b>', mh);
    var mb = el('div', 'dv-pbody', null, mc);
    R.mNotes = el('div', null, null, mb);
    R.mHint = el('div', 'dv-mhint', '', mb);
    el('div', 'dv-sec', 'СЛОВО «ДВОРЫ»', mb);
    R.pWord = wordRow(mb); R.pWord.style.justifyContent = 'center';
    R.pWordT = el('div', 'dv-mhint', '', mb);
    el('div', 'dv-sec', 'ЛИЧНОЕ ДЕЛО', mb);
    R.mStat = el('div', 'dv-statbox dv-osd', '', mb);
    var mf = el('div', 'dv-pfoot', null, mc);
    button('dv-white dv-wide2', SVG.back + ' НАЗАД', function () { H_.showMenu(lastMenu); }, mf);
    // shop page
    var sc = page('shop');
    el('div', 'dv-awn', null, sc);
    var sh = el('div', 'dv-phead dv-kiosk', null, sc);
    el('div', 'dv-ksign', 'ЛАРЁК<small>24 ЧАСА</small>', sh);
    R.sWallet = el('div', 'dv-tag dv-wallet', '<b></b><small>В КАРМАНЕ</small>', sh); R.sWallet.setAttribute('data-h', 'КОПИЛКА');
    R.sBody = el('div', 'dv-pbody', null, sc);
    var sf = el('div', 'dv-pfoot', null, sc);
    button('dv-white dv-wide2', SVG.back + ' НАЗАД', function () { H_.showMenu(lastMenu); }, sf);
    // overlays
    R.mts = el('div', null, null, root); R.mts.id = 'dv-mts';
    R.lfl = el('div', null, null, root); R.lfl.id = 'dv-lfl';
    // continue
    var cm = modal('cont');
    R.cTitle = el('div', 'dv-mt dv-spray dv-cond', 'ЕЩЁ РАЗОК?', cm);
    var C = 2 * Math.PI * 84;
    var ring = el('div', 'dv-ring', '<svg class="r" viewBox="0 0 190 190"><circle cx="95" cy="95" r="84" fill="rgba(0,0,0,.45)" stroke="rgba(239,234,224,.15)" stroke-width="14"/>' +
      '<circle class="arc" cx="95" cy="95" r="84" fill="none" stroke="#d9b53a" stroke-width="12" stroke-linecap="round" stroke-dasharray="' + C.toFixed(1) + '"/></svg><div class="pie">' + SVG.pie + '</div><div class="sec dv-osd">5</div>', cm);
    R.cArc = ring.querySelector('.arc'); R.cSec = ring.querySelector('.sec'); R.cC = C;
    R.cInfo = el('div', 'dv-cinfo', '', cm);
    R.cEat = button('dv-eat', '', function () { contEat(); }, cm); chips(R.cEat, 4);
    R.cNo = button('dv-white dv-wide2', 'НЕТ', function () { contEnd(false); }, cm);
    // daily gift
    var gm = modal('gift');
    el('div', 'dv-mt dv-spray dv-cond', 'ПОДАРОК ДНЯ', gm);
    R.gCal = el('div', 'dv-cal', '', gm);
    R.gDays = el('div', 'dv-days', '', gm);
    R.gGot = el('div', 'dv-gotr', '', gm);
    R.gBtn = button('dv-wide', 'ЗАБРАТЬ', function () { giftClaim(); }, gm); chips(R.gBtn, 3);
    // box
    var bm = modal('box');
    el('div', 'dv-mt dv-spray dv-cond', 'ТАЙНИК', bm);
    R.bW = el('div', 'dv-bxw', '<div class="dv-rays"></div><div class="dv-tag dv-prize" data-h="ВНУТРИ"><div class="ic"></div><b></b></div>' +
      '<div class="dv-crate"><i class="dv-flap l"></i><i class="dv-flap r"></i><span class="q">?</span><span class="st">ТАЙНИК</span><span class="st2">НЕ КАНТОВАТЬ ↑</span></div>', bm);
    R.bW.setAttribute('data-ui-hit', '1');
    R.bW.addEventListener('click', function () { if (!R.bW.classList.contains('open')) boxOpen(); });
    R.bPrize = R.bW.querySelector('.dv-prize');
    R.bLeft = el('div', 'dv-gotr', '', bm);
    R.bBtn = button('dv-wide', 'ОТКРЫТЬ', function () { if (R.bW.classList.contains('open')) boxClose(); else boxOpen(); }, bm); chips(R.bBtn, 3);
    R.bMore = button('dv-white dv-wide2', 'ЕЩЁ', function () { H_.showBox(); }, bm);

    // keyboard: pages/modals swallow keys so the game doesn't start behind them
    window.addEventListener('keydown', function (e) {
      var o = anyOpen(); if (!o) return;
      e.stopPropagation();
      var k = e.key;
      if (o === 'cont') { if (k === 'Enter' || k === ' ') contEat(); else if (k === 'Escape') contEnd(false); }
      else if (o === 'miss' || o === 'shop') { if (k === 'Escape' || k === 'Backspace') H_.showMenu(lastMenu); }
      else if (o === 'box') { if (k === 'Enter' || k === ' ') R.bBtn.click(); else if (k === 'Escape') boxClose(); }
      else if (o === 'gift') { if (k === 'Enter' || k === ' ') R.gBtn.click(); }
    }, true);

    // bus
    if (G.on) {
      G.on('meta:mission', function (d) { H_.missionToast(d && d.m ? d.m.text : ''); });
      G.on('meta:set', function (d) { setTimeout(function () { H_.toast('МНОЖИТЕЛЬ ×' + d.mult); sfx('highscore'); }, 1100); });
      G.on('meta:letter', function (d) { H_.letterFlash(d.ch, d.have); });
      G.on('meta:word', function (d) {
        setTimeout(function () {
          H_.toast('ДВОРЫ!');
          H_.missionToast('+' + fmt(d.reward.coins) + ' монет и тайник', 'СЛОВО СОБРАНО');
        }, 1150);
      });
      G.on('meta:change', function () { refreshOpen(); });
    }
  }
  function refreshOpen() {
    if (!root) return;
    if (scr.menu.classList.contains('on')) refreshMenu();
    if (scr.miss.classList.contains('on')) renderMissions();
    if (scr.shop.classList.contains('on')) renderShop();
    updSkate(true);
  }
  function refreshMenu() {
    var m = M();
    R.mCoins.innerHTML = '<span class="dv-ci">' + SVG.coin + '</span>' + fmt(m ? m.coins() : lastMenu.coins);
    [R.mWord, R.mWcap, R.mMiss.parentNode].forEach(function (e) { e.style.display = m ? '' : 'none'; });
    if (!m) { R.mBox.style.display = 'none'; return; }
    setWord(R.mWord, m.letters());
    R.mMissB.textContent = '×' + m.scoreMult();
    var b = m.boxes(); R.mBox.style.display = b > 0 ? '' : 'none'; R.mBoxB.textContent = b;
  }
  function renderMissions() {
    var m = M(); if (!m) return;
    var ms = m.missions(), h = '';
    ms.forEach(function (x, i) {
      var f = x.n ? Math.min(1, x.p / x.n) : 0;
      h += '<div class="dv-note' + (x.done ? ' done' : '') + '"><span class="n">' + (i + 1) + '.</span><span class="t">' + x.text +
        (x.run && !x.done ? '<span class="tg">ЗА ЗАБЕГ</span>' : '') + '</span>' +
        '<div class="dv-bar"><i style="width:' + (f * 100).toFixed(1) + '%"></i><span>' + fmt(x.p) + '/' + fmt(x.n) + '</span></div>' +
        (x.done ? '<div class="dv-done">ГОТОВО</div>' : '') + '</div>';
    });
    R.mNotes.innerHTML = h;
    var mult = m.scoreMult();
    R.mBurst.querySelector('b').textContent = '×' + mult;
    R.mHint.innerHTML = mult < (m.MAX_MULT || 30)
      ? 'Выполни все три — множитель очков станет <b>×' + (mult + 1) + '</b>,<br>а в награду — монеты и тайник.'
      : 'Множитель на максимуме — <b>×' + mult + '</b>. Уважаемый человек!';
    var L = m.letters(); setWord(R.pWord, L);
    R.pWordT.textContent = 'Буквы попадаются на бегу, раз в ~600 м. Собрано слов: ' + m.words();
    var s = m.stats();
    R.mStat.innerHTML = [['РЕКОРД', fmt(s.bestScore)], ['ДАЛЬШЕ ВСЕГО', fmt(s.bestDist) + ' М'], ['ВСЕГО ПРОБЕЖАЛ', fmt(s.totalDist) + ' М'],
      ['МОНЕТ СОБРАНО', fmt(s.totalCoins)], ['ЗАБЕГОВ', fmt(s.runs)], ['ТРЮКОВ', fmt(s.tricks)], ['ЗАДАНИЙ', fmt(s.missions)]]
      .map(function (r) { return '<div><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('');
  }
  function priceHtml(p) { return '<b>' + SVG.coin + fmt(p) + '</b>'; }
  function shopRow(parent, icon, name, sub, extra, price, can, onBuy, badge) {
    var r = el('div', 'dv-srow', null, parent);
    el('div', 'dv-sico', icon + (badge != null ? '<span class="dv-badge">' + badge + '</span>' : ''), r);
    el('div', 'dv-sinf', '<b>' + name + '</b><small>' + sub + '</small>' + (extra || ''), r);
    var b;
    if (price == null) { b = el('div', 'dv-pbtn max', '<b>МАКС</b>', r); b.setAttribute('data-h', 'ВСЁ'); }
    else {
      b = hitBtn('dv-pbtn' + (can ? '' : ' no'), priceHtml(price), function () {
        if (onBuy()) { sfx('coin'); r.classList.remove('flash'); void r.offsetWidth; r.classList.add('flash'); }
        else { sfx('stumble'); R.sWallet.style.animation = 'none'; void R.sWallet.offsetWidth; R.sWallet.style.animation = 'dvShake .4s'; }
      }, r, false);
      b.setAttribute('data-h', 'ЦЕНА');
    }
    return r;
  }
  function renderShop() {
    var m = M(); if (!m) return;
    var coins = m.coins(), body = R.sBody, st = body.scrollTop;
    R.sWallet.querySelector('b').innerHTML = '<span class="dv-ci">' + SVG.coin + '</span>' + fmt(coins);
    body.innerHTML = '';
    el('div', 'dv-sec', 'ПРОКАЧКА БОНУСОВ', body);
    (m.UPGRADES || []).forEach(function (k) {
      var u = m.upgradeInfo(k); if (!u) return;
      var pips = '<div class="dv-pips">'; for (var i = 0; i < u.max; i++) pips += '<i' + (i < u.level ? ' class="on"' : '') + '></i>'; pips += '</div>';
      var dur = '<div class="dur">' + u.dur + ' с' + (u.next != null ? ' → ' + u.next + ' с' : '') + '</div>';
      shopRow(body, SVG[k] || '', u.name, u.sub, dur + pips, u.price, u.price != null && coins >= u.price, function () { return m.buyUpgrade(k); });
    });
    el('div', 'dv-sec', 'ТОВАРЫ', body);
    var ICON = { skate: SVG.board, skate5: SVG.board, pie: SVG.pie, pie5: SVG.pie, box: SVG.box };
    (m.ITEMS || []).forEach(function (id) {
      var it = m.itemInfo(id); if (!it) return;
      var have = (id === 'skate' || id === 'pie' || id === 'box') ? it.have : null;
      shopRow(body, ICON[id] || '', it.name, it.sub, '', it.price, coins >= it.price, function () { return m.buyItem(id); }, have);
    });
    body.scrollTop = st;
  }
  // ---- continue ----
  function contEat() {
    if (!cont || cont.done) return;
    var m = M();
    if (cont.count < cont.cost) {
      if (!m || !cont.buy) return;
      for (var i = cont.count; i < cont.cost; i++) if (!m.buyItem('pie')) return;
    }
    sfx('power'); contEnd(true);
  }
  function contEnd(yes) {
    if (!cont || cont.done) return;
    cont.done = true; cancelAnimationFrame(cont.raf);
    mod.cont.classList.remove('on');
    cont = null;
    call(yes ? 'onContinue' : 'onDecline');
  }
  function contTick() {
    if (!cont || cont.done) return;
    var left = Math.max(0, cont.secs - (performance.now() - cont.t0) / 1000);
    R.cArc.style.strokeDashoffset = (R.cC * (1 - left / cont.secs)).toFixed(1);
    R.cArc.style.stroke = left < 1.5 ? '#ff5a3c' : '#d9b53a';
    var sec = Math.ceil(left); if (sec !== cont.sec) { cont.sec = sec; R.cSec.textContent = sec; if (sec > 0 && sec <= 3) sfx('click'); }
    if (left <= 0) { contEnd(false); return; }
    cont.raf = requestAnimationFrame(contTick);
  }
  // ---- daily ----
  var giftInfo = null, giftDone = false;
  function giftClaim() {
    if (giftDone) { mod.gift.classList.remove('on'); if (giftInfo && giftInfo.reward && giftInfo.reward.box) H_.showBox(); refreshOpen(); return; }
    var r = mcall('claimDaily'); giftDone = true;
    R.gCal.classList.add('tear'); sfx('highscore');
    var rw = (r && r.reward) || (giftInfo && giftInfo.reward);
    R.gGot.innerHTML = '+ ' + rLabel(rw);
    R.gBtn.innerHTML = rw && rw.box ? 'ОТКРЫТЬ ТАЙНИК' : 'СПАСИБО!';
    var cells = R.gDays.children, d = giftInfo ? giftInfo.day - 1 : -1;
    if (cells[d]) cells[d].classList.add('past');
    refreshOpen();
  }
  // ---- box ----
  function boxOpen() {
    var r = mcall('openBox'); if (!r) return;
    R.bW.classList.remove('shake'); R.bW.classList.add('open');
    R.bPrize.querySelector('.ic').innerHTML = rIcon(r);
    R.bPrize.querySelector('b').textContent = r.label || rLabel(r);
    R.bPrize.classList.toggle('jack', !!r.jackpot);
    R.bPrize.setAttribute('data-h', r.jackpot ? 'ДЖЕКПОТ!' : 'ВНУТРИ');
    sfx(r.jackpot ? 'highscore' : 'power');
    R.bBtn.innerHTML = 'ЗАБРАТЬ';
    var left = mcall('boxes') || 0;
    R.bLeft.textContent = left ? 'ещё тайников: ' + left : '';
    R.bMore.style.display = left ? '' : 'none';
    refreshOpen();
  }
  function boxClose() { mod.box.classList.remove('on'); refreshOpen(); }
  function updSkate(force) {
    if (!R.sk) return;
    var m = M(), n = m ? m.skateCount() : 0, S = G.state || {};
    var busy = !!(S.skating || S.fly || (S.power && S.power.board > 0) || (G.Skate && G.Skate.active && (function () { try { return G.Skate.active(); } catch (e) { return false; } })()));
    var vis = !!m && n > 0 && !busy && (!S.mode || S.mode === 'run' || S.mode === 'play' || S.mode === 'playing');
    if (vis !== skVis || force) { skVis = vis; R.sk.classList.toggle('hide', !vis); }
    if (n !== skN) { skN = n; R.skB.textContent = n; }
  }

  var H_ = {
    init: function (handlers) {
      H = handlers || {};
      if (!root) {
        if (document.body) build();
        else { document.addEventListener('DOMContentLoaded', function () { if (!root) build(); }); return; }
      }
      try { tutSeen = localStorage.getItem('dvory.tut') === '1'; } catch (e) {}
    },
    showMenu: function (o) {
      o = o || {};
      if (!root) build();
      if (typeof o.music === 'boolean') state.music = o.music;
      if (typeof o.sfx === 'boolean') state.sfx = o.sfx;
      syncToggles();
      R.mBest.textContent = fmt(o.best);
      lastMenu = o;
      H_.tutorial(false);
      only('menu');
      refreshMenu();
      if (M() && !anyOpen()) setTimeout(function () { if (scr.menu.classList.contains('on') && !anyOpen() && mcall('dailyPending')) H_.showDaily(); }, 450);
    },
    showHUD: function () {
      if (!root) build();
      only('hud');
      if (!tutSeen) H_.tutorial(true);
    },
    hud: function (o) {
      if (!root || !o) return;
      if (o.score != null && o.score !== last.score) { last.score = o.score; setScore(o.score); }
      if (o.coins != null && o.coins !== last.coins) {
        var bump = last.coins != null && o.coins > last.coins;
        last.coins = o.coins; R.coinsN.textContent = fmt(o.coins);
        if (bump) { R.coins.classList.remove('bump'); void R.coins.offsetWidth; R.coins.classList.add('bump'); }
      }
      var Sp = G.state && G.state.power, pm = Sp && Sp.x2 > 0 ? 2 : 1, mm = o.multTotal != null ? o.multTotal : o.mult != null ? o.mult : (M() ? M().scoreMult() : 1);
      if (mm !== last.mult || pm !== last.pmult) {
        last.mult = mm; last.pmult = pm; R.mult.textContent = '×' + mm;
        R.mult.style.opacity = mm > 1 ? 1 : 0.55; R.mult.classList.toggle('hot', pm > 1 || mm >= 10);
      }
      updSkate();
      if (o.dist != null) {
        var dm = Math.floor(o.dist);
        if (dm !== last.dist) { last.dist = dm; R.dist.innerHTML = fmt(dm) + '<small>м</small>'; }
      }
    },
    power: function (kind, frac) {
      if (!root || !kind) return;
      var p = powers[kind];
      if (frac == null || frac <= 0) {
        if (p) { p.el.remove(); delete powers[kind]; }
        return;
      }
      if (!p) {
        var e = el('div', 'dv-pw', null, R.pws), C = 2 * Math.PI * 26;
        e.innerHTML = '<svg class="ring" viewBox="0 0 60 60"><circle cx="30" cy="30" r="26" fill="none" stroke="rgba(0,0,0,.55)" stroke-width="6"/>' +
          '<circle class="arc" cx="30" cy="30" r="26" fill="none" stroke="#d9b53a" stroke-width="5" stroke-linecap="round" stroke-dasharray="' + C.toFixed(2) + '"/></svg>' +
          '<div class="ico">' + (SVG[kind] || '<span style="font-size:28px;line-height:34px">★</span>') + '</div><div class="lbl dv-spray">' + (POWER_NAMES[kind] || String(kind).toUpperCase()) + '</div>';
        p = powers[kind] = { el: e, arc: e.querySelector('.arc'), C: C, f: -1, low: false };
      }
      var f = Math.max(0, Math.min(1, frac)), q = Math.round(f * 200) / 200;
      if (q !== p.f) { p.f = q; p.arc.style.strokeDashoffset = (p.C * (1 - q)).toFixed(2); }
      var low = f < 0.2;
      if (low !== p.low) { p.low = low; p.el.classList.toggle('low', low); p.arc.style.stroke = low ? '#ff5a3c' : '#d9b53a'; }
    },
    toast: function (text) {
      if (!root) return;
      R.toast.innerHTML = '';
      var t = el('div', 'dv-tst', null, R.toast); t.textContent = text;
      clearTimeout(toastT); toastT = setTimeout(function () { if (t.parentNode) t.remove(); }, 1350);
    },
    showPause: function (o) {
      if (!root) return;
      syncToggles();
      var d = last.dist || 0;
      R.pTime.textContent = '▶ ' + fmt(d) + ' м  ·  ' + fmt(last.score || 0);
      H_.tutorial(false);
      only('pause');
    },
    showGameOver: function (o) {
      o = o || {};
      if (!root) build();
      H_.tutorial(false);
      for (var k in powers) H_.power(k, null);
      R.oStats.innerHTML =
        '<div><span>ОЧКИ</span><b>' + fmt(o.score) + '</b></div>' +
        '<div><span>ПРОБЕЖАЛ</span><b>' + fmt(o.dist) + ' м</b></div>' +
        '<div><span>МОНЕТЫ</span><b>' + fmt(o.coins) + '</b></div>' +
        '<div><span>РЕКОРД</span><b>' + fmt(Math.max(o.best || 0, o.isRecord ? o.score || 0 : 0)) + '</b></div>';
      var reasons = { caught: 'ПОЙМАЛИ!', crash: 'ПОЙМАЛИ!', train: 'ПОД ПОЕЗД!', fall: 'ПОЙМАЛИ!' };
      var r = o.reason || '', stamp = reasons[r] || (r && r.length <= 11 ? String(r).toUpperCase() : 'ПОЙМАЛИ!');
      R.oStamp.textContent = stamp;
      R.oReason.textContent = (r && !reasons[r] && stamp !== String(r).toUpperCase()) ? r : '';
      R.oReason.style.display = R.oReason.textContent ? '' : 'none';
      R.oBadge.style.display = o.isRecord ? '' : 'none';
      // restart animations
      [R.poster, R.oStamp, R.oBadge, R.poster.parentNode.lastChild].forEach(function (e) { e.style.animation = 'none'; void e.offsetWidth; e.style.animation = ''; });
      only('over');
    },
    hideAll: function () {
      if (!root) return;
      for (var s in scr) scr[s].classList.remove('on');
      for (var k in mod) mod[k].classList.remove('on');
      if (cont) { cont.done = true; cancelAnimationFrame(cont.raf); cont = null; }
      R.toast.innerHTML = '';
      tutOn = false;
    },
    tutorial: function (show) {
      if (!root) return;
      clearTimeout(tutT);
      if (show) {
        if (tutOn) return;
        tutOn = true; tutSeen = true;
        try { localStorage.setItem('dvory.tut', '1'); } catch (e) {}
        scr.tut.classList.remove('fade'); scr.tut.classList.add('on');
        window.addEventListener('keydown', tutKey, true);
        window.addEventListener('pointerdown', tutDown, true);
        window.addEventListener('pointermove', tutMove, true);
        window.addEventListener('pointerup', tutUp, true);
        window.addEventListener('touchstart', tutDown, { capture: true, passive: true });
        window.addEventListener('touchmove', tutMove, { capture: true, passive: true });
        tutT = setTimeout(function () { H_.tutorial(false); }, 4000);
      } else {
        window.removeEventListener('keydown', tutKey, true);
        window.removeEventListener('pointerdown', tutDown, true);
        window.removeEventListener('pointermove', tutMove, true);
        window.removeEventListener('pointerup', tutUp, true);
        window.removeEventListener('touchstart', tutDown, { capture: true });
        window.removeEventListener('touchmove', tutMove, { capture: true });
        if (!tutOn) return;
        tutOn = false;
        scr.tut.classList.add('fade');
        tutT = setTimeout(function () { scr.tut.classList.remove('on', 'fade'); }, 360);
      }
    },

    // ---------- meta API ----------
    showMissions: function () { if (!root) build(); if (!M()) return; H_.tutorial(false); R.mts.innerHTML = ''; only('miss'); renderMissions(); scr.miss.querySelector('.dv-pbody').scrollTop = 0; },
    showShop: function () { if (!root) build(); if (!M()) return; H_.tutorial(false); R.mts.innerHTML = ''; only('shop'); renderShop(); R.sBody.scrollTop = 0; },
    showContinue: function (o) {
      if (!root) build();
      o = o || {};
      var m = M();
      if (cont) { cont.done = true; cancelAnimationFrame(cont.raf); }
      var count = o.count != null ? o.count : (m ? m.pieCount() : 0), cost = o.cost != null ? o.cost : (m ? m.continueCost() : 1);
      var secs = o.seconds || 5;
      cont = { count: count, cost: cost, secs: secs, t0: performance.now(), sec: -1, done: false, buy: false };
      var price = 0;
      if (count < cost && m) { var it = m.itemInfo('pie'); price = it ? it.price * (cost - count) : 0; cont.buy = !!it && m.coins() >= price; }
      R.cInfo.innerHTML = 'пирожков в кармане: <b>' + count + '</b>' + (cost > 1 ? ' · нужно: <b>' + cost + '</b>' : '');
      R.cEat.classList.toggle('no', count < cost && !cont.buy);
      R.cEat.innerHTML = SVG.pie + (count >= cost ? (cost > 1 ? 'СЪЕСТЬ ' + cost + ' ПИРОЖКА' : 'СЪЕСТЬ ПИРОЖОК')
        : cont.buy ? '<span style="font-size:.8em;line-height:1.05">КУПИТЬ И СЪЕСТЬ<br><small style="font-size:.75em;opacity:.85">ЗА ' + fmt(price) + ' МОНЕТ</small></span>' : '<span style="font-size:.8em">НЕТ ПИРОЖКОВ</span>');
      R.cArc.style.strokeDashoffset = '0';
      mod.cont.classList.add('on');
      cont.raf = requestAnimationFrame(contTick);
    },
    hideContinue: function () { if (cont) { cont.done = true; cancelAnimationFrame(cont.raf); cont = null; } if (mod.cont) mod.cont.classList.remove('on'); },
    showDaily: function (info) {
      if (!root) build();
      info = info || mcall('dailyPending'); if (!info) return false;
      giftInfo = info; giftDone = false;
      var d = new Date();
      R.gCal.classList.remove('tear'); void R.gCal.offsetWidth;
      R.gCal.innerHTML = '<div class="m">' + MONTHS[d.getMonth()] + '</div><div class="d">' + d.getDate() + '</div><div class="w">' + WDAYS[d.getDay()] + '</div>' +
        '<div class="g">День ' + info.day + ' из 7:<br>' + rLabel(info.reward) + '</div>';
      R.gDays.innerHTML = (info.rewards || []).map(function (r, i) {
        return '<div class="dv-day' + (i < info.day - 1 ? ' past' : i === info.day - 1 ? ' today' : '') + '">ДЕНЬ ' + (i + 1) + rIcon(r).replace(/<svg/, '<svg').split('</svg>')[0] + '</svg></div>';
      }).join('');
      R.gGot.textContent = info.streak > 1 ? 'серия: ' + info.streak + ' дн. подряд' : 'заходи каждый день!';
      R.gBtn.innerHTML = 'ЗАБРАТЬ';
      mod.gift.classList.add('on');
      return true;
    },
    showBox: function () {
      if (!root) build();
      var n = mcall('boxes') || 0; if (!n) { boxClose(); return false; }
      R.bW.classList.remove('open'); void R.bW.offsetWidth; R.bW.classList.add('shake');
      R.bBtn.innerHTML = 'ОТКРЫТЬ';
      R.bLeft.textContent = n > 1 ? 'тайников: ' + n : 'жми, чтобы вскрыть';
      R.bMore.style.display = 'none';
      mod.box.classList.add('on');
      return true;
    },
    missionToast: function (text, head) {
      if (!root || !text) return;
      if (R.mts.children.length >= 3) R.mts.firstChild.remove();
      var t = el('div', 'dv-mtst', SVG.check + '<h4>' + (head || 'ЗАДАНИЕ ВЫПОЛНЕНО') + '</h4>', R.mts);
      el('div', null, null, t).textContent = text;
      setTimeout(function () { if (t.parentNode) t.remove(); }, 2850);
    },
    letterFlash: function (ch, have) {
      if (!root) return;
      have = have || mcall('letters') || [];
      var i = WORD.indexOf(ch);
      R.lfl.innerHTML = ''; var b = el('div', 'big dv-cond', ch, R.lfl); b.style.setProperty('--c', LCOL[ch] || '#ff3fa4');
      setTimeout(function () { if (b.parentNode) b.remove(); }, 1150);
      setWord(R.hWord, have, i); R.hword.classList.add('on');
      clearTimeout(hwT); hwT = setTimeout(function () { R.hword.classList.remove('on'); }, 2600);
      sfx('power');
    },
    refreshMeta: function () { refreshOpen(); },
    setToggles: function (o) { if (o) { if (typeof o.music === 'boolean') state.music = o.music; if (typeof o.sfx === 'boolean') state.sfx = o.sfx; } syncToggles(); },
    isOverUI: function (target) {
      return !!(target && target.closest && root && root.contains(target) && target.closest('[data-ui-hit]'));
    },
    get visible() { var o = {}; for (var s in scr) o[s] = scr[s].classList.contains('on'); return o; }
  };
  G.UI = H_;
})();
