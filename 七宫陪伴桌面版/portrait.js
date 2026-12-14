// One character, separate clothing poses. Coordinates are in the unscaled atlas.
// Each pose attaches the same 09 head at its chin pivot. Hand and cup contours
// are foreground parts, so the character can still cover her eyes and mouth.
const anchors={
  talk:[
    [190,108,2],[552,109,2],[917,110,7,'think'],[1277,109,6,'rest'],
    [190,652,2],[552,652,2],[917,652,7,'think'],[1277,652,6,'rest']
  ],
  warm:[
    [192,108,2,'smile'],[550,115,13,'oh'],[907,114,13,'oh'],[1283,102,0,'smile'],
    [188,652,2],[546,652,7,'yawn'],[910,653,7,'blink'],[1276,650,-3,'rest']
  ],
  light:[
    [215,91,1,'happy',.317],[556,95,3,'oh',.319],[906,95,5,'calm',.319],[1269,92,-1,'calm',.319],
    [199,623,2,'smile'],[558,622,5,'sigh'],[895,620,12,'drink'],[1274,638,3,'calm',.309]
  ],
  gesture:[
    [194,105,4,'happy'],[552,109,7,'oh'],[910,109,8,'blink'],[1285,103,-2,'oh'],
    [194,650,5,'happy'],[554,651,6,'oh'],[913,651,7,'blink'],[1286,647,-2,'oh']
  ],
  extra:[
    [203,113,8,'blink'],[554,114,7,'yawn'],[910,120,10,'rest'],[1283,105,2,'smile'],
    [214,675,1,'calm',.314],[561,672,2,'smile',.32],[911,657,8,'yawn'],[1270,659,7,'yawn']
  ]
};
const hands={
  talk2:'M898 144 L902 116 Q903 111 910 104 Q915 101 919 106 Q926 114 925 122 L919 145Z',
  talk6:'M898 684 L904 651 Q906 648 915 641 Q918 640 919 642 L918 648 Q923 649 919 660 L913 673 L912 685Z',
  warm2:'M887 144 Q882 132 892 118 Q899 107 907 113 Q916 108 921 119 L925 143Z',
  warm5:'M518 666 Q520 649 523 640 L527 644 L535 633 Q538 630 539 634 L542 632 Q545 632 544 637 Q549 635 546 641 Q549 641 546 646 L539 658 L532 670Z',
  warm6:'M854 646 L865 629 Q875 618 886 623 L895 629 Q899 636 888 641 L877 644 L869 642 L862 652Z',
  warm7:'M1225 651 L1231 644 Q1243 643 1269 655 L1278 672 L1260 680 L1240 663Z',
  light0:'M106 58 Q115 33 142 43 L157 50 L176 51 L181 64 Q177 76 156 65 L138 89 L144 121 L118 115 Z M259 59 L283 48 L285 96 L248 87 Q246 74 251 65Z',
  light3:'M1180 94 L1197 75 Q1209 65 1213 68 L1210 72 Q1219 73 1214 75 L1215 80 L1211 83 L1214 88 L1202 89 L1194 97Z',
  light6:'M851 643 L865 600 Q874 596 890 604 L885 628 L871 652Z',
  light7:'M1204 548 L1211 548 L1216 578 L1222 590 L1222 596 L1247 678 L1238 679 L1215 597 L1210 589Z',
  gesture0:'M90 69 Q94 44 118 44 Q132 44 133 57 Q155 71 131 96 L99 105Z M247 69 Q260 37 277 61 L293 105 L252 97Z',
  gesture4:'M94 645 L128 616 Q152 609 157 629 L157 634 L139 637 L123 677 L100 673Z M237 633 Q243 617 256 629 L274 638 L282 660 L260 648 L249 648 Q235 645 237 633Z',
  gesture2:'M845 98 L852 87 Q861 81 870 78 Q884 73 890 84 Q896 92 885 99 Q874 109 856 103Z',
  gesture3:'M1199 107 L1215 87 Q1228 69 1241 75 Q1259 84 1244 99 L1238 107 L1210 111Z',
  gesture6:'M851 646 L870 625 Q881 619 889 627 L895 635 Q892 645 870 644 L858 654Z',
  gesture7:'M1208 657 L1220 633 Q1231 620 1238 621 Q1243 622 1241 628 L1246 626 Q1249 628 1242 632 L1237 638 L1230 645 L1219 668Z',
  extra0:'M129 112 L149 89 Q160 80 173 83 Q184 86 181 94 Q178 102 163 102 L152 105 L146 116Z',
  extra1:'M519 135 L526 112 L527 102 L530 103 L538 93 Q541 91 541 94 L545 91 Q547 90 548 94 Q551 91 549 99 Q555 96 552 105 L543 120 L533 137Z',
  extra4:'M146 592 L151 592 L159 609 L161 616 L197 711 L191 712 L155 618 L151 611Z',
  extra5:'M499 594 L505 594 L511 616 L513 625 L529 666 L546 711 L539 711 L522 667 L507 625Z',
  extra6:'M877 665 L890 648 Q904 634 911 643 Q920 652 909 666 L893 680 L883 674Z',
  extra7:'M1239 679 L1248 653 L1250 649 L1251 656 L1259 641 Q1262 638 1262 642 Q1266 636 1268 641 Q1272 638 1271 645 Q1276 641 1271 650 L1266 666 L1257 685Z'
};
for(const k in hands)hands[k]=new Path2D(hands[k]);

