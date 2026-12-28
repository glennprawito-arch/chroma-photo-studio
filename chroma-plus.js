/* Chroma Plus — modul Fase 1 hasil riset VSCO/Lightroom/Snapseed/Tezza/Dazz/Huji/Fimo.
   Pola ditiru, parameter & nama look generik sendiri. Tanpa dependency.
   Merge: muat file ini, pakai window.ChromaPlus (browser) / module.exports (Node test). */
(function (global) {
  'use strict';

  // 4. Look pack generik (parameter sendiri: temp/tint/contrast/sat/fade/grain/vignette/leak/dateStamp)
  var LOOKS = [
    { id:'disposable-98', name:'Disposable 98', mood:['film','night'], params:{temp:18,tint:4,contrast:22,saturation:14,fade:6,grain:38,vignette:42,leak:0.55,dateStamp:true} },
    { id:'ccd-night', name:'CCD Night', mood:['night'], params:{temp:-8,tint:10,contrast:28,saturation:26,fade:0,grain:24,vignette:30,leak:0,dateStamp:false} },
    { id:'golden-hour', name:'Golden Hour', mood:['warm','soft'], params:{temp:30,tint:6,contrast:8,saturation:16,fade:10,grain:16,vignette:18,leak:0.35,dateStamp:false} },
    { id:'soft-fade', name:'Soft Fade', mood:['soft','film'], params:{temp:6,tint:2,contrast:-14,saturation:-12,fade:34,grain:20,vignette:10,leak:0,dateStamp:false} },
    { id:'warm-portrait', name:'Warm Portrait', mood:['warm','soft'], params:{temp:16,tint:8,contrast:4,saturation:8,fade:8,grain:10,vignette:14,leak:0,dateStamp:false} },
    { id:'mono-grain', name:'Mono Grain', mood:['mono','film'], params:{temp:0,tint:0,contrast:24,saturation:-100,fade:6,grain:46,vignette:36,leak:0,dateStamp:false} }
  ];

  function clamp(v, lo, hi, def){ v = Number(v); if (!isFinite(v)) return (def !== undefined ? def : lo); return Math.min(hi, Math.max(lo, v)); }
  function sanitizeParams(p){
    p = p || {};
    return {
      temp: clamp(p.temp,-100,100,0), tint: clamp(p.tint,-100,100,0),
      contrast: clamp(p.contrast,-100,100,0), saturation: clamp(p.saturation,-100,100,0),
      fade: clamp(p.fade,0,100,0), grain: clamp(p.grain,0,100,0),
      vignette: clamp(p.vignette,0,100,0), leak: clamp(p.leak,0,1,0),
      exposure: clamp(p.exposure,-100,100,0), highlights: clamp(p.highlights,-100,100,0),
      shadows: clamp(p.shadows,-100,100,0), vibrance: clamp(p.vibrance,-100,100,0),
      shadowHue: clamp(p.shadowHue,0,360,188), shadowAmt: clamp(p.shadowAmt,0,100,0),
      highlightHue: clamp(p.highlightHue,0,360,34), highlightAmt: clamp(p.highlightAmt,0,100,0),
      chromaShift: clamp(p.chromaShift,0,100,0), sharpen: clamp(p.sharpen,0,100,0),
      dateStamp: !!p.dateStamp
    };
  }

  // 1. Preset strength: blend params toward neutral by strength 0..100
  function applyStrength(params, strength){
    var s = clamp(strength,0,100,100)/100, p = sanitizeParams(params), out = {};
    ['temp','tint','contrast','saturation','fade','grain','vignette','leak','exposure','highlights','shadows','vibrance','shadowAmt','highlightAmt','chromaShift','sharpen'].forEach(function(k){ out[k] = +(p[k]*s).toFixed(3); });
    out.dateStamp = p.dateStamp && s > 0;
    return out;
  }

  // 2. Recipe code share/import dengan validasi (tolak string/NaN/raksasa)
  function encodeRecipe(recipe){
    var clean = { v:1, name:String((recipe&&recipe.name)||'My Recipe').slice(0,40),
      look:String((recipe&&recipe.look)||''), strength:clamp(recipe&&recipe.strength,0,100,100),
      params:sanitizeParams(recipe&&recipe.params),
      edit:(recipe&&recipe.edit)?sanitizeParams(recipe.edit):null };
    var json = JSON.stringify(clean);
    var b64 = (typeof btoa !== 'undefined') ? btoa(unescape(encodeURIComponent(json)))
      : Buffer.from(json,'utf8').toString('base64');
    return 'CHROMA1.' + b64.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  }
  function decodeRecipe(code){
    if (typeof code !== 'string' || code.indexOf('CHROMA1.') !== 0) throw new Error('Kode recipe tidak valid');
    var b64 = code.slice(8).replace(/-/g,'+').replace(/_/g,'/');
    while (b64.length % 4) b64 += '=';
    var json = (typeof atob !== 'undefined') ? decodeURIComponent(escape(atob(b64)))
      : Buffer.from(b64,'base64').toString('utf8');
    var obj = JSON.parse(json);
    if (!obj || obj.v !== 1) throw new Error('Versi recipe tidak didukung');
    return { v:1, name:String(obj.name||'My Recipe').slice(0,40), look:String(obj.look||''),
      strength:clamp(obj.strength,0,100,100), params:sanitizeParams(obj.params),
      edit:obj.edit?sanitizeParams(obj.edit):null };
  }

  // 3. For This Photo: heuristik statistik gambar -> saran look (lokal, tanpa AI)
  function suggestLooks(stats){
    stats = stats || {};
    var b = clamp(stats.brightness,0,255), c = clamp(stats.contrast,0,128), s = clamp(stats.saturation,0,255);
    var scored = LOOKS.map(function(l){
      var score = 0;
      if (b < 90 && (l.id==='ccd-night' || l.id==='disposable-98')) score += 3;      // gelap -> flash/CCD
      if (b > 170 && l.id==='soft-fade') score += 2;                                   // terang -> fade lembut
      if (s < 60 && l.id==='golden-hour') score += 2;                                  // pucat -> hangatkan
      if (s > 140 && l.id==='soft-fade') score += 2;                                   // jenuh -> tenangkan
      if (c < 35 && l.id==='mono-grain') score += 1;
      if (l.id==='warm-portrait') score += 1;                                          // aman untuk orang
      return { id:l.id, name:l.name, score:score };
    });
    return scored.sort(function(a,b2){ return b2.score-a.score; }).slice(0,3);
  }

  // 5. Export preset ukuran sosmed + rename pola
  var EXPORT_PRESETS = [
    { id:'full', name:'Full Size', w:0, h:0 },
    { id:'ig-45', name:'Instagram 4:5', w:1080, h:1350 },
    { id:'square', name:'Square 1:1', w:1080, h:1080 },
    { id:'story', name:'Story 9:16', w:1080, h:1920 }
  ];
  function exportSize(srcW, srcH, presetId){
    var p = EXPORT_PRESETS.filter(function(x){ return x.id===presetId; })[0] || EXPORT_PRESETS[0];
    if (!p.w) return { w:srcW, h:srcH, crop:false };
    return { w:p.w, h:p.h, crop:true, aspect:p.w/p.h };
  }
  function exportName(lookId, index){
    var safe = String(lookId||'edit').replace(/[^a-z0-9-]/gi,'').toLowerCase() || 'edit';
    return 'Chroma_' + safe + '_' + String(index||1).padStart(2,'0') + '.jpg';
  }

  // 8. Favorite / recent / filter mood (storage injectable untuk test)
  function createLibrary(storage){
    var store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    function read(key){ try { return JSON.parse(store.getItem(key)) || []; } catch(e){ return []; } }
    function write(key,v){ if (store) store.setItem(key, JSON.stringify(v)); }
    return {
      toggleFavorite:function(id){ var f=read('chroma.favorites'); var i=f.indexOf(id);
        if (i>=0) f.splice(i,1); else f.push(id); write('chroma.favorites',f); return f; },
      favorites:function(){ return read('chroma.favorites'); },
      pushRecent:function(id){ var r=read('chroma.recent').filter(function(x){return x!==id;});
        r.unshift(id); r=r.slice(0,8); write('chroma.recent',r); return r; },
      recent:function(){ return read('chroma.recent'); },
      byMood:function(mood){ return LOOKS.filter(function(l){ return !mood || l.mood.indexOf(mood)>=0; }); }
    };
  }

  // 4b. Efek prosedural canvas: light leak + date stamp (tanpa aset luar)
  function drawLightLeak(ctx, w, h, amount, seed){
    if (!amount || !ctx) return;
    var rnd = mulberry(seed || 98);
    var x = w * (0.75 + rnd()*0.25), y = h * rnd()*0.4, r = Math.max(w,h) * (0.45 + rnd()*0.3);
    var g = ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,'rgba(255,140,60,'+(0.55*amount)+')');
    g.addColorStop(0.5,'rgba(255,60,40,'+(0.28*amount)+')');
    g.addColorStop(1,'rgba(255,60,40,0)');
    ctx.save(); ctx.globalCompositeOperation='screen'; ctx.fillStyle=g; ctx.fillRect(0,0,w,h); ctx.restore();
  }
  function drawDateStamp(ctx, w, h, date){
    if (!ctx) return;
    var d = date || new Date();
    var txt = "'" + String(d.getFullYear()).slice(2) + ' ' +
      String(d.getMonth()+1).padStart(2,'0') + ' ' + String(d.getDate()).padStart(2,'0');
    ctx.save();
    ctx.font = '700 ' + Math.max(14, Math.round(w*0.035)) + 'px monospace';
    ctx.textAlign='right'; ctx.shadowColor='rgba(255,120,0,.8)'; ctx.shadowBlur=6;
    ctx.fillStyle='#ff9a2a'; ctx.fillText(txt, w*0.96, h*0.96); ctx.restore();
  }
  function mulberry(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; var t=Math.imul(a^a>>>15,1|a);
    t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }

  var api = { LOOKS:LOOKS, EXPORT_PRESETS:EXPORT_PRESETS, sanitizeParams:sanitizeParams,
    applyStrength:applyStrength, encodeRecipe:encodeRecipe, decodeRecipe:decodeRecipe,
    suggestLooks:suggestLooks, exportSize:exportSize, exportName:exportName,
    createLibrary:createLibrary, drawLightLeak:drawLightLeak, drawDateStamp:drawDateStamp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ChromaPlus = api;
})(typeof window !== 'undefined' ? window : globalThis);
