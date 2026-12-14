// Angles run outwards from vertical on each side. The poses use absolute
// angles, but motion and joint limits are evaluated in the parent's frame.
const D=Math.PI/180;
const clamp=u=>Math.max(0,Math.min(1,u));
const smooth=u=>(u=clamp(u),u*u*(3-2*u));
const limit=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const blend=(a,b,u)=>a+(b-a)*u;
const rest=[9,5,3],hand=[4,-35,-22],back=[11,-8,-8];
const explain=[24,112,89,1],chest=[14,-127,-149,0,.9,.87],cheek=[69,215,247,0,.63,.68];
const stretch=[119,191,198,0,.93,.91],wind=[68,211,211,0,.76,.91],up=[47,153,161,1];
const settle=[15,-57,-47,0,.87,.88],rub=[9,-135,-169,0,.82,.73];
const folded=[22,-104,-99,0,.80,.98],heart=[16,-127,-159,0,.78,.70];
const sleepLeft=[68,213,219,0,.63,.68];
const speechPose=[24,125,112,1];
const gestures={
  idle:[rest,rest,2],listen:[[60,203,189,1,.74,.84],back,-6],
  think:[[0,-143,-177,0,.84,.93],[19,-89,-83,0,.88,.93],9],
  speak:[explain,rest,3],speakBoth:[explain,explain,0],
  speakPoint:[speechPose,back,-4],speakChest:[chest,back,2],
  wave:[up,rest,-4],stretch:[stretch,stretch,5,'happy'],
  tummy:[settle,[17,-67,-73,0,.87,.91],6,'oh'],
  comfort:[heart,heart,3,'rest'],shy:[heart,chest,9,'rest'],
  hug:[folded,[20,-112,-116,0,.92,1],8,'oh'],rub:[rub,rub,10,'oh'],
  snow:[rest,[51,116,116,1],-6,'smile'],wind:[wind,chest,-6,'oh'],
  eyes:[[69,211,233,0,.68,.76],rest,6,'blink'],
  drowsy:[hand,hand,11,'rest'],yawn:[cheek,back,4,'yawn'],
  sleep:[sleepLeft,[-18,-139,-149,0,.63,.95],-9,'rest'],
  laugh:[chest,rest,-4,'happy'],nodTwice:[rest,rest,0,'smile'],
  fan:[[7,-134,-167,0,.75,.72],back,2,'sigh'],
  drink:[[-3,-149,-176,0,.67,.69],rest,7,'drink'],greet:[hand,hand,2,'smile']
};
const wardrobe={
  winter:{index:0,x:245,shoulder:47,top:199,thick:.353},
  summer:{index:1,x:730,shoulder:49,top:197,thick:.325},
  pajamas:{index:2,x:1215,shoulder:42,top:199,thick:.328},
  normal:{index:3,x:1701,shoulder:48,top:204,thick:.336}
};
// Horizontal joint centers for both palm directions on the eight arm strips.
const centers=[[124.5,115,111],[346.5,338,337],[565,556,545],[787,779,776],
  [1004,998,989],[1226,1220,1211],[1448,1440,1420],[1670,1662,1643]];
const radii=[48,34,49,48];
const curve=new Path2D('M469 645 Q510 584 562 646 L519 663 L513 680 L497 672 L501 662Z');
const glass=new Path2D('M853 634 L862 608 Q861 595 884 602 L895 606 L883 645 Q861 651 853 634Z');
const cover=new Path2D();
cover.rect(-243,0,486,809);
cover.moveTo(-131,0);cover.lineTo(131,0);
cover.quadraticCurveTo(117,85,62,89);cover.lineTo(-58,89);
cover.quadraticCurveTo(-131,82,-131,0);cover.closePath();
const trim=new Path2D('M-68 176 Q-57 141 -7 162 Q45 136 70 175 Q52 202 2 211 Q-26 189 -68 184Z');