// The outline follows the original curls, cheek, jaw and hairpins, leaving
// the costume neckline outside the head. Its drawing is never recolored.
const head = new Path2D(`M90 0H850V235H607Q588 248 588 257 Q579 250 582 241 Q578 249 563 253L558 249
  Q531 275 521 276Q490 271 463 262Q435 265 415 247 L424 257 Q406 255 391 234L90 245Z`);
function hairLayer(original){
  // Bring the roots of the original two ponytails down to the clothing's curls.
  const layer=document.createElement('canvas');
  layer.width=880;layer.height=280;
  const g=layer.getContext('2d');
  g.drawImage(original,0,0,880,280,0,0,880,280);
  g.globalCompositeOperation='destination-in';
  function falloff(x,y,x1,y1,stops){
    const gradient=g.createLinearGradient(x,y,x1,y1);
    for(const [at,alpha] of stops)gradient.addColorStop(at,'rgba(0,0,0,'+alpha+')');
    g.fillStyle=gradient;g.fillRect(0,0,880,280);
  }
  falloff(100,0,860,0,[[0,0],[.14,.35],[.29,1],[.72,1],[.85,.35],[1,0]]);
  g.save();g.beginPath();g.rect(0,0,395,280);g.rect(604,0,276,280);g.clip();
  falloff(0,141,0,233,[[0,1],[.6,.5],[1,0]]);
  g.restore();
  return layer;
}
// In the umbrella poses the canopy is behind the hair, with the pole in front.
// Keep the existing crown silhouette and mount each ribbon at its own tie point.
const umbrellas={
  extra4:[160,619,221,603],
  extra5:[509,614,569,599],
  light7:[1229,577,1289,567]
};
const front=new Path2D('M412 94 Q463 52 509 65 Q556 75 570 90 Q598 119 615 181 L606 258 L419 295 L393 227 L367 210 Q399 183 412 94Z');
const ties=[
  new Path2D('M354 85 C342 62 365 46 378 70 C393 48 418 62 407 92 Q402 103 391 105 C387 135 361 135 362 117 C338 127 331 99 354 85Z'),
  new Path2D('M570 79 C546 56 571 9 589 42 Q594 49 599 42 Q628 26 616 68 C640 76 622 104 605 93 Q593 119 578 81Z')
];
function ribbons(c,pins,original){
  for(let i=0;i<2;i++){
    c.save();c.translate(pins[i*2],pins[i*2+1]);c.scale(.373,.373);
    c.translate(i?-592:-374,i?-66:-92);
    c.clip(ties[i]);c.drawImage(original,318,20,340,126,318,20,340,126);
    c.restore();
  }
}
const lids=new Path2D(`M429 205 Q449 180 472 196 L481 207 L473 222 L447 224 L434 219Z
 M506 164 Q534 146 558 157 L561 174 L546 189 L518 194Z`);
const lips=new Path2D('M489 236 Q508 232 528 225 L534 237 Q530 256 506 256 L494 249Z');

