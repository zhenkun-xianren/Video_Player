// Run with Node 22+ from the project folder. Only the kinematics are sampled.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
globalThis.Path2D=class{rect(){} moveTo(){} lineTo(){} quadraticCurveTo(){} closePath(){}};
const path=process.argv[2]?pathToFileURL(process.argv[2]):new URL('../joints.js',import.meta.url);
const {createJoints}=await import(path);
const source=readFileSync(path,'utf8');
const actions=Array.from(source.split('const gestures={')[1].split('};')[0].matchAll(/(\w+):\[/g),m=>m[1]);
assert(actions.length>=22);
const looks=['normal','winter','summer','pajamas'];
const rig=createJoints({},()=>{});
let checks=0,transitions=0,elbow=0,wrist=0,maxStep=0,prev;
function check(s,initial=false){
  for(const side of ['left','right']){
    const a=s[side];
    assert(a.every(Number.isFinite));
    const [u,f,w,p,r,d]=a;
    assert(p>=0&&p<=1&&r>=.62&&r<=1&&d>=.62&&d<=1);
    elbow=Math.max(elbow,Math.abs(f-u));wrist=Math.max(wrist,Math.abs(w-f));
    if(!initial&&prev){
      const b=prev[side];
      maxStep=Math.max(maxStep,...a.slice(0,3).map((v,i)=>Math.abs(v-b[i])));
    }
  }
  prev=s;checks++;
}
let now=0;
function move(outfit,action,n){
  const first=rig.sample(action,outfit,now,false);
  for(const side of ['left','right']){
    const delta=first[side].map((v,i)=>Math.abs(v-prev[side][i]));
    assert(Math.max(...delta)<.0001,'interrupted pose jumped: '+action);
  }
  check(first);
  for(let i=0;i<n;i++)check(rig.sample(action,outfit,now+=1000/60,false));
}
for(const look of looks){
  for(const a of actions)for(const b of actions){
    if(a===b)continue;
    check(rig.sample(a,look,now+=2000,true),true);
    move(look,b,56);
    transitions++;
  }
}
for(let i=0;i<300;i++){
  const action=actions[(i*17+Math.floor(i/9))%actions.length],look=looks[Math.floor(i/7)%4];
  if(prev.action===action)continue;
  move(look,action,2+(i*19)%24);
}
console.log({actions:actions.length,transitions,checks,elbow,wrist,maxStep});
assert(elbow<146.001&&wrist<36.001&&maxStep<16);
