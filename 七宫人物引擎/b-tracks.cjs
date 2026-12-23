// Add independent gesture weights to the existing clip/transition clock.
// The named controls are serialized with the pose and carried through cuts.
function tracks(meta,lib){
 // Calibrate the rest pose in B's own atlas coordinates. The earlier
 // neutral hip was 19.52 units to the right of these two thigh sockets.
 require('./gesture-pose.js').register(meta,lib)
 meta.scarfB.targets=structuredClone(require('./b-anchors.json'))
 meta.scarfB.bindings=[]
 const j=meta.joints
 // Centres of the lowest opaque contact strips of Daily B.
 // Both the rigid shoe and the contact shadow pivot about these anchors.
 j.toeR=[233.25,698.25];j.toeL=[279.25,675.75]
 j.hip=[(j.hipR[0]+j.hipL[0])/2,j.hip[1]]
 meta.scarfB.stance={
   transfer:true,armFollow:true,footPlant:true,handovers:true,fingers:true,sleeves:true,sleeveFlow:true,sustain:true,reentry:true,hairSurface:true,
   hip:240-j.hip[0],neck:248-j.neck[0],
   knees:237-(j.kneeR[0]+j.kneeL[0])/2,
   R:{ankle:217-j.ankleR[0],travel:16},
   L:{ankle:273-j.ankleL[0],travel:14}
 }
 // Distinct initiation and settling times for a greeting. The clip
 // clock already preserves its endpoints on pause, seek and interruption.
 lib.curves.greetingHand.delays={...lib.curves.greetingHand.delays,
   thumbBend:.006,middleBend:.055,ringBend:.092,littleBend:.137}
 for(const side of ['R','L']){
   const k='armDepth'+side
   lib.channels.push(k);meta.limits[k]=[0,1]
   // Legacy packs keep their data, but these channels no longer affect the rig.
   const hair="hairDepth"+side
   lib.channels.push(hair);meta.limits[hair]=[-1,1]
 }
 for(const k of ['orient','incline','sightX','sightY']){
   lib.channels.push(k)
   meta.limits[k]=[-1,1]
 }
 const actions={
   wave:['Bwave',[[.13,0],[.38,.28],[.69,.83],[.88,1],[2.68,1],[2.98,.7],[3.34,.05]]],
   lift:['Bwave',[[.11,0],[.36,.28],[.75,1],[1.97,1],[2.48,.2]]],
   offerR:['Boffer',[[.17,0],[.47,.32],[.91,1],[2.16,1],[2.64,.67],[2.99,.1]]],
   listen:['Bear',[[.04,0],[.29,.22],[.71,.78],[1,1],[1.49,1],[1.84,.68],[2.16,.2]]],
   ponder:['Bchin',[[.07,0],[.31,.22],[.77,.87],[.97,1],[2.29,1],[2.76,.56],[3.04,.21]]],
   chin:['Bbrace',[[.2,0],[.63,.39],[.91,.78],[1.18,1],[2.17,1],[2.71,.36],[3.05,.04]]],
   guideL:['Bshow',[[.2,0],[.59,.5],[1.01,1],[2.06,1],[2.67,.25]]],
   offerL:['Bshow',[[.1,0],[.54,.5],[.94,1],[2.12,1],[2.77,.18]]],
   releaseL:['Bshow',[[.13,0],[.54,.43],[1.04,1],[2.12,1],[2.8,.12]]],
   talk:['Bchat',[[.15,0],[.81,1],[1.42,.35],[2.18,.63],[2.97,.04]]]
 }
 for(const [k,[channel,keys]] of Object.entries(actions)){
   if(!meta.limits[channel]){lib.channels.push(channel);meta.limits[channel]=[0,1]}
   const name='scarf_'+k,end=lib.curves[k].keys.at(-1)[0]
   lib.curves[name]={tracks:[channel],keys:[[0,0],...keys,[end,0]]}
   for(const a of Object.values(lib.actions))for(const [at,part]of a.parts.slice()){
     if(part===k)a.parts.push([at,name])
   }
 }
}
module.exports=tracks
