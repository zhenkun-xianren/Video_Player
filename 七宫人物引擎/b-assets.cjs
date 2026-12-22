// Compile the selected B artwork into the rig's separate bind surfaces.
// All paths in this file use the 1024 x 1536 coordinates of the master.
// Cropping is deterministic. Only atlas regions hidden at rest use donor UVs.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {createCanvas,Path2D,loadImage}=require('@napi-rs/canvas')
const {root,model:legacy}=require('./local.cjs')
const src=path.join(root,'Art','日常立绘-B_轻扶围巾','B_轻扶围巾.png')
const dir=path.join(root,'Models','Daily-B-v4')
const digest=b=>crypto.createHash('sha256').update(b).digest('hex')
const world=[.44,0,0,.44,10,29],point=([x,y])=>[10+.44*x,29+.44*y]
const c=Math.cos(.098)*.503,s=Math.sin(.098)*.503
const face=[c,s,-s,c,246-c*535+s*238,137-s*535-c*238]
const unit=[1,0,0,1,0,0]
async function prepare(){
 const bytes=fs.readFileSync(src)
 if(digest(bytes)!=='0ac39bcbd0343d7c88961449084affe1f3bce054deae2747e31359531bca9806')throw Error('Wrong B master or size')
 const image=await loadImage(src)
 const meta=JSON.parse(fs.readFileSync(path.join(legacy,'model.json')))
 const layers={},order=[]
 fs.mkdirSync(dir,{recursive:true})
 function write(k,box,data){
   layers[k]={box,sha256:digest(data)}
   fs.writeFileSync(path.join(dir,k+'.png'),data)
 }
 function bind(k,link,title,box,paint,matrix=world,scale=2){
   const [x,y,w,h]=box,sheet=createCanvas(w*scale,h*scale),g=sheet.getContext('2d')
   g.scale(scale,scale);g.translate(-x,-y);g.transform(...matrix)
   g.imageSmoothingQuality='high'
   const stamp=(mask,transform=unit)=>{
     g.save();if(mask)g.clip(new Path2D(mask))
     g.transform(...transform);g.drawImage(image,0,0);g.restore()
   }
   const cut=mask=>{g.save();g.clip(new Path2D(mask));g.clearRect(-100,-100,1400,1800);g.restore()}
   paint(stamp,g,cut)
   write(k,box,sheet.toBuffer('image/png'))
   order.push([k,link,title])
 }
 // The scarf swings in depth behind the open hand. Restore its covered band
 // from either edge of the original fold, in the direction of the weave.
 const tail='M665 377Q715 463 824 503L997 506L991 838L882 892L857 992L798 1152L638 1147L616 1048L620 927L690 857Q792 780 823 746L879 657L816 591L695 564Z'
 const hair='M27 -42H973V501H817Q736 470 671 366L643 354Q633 336 630 318Q637 308 625 294Q605 277 577 279L577 248Q557 279 544 276L492 263Q451 252 437 238L407 301L354 391L264 434L273 493L155 532L46 518Z'
 bind('legL','root','左腿 · 后脚',[202,360,132,350],stamp=>{
   stamp('M494 815L616 816L579 966L583 1034L613 1080L624 1146L646 1240L723 1363V1510H555L538 1223L524 1143L497 1053Z')
 })
 bind('legR','root','右腿 · 承重脚',[148,355,122,364],stamp=>{
   stamp('M380 802L494 806L497 1023L500 1043L520 1181L545 1333L575 1532H379L395 1122L403 947L393 907L380 854Z')
 })
 bind('tailB','torso','围巾 · 飘带',[44,187,407,356],(stamp,g,cut)=>{
   stamp('M161 521L281 486L323 523L328 671L148 679Z')
   stamp('M222 811L358 797L331 878L380 879L394 908L403 965L210 977Z')
   stamp(tail)
   // Only the hair and scarf belong here. Remove both fragments of
   // embroidered hem that would otherwise stay behind as the cape rises.
   cut('M278 484L267 500Q282 528 299 532L296 552L347 566L347 473Z')
   cut('M642 344L700 438L735 499Q762 516 756 530L749 541L754 551L747 557L715 583L649 566Z')
   g.save();g.globalCompositeOperation='destination-over'
   // Continue the two hidden roots using adjacent UVs from the same locks.
   stamp('M255 500Q288 482 318 470L323 519Q290 536 275 560L259 548Z',[1,0,0,1,56,-26])
   stamp('M665 382Q738 492 799 520L784 575L702 533Z',[1,0,0,1,-68,-31])
   stamp('M664 390L731 461L762 517L702 504Z',[1.1,0,0,1.45,-175,-335])
   g.restore()
   // Clear tiny disconnected slivers left between the original masks.
   cut('M310 548L333 550L338 586L304 575Z')
   cut('M750 472L807 464L808 493L761 493Z')
   cut('M624 555L690 570L780 680L862 746L867 840L720 829L630 667Z')
   stamp('M777 788Q839 748 867 675L920 720Q878 742 871 788L844 859L715 834Z',[1.4,-.43,0,2.4,-242,-918])
 })
 // The jaw is the front edge of the face. Carry the nape and the
 // shadowed lock under it on a separate surface, tucked into the cowl.
 bind('neckB','torso','颈部 · 领口内侧',[187,120,86,55],stamp=>{
   stamp('M420 218L582 221L582 256Q574 280 580 311L584 323L450 288L449 270Q435 264 429 248L420 238Z')
 },world,3)
 bind('head','head','双马尾 · 头部',[0,-14,464,340],(stamp,g)=>{
   stamp(hair)
   // The long curl continues behind the scarf on turns. Leave a short
   // underlap along the original growth direction, away from the chin.
   g.save();g.globalCompositeOperation='destination-over'
   stamp('M630 285Q612 306 616 329Q619 361 666 379L670 359L649 288Z',[1,0,0,1,-25,0])
   stamp('M600 280Q591 295 606 312Q608 296 616 280Z',[1,0,0,4,-2,-839])
   g.restore()
 },face)
 const cape='M413 332Q393 309 431 298L449 279Q485 256 578 280Q643 282 628 322L638 352Q680 344 699 454L734 498L738 506Q766 522 746 537L740 541L749 547Q743 566 695 582L676 536L624 557L625 601L591 597L567 545L545 465L489 521L408 590L320 576L250 492L285 440Z'
 function sew(stamp,g,cut){
   stamp(cape)
   // UVs from the other shoulder follow the hidden gold border. The two
   // exposed tips of the scarf share the same oblique woven band.
   cut('M179 406L411 303L458 287L496 293L475 361L429 384L422 536L398 587L302 559L224 507Z')
   // Project the free right fold onto the sleeve-sized region; the donor
   // starts outside the bow's outline so it cannot duplicate the knot.
   stamp('M264 467Q276 450 300 440Q365 413 395 362L421 331L455 329L453 399L431 440L421 504L404 538L365 548L309 542L279 515Z',[-1.28,-.23,-.025,1,1252,123])
   stamp('M310 505L419 504L423 534L402 576Q348 595 318 551Z',[1.58,0,0,1.54,-302,-302])
   stamp('M305 494Q350 500 384 511L428 523L400 580Q356 573 309 546Z',[1.8,0,0,1.4,-438,-210])
   stamp('M407 331L450 310L481 327L475 381L441 394L412 346Z',[-1,0,0,1,1094,-58])
   stamp('M411 335Q405 307 433 301L452 286Q489 276 513 304L511 333L472 331L451 327L435 336Z',[1.65,.06,0,1.08,-428,-65])
   g.save();g.globalCompositeOperation='destination-over'
   stamp('M608 536L686 515L704 577Q692 583 684 577Q658 590 647 581Q624 591 618 581Z',[-1.45,0,0,1,1680,15])
   g.restore()
 }
 // The supporting upper arm must pass over the vest, underneath the
 // scalloped cape. Keep identical grid origins for the two fabric layers.
 bind('bodice','torso','背心 · 裙摆',[36,113,417,457],stamp=>{
   stamp('M413 444L600 455L602 565L613 612L663 715L735 781L713 818L660 852L604 853L556 862L525 866L501 855L490 840L455 836L426 823L407 823L369 824L338 848L300 825L243 769L305 692L334 648L356 598L411 580Z')
 })
 bind('coat','torso','领巾 · 披肩',[36,113,417,457],(stamp,g,cut)=>{
   stamp('M436 270Q474 261 521 275L578 303L577 282Q610 285 625 294L632 315L607 330L454 301Z')
   sew(stamp,g,cut)
   // Follow the ink on the upper scarf fold. Leave the triangular neck
   // shadow behind the moving jaw, never in front of the cheek.
   cut('M421 209H646V301Q625 288 578 282Q577 298 579 308Q569 305 554 295Q506 265 455 268L421 273Z')
   cut('M408 242L451 254L455 269Q437 273 444 288Q428 291 432 303L402 308Z')
   g.save();g.globalCompositeOperation='destination-over'
   stamp('M444 287Q425 289 431 305L444 299L447 289Z',[1,0,0,1,0,4])
   g.restore()
   // Fill only seams concealed behind the folds, never paint over the
   // visible satin and embroidery. Source the lining from this same cape.
   g.save();g.globalCompositeOperation='destination-over'
   stamp('M314 512L435 493L428 558L398 583Q356 580 321 557Z',[1.86,0,0,2,-448,-538])
   stamp('M395 367L458 304L495 353L445 437Z',[1.6,0,0,1.9,-256,-403])
   stamp('M610 525L723 501L713 552Q685 586 632 582Z',[1.66,0,0,1.46,-47,-238])
   g.restore()
 })
 // A continuous blouse surface under the cape. Its proximal end is covered,
 // but becomes visible when the elbow opens away from the torso.
 bind('underR','underR','R · 上袖',[145,211,64,96],stamp=>{
   stamp('M367 436Q408 439 413 478L404 523Q386 566 357 557Q327 544 337 492Q343 458 367 436Z')
 })
 // Keep the original continuous weave on the relaxed arm. Reuse the
 // covered fold only above the visible opening, behind the dark lining.
 bind('underL','underL','L · 上袖',[257,218,80,110],stamp=>{
   stamp('M624 557L675 538Q685 583 698 606Q704 625 676 630Q645 629 624 557Z')
   stamp('M589 453Q620 421 647 459L679 556Q660 569 625 572Z',[1.52,0,.1,1.6,-467,-509])
 })
 bind('sleeveR','sleeveR','右前臂 · 扶巾',[135,187,79,103],(stamp,g,cut)=>{
   stamp('M368 396Q367 387 389 390L398 409L414 415L420 398L442 415L420 449Q430 469 405 502Q413 556 368 573Q349 573 331 532Q325 511 341 479Q335 456 368 430Z')
   stamp('M374 406L383 393L424 408L417 425L400 432L377 419Z',[1,0,0,1,6,-55])
 })
 bind('sleeveL','sleeveL','左前臂 · 摊手',[266,246,103,120],stamp=>{
   stamp('M647 595Q669 576 701 597L715 609L745 626L763 646L753 674L786 679L785 705L759 705L727 738L696 740L705 710L664 701L650 660Q625 605 647 595Z')
   stamp('M702 702Q729 685 761 708L739 731L709 738Z',[1,0,0,1,8,41])
 })
 const at=order.findIndex(([k])=>k==='bodice')
 const [bodice,mantle,armR,armL]=order.splice(at,4)
 order.splice(at,0,armL,bodice,armR,mantle)
 for(const k of ['blink','mouth1','mouth2','mouth3','handPaint','dawn','night','room']){
   const data=fs.readFileSync(path.join(legacy,k+'.png'))
   if(digest(data)!==meta.layers[k].sha256)throw Error('Layer mismatch '+k)
   write(k,meta.layers[k].box,data)
 }
 const idx=order.findIndex(([id])=>id==='head')
 order.splice(idx+1,0,...meta.layersOrder.filter(([k])=>k==='blink'||k.startsWith('mouth')))
 Object.assign(meta.joints,{
   hipR:point([427,807]),hipL:point([557,821]),kneeR:point([454,1038]),kneeL:point([534,1038]),
   ankleR:point([492,1351]),ankleL:point([637,1298]),footR:point([500,1512]),footL:point([632,1462]),
   toeR:point([507,1519]),toeL:point([624,1468])
 })
 const model={...meta,layers,layersOrder:order,scarfB:{sha256:digest(bytes),face,world}}
 fs.writeFileSync(path.join(dir,'model.json'),JSON.stringify(model,null,2)+'\n')
 console.log(dir,order.length)
}
module.exports={dir,prepare}
if(require.main===module)prepare().catch(e=>{console.error(e);process.exitCode=1})
