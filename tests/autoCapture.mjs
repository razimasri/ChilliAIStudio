import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFile } from 'node:fs/promises';
const source=await readFile(new URL('../src/utils/camera/autoCapture.ts',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText;
const {AutoCaptureGate,uprightPage,qualityFeedback,pageMoved,AUTO_HOLD_MS}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const quad=[{x:.15,y:.1},{x:.85,y:.1},{x:.85,y:.9},{x:.15,y:.9}];
const validQuality={sharpness:70,brightness:240,contrast:60,darkFraction:.03,perspective:.95};
const frame=({page=true,corners=true,shift=0,cover=false,dim=0,quality=validQuality,desk=[50,60,70],paper=[240,240,240]}={})=>{
 const pixels=new Uint8Array(32*24*3);
 for(let y=0;y<24;y++)for(let x=0;x<32;x++){
  let rgb=desk;
  if(page&&x/31>=.15+shift&&x/31<=.85+shift&&y/23>=.1&&y/23<=.9)rgb=cover&&x/31<.5?[120,90,65]:paper;
  for(let c=0;c<3;c++)pixels[(y*32+x)*3+c]=Math.max(0,rgb[c]-dim);
 }
 return {width:360,height:480,pixels,quality,corners:page&&corners?quad.map(p=>({...p,x:p.x+shift})):undefined};
};
let now=0;
function stable(gate,scene=frame()) {let decisions=[];for(let i=0;i<6;i++){now+=250;decisions.push(gate.observe(scene,now));}return decisions;}
function clear(gate) {let decisions=[];for(let i=0;i<6;i++){now+=250;decisions.push(gate.observe(frame({page:false}),now));}return decisions;}
const gate=new AutoCaptureGate();
assert.equal(stable(gate).filter(d=>d.capture).length,1,'stationary sheet captures once');
assert.equal(gate.state,'CAPTURING');gate.succeeded();
for(const scene of [frame(),frame({shift:.04}),frame({cover:true,corners:false}),frame({corners:false}),frame({corners:false,dim:30})]){
 assert.equal(stable(gate,scene).some(d=>d.capture),false);
 assert.equal(gate.state,'WAITING_FOR_REMOVAL','motion, cover, lost corners or exposure must not unlock');
}
now+=250;gate.observe(frame({page:false}),now);now+=250;gate.observe(frame({page:false}),now);
assert.equal(gate.state,'WAITING_FOR_REMOVAL','brief clearance is insufficient');
gate.setPaused(true);now+=10000;gate.observe(frame({page:false}),now);gate.setPaused(false);
assert.equal(gate.state,'WAITING_FOR_REMOVAL','pause must preserve duplicate lock');
clear(gate);assert.equal(gate.state,'READY');now+=250;assert.equal(gate.observe(frame({page:false}),now).message,'Ready for next sheet');
assert.equal(stable(gate).filter(d=>d.capture).length,1,'second page captures after confirmed removal');
gate.failed(now);assert.notEqual(gate.state,'WAITING_FOR_REMOVAL','failed first attempt for new page should retry');
assert.equal(gate.observe(frame(),now+250).capture,false,'failure retry backoff');
const initial=new AutoCaptureGate();
const white=frame({page:false});white.pixels.fill(235);now+=250;initial.observe(white,now);
assert.equal(stable(initial).filter(d=>d.capture).length,1);initial.succeeded();clear(initial);assert.equal(initial.state,'READY','first sheet must not be learned as the desk');
const moving=new AutoCaptureGate();for(let i=0;i<12;i++){now+=250;assert.equal(moving.observe(frame({shift:i%2?.07:0}),now).capture,false,'large movements must postpone capture');}
assert.equal(stable(moving).filter(d=>d.capture).length,1,'capture resumes after a large movement settles');
const partial=new AutoCaptureGate();assert.equal(stable(partial,frame({corners:false})).some(d=>d.capture),false);
assert.equal(uprightPage(quad,480,360),false,'landscape projection rejected, not auto-rotated');
const manual=new AutoCaptureGate();manual.setPaused(true);manual.manual(frame());manual.succeeded();manual.setPaused(false);
assert.equal(stable(manual).some(d=>d.capture),false,'manual capture also locks');clear(manual);assert.equal(manual.state,'READY');
const batch=new AutoCaptureGate();let count=0;
for(let i=0;i<30;i++){
 count+=stable(batch).filter(d=>d.capture).length;batch.succeeded();
 assert.equal(stable(batch,frame({cover:true,corners:false})).some(d=>d.capture),false);
 clear(batch);assert.equal(batch.state,'READY');
}
assert.equal(count,30);
console.log('Auto gate: stability, moving/partial/upright checks, duplicate lock, hand/edge/exposure loss, sustained removal, manual/pause/failure and 30 ordered cycles passed.');

const feedbackCases=[
  [{...validQuality,brightness:70},/light/],
  [{...validQuality,darkFraction:.6},/light/],
  [{...validQuality,perspective:.4},/above/],
  [null,/Checking page focus/],
  [{},/Checking page focus/],
  [{...validQuality,sharpness:NaN},/Checking page focus/],
];
for(const [quality,message] of feedbackCases){
 const scene=frame({quality}),gate=new AutoCaptureGate();
 assert.match(qualityFeedback(scene),message);
 assert.equal(stable(gate,scene).some(d=>d.capture||d.ready),false,'bad quality must never capture or show ready');
}
const tooSmall=frame();tooSmall.corners=quad.map(p=>({x:.5+(p.x-.5)*.6,y:.5+(p.y-.5)*.6}));
assert.match(qualityFeedback(tooSmall),/Move closer/);
const clipped=frame();clipped.corners=[{x:.01,y:.05},{x:.81,y:.05},{x:.81,y:.95},{x:.01,y:.95}];
assert.match(qualityFeedback(clipped),/corners/);
const landscape=frame();landscape.width=1920;landscape.height=1080;
landscape.corners=[{x:.33,y:.06},{x:.67,y:.06},{x:.67,y:.94},{x:.33,y:.94}];
assert.equal(qualityFeedback(landscape),undefined,'portrait paper in landscape video can meet adaptive coverage');
const interrupted=new AutoCaptureGate();let tick=0;
for(let i=0;i<3;i++)assert.equal(interrupted.observe(frame(),tick+=250).capture,false);
assert.equal(interrupted.observe(frame({quality:{...validQuality,brightness:60}}),tick+=250).progress,0,'lighting loss resets hold');
for(let i=0;i<3;i++)assert.equal(interrupted.observe(frame(),tick+=250).capture,false,'hold must restart after lighting loss');
assert.equal(interrupted.observe(frame(),tick+=250).capture,true);
const previewGate=new AutoCaptureGate();let result;
for(let i=0;i<7;i++)result=previewGate.observe(frame(),i*250,false);
assert.equal(result.capture,false);assert.equal(result.ready,true);assert.equal(result.progress,1);
assert.equal(result.message,'Ready to capture');assert.equal(previewGate.state,'DETECTING');
assert.equal(previewGate.observe(frame({shift:.07}),2000,false).ready,false,'large movement removes ready outline');
const gap=new AutoCaptureGate();for(let i=0;i<5;i++)gap.observe(frame(),i*250,false);
assert.equal(gap.observe(frame(),5000,false).progress,0,'analysis gaps restart stability timing');
assert.equal(AUTO_HOLD_MS,750);
console.log('Live quality gate: focus/exposure/perspective/coverage, missing metrics, progress, manual readiness and hold reset passed.');

// A phone may finish preview analysis more slowly than the polling interval.
// Wall-clock gaps between observations are not evidence of physical motion.
for (const cadence of [900,1200]) {
 const slow=new AutoCaptureGate();let tick=100,captures=0;
 for(let i=0;i<8;i++)captures+=Number(slow.observe(frame(),tick+=cadence).capture);
 assert.equal(captures,1,`a steady sharp page must auto-capture at ${cadence}ms analysis cadence`);
}
const exposure=new AutoCaptureGate();let exposureCaptures=0;
for(let i=0;i<12;i++) {
 const scene=frame({dim:i%2?18:0});
 for(let p=0;p<scene.pixels.length;p++)scene.pixels[p]=Math.max(0,Math.min(255,scene.pixels[p]+((p*17+i*13)%5)-2));
 exposureCaptures+=Number(exposure.observe(scene,100+i*250).capture);
}
assert.equal(exposureCaptures,1,'small uniform exposure changes and sensor noise must not prevent capture of a stable sharp page');
const backgroundMotion=new AutoCaptureGate();let backgroundCaptures=0;
for(let i=0;i<12;i++) {
 const scene=frame();
 for(let y=0;y<24;y++)for(let x=0;x<32;x++) {
  if(x/31>=.15&&x/31<=.85&&y/23>=.1&&y/23<=.9)continue;
  for(let c=0;c<3;c++)scene.pixels[(y*32+x)*3+c]+=((x+y+i)%2?22:-22);
 }
 backgroundCaptures+=Number(backgroundMotion.observe(scene,100+i*250).capture);
}
assert.equal(backgroundCaptures,1,'activity outside the detected page must not prevent a steady page capture');
const changingPage=new AutoCaptureGate();
for(let i=0;i<12;i++)assert.equal(changingPage.observe(frame({cover:i%2===1}),100+i*250).capture,false,'changing page contents/occlusion must not count as steady');
console.log('Phone auto gate: slow analysis cadence, exposure/noise and background activity permit capture; page changes still block it.');

const slowRemoval=new AutoCaptureGate();let removalTick=100;
for(let i=0;i<8&&slowRemoval.state!=='CAPTURING';i++)slowRemoval.observe(frame(),removalTick+=1200);
assert.equal(slowRemoval.state,'CAPTURING');slowRemoval.succeeded();
for(let i=0;i<5;i++)slowRemoval.observe(frame({page:false}),removalTick+=1200);
assert.equal(slowRemoval.state,'READY','slow observations must also confirm actual page removal');
const lightDesk=new AutoCaptureGate();
const lightFrame=(options={})=>frame({desk:[220,220,220],quality:{...validQuality,contrast:20},...options});
assert.equal(stable(lightDesk,lightFrame()).filter(d=>d.capture).length,1,'a detected sharp sheet on a light desk must still auto-capture');
lightDesk.succeeded();
assert.equal(stable(lightDesk,lightFrame({corners:false,dim:20})).some(d=>d.capture),false);
assert.equal(lightDesk.state,'WAITING_FOR_REMOVAL','an exposure change/lost corners on a light desk must not unlock the same sheet');
for(let i=0;i<6;i++)lightDesk.observe(lightFrame({page:false}),now+=250);
assert.equal(lightDesk.state,'READY','actual light desk clearance must unlock');
console.log('Slow removal and low-contrast desk: automatic capture/removal works without exposure-driven duplicates.');

const softPreview=new AutoCaptureGate();
const soft=frame({quality:{...validQuality,sharpness:2}});
assert.match(qualityFeedback(soft),/focus/);
assert.equal(qualityFeedback(soft,false),undefined);
const candidates=stable(softPreview,soft).filter(d=>d.capture);
assert.equal(candidates.length,1,'soft preview must permit a candidate photo for final validation');
assert.equal(candidates[0].focusPending,true);
assert.match(candidates[0].message,/full-resolution/);

// Physically coherent paper, text and grid under handheld translation, rotation
// and scale changes. Sampling print at fixed sparse pixels aliases badly: that
// must not be interpreted as the whole document moving or being covered.
function handheld({dx=0,dy=0,angle=0,scale=1}={}) {
 const scene=frame(),r=angle*Math.PI/180,cos=Math.cos(r),sin=Math.sin(r);
 const transform=p=>{
  const x=(p.x-.5)*scene.width*scale,y=(p.y-.5)*scene.height*scale;
  return {x:.5+dx+(cos*x-sin*y)/scene.width,y:.5+dy+(sin*x+cos*y)/scene.height};
 };
 scene.corners=quad.map(transform);
 for(let y=0;y<24;y++)for(let x=0;x<32;x++) {
  const tx=(x/31-.5-dx)*scene.width,ty=(y/23-.5-dy)*scene.height;
  const px=.5+(cos*tx+sin*ty)/scale/scene.width,py=.5+(-sin*tx+cos*ty)/scale/scene.height;
  let rgb=[50,60,70];
  if(px>=.15&&px<=.85&&py>=.1&&py<=.9) {
   const ink=py>.26&&py<.84&&((px*79%1)<.10||(py*61%1)<.10);
   rgb=ink?[45,45,45]:[240,240,240];
  }
  scene.pixels.set(rgb,(y*32+x)*3);
 }
 return scene;
}
for(const cadence of [250,900,1200]) {
 const natural=new AutoCaptureGate();let captures=0,firstAt;
 for(let i=0;i<12;i++) {
  const decision=natural.observe(handheld({dx:i*.002+(i%2?.006:-.006),dy:Math.sin(i)*.004,angle:i%2?.5:-.5,scale:i%2?1.004:.996}),100+i*cadence);
  if(decision.capture){captures++;firstAt=i*cadence;}
 }
 assert.equal(captures,1,`hand tremor, fine print, gentle drift and slight rotation permit capture at ${cadence}ms cadence`);
 assert.ok(firstAt>=AUTO_HOLD_MS,'elapsed hold still required');
 assert.ok(firstAt<=Math.max(1000,2*cadence),'no need for five identical observations on a slow phone');
}
const drift=new AutoCaptureGate();let driftCaptures=0;
for(let i=0;i<12;i++)driftCaptures+=Number(drift.observe(frame({shift:i*.004}),100+i*250).capture);
assert.equal(driftCaptures,1,'the previously rejected gentle drift is valid handheld input');
const sweep=new AutoCaptureGate();
for(let i=0;i<12;i++)assert.equal(sweep.observe(frame({shift:(i%6)*.018}),100+i*250).capture,false,'sustained drift across the window must not pass merely because each step is small');
assert.equal(stable(sweep).filter(d=>d.capture).length,1,'a sweep can settle and capture');
assert.equal(pageMoved(frame({shift:.02}),frame()),false,'fresh shutter check permits modest hand movement');
assert.equal(pageMoved(frame({shift:.04}),frame()),true,'fresh shutter check blocks a larger displacement');
assert.equal(pageMoved({...frame(),width:480,height:360},frame()),true,'camera orientation/dimensions changing must restart');
const scaledScene=frame({shift:.02});scaledScene.width*=3;scaledScene.height*=3;
const scaledReference=frame();scaledReference.width*=3;scaledReference.height*=3;
assert.equal(pageMoved(scaledScene,scaledReference),false,'tolerance is independent of analysis resolution');
const duplicateTime=new AutoCaptureGate();
for(let i=0;i<10;i++)assert.equal(duplicateTime.observe(frame(),100).capture,false,'repeated timestamps cannot manufacture stability observations');
const tooBrief=new AutoCaptureGate();
for(let i=0;i<7;i++)assert.equal(tooBrief.observe(frame(),100+i*50).capture,false,'many quick observations still require elapsed hold');
console.log('Handheld gate: textured paper with tremor/rotation/scale/drift, three slow observations, sweep rejection, settle recovery and shared shutter tolerance passed.');
