// A single pose-space response for reach, turn and bend. The input is
// the blended control value, so a cut, a seek and a retimed layer have
// the same response and do not depend on a browser's frame rate.
;(function(global){
'use strict'
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const signed=x=>clamp(x,-1,1)
const early=(u,gain)=>u*(1+gain*(1-Math.abs(u)))
const focus=x=>Math.sign(x)*(1-(1-clamp(Math.abs(x)))**5)
const support=x=>x*(.52+.48*Math.abs(x))
// The original IK load remains the base. The controls below supply the
// head lead, opposition through the waist and independent knee response.
// Passing through the neutral angle can still carry momentum. Ignore
// this path only when the angle and all its residuals are at rest.
function active(p){
 return p.orient||p.incline||p.flow?.orient?.some(Boolean)||p.flow?.incline?.some(Boolean)
}
function apply(model,p,bindings){
 const turn=p.orient||0,bend=p.incline||0
 let head=0,lower=0,reach=0,press=0,shift=0,aimX=0,aimY=0,eyes=0
 for(const b of bindings){
   if(!b.spatial||b.follow==='off')continue
   const w=clamp((p[b.channel]||0)*(1-(p.bManual||0)))
   if(!w)continue
   const target=model.scarfB.targets[b.target]
   const [x,y]=target.at
   const side=signed((x-240)/152)
   const outside=target.bone==='stage'
   // An ear or chin belongs to the moving head. Never chase the same
   // anchor with the neck or try to converge both eyes on the face.
   const phase=p.flow?.[b.channel],free=1-(p.bManual||0)
   const lookAhead=phase?clamp(w+free*phase[0]):w
   const settle=phase?clamp(w+free*phase[2]):w
   const lead=early(lookAhead,.88)
   const down=outside?clamp((y-205)/132,-.46,1):0
   const lateral=outside?side:.25*side
   head+=lead*lateral;lower+=lead*down
   reach+=w;press+=support(settle)*Math.max(0,down)
   shift+=support(settle)*lateral
   const look=focus(lookAhead)
   if(outside&&b.follow!=='viewer'){
     const dx=x-241,dy=y-119
     const norm=Math.max(85,Math.hypot(dx,dy))
     aimX+=look*.96*dx/norm
     aimY+=look*.96*dy/norm
   }
   eyes+=look
 }
 if(!reach&&!active(p))return p
 const result={...p}
 const add=(key,delta)=>{result[key]=clamp(p[key]+delta,...model.limits[key])}
 const scale=1/Math.max(1,reach)
 const facingTurn=signed(turn+(p.flow?.orient?.[0]||0))
 const facingBend=signed(bend+(p.flow?.incline?.[0]||0))
 const balanceTurn=signed(turn+(p.flow?.orient?.[2]||0))
 const balanceBend=signed(bend+(p.flow?.incline?.[2]||0))
 const facing=signed(head*scale+early(facingTurn,.76))
 const load=signed(shift*scale+support(balanceTurn))
 const crouch=clamp(press*scale+support(balanceBend))
 const incline=clamp(bend)
 // Preserve explicitly keyed posture. A step already owns the support
 // transfer and the lifted leg, so fade only the additional leg drive.
 const swing=clamp(Math.abs(p.stride||0))
 const stand=(1-swing)**2
 const bias=load*stand
 add('tilt',6.7*facing)
 add('bow',6.7*lower*scale+11.5*facingBend)
 add('turn',3.4*head*scale+9.3*early(turn,.42))
 add('lean',5*head*scale+15*turn)
 add('weight',stand*(1.8*shift*scale+8.6*support(balanceTurn)))
 add('roll',stand*(.76*shift*scale+2.9*support(balanceTurn)))
 add('drop',stand*(2.6*crouch+.78*Math.abs(bias)+1.7*incline))
 // Keep at least one heel settled. An explicit lift takes priority.
 const free=clamp(1-Math.max(p.heelL,p.heelR)*4)
 add('heelR',free*.36*Math.max(0,bias)**2)
 add('heelL',free*.36*Math.min(0,bias)**2)
 result.support={bias,flex:stand*(crouch+.25*Math.abs(load)),twist:facing}
 const override=clamp(eyes)
 const lookX=.87*focus(facingTurn),lookY=.68*focus(facingBend)
 const amount=Math.max(override,Math.abs(focus(facingTurn)),Math.abs(focus(facingBend)))
 if(amount){
   const n=Math.max(1,eyes)
   result.attention=[(aimX/n+lookX*(1-override))/amount,(aimY/n+lookY*(1-override))/amount,amount]
 }
 return result
}
// The editor generates normal signed control tracks. The same channels
// can be authored directly and inherited through the body layer.
function tracks(duration,turn,bend){
 const out={}
 for(const [key,value]of [['orient',turn],['incline',bend]]){
   if(!value)continue
   const beats=turn&&bend?(key==='incline'?[[0,0],[.15,0],[.425,value],[.5667,value],[.85,0],[1,0]]:
     [[0,0],[.25,value],[.6778,value],[1,0]]):[[0,0],[.37,value],[.62,value],[1,0]]
   out[key]=beats.map(([t,v])=>[t===1?duration:Math.round(duration*t*100)/100,v])
 }
 return out
}
// Overlay follows the same world transforms used for the rendered rig.
function guides(ctx,rig,model,q){
 const j=model.joints,xy=rig.xy
 const hip=xy(q.pelvis,j.hip),neck=q.points[1],waist=xy(q.waist,[246,292])
 function chain(points,color){
   ctx.beginPath()
   for(const [i,[x,y]]of points.entries())i?ctx.lineTo(x,y):ctx.moveTo(x,y)
   ctx.lineWidth=5;ctx.strokeStyle='#fff9';ctx.stroke()
   ctx.lineWidth=2.1;ctx.strokeStyle=color;ctx.stroke()
   for(const [x,y]of points){
     ctx.beginPath();ctx.arc(x,y,3.6,0,Math.PI*2)
     ctx.fillStyle='white';ctx.fill();ctx.stroke()
   }
 }
 ctx.save();ctx.lineJoin='round'
 for(const side of ['R','L']){
   const shoe=q['shoe'+side]
   chain([hip,xy(q.pelvis,j['hip'+side]),xy(q['knee'+side],j['knee'+side]),
     xy(shoe,j['ankle'+side]),xy(shoe,j['toe'+side])],'#485492')
 }
 chain([hip,waist,neck],'#94561e')
 chain([q.points[2],neck,q.left[0]],'#94561e')
 ctx.restore()
}
const api={active,apply,tracks,guides}
if(typeof module==='object')module.exports=api
else global.QigongCoordination=api
})(globalThis)
