// node tests/daily-frames.mjs from the desktop folder. Requires Node 22+ and gcc.
// Use the installed V24, V23 or previous V22 source and card index as the playback oracle.
import assert from 'node:assert/strict';
import {readFileSync,existsSync,mkdtempSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,basename} from 'node:path';

const path=rel=>fileURLToPath(new URL('../../outputs/'+rel,import.meta.url));
const indexFile=path('程序5_七宫对话_20261213/SD/QIGONG/INDEX.BIN');
const cFile=process.env.VOICE_CHAT_C||['../../Video','../../Video_Player/Video']
  .map(dir=>fileURLToPath(new URL(dir+'/APP/src/app_chat.c',import.meta.url))).find(existsSync);
assert(cFile,'Set VOICE_CHAT_C to the V24, V23 or V22 app_chat.c');
const index=readFileSync(indexFile),source=readFileSync(cFile);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.equal(sha(index),'19bb885304d24077b566e581061cf79cb04f640be122705e463d837e118aa660');
const v24=sha(source)==='e18ecb7796869be44219449e0cf59a53c269128ce39add97a2550b5d8df3f7ba';
const v23=v24||sha(source)==='d9918723f25572ea7f4c34beb4dea09cf481bb0498e3fc719962e0fdce9e936a';
if(!v23)assert.equal(sha(source),'8a6558caf512e75383d7f0486db82337351b3e80e60e7ff7c080995945dd7ee0');
const c=source.toString(),functions=c.slice(c.indexOf('static void Motion('),c.indexOf('static void StopMic('));
assert(functions.includes('static bool Animate('));
const rows=Array.from({length:18},(_,i)=>{
  const r=1088+32*i;
  return {name:index.subarray(r,r+16).toString().split('\0')[0],start:index.readUInt16LE(r+16),
    length:index.readUInt16LE(r+18),loop:!!(index[r+28]&1)};
});
const nightDefinitions=v23 ? '#define NIGHT23\n'+c.slice(c.indexOf('enum { N_IDLE'),c.indexOf('volatile uint16_t g_nightTrace')) : '';
const script=`#include <stdint.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
static uint8_t idx[8704];
static struct { unsigned action,clip,frame,phase; uint32_t next; } app,g_chat;
static struct { bool sleeping; } scene;
static unsigned shown=90, NOW;
#define CLIP(id) (idx+1088+((id)-1)*32)
#define ENTRY(i) (idx+1664+16*(i))
#define SPEAK 1
static uint16_t U16(const void *p){ uint16_t x; memcpy(&x,p,2); return x; }
static uint32_t U32(const void *p){ uint32_t x; memcpy(&x,p,4); return x; }
static bool Draw(unsigned n){ shown=n;return true; }
${nightDefinitions}
${functions}
int main(void){
  FILE *f=fopen("INDEX.BIN","rb");
  if(!f||fread(idx,1,sizeof(idx),f)!=sizeof(idx))return 1;
  fclose(f);
  unsigned id,phase,night=0;
  const unsigned wave=U16(CLIP(1)+16), hands=U16(CLIP(15)+16);
  const unsigned closed=U16(CLIP(6)+16)+12;
  while(scanf("%u%u%u",&NOW,&id,&phase)==3){
    app.phase=phase;
#ifdef NIGHT23
    /* Exercise the actual firmware entry points, including the queued action. */
    if(id==101){g_night.stage=N_WAVE;Motion(WAVE);}
    else if(id==102){
      g_night.stage=N_RISE;g_night.target=2;
      app.action=app.clip=BOW;app.frame=CLOSED;app.next=NOW;
    }
    else if(id){g_night.stage=N_IDLE;Motion(id);}
    if(!Animate())return 2;
#else
    /* Only the command sequence is new. Motion() and Animate() above
       are compiled verbatim from the installed board version. */
    if(id==101){night=1;Motion(1);}
    else if(id==102){night=4;app.action=app.clip=6;app.frame=12;app.next=NOW;}
    else if(id){night=0;Motion(id);}
    if(night==4 && !app.clip && NOW>=app.next){night=0; Motion(2);}
    if(!Animate())return 2;
    /* The desktop selects ranges of the original film. Retain the C
       driver's own deadline at the boundary, including on delayed ticks. */
    if(night==1 && shown==wave+15)app.frame=20;
    if(night==1 && shown==wave+24){
      unsigned due=app.next;
      Motion(6);app.next=due;app.frame=6;night=3;
    }
    if(night==3 && shown==hands+7)app.frame=11;
    if(night==3 && shown==closed){night=0;app.clip=0;}
#endif
    printf("%u\\n",shown);
  }
  return 0;
}`;