// Match the chin and eye line to the original pose when changing clothes.
// Raised shoulders, tilts and umbrella poses retain their own offsets.
const locked = new Set(['talk0','talk1','talk2','talk3','talk4','talk5','talk6','talk7','warm0','warm4','light4']);
export function outfitTransform(key,center,bottom,height,size) {
  const [x,y]=anchors[key.slice(0,-1)][Number(key.at(-1))];
  if(locked.has(key)){
    const scale=size*1335/(1604*(bottom-y));
    return [scale,x-35.5*size/(1604*scale)];
  }
  const fitted=['light7','extra4','extra5'].includes(key)?height:height*.973;
  return [size/fitted,center];
}

export function createPortrait(original,speech){
  const hair=hairLayer(original);
  const poses={};
  for(const [sheet,list] of Object.entries(anchors)){
    list.forEach(([x,y,roll,expression='calm',scale=.344],i)=>{
      poses[sheet+i]={x,y,roll:roll*Math.PI/180,expression,scale:locked.has(sheet+i) ? .325 : scale};
    });
  }
  // Secondary expressions are actual frames from the original speech animation.
  function feature(c,path,frame,cx,cy,x,y,angle,ratio){
    c.save();c.clip(path);c.translate(x,y);c.rotate(angle);c.scale(ratio,ratio);
    c.drawImage(speech,frame%6*320+120,Math.floor(frame/6)*480+40,90,80,120-cx,40-cy,90,80);
    c.restore();
  }
  return function render(c,key,t,level,action,transform){
    const a=transform||poses[key];
    if(!a)return;
    const {x,y,roll,scale,expression}=a;
    c.save();
    c.translate(x,y);c.rotate(roll);c.scale(scale,scale);c.translate(-521,-275);
    if(umbrellas[key])c.clip(front);
    c.clip(head);
    c.drawImage(hair,0,0);
    const closed=['rest','yawn','blink','drink','happy','sigh'].includes(expression);
    if(closed || (!transform?.holdEyes&&t%4.8<.124)){
      feature(c,lids,19,160,83.4,495,193,-.10,3.03);
      c.fillStyle='#522a3a';
      c.fill(new Path2D('M432 217Q448 199 473 206Q455 204 438 219L429 216L435 216Z M510 185Q529 164 556 171L561 166L558 173L565 172L555 177Q532 171 510 185Z'));
    }
    if(expression!=='drink'&&expression!=='rest'){
      const volume=level||0;
      let open=expression==='yawn'||expression==='happy'||expression==='smile';
      let round=expression==='oh'||expression==='sigh'||expression==='blink'||expression==='think';
      if(/^speak/.test(action)||volume>0){
        open=volume>.14;round=volume>.055&&!open;
      }
      if(open||round) {
        feature(c,lips,open?7:11,162.8,95.4,511,242,-.08,3.08);
        c.fillStyle='#813b4d';
        c.fill(new Path2D(open?'M494 241 Q516 235 527 231 Q530 241 525 246 Q529 239 526 234 Q507 241 495 243 L500 250Z':'M501 243 Q500 231 509 232 Q517 231 519 241 Q515 234 509 235 Q503 234 501 243Z'));
      }
    }
    c.restore();
    if(umbrellas[key])ribbons(c,umbrellas[key],original);
  };
}

export function paintOutfit(c,key,tex,sx,sy,sw,sh,portrait,t,level,action){
  const [x,y,roll,,scale=.344]=anchors[key.slice(0,-1)][Number(key.at(-1))];
  const umbrella=umbrellas[key];
  const drawBody=()=>c.drawImage(tex,sx,sy,sw,sh,sx,sy,sw,sh);
  c.save();
  if(!umbrella){
    // Only the original crown curl belongs above the parting.
    const cut=new Path2D();
    cut.rect(sx,sy,sw,sh);
    const pivot=x+Math.sin(roll*Math.PI/180)*200*scale-9;
    const edge=y-(locked.has(key)?46:51);
    cut.moveTo(pivot-85,sy-1);
    cut.lineTo(pivot+85,sy-1);
    cut.lineTo(pivot+85,edge+6);
    cut.bezierCurveTo(pivot+69,edge-6,pivot+56,edge-5,pivot+34,edge+4);
    cut.lineTo(pivot-39,edge+5);
    cut.quadraticCurveTo(pivot-64,edge-3,pivot-85,edge-2);cut.closePath();
    c.clip(cut,'evenodd');
  }
  drawBody();
  c.restore();
  portrait(c,key,t,level,action);
  if(hands[key]){
    c.save();c.clip(hands[key]);drawBody();c.restore();
  }
}
