// Daily B. Split the cape in garment coordinates, before skinning.
// The dark lining sits behind the blouse. Only the scalloped lip and
// the sides of the opening can hide the emerging upper arm.
;(function(global){
'use strict'
const skin=typeof module==='object'?require('./skin.js'):global.QigongSkin
const bindings=new WeakMap()
function hems(g,close){
 g.beginPath()
 g.moveTo(214,293)
 g.quadraticCurveTo(239,306,264,305)
 g.lineTo(269,293);g.quadraticCurveTo(279,293,291,297)
 g.lineTo(293,306);g.quadraticCurveTo(301,312,316,312)
 g.lineTo(322,300);g.quadraticCurveTo(332,305,341,302)
 g.lineTo(345,295)
 if(close){
   g.quadraticCurveTo(348,303,343,321)
   g.lineTo(322,344);g.lineTo(310,367);g.lineTo(208,364);g.closePath()
 }
 g.moveTo(475,324);g.lineTo(498,324)
 g.quadraticCurveTo(502,316,511,314);g.lineTo(525,310)
 g.lineTo(527,321);g.quadraticCurveTo(537,325,545,318)
 g.lineTo(546,304);g.quadraticCurveTo(552,299,560,300)
 g.lineTo(563,308);g.quadraticCurveTo(577,310,585,299)
 g.lineTo(588,293);g.lineTo(604,293)
 if(close){
   g.lineTo(619,357);g.lineTo(492,369)
   g.quadraticCurveTo(484,351,475,324);g.closePath()
 }
}
function split(src){
 const w=src.width,h=src.height,coat=skin.canvas(w,h),capeLining=skin.canvas(w,h)
 const back=capeLining.getContext('2d'),front=coat.getContext('2d')
 // Bleed under the ruffle so resampling never opens a transparent seam.
 back.save();back.scale(w/834,h/914);hems(back,true)
 back.fill();back.lineJoin='round';back.lineWidth=6;back.stroke();back.restore()
 back.globalCompositeOperation='source-in';back.drawImage(src,0,0)
 // Back two tiny transparent slits at the bottom seam with nearby
 // lining pigment. Keep the outer silhouette and original atlas.
 back.save();back.scale(w/834,h/914);back.beginPath()
 back.moveTo(232,326);back.lineTo(245,327);back.lineTo(245,335);back.lineTo(234,330);back.closePath()
 back.moveTo(286,338);back.lineTo(302,338);back.lineTo(302,349);back.lineTo(290,346);back.closePath()
 back.clip();back.globalCompositeOperation='destination-over';back.drawImage(src,0,6,834,914)
 back.restore()
 front.save();front.scale(w/834,h/914)
 front.fillRect(0,0,834,914)
 hems(front,true);front.globalCompositeOperation='destination-out';front.fill()
 // A short falloff below the sewn edge keeps the blouse recessed.
 front.globalCompositeOperation='source-over';front.lineJoin='round'
 hems(front,false)
 for(let r=1;r<=15;r++){
   front.lineWidth=2*r;front.globalAlpha=.15*Math.exp(-r/6);front.stroke()
 }
 front.restore();front.globalCompositeOperation='source-in';front.drawImage(src,0,0)
 return {coat,capeLining}
}
function prepare(model,images){
 let cache=bindings.get(model)
 if(!cache){cache=new WeakMap();bindings.set(model,cache)}
 const found=cache.get(images)
 if(found&&found.source===images.coat)return found
 const layersOrder=model.layersOrder.slice()
 const at=layersOrder.findIndex(([key])=>key==='underL'||key==='underR')
 if(at<0||!images.coat)return {model,images}
 layersOrder.splice(at,0,['capeLining','torso'])
 const layers={...model.layers,capeLining:model.layers.coat}
 const value={source:images.coat,model:{...model,layers,layersOrder},images:{...images,...split(images.coat)}}
 cache.set(images,value)
 return value
}
if(typeof module==='object')module.exports={prepare}
else global.QigongCapeOpening={prepare}
})(globalThis)