globalThis.window=globalThis;
globalThis.Image=class {
  set src(url){this.file=fileURLToPath(url);assert(existsSync(this.file))}
  async decode(){}
};
const {createSpriteAvatar}=await import('../sprite-avatar.js');
const player=await createSpriteAvatar();
const meta=window.motionClips;
const files=new Map();
for(const row of rows){
  const a=row.name.split('_');
  const def=meta.actions[row.name]||meta.speech[row.name]?.clip||
    (a[0]==='in'?meta.entries[a[1]]:meta.shortcuts.find(r=>r.from===a[0]&&r.to===a[1]).clip);
  assert.equal(def.delays.length,row.length);
  def.delays.forEach((delay,i)=>assert.equal(delay,index.readUInt16LE(1664+16*(row.start+i)+12)));
  files.set(basename(def.file),{...row,columns:def.columns});
}
let draws=0,actual;
const ctx={
  drawImage(img,x,y,w,h,...placement){
    assert(!basename(img.file).includes('transition-night-'));
    assert.deepEqual([w,h,...placement],[320,480,48,48,384,576]);
    const row=files.get(basename(img.file));
    const cell=x/w+row.columns*y/h;
    assert(Number.isInteger(cell)&&cell>=0&&cell<row.length);
    actual=row.start+cell;draws++;
  }
};
const input=[],samples=[],seen=new Set();
let now=0;
function run(id,ms,speaking=false,step=1000/60){
  if(id)player.change(rows[id-1].name,speaking);
  else player.endSpeech();
  for(let i=0;i<Math.round(ms/step);i++){
    input.push([Math.floor(now),i?0:id,+speaking].join(' '));
    draws=0;player.draw(ctx,now);
    assert.equal(draws,1);
    assert.equal(actual,player.inspect().index);
    if(id===4)assert(actual>=90&&actual<120);
    seen.add(actual);samples.push(actual);now+=step;
  }
}
run(2,2700);run(3,2800);run(4,10000,true);
for(let id=1;id<=10;id++)run(id,4900,true);
run(1,2450,true);run(0,480);run(2,1100);
run(5,1200,true);run(7,1600,true);run(3,2700);
for(let i=0;i<160;i++)run((i*7)%10+1,150+i%8*31,i%2===0);
run(4,3500,true,210);
const ordinary=samples.length;
const span=(id,first,last)=>Array.from({length:last-first+1},(_,i)=>rows[id-1].start+first+i);
// Palm open → hand at chest level → hands on scarf → closed eyes.
// Ordinary greet and shy continue to use their complete untrimmed clips.
const expectedNight=[
  ...span(11,0,5),...span(1,0,15),...span(1,20,24),
  ...span(15,6,7),...span(15,11,16),...span(6,0,12)
];
for(const step of [1000/60,1000/30,1000/120,52]){
  run(3,850);
  const sequence=[];
  player.change('bed');
  for(let i=0;i<Math.ceil(7200/step);i++){
    draws=0;
    input.push([Math.floor(now),i?0:101,0].join(' '));
    player.draw(ctx,now);
    assert.equal(draws,1);
    if(sequence.at(-1)!==actual)sequence.push(actual);
    samples.push(actual);
    now+=step+(i===17||i===33?175:0);
  }
  assert.deepEqual(sequence,expectedNight);
  assert.equal(player.inspect().night,'sleep');
  player.change('sleep');
  // Continue the same forward bow clip, then issue the listening command
  // when its final pose has expired. Compare its timing with V22 as well.
  player.change('listen');
  const rise=[];
  for(let i=0;i<Math.ceil(4000/step);i++){
    input.push([Math.floor(now),i?0:102,0].join(' '));
    draws=0;player.draw(ctx,now);now+=step;
    assert.equal(draws,1);
    samples.push(actual);
    if(!player.inspect().waking)break;
    if(rise.at(-1)!==actual)rise.push(actual);
  }
  assert.deepEqual(rise,Array.from({length:18},(_,i)=>rows[5].start+12+i));
  assert.equal(actual,rows[11].start);
  run(2,900);
  player.change('bed');
  for(let i=0;i<18;i++){
    input.push([Math.floor(now),i?0:101,0].join(' '));
    player.draw(ctx,now);samples.push(actual);now+=step;
  }
  run(3,3000);
  assert.equal(player.inspect().night,null);
}
const work=mkdtempSync(join(tmpdir(),'voice-v22-'));
try{
  const exe=join(work,'compare.exe');
  const build=spawnSync('gcc',['-std=c11','-x','c','-','-o',exe],{input:script,encoding:'utf8',windowsHide:true});
  assert.equal(build.status,0,build.error?.message||build.stderr);
  const reference=spawnSync(exe,[],{cwd:join(indexFile,'..'),input:input.join('\n')+'\n',encoding:'utf8',windowsHide:true});
  assert.equal(reference.status,0,reference.stderr);
  const expected=reference.stdout.trim().split(/\s+/).map(Number);
  assert.equal(expected.length,samples.length);
  expected.forEach((n,i)=>assert.equal(samples[i],n,'Board frame at '+input[i]));
  assert.equal(seen.size,411);
  console.log({matched:samples.length,ordinary,nightCells:expectedNight.length,seen:seen.size,ordinarySpeechMs:10000,interrupts:160});
}finally{
  rmSync(work,{recursive:true,force:true});
}
