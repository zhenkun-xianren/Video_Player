// Add independent gesture weights to the existing clip/transition clock.
// The named controls are serialized with the pose and carried through cuts.
function tracks(meta,lib){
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