function channels(arm){
  const [upper,lower,wrist,palm=0,reach=1,depth=1]=arm;
  return [upper,lower,wrist,palm,reach,depth];
}
function target(action,outfit){
  let [left,right,roll,face='calm']=gestures[action]||gestures.idle;
  if(action==='idle'&&outfit!=='winter')left=right=hand;
  if(action==='greet'&&outfit!=='pajamas')left=up;
  if(action==='wave'&&outfit==='winter'){left=rest;right=up}
  return {left:channels(left),right:channels(right),roll,face,action};
}
function constrain(arm){
  arm[1]=arm[0]+limit(arm[1]-arm[0],-146,146);
  arm[2]=arm[1]+limit(arm[2]-arm[1],-36,36);
  // Repeated interruptions must not compound perspective shortening.
  arm[4]=limit(arm[4],.62,1);
  arm[5]=limit(arm[5],.62,1);
}
function interpolate(a,b,t){
  const shoulder=blend(a[0],b[0],smooth(t/.9));
  const from=a[1]-a[0],to=b[1]-b[0];
  // A change of bend direction passes in front of the torso. Do not take
  // the circular shortcut behind the elbow through a 180 degree fold.
  const v=smooth((t-.045)/.92);
  const flex=blend(from,to,v),lower=shoulder+flex;
  const wrist=lower+blend(a[2]-a[1],b[2]-b[1],smooth((t-.09)/.91));
  const toward=from*to<0?smooth((Math.abs(from-to)-65)/125)*4*v*(1-v):0;
  return [shoulder,lower,wrist,blend(a[3],b[3],smooth((t-.37)/.24)),
    blend(a[4],b[4],smooth(t/.9))*(1-.16*toward),
    blend(a[5],b[5],smooth(t))*(1-.25*toward)];
}
function duration(from,to){
  const travel=Math.max(...['left','right'].map(side=>{
    const a=from[side],b=to[side];
    return Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1])*.81,
      Math.abs(a[2]-b[2])*.90,Math.abs(a[1]-a[0]-b[1]+b[0]));
  }));
  return Math.min(875,240+travel*1.68);
}
function offset(pose,t,amount,outfit){
  const a=pose.action,L=pose.left,R=pose.right,s=Math.sin;
  const beat=(f,lag=0)=>amount*s(t*f-lag);
  pose.roll+=beat(1.7)*.72;
  if(a==='wave'){
    const arm=outfit==='winter'?R:L;
    arm[0]+=beat(7)*2.2;arm[1]+=beat(8.9,.4)*10;arm[2]+=beat(8.9,.88)*24;
  }else if(a.startsWith('speak')){
    L[0]+=beat(3.8)*3;L[1]+=beat(3.8,.5)*7;L[2]+=beat(3.8,.9)*9;
    if(a==='speakBoth'){R[1]+=beat(3.6,1)*7;R[2]+=beat(3.6,1.3)*10}
  }else if(a==='fan'){L[1]+=beat(9.2)*4;L[2]+=beat(9.2,.45)*16}
  else if(a==='rub'){L[4]+=beat(12)*.047;R[4]-=beat(12)*.047}
  else if(a==='eyes'){L[1]+=beat(7)*3.2;L[2]+=beat(7)*3}
  else if(a==='stretch'){L[0]+=beat(3)*5;R[0]+=beat(3)*5}
  else if(a==='snow'){R[1]+=beat(3)*5;R[2]+=beat(3,.7)*6}
  else if(a==='sleep'){pose.roll+=beat(1.32)*1.6}
  else if(a==='idle'){L[0]+=beat(1.7)*.55;R[0]+=beat(1.7,.4)*.6}
}

