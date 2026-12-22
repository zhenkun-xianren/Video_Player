// The browser and MP4 exporter both call this renderer. No wall clock in the rig.
;(function(global){
'use strict'
function studio(rig,model,images){
 // Draw the actual skinned landmarks of the current stance in debug mode.
 const skin=typeof module==='object'?require('./skin.js'):global.QigongSkin
 const spine=typeof module==='object'?require('./spine.js'):global.QigongSpine
 const girdle=typeof module==='object'?require('./shoulder-girdle.js'):global.QigongGirdle
 const kneeR=skin.pin(model,'legR',model.joints.kneeR),kneeL=skin.pin(model,'legL',model.joints.kneeL)
 const waist=skin.pin(model,'coat',[246,288])
 function scene(g,p,options={}){
   const backdrop=options.backdrop||'dawn'
   g.save()
   const width=options.detail?Math.max(options.width||480,680):options.width||480, x=(480-width)/2
   if(images[backdrop]){
     const h=width*1.5
     g.drawImage(images[backdrop],x,(720-h)*.53,width,h)
   }
   else{
     const grad=g.createLinearGradient(0,0,0,720)
     grad.addColorStop(0,'#e8dfef');grad.addColorStop(1,'#faf0ee')
     g.fillStyle=grad;g.fillRect(x,0,width,720)
   }
   rig.shadows(g,model,p)
   const q=rig.draw(g,model,images,p)
   if(options.bones){
     g.lineCap='round';g.lineJoin='round'
     function line(pts,color){
       g.beginPath();for(const [x,y]of pts)g.lineTo(x,y)
       g.strokeStyle='#381831b0';g.lineWidth=5;g.stroke()
       g.strokeStyle=color;g.lineWidth=2.25;g.stroke()
       for(const [x,y]of pts){
         g.beginPath();g.arc(x,y,4.2,0,2*Math.PI);g.fillStyle=color;g.fill()
         g.strokeStyle='#442b47';g.lineWidth=1.6;g.stroke()
       }
     }
     const hip=rig.xy(q.pelvis,model.joints.hip)
     for(const side of ['R','L']){
       const j=model.joints,shoe=q['shoe'+side]
       if(model.scarfB?.stance?.footPlant){
         const foot=q['ground'+side],toe=j['toe'+side]
         const x=toe[0]+foot.dx,y=toe[1]+foot.floor+3
         g.beginPath();g.moveTo(x-15,y);g.lineTo(x+15,y)
         const load=q.legs?.[side].weight
         g.strokeStyle='#26192dcc';g.lineWidth=4;g.stroke()
         g.strokeStyle=foot.lift>.05?'#ffd673':load==null?'#79ffd4':'#7e999d';g.lineWidth=2;g.stroke()
         if(load>0){
           g.beginPath();g.moveTo(x-15*load,y);g.lineTo(x+15*load,y)
           g.strokeStyle='#79ffd4';g.lineWidth=3;g.stroke()
         }
       }
       line([rig.xy(shoe,j['toe'+side]),rig.xy(shoe,j['ankle'+side]),
         side==='R'?kneeR(q):kneeL(q),rig.xy(q.pelvis,j['hip'+side]),hip],'#c1ceff')
       const leg=q.legs?.[side]
       if(leg){
         const [x,y]=leg.knee
         g.beginPath();g.arc(x,y,6.5,0,2*Math.PI)
         g.lineWidth=1.65;g.strokeStyle='#38263c';g.stroke()
         g.beginPath();g.arc(x,y,6.5,-Math.PI/2,2*Math.PI*leg.weight-Math.PI/2)
         g.strokeStyle='#79ffd4';g.stroke()
       }
     }
     if(q.spine){
       spine.overlay(g,q,rig.xy,model)
       line(q.points.slice(0,2),'#ffec9f')
     }else line([hip,waist(q),q.points[1],q.points[0]],'#ffec9f')
     if(q.girdle){
       if(!q.spine)line([q.points[1],q.girdle.R.sternum],'#ffec9f')
       girdle.overlay(g,q)
     }
     line(q.points.slice(q.girdle?2:1),'#87ffe1')
     line(q.girdle?q.left:[q.points[1],...q.left],'#fea7c7')
     for(const {point} of q.clothContact.contacts){
       g.beginPath();g.arc(...point,options.detail?2.5:4.5,0,2*Math.PI)
       g.fillStyle='#ffcf50';g.fill()
       g.strokeStyle='#64312a';g.lineWidth=options.detail ? .9 : 1.6;g.stroke()
     }
     // Draw only the strongest contact per hair sample. A free tip
     // should never look attached to an arm in a different depth plane.
     const touches=new Map()
     for(const c of q.hairContact.contacts){
       if(c.id===undefined||!touches.has(c.id)||touches.get(c.id).load<c.load)touches.set(c.id??c,c)
     }
     for(const {point,depth,type} of touches.values()){
       g.beginPath();g.arc(...point,options.detail?2.25:depth==null?2.6:3.7,0,2*Math.PI)
       g.fillStyle=type==='finger'||type==='palm'?'#7cffe6':'#45caff';g.fill()
       g.strokeStyle='#132d5c';g.lineWidth=options.detail ? .95 : 1.55;g.stroke()
     }
     for(const c of q.actionContacts||[]){
       g.save()
       g.globalAlpha=c.amount
       line([c.tip,c.position],'#4dfcd6')
       g.beginPath();g.arc(...c.position,4.5,0,2*Math.PI)
       g.fillStyle='#4dfcd6';g.fill();g.strokeStyle='#0b5051';g.lineWidth=1.3;g.stroke()
       g.restore()
     }
     if(q.grip.weight>0){
       g.save();g.globalAlpha=q.grip.weight
       g.lineWidth=options.detail ? .68 : 1.5
       for(const point of q.grip.targets){
         g.beginPath();g.arc(...point,options.detail?2.2:2.8,0,2*Math.PI)
         g.strokeStyle='#402654';g.stroke()
         g.beginPath();g.arc(...point,options.detail?1.55:1.75,0,2*Math.PI)
         g.strokeStyle='#55ffe1';g.stroke()
       }
       g.restore()
     }
     if(options.detail){
       g.lineWidth=.85
       for(const [side,wrist,hand,transform] of [['R',q.points[4],q.rightHand,q.hand],['L',q.left[2],q.leftHand,q.handL]]){
        for(const finger of hand.joints){
         const pts=finger.world.map(v=>rig.handModel.world(model,transform,v,side))
         g.beginPath();g.moveTo(...wrist)
         for(const pt of pts)g.lineTo(...pt)
         g.strokeStyle='#782e5cce';g.stroke()
         for(const pt of pts){
           g.beginPath();g.arc(...pt,1.05,0,2*Math.PI)
           g.fillStyle='#ffe699';g.fill();g.stroke()
         }
        }
       }
     }
   }
   g.restore()
   return q
 }
 return scene
}
if(typeof module==='object')module.exports=studio
else global.sceneFactory=studio
})(globalThis)
