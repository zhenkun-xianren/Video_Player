// node tests/daily-frames.mjs from the desktop folder. Requires Node 22+ and gcc.
// Use the archived V19 C functions themselves as the playback oracle.
import assert from 'node:assert/strict';
import {readFileSync,existsSync,mkdtempSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,basename} from 'node:path';

const path=rel=>fileURLToPath(new URL('../../outputs/'+rel,import.meta.url));
const indexFile=path('程序5_七宫对话_20261213/SD/QIGONG/INDEX.BIN');
const cFile=path('程序5_竖屏V19_20261214/源码/APP/src/app_chat.c');
const index=readFileSync(indexFile),source=readFileSync(cFile);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.equal(sha(index),'19bb885304d24077b566e581061cf79cb04f640be122705e463d837e118aa660');
assert.equal(sha(source),'ec85da6f7270907f9bd36dde6026ebb53708d04fb85d171118695dc8518ea38f');
const c=source.toString(),functions=c.slice(c.indexOf('static void Motion('),c.indexOf('static void StopMic('));
assert(functions.includes('static bool Animate('));
const rows=Array.from({length:18},(_,i)=>{
  const r=1088+32*i;
  return {name:index.subarray(r,r+16).toString().split('\0')[0],start:index.readUInt16LE(r+16),
    length:index.readUInt16LE(r+18),loop:!!(index[r+28]&1)};
});
const script=`#include <stdint.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
static uint8_t idx[8704];
static struct { unsigned action,clip,frame,phase; uint32_t next; } app,g_chat;
static unsigned shown=90, NOW;
#define CLIP(id) (idx+1088+((id)-1)*32)
#define ENTRY(i) (idx+1664+16*(i))
#define SPEAK 1
static uint16_t U16(const void *p){ uint16_t x; memcpy(&x,p,2); return x; }
static uint32_t U32(const void *p){ uint32_t x; memcpy(&x,p,4); return x; }
static bool Draw(unsigned n){ shown=n;return true; }
${functions}
int main(void){
  FILE *f=fopen("INDEX.BIN","rb");
  if(!f||fread(idx,1,sizeof(idx),f)!=sizeof(idx))return 1;
  fclose(f);
  unsigned id,phase;
  while(scanf("%u%u%u",&NOW,&id,&phase)==3){
    app.phase=phase;
    if(id) Motion(id);
    if(!Animate())return 2;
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
const work=mkdtempSync(join(tmpdir(),'voice-v19-'));
try{
  const exe=join(work,'compare.exe');
  const build=spawnSync('gcc',['-std=c11','-x','c','-','-o',exe],{input:script,encoding:'utf8',windowsHide:true});
  assert.equal(build.status,0,build.error?.message||build.stderr);
  const reference=spawnSync(exe,[],{cwd:join(indexFile,'..'),input:input.join('\n')+'\n',encoding:'utf8',windowsHide:true});
  assert.equal(reference.status,0,reference.stderr);
  const expected=reference.stdout.trim().split(/\s+/).map(Number);
  assert.equal(expected.length,samples.length);
  expected.forEach((n,i)=>assert.equal(samples[i],n,'V19 frame at '+input[i]));
  assert.equal(seen.size,411);
  console.log({matched:samples.length,seen:seen.size,ordinarySpeechMs:10000,interrupts:160});
}finally{
  rmSync(work,{recursive:true,force:true});
}