export function createJoints(images,portrait){
  const [shoulder,elbow,wrist]=[114,385,650];
  let start=0,span=0,src,dest,sampled,lastOutfit;
  function sample(action,outfit,now,reduced){
    if(!dest||action!==dest.action||lastOutfit!==outfit){
      const next=target(action,outfit);
      src=sampled||target('idle',outfit);dest=next;
      start=now;span=reduced?0:duration(src,dest);
      lastOutfit=outfit;
    }
    const u=span?clamp((now-start)/span):1;
    const mix=smooth((u-.04)/.94);
    const state={left:interpolate(src.left,dest.left,u),right:interpolate(src.right,dest.right,u),
      roll:blend(src.roll,dest.roll,mix),face:u<.48?src.face:dest.face,action,
      fan:blend(src.fan||0,action==='fan'?1:0,smooth((u-.12)/.72)),
      glass:blend(src.glass||0,action==='drink'?1:0,smooth((u-.1)/.75))};
    offset(state,(now-start)/1000,reduced?0:smooth((u-.38)/.62),outfit);
    constrain(state.left);constrain(state.right);
    sampled=state;
    return state;
  }
  function arm(g,side,style,v,part){
    const [up,fore,hand,palm,reach,depth]=v;
    const skin=style.index===1;
    const cuff=skin?631:wrist;
    const lift=smooth((up-47)/73);
    const slot=style.index*2,top=style.top-5*lift,width=style.thick;
    const [xx,xe,xw]=centers[slot];
    const h=(elbow-shoulder)*.354*reach,f=(cuff-elbow)*.344*depth;
    const sx=side*(style.shoulder-2*lift);
    const ex=sx+side*Math.sin(up*D)*h,ey=top+Math.cos(up*D)*h;
    const wx=ex+side*Math.sin(fore*D)*f,wy=ey+Math.cos(fore*D)*f;
    const radius=radii[style.index]*width;
    const border=slot*221.75;
    // Each strip has a slanted centreline. Map both measured centres to
    // exactly the same pivot as the following bone, even when shortened.
    function segment(x0,y0,x1,y1,length,sy,bottom){
      g.transform(width,0,width*(x0-x1)/(y1-y0),length/(y1-y0),0,0);
      g.translate(-x0,-y0);
      g.drawImage(images.arms,border,sy,221,bottom-sy,border,sy,221,bottom-sy);
    }
    if(part==='upper'){
      g.save();g.translate(sx,top);g.scale(-side,1);g.rotate(up*D);
      g.beginPath();g.rect(-42,-33,84,h+33);
      g.moveTo(radius,h);g.arc(0,h,radius,0,Math.PI*2);g.clip();
      segment(xx,shoulder,xe,elbow,h,39,elbow+88);
      g.restore();
      return;
    }
    function fingers(id){
      g.save();
      g.translate(wx,wy);g.scale(-side,1);g.rotate(hand*D);
      g.scale(width*(1-.31*Math.sin(palm*Math.PI)),.316);g.translate(-centers[id][2],-cuff);
      const edge=id*221.75;
      const y=skin?cuff-21:641;
      if(skin){
        const x=centers[id][2];
        g.beginPath();g.rect(x-103,cuff,206,226);g.moveTo(x+22,cuff);
        g.arc(x,cuff,22,0,Math.PI*2);g.clip();
      }
      g.drawImage(images.arms,edge,y,221,854-y,edge,y,221,854-y);
      g.restore();
    }
    // Turn edge-on before changing palms. Never overlay two sets of fingers.
    fingers(palm<.5?slot:slot+1);
    g.save();g.translate(ex,ey);g.scale(-side,1);g.rotate(fore*D);
    g.beginPath();g.rect(-42,0,84,f+(skin?0:8));
    g.moveTo(radius,0);g.arc(0,0,radius,0,Math.PI*2);
    if(skin){g.moveTo(7.5,f);g.arc(0,f,7.5,0,Math.PI*2)}
    g.clip();
    segment(xe,elbow,xw,cuff,f,elbow-88,cuff+42);
    g.restore();
    // Continue the ink on the outside of the bend, where neither strip
    // contains a contour. Keep the crease quiet when the arm straightens.
    const bend=(fore-up)*D,sign=Math.sign(bend);
    if(Math.abs(bend)>.07){
      g.save();g.translate(ex,ey);g.scale(-side*sign,1);g.rotate(up*D*sign);
      const b=Math.abs(bend);
      g.lineCap='round';g.lineWidth=skin ? .92 : 1.05;
      g.strokeStyle=['#45162aad','#863738b5','#653d70a0','#542036ac'][style.index];
      g.beginPath();g.arc(0,0,radius-.38,-.035,b+.035);g.stroke();
      g.rotate(b);
      g.globalAlpha*=smooth((b-.25)/1.35);
      g.lineWidth=skin ? .88 : 1.2;
      g.strokeStyle=skin?'#c2796655':'#54233c46';
      g.beginPath();g.moveTo(-radius*.97,radius*.62);
      g.quadraticCurveTo(-radius*.94,-radius*.03,-radius*.58,-radius*.38);g.stroke();
      g.restore();
    }
    return {x:wx,y:wy};
  }
  function paint(g,style,state,t,level,action){
    const x=style.x;
    g.save();g.clip(cover,'evenodd');
    g.drawImage(images.wardrobe,x-239,0,478,809,-239,0,478,809);g.restore();
    arm(g,1,style,state.right,'upper');arm(g,-1,style,state.left,'upper');
    if(style.index===0){
      g.save();g.clip(trim);g.drawImage(images.wardrobe,x-84,136,168,92,-84,136,168,92);g.restore();
    }
    const head={x:0,y:159,scale:.485,roll:state.roll*D,expression:state.face};
    portrait(g,'joint',t,level,action,head);
    arm(g,1,style,state.right,'lower');
    const near=arm(g,-1,style,state.left,'lower');
    for(const glassMode of [true,false]){
      const amount=smooth(((glassMode?state.glass:state.fan)-.49)/.51);
      if(amount<.001)continue;
      g.save();g.globalAlpha=amount;g.translate(near.x,near.y);g.rotate(limit(state.left[2]+167,-25,25)*D);
      g.scale(1.41,1.41);g.translate(glassMode?-863:-504,glassMode?-647:-669);
      g.clip(glassMode?glass:curve);g.drawImage(images.light,0,0);g.restore();
    }
  }
  return {sample,paint:(g,outfit,state,t,loud,action,size)=>{
    const style=wardrobe[outfit],k=size*1335/(1604*633);
    g.save();g.translate(size*35.5/1604,0);g.scale(k,k);g.translate(0,-792);
    paint(g,style,state,t,loud,action);g.restore();
  },inspect:()=>({left:sampled?.left.slice(0,3),right:sampled?.right.slice(0,3),duration:span})};
}
