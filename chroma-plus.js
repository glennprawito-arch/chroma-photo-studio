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
    if (typeof code !== 'string' || code.length > 8192 || code.indexOf('CHROMA1.') !== 0) throw new Error('Kode recipe tidak valid');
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

  // 3. For This Photo v2: heuristik lokal kaya (exposure, kontras, saturasi, warmth, skin, sky/nature, low/high-key)
  // Generic internal IDs (trademark-safe) + legacy alias map for backward compatibility with old recipes/favorites
  var LEGACY_ID_MAP = {
    'hasselblad-hncs': 'true-color-natural',
    'hasselblad-xpan': 'panorama-film',
    'leica-classic': 'classic-reportage',
    'leica-eternal': 'eternal-soft',
    'leica-monochrom': 'reportage-mono',
    'ricoh-gr-positive': 'street-positive',
    'zeiss-3d-pop': 'micro-contrast-3d',
    'kodak-portra-400': 'soft-portrait-400',
    'kodak-gold-200': 'warm-gold-200',
    'cinestill-800t': 'tungsten-night-800',
    'fuji-velvia-50': 'vivid-slide-50',
    'fuji-classic': 'classic-matte',
    'vintage-kodak': 'vintage-warm-film',
    'vsco-a6': 'faded-soft-editorial',
    'ilford-hp5': 'grainy-mono-400'
  };
  function resolvePresetId(id){ return LEGACY_ID_MAP[id] || id; }

  var SMART_POOL = [
    { id:'true-color-natural', name:'True Color Natural' },
    { id:'classic-reportage', name:'Classic Reportage' },
    { id:'reportage-mono', name:'Reportage Mono' },
    { id:'soft-portrait-400', name:'Soft Portrait 400' },
    { id:'warm-gold-200', name:'Warm Gold 200' },
    { id:'tungsten-night-800', name:'Tungsten Night 800' },
    { id:'vivid-slide-50', name:'Vivid Slide 50' },
    { id:'classic-matte', name:'Classic Matte' },
    { id:'teal-orange', name:'Teal & Orange' },
    { id:'clean-cream', name:'Clean Cream' },
    { id:'faded-soft-editorial', name:'Faded Soft Editorial' },
    { id:'disposable-98', name:'Disposable 98' },
    { id:'ccd-night', name:'CCD Night' },
    { id:'golden-hour', name:'Golden Hour' },
    { id:'soft-fade', name:'Soft Fade' },
    { id:'warm-portrait', name:'Warm Portrait' },
    { id:'mono-grain', name:'Mono Grain' }
  ];
  function suggestLooks(stats){
    stats = stats || {};
    var b = clamp(stats.brightness, 0, 255, 128);
    var c = clamp(stats.contrast, 0, 128, 45);
    var s = clamp(stats.saturation, 0, 255, 65);
    var warmth = clamp(stats.warmth, -100, 100, 0);
    var skin = clamp(stats.skinRatio, 0, 1, 0);
    var dark = clamp(stats.darkRatio, 0, 1, 0);
    var bright = clamp(stats.brightRatio, 0, 1, 0);
    var green = clamp(stats.greenRatio, 0, 1, 0);
    var blue = clamp(stats.blueRatio, 0, 1, 0);

    var scene = 'Balanced';
    if (b < 88 || dark > 0.42) scene = 'Night / Low-Light';
    else if (skin > 0.14) scene = 'Portrait';
    else if (b > 172 || bright > 0.32) scene = 'Bright / Airy';
    else if (green > 0.18 || blue > 0.22) scene = 'Outdoor / Travel';
    else if (c < 34) scene = 'Flat / Hazy';
    else if (s > 115) scene = 'Vivid / Color';

    var scored = SMART_POOL.map(function(item){
      var score = 0;
      var strength = 85;
      var reason = 'Balanced tone & clean contrast';

      if (item.id === 'tungsten-night-800') {
        if (b < 90 || dark > 0.4) { score += 5; strength = 88; reason = 'Low-light — cinematic tungsten night tone'; }
        if (blue > 0.18 && b < 120) { score += 2; reason = 'Cool shadows — neon night vibe'; }
      } else if (item.id === 'ccd-night') {
        if (b < 92) { score += 4; strength = 82; reason = 'Dark scene — punchy CCD flash look'; }
      } else if (item.id === 'disposable-98') {
        if (b < 95 || dark > 0.35) { score += 3.5; strength = 80; reason = 'Low-light — nostalgic film grain & leak'; }
      } else if (item.id === 'soft-portrait-400') {
        if (skin > 0.12) { score += 5.5; strength = 86; reason = 'Portrait — creamy skin & soft highlights'; }
        else if (warmth > 8 && b > 115) { score += 2.5; strength = 80; reason = 'Warm light — flattering film roll-off'; }
      } else if (item.id === 'warm-portrait') {
        if (skin > 0.12) { score += 4; strength = 78; reason = 'Skin tones — gentle warm portrait glow'; }
        else { score += 1; }
      } else if (item.id === 'clean-cream') {
        if (b > 165 || bright > 0.28) { score += 5; strength = 80; reason = 'Bright frame — airy editorial cream'; }
        else if (warmth > 6 && s < 95) { score += 2; strength = 75; reason = 'Soft warm scene — clean food/product tone'; }
      } else if (item.id === 'soft-fade') {
        if (b > 165 || s > 130) { score += 3.8; strength = 75; reason = s > 130 ? 'High saturation — softens bold colors' : 'Bright scene — gentle matte fade'; }
      } else if (item.id === 'faded-soft-editorial') {
        if (b > 145 && c > 30) { score += 3; strength = 78; reason = 'Daylight — calm analog lifestyle fade'; }
      } else if (item.id === 'teal-orange') {
        if (blue > 0.16 && warmth > -15) { score += 4.5; strength = 82; reason = 'Cool sky/water — classic Teal & Orange pop'; }
        else if (c > 42 && s > 60) { score += 2.5; strength = 75; reason = 'Rich contrast — cinematic color separation'; }
      } else if (item.id === 'classic-matte') {
        if (green > 0.15) { score += 4.8; strength = 88; reason = 'Nature/greens — muted editorial chrome'; }
        else if (blue > 0.18) { score += 3; strength = 82; reason = 'Travel scene — crisp documentary blues'; }
      } else if (item.id === 'vivid-slide-50') {
        if ((green > 0.16 || blue > 0.2) && s < 95) { score += 4.2; strength = 76; reason = 'Landscape — rich vibrant slide colors'; }
      } else if (item.id === 'golden-hour') {
        if (s < 65 && b > 95) { score += 4.5; strength = 80; reason = 'Muted tones — adds warm sunset glow'; }
        else if (warmth < -10) { score += 3; strength = 78; reason = 'Cool cast — warms up white balance'; }
      } else if (item.id === 'warm-gold-200') {
        if (warmth > 10 && b > 105 && b < 185) { score += 4; strength = 82; reason = 'Warm daylight — sunny vintage gold'; }
      } else if (item.id === 'classic-reportage') {
        if (c < 40) { score += 4.2; strength = 85; reason = 'Flat contrast — adds punchy classic depth'; }
        else if (c >= 40 && s < 85) { score += 3; strength = 80; reason = 'Editorial tones — rich deep blacks'; }
      } else if (item.id === 'true-color-natural') {
        score += 2.2;
        strength = 80;
        reason = 'True-to-life color & crisp dynamic range';
        if (b >= 95 && b <= 170 && s >= 45 && s <= 115) { score += 1.8; }
      } else if (item.id === 'reportage-mono') {
        if (c < 34 || (s < 32 && c > 35)) { score += 3.6; strength = 88; reason = 'Strong shape/low color — dramatic B&W'; }
      } else if (item.id === 'mono-grain') {
        if (c < 32) { score += 2.8; strength = 80; reason = 'Soft contrast — timeless grainy mono'; }
      }

      return { id: item.id, name: item.name, score: +score.toFixed(2), strength: strength, reason: reason, scene: scene };
    });

    return scored.sort(function(a, b2){ return b2.score - a.score; }).slice(0, 3);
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
    function write(key,v){ if (store) { try { store.setItem(key, JSON.stringify(v)); } catch(e){} } }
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

  var api = { LOOKS:LOOKS, EXPORT_PRESETS:EXPORT_PRESETS, LEGACY_ID_MAP:LEGACY_ID_MAP, resolvePresetId:resolvePresetId, sanitizeParams:sanitizeParams,
    applyStrength:applyStrength, encodeRecipe:encodeRecipe, decodeRecipe:decodeRecipe,
    suggestLooks:suggestLooks, exportSize:exportSize, exportName:exportName,
    createLibrary:createLibrary, drawLightLeak:drawLightLeak, drawDateStamp:drawDateStamp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ChromaPlus = api;
})(typeof window !== 'undefined' ? window : globalThis);
