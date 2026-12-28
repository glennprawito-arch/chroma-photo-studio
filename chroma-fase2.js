/* Chroma Fase 2 — LUT .cube import, HSL per warna, selective brush,
   story template, kamera live helpers. Pola Snapseed/Lightroom/Tezza/Dazz,
   implementasi sendiri, tanpa dependency. window.ChromaFase2 / module.exports. */
(function (global) {
  'use strict';
  function clamp(v, lo, hi, def){ v=Number(v); if(!isFinite(v)) return def!==undefined?def:lo;
    return Math.min(hi, Math.max(lo, v)); }

  /* ---------- 1. LUT .cube (3D) ---------- */
  var MAX_LUT_SIZE = 64;
  function parseCube(text){
    if (typeof text !== 'string' || text.length > 40*1024*1024) throw new Error('File LUT tidak valid');
    var size=0, title='', dMin=[0,0,0], dMax=[1,1,1], data=[];
    var lines=text.split(/\r?\n/);
    for (var i=0;i<lines.length;i++){
      var line=lines[i].trim();
      if(!line || line[0]==='#') continue;
      var up=line.toUpperCase();
      if(up.indexOf('TITLE')===0){ var m=line.match(/"([^"]*)"/); title=m?m[1].slice(0,60):''; continue; }
      if(up.indexOf('LUT_3D_SIZE')===0){ size=parseInt(line.split(/\s+/)[1],10); continue; }
      if(up.indexOf('LUT_1D_SIZE')===0) throw new Error('LUT 1D belum didukung, pakai LUT 3D .cube');
      if(up.indexOf('DOMAIN_MIN')===0){ dMin=line.split(/\s+/).slice(1,4).map(Number); continue; }
      if(up.indexOf('DOMAIN_MAX')===0){ dMax=line.split(/\s+/).slice(1,4).map(Number); continue; }
      if(/^[A-Z_]/.test(up)) continue; // keyword lain diabaikan
      var parts=line.split(/\s+/).map(Number);
      if(parts.length>=3 && parts.slice(0,3).every(isFinite)) data.push(parts[0],parts[1],parts[2]);
    }
    if(!size || size<2 || size>MAX_LUT_SIZE) throw new Error('LUT_3D_SIZE tidak valid (2–'+MAX_LUT_SIZE+')');
    if(data.length !== size*size*size*3)
      throw new Error('Data LUT tidak lengkap: '+ (data.length/3) +' dari '+(size*size*size)+' titik');
    for(var j=0;j<3;j++){ if(!isFinite(dMin[j]))dMin[j]=0; if(!isFinite(dMax[j])||dMax[j]<=dMin[j])dMax[j]=dMin[j]+1; }
    return { title:title||'Custom LUT', size:size, domainMin:dMin, domainMax:dMax,
             data:Float32Array.from(data) };
  }
  // Trilinear sample, r/g/b 0..255 -> [r,g,b] 0..255. strength 0..100 blend.
  function sampleLUT(lut, r, g, b, strength){
    var s=lut.size, d=lut.data, t=clamp(strength,0,100,100)/100;
    var xyz=[r,g,b].map(function(v,c){
      var n=(v/255 - lut.domainMin[c])/(lut.domainMax[c]-lut.domainMin[c]);
      return clamp(n,0,1,0)*(s-1);
    });
    var x0=Math.floor(xyz[0]), y0=Math.floor(xyz[1]), z0=Math.floor(xyz[2]);
    var x1=Math.min(x0+1,s-1), y1=Math.min(y0+1,s-1), z1=Math.min(z0+1,s-1);
    var fx=xyz[0]-x0, fy=xyz[1]-y0, fz=xyz[2]-z0, out=[0,0,0];
    // .cube order: red fastest, then green, then blue
    function idx(x,y,z){ return ((z*s+y)*s+x)*3; }
    var corners=[[x0,y0,z0,(1-fx)*(1-fy)*(1-fz)],[x1,y0,z0,fx*(1-fy)*(1-fz)],
      [x0,y1,z0,(1-fx)*fy*(1-fz)],[x1,y1,z0,fx*fy*(1-fz)],
      [x0,y0,z1,(1-fx)*(1-fy)*fz],[x1,y0,z1,fx*(1-fy)*fz],
      [x0,y1,z1,(1-fx)*fy*fz],[x1,y1,z1,fx*fy*fz]];
    for(var c=0;c<3;c++){ var acc=0;
      for(var k=0;k<8;k++) acc+=d[idx(corners[k][0],corners[k][1],corners[k][2])+c]*corners[k][3];
      var orig=[r,g,b][c];
      out[c]=clamp(orig+(acc*255-orig)*t,0,255,orig);
    }
    return out;
  }
  function applyLUTToImageData(lut, img, strength){
    var d=img.data;
    for(var i=0;i<d.length;i+=4){
      var o=sampleLUT(lut,d[i],d[i+1],d[i+2],strength);
      d[i]=o[0]; d[i+1]=o[1]; d[i+2]=o[2];
    }
    return img;
  }

  /* ---------- 2. HSL per warna (8 channel ala Lightroom) ---------- */
  var HSL_CHANNELS=[
    {id:'red',label:'Red',center:0},{id:'orange',label:'Orange',center:30},
    {id:'yellow',label:'Yellow',center:60},{id:'green',label:'Green',center:120},
    {id:'aqua',label:'Aqua',center:180},{id:'blue',label:'Blue',center:240},
    {id:'purple',label:'Purple',center:280},{id:'magenta',label:'Magenta',center:320}];
  function defaultHSL(){ var o={}; HSL_CHANNELS.forEach(function(c){
    o[c.id]={hue:0,sat:0,lum:0}; }); return o; }
  function sanitizeHSL(raw){ var out=defaultHSL(); if(!raw||typeof raw!=='object') return out;
    HSL_CHANNELS.forEach(function(c){ var v=raw[c.id]||{};
      out[c.id]={hue:clamp(v.hue,-100,100,0),sat:clamp(v.sat,-100,100,0),lum:clamp(v.lum,-100,100,0)}; });
    return out; }
  function rgbToHsl(r,g,b){ r/=255;g/=255;b/=255;
    var mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2,h=0,s=0,d=mx-mn;
    if(d>0){ s=l>0.5?d/(2-mx-mn):d/(mx+mn);
      if(mx===r)h=((g-b)/d+(g<b?6:0)); else if(mx===g)h=(b-r)/d+2; else h=(r-g)/d+4; h*=60; }
    return [h,s,l]; }
  function hslToRgb(h,s,l){ h=((h%360)+360)%360/360;
    if(s===0){ var v=Math.round(l*255); return [v,v,v]; }
    var q=l<0.5?l*(1+s):l+s-l*s, p=2*l-q;
    function f(t){ if(t<0)t+=1; if(t>1)t-=1;
      if(t<1/6)return p+(q-p)*6*t; if(t<1/2)return q;
      if(t<2/3)return p+(q-p)*(2/3-t)*6; return p; }
    return [Math.round(f(h+1/3)*255),Math.round(f(h)*255),Math.round(f(h-1/3)*255)]; }
  function hueWeight(h, center){ // smooth falloff ±45°
    var d=Math.abs(((h-center+540)%360)-180); // 0..180
    return d>=45?0:0.5+0.5*Math.cos(Math.PI*d/45); }
  function isNeutralHSL(hsl){ return HSL_CHANNELS.every(function(c){
    var v=hsl[c.id]; return !v.hue&&!v.sat&&!v.lum; }); }
  function applyHSLToImageData(hslRaw, img){
    var hsl=sanitizeHSL(hslRaw); if(isNeutralHSL(hsl)) return img;
    var d=img.data;
    for(var i=0;i<d.length;i+=4){
      var hslPx=rgbToHsl(d[i],d[i+1],d[i+2]);
      if(hslPx[1]<0.02) continue; // abu-abu tidak diganggu
      var dh=0,ds=0,dl=0,wsum=0;
      for(var k=0;k<HSL_CHANNELS.length;k++){ var c=HSL_CHANNELS[k];
        var w=hueWeight(hslPx[0],c.center); if(!w) continue;
        dh+=hsl[c.id].hue*w; ds+=hsl[c.id].sat*w; dl+=hsl[c.id].lum*w; wsum+=w; }
      if(!wsum) continue;
      var satW=Math.min(1,hslPx[1]*3); // warna pucat pengaruh kecil
      var nh=hslPx[0]+(dh/wsum)*0.6*satW;              // ±60° maks
      var ns=clamp(hslPx[1]*(1+(ds/wsum)/100*satW),0,1,hslPx[1]);
      var nl=clamp(hslPx[2]+(dl/wsum)/100*0.25*satW,0,1,hslPx[2]);
      var rgb=hslToRgb(nh,ns,nl);
      d[i]=rgb[0]; d[i+1]=rgb[1]; d[i+2]=rgb[2];
    }
    return img;
  }

  /* ---------- 3. Selective brush ---------- */
  // mask: Uint8ClampedArray alpha per piksel (0..255) ukuran sama img.
  // adj: {exposure,saturation,contrast} -100..100 diterapkan hanya di area mask.
  function sanitizeBrushAdj(a){ a=a||{}; return {
    exposure:clamp(a.exposure,-100,100,0), saturation:clamp(a.saturation,-100,100,0),
    contrast:clamp(a.contrast,-100,100,0) }; }
  function applyBrushToImageData(img, mask, adjRaw){
    var adj=sanitizeBrushAdj(adjRaw), d=img.data;
    if(!mask || mask.length < d.length/4) return img;
    var expM=Math.pow(2,adj.exposure/100), conF=1+adj.contrast/100, satF=1+adj.saturation/100;
    for(var i=0,p=0;i<d.length;i+=4,p++){
      var m=mask[p]/255; if(m<=0) continue;
      var r=d[i]*expM,g=d[i+1]*expM,b=d[i+2]*expM;
      r=(r-128)*conF+128; g=(g-128)*conF+128; b=(b-128)*conF+128;
      var gray=0.299*r+0.587*g+0.114*b;
      r=gray+(r-gray)*satF; g=gray+(g-gray)*satF; b=gray+(b-gray)*satF;
      d[i]  =clamp(d[i]  +(r-d[i])  *m,0,255,d[i]);
      d[i+1]=clamp(d[i+1]+(g-d[i+1])*m,0,255,d[i+1]);
      d[i+2]=clamp(d[i+2]+(b-d[i+2])*m,0,255,d[i+2]);
    }
    return img;
  }
  // Cap mask: lingkaran feather di koordinat piksel mask.
  function stampMask(mask, w, h, cx, cy, radius, hardness, erase){
    var r=Math.max(1,radius), hard=clamp(hardness,0,100,50)/100;
    var x0=Math.max(0,Math.floor(cx-r)),x1=Math.min(w-1,Math.ceil(cx+r));
    var y0=Math.max(0,Math.floor(cy-r)),y1=Math.min(h-1,Math.ceil(cy+r));
    for(var y=y0;y<=y1;y++)for(var x=x0;x<=x1;x++){
      var dist=Math.sqrt((x-cx)*(x-cx)+(y-cy)*(y-cy))/r; if(dist>1)continue;
      var a=dist<=hard?1:1-(dist-hard)/Math.max(0.001,1-hard);
      var idx=y*w+x, val=Math.round(a*255);
      mask[idx]=erase?Math.min(mask[idx],255-val):Math.max(mask[idx],val);
    }
    return mask;
  }

  /* ---------- 4. Story template (9:16, prosedural) ---------- */
  var STORY_TEMPLATES=[
    {id:'clean',label:'Clean',bg:'#111111',pad:0.06,caption:true},
    {id:'cream',label:'Cream',bg:'#f3ead9',pad:0.08,caption:true},
    {id:'film',label:'Film Strip',bg:'#000000',pad:0.04,caption:false,sprockets:true},
    {id:'polaroid',label:'Polaroid Story',bg:'#fafafa',pad:0.07,caption:true,bottomExtra:2.6}];
  function storyLayout(tplId, srcW, srcH){
    var t=STORY_TEMPLATES.filter(function(x){return x.id===tplId;})[0]||STORY_TEMPLATES[0];
    var W=1080,H=1920,pad=Math.round(W*t.pad);
    var availW=W-pad*2, availH=H-pad*2-(t.caption?Math.round(H*0.09):0);
    var scale=Math.min(availW/srcW, availH/srcH);
    var w=Math.round(srcW*scale), h=Math.round(srcH*scale);
    return {template:t,canvasW:W,canvasH:H,x:Math.round((W-w)/2),
      y:Math.round((H-(t.caption?Math.round(H*0.09):0)-h)/2),w:w,h:h,pad:pad,
      captionY:H-Math.round(H*0.055)};
  }
  function drawStory(ctx, img, tplId, caption){
    var L=storyLayout(tplId,img.width,img.height), t=L.template;
    ctx.fillStyle=t.bg; ctx.fillRect(0,0,L.canvasW,L.canvasH);
    if(t.sprockets){ ctx.fillStyle='rgba(255,255,255,0.85)';
      for(var y=40;y<L.canvasH-40;y+=90){ ctx.fillRect(18,y,26,44); ctx.fillRect(L.canvasW-44,y,26,44); } }
    ctx.drawImage(img,L.x,L.y,L.w,L.h);
    if(t.caption && caption){ ctx.save();
      ctx.fillStyle=(t.bg==='#111111'||t.bg==='#000000')?'#ffffff':'#222222';
      ctx.font='600 44px system-ui, sans-serif'; ctx.textAlign='center';
      ctx.fillText(String(caption).slice(0,60),L.canvasW/2,L.captionY); ctx.restore(); }
    return L;
  }

  /* ---------- 5. Kamera live helpers ---------- */
  function cameraConstraints(facing){
    return { video:{ facingMode: facing==='user'?'user':{ideal:'environment'},
      width:{ideal:1920}, height:{ideal:1080} }, audio:false };
  }
  function captureSize(videoW, videoH, maxPixels){
    var cap=maxPixels||16000000, scale=Math.min(1,Math.sqrt(cap/Math.max(1,videoW*videoH)));
    return { w:Math.max(1,Math.floor(videoW*scale)), h:Math.max(1,Math.floor(videoH*scale)) };
  }

  var api={ parseCube:parseCube, sampleLUT:sampleLUT, applyLUTToImageData:applyLUTToImageData,
    HSL_CHANNELS:HSL_CHANNELS, defaultHSL:defaultHSL, sanitizeHSL:sanitizeHSL,
    isNeutralHSL:isNeutralHSL, applyHSLToImageData:applyHSLToImageData,
    rgbToHsl:rgbToHsl, hslToRgb:hslToRgb, hueWeight:hueWeight,
    sanitizeBrushAdj:sanitizeBrushAdj, applyBrushToImageData:applyBrushToImageData, stampMask:stampMask,
    STORY_TEMPLATES:STORY_TEMPLATES, storyLayout:storyLayout, drawStory:drawStory,
    cameraConstraints:cameraConstraints, captureSize:captureSize };
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
  global.ChromaFase2=api;
})(typeof window!=='undefined'?window:globalThis);
