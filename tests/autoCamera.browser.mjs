import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer, build, preview } from 'vite';
let server;
if(process.env.AUTO_TEST_DEV){server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});await server.listen();}
else{const outDir='work/auto-camera-dist';await build({build:{outDir}});server=await preview({build:{outDir},preview:{host:'127.0.0.1',port:0}});}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
let page;
const phoneSlow=process.env.PHONE_SLOW_TEST==='1';
try{
 page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 page.on('pageerror',error=>console.log('auto page error: '+error.message));
 await page.addInitScript(({phoneSlow})=>{
  window.mediaCalls=0;window.autoTracks=[];window.autoWorkers=new Set();window.inspectCount=0;window.captureCount=0;window.stillAttempts=0;
  const NativeWorker=Worker;
  window.Worker=class extends NativeWorker{
   constructor(...args){super(...args);this.stopped=false;window.autoWorkers.add(this);}
   postMessage(request,...args){if(request.type==='inspect'){window.inspectCount++;if(phoneSlow){setTimeout(()=>{if(!this.stopped)super.postMessage(request,...args);},600);return;}}if(request.type==='capture')window.captureCount++;return super.postMessage(request,...args);}
   terminate(){this.stopped=true;window.autoWorkers.delete(this);super.terminate();}
  };
  navigator.mediaDevices.getUserMedia=async()=>{
   window.mediaCalls++;
   const canvas=document.createElement('canvas');canvas.width=2400;canvas.height=3400;
   const context=canvas.getContext('2d');window.stillCanvas=canvas;
   window.paintScene=(number=0,kind='page',shift=0,angle=0,dy=0)=>{
    context.fillStyle='#253540';context.fillRect(0,0,2400,3400);
    context.save();
    if(kind==='partial')context.translate(0,-500);
    context.translate(1200+shift,1700+dy);context.rotate(angle*Math.PI/180);context.translate(-1200,-1700);
    if(number){
     const x=200;
     context.fillStyle='white';context.fillRect(x,200,2000,3000);
     context.fillStyle=`rgb(${number*37%200},${number*71%200},${number*113%200})`;context.fillRect(x+960,460,80,80);
     context.fillStyle='black';context.font='80px sans-serif';context.fillText(`Sheet ${number}`,x+200,750);
     context.lineWidth=6;
     for(let y=1000;y<2900;y+=90)for(let bx=x+250;bx<x+1700;bx+=150)context.strokeRect(bx,y,100,65);
     if(kind==='covered'){context.fillStyle='#b28262';context.fillRect(x,800,1250,1300);}
    }
    context.restore();
    if(number){
     window.sharpStillCanvas ||= document.createElement('canvas');window.sharpStillCanvas.width=2400;window.sharpStillCanvas.height=3400;window.sharpStillCanvas.getContext('2d').drawImage(canvas,0,0);
     if(kind==='blurred'){
      const scratch=document.createElement('canvas');scratch.width=2400;scratch.height=3400;scratch.getContext('2d').drawImage(canvas,0,0);
      context.filter='blur(25px)';context.drawImage(scratch,0,0);context.filter='none';scratch.width=scratch.height=0;
     }
    }
    window.autoTrack?.requestFrame();
   };
   window.scene=(...args)=>{clearInterval(window.handheldTimer);window.paintScene(...args);};
   window.startHandheld=(number,kind='page')=>{
    clearInterval(window.handheldTimer);let i=0;
    const paint=()=>{window.handheldFrames=(window.handheldFrames||0)+1;window.paintScene(number,kind,(i%2?20:-20)+Math.sin(i*.3)*10,i%2?.35:-.35,Math.sin(i)*8);i++;};
    paint();window.handheldTimer=setInterval(paint,173);
   };
   window.scene(0);
   const stream=canvas.captureStream(0);window.autoTrack=stream.getVideoTracks()[0];window.autoTracks.push(...stream.getTracks());
   setTimeout(()=>window.autoTrack.requestFrame(),100);
   return stream;
  };
  Object.defineProperty(window,'ImageCapture',{value:class {
   async getPhotoCapabilities(){return {imageWidth:{max:2400},imageHeight:{max:3400},fillLightMode:['off']};}
   async takePhoto(settings){
    window.stillAttempts++;
    if(settings?.imageWidth!==2400||settings?.imageHeight!==3400)throw new Error('Still photo dimensions were not requested');
    if(window.failStill){window.failStill=false;throw new Error('Test still-camera failure');}
    return await new Promise(resolve=>(window.useSharpStill?window.sharpStillCanvas:window.stillCanvas).toBlob(resolve));
   }
  }});
 },{phoneSlow});
 await page.goto(server.resolvedUrls.local[0]);
 assert.equal(await page.evaluate(()=>window.mediaCalls),0,'camera permission must wait for the scan button');
 await page.getByRole('button',{name:phoneSlow?'Batch Scan':'Auto Scan',exact:true}).click();
 let dialog=page.getByRole('dialog',{name:'Auto Scan',exact:true});await dialog.waitFor();
 assert.equal(await dialog.getByLabel('Automatic capture',{exact:true}).isChecked(),true,'live batch entry must start with automatic capture enabled');
 await page.waitForFunction(()=>document.querySelector('video')?.readyState>=2);
 const calls=await page.evaluate(()=>window.mediaCalls);
 const show=async(number=0,kind='page',shift=0)=>page.evaluate(({number,kind,shift})=>window.scene(number,kind,shift),{number,kind,shift});
 const count=async expected=>dialog.getByText(`${expected} ${expected===1?'sheet':'sheets'} captured`,{exact:true}).waitFor({timeout:120000});
 await page.evaluate(()=>window.useSharpStill=true);
 if(phoneSlow)await page.evaluate(()=>window.startHandheld(1,'blurred'));
 else await show(1,'blurred');
 await dialog.getByLabel('Detected document',{exact:true}).waitFor({timeout:30000});
 await count(1);
 assert.equal(await page.evaluate(()=>window.stillAttempts),1,'soft preview should trigger a candidate still without Capture taps');
 await page.evaluate(()=>window.useSharpStill=false);
 const outline=dialog.getByLabel('Detected document',{exact:true});
 await outline.waitFor();
 await page.waitForFunction(()=>document.querySelector('svg[aria-label="Detected document"]')?.getAttribute('data-state')==='captured',null,{timeout:10000});
 assert.equal(await outline.getAttribute('data-state'),'captured');
 const geometry=await outline.evaluate(svg=>({box:svg.getBoundingClientRect().toJSON(),viewBox:svg.getAttribute('viewBox'),fit:svg.getAttribute('preserveAspectRatio'),video:svg.parentElement.querySelector('video').getBoundingClientRect().toJSON()}));
 assert.equal(geometry.fit,'xMidYMid meet','overlay must share the video letterbox transform');
 assert.ok(Math.abs(geometry.box.width-geometry.video.width)<1&&Math.abs(geometry.box.height-geometry.video.height)<1,'outline viewport must track the rendered video');
 await dialog.getByRole('status').filter({hasText:'Captured — remove sheet'}).waitFor();
 if(phoneSlow){
  assert.ok(await page.evaluate(()=>window.handheldFrames)>=5,'handheld preview must actually change while detection and the fresh shutter check run');
  const assertToolbar=async()=>{
   for(const name of ['Capture','Retake Last Scan','Finish Scanning','Cancel']){
    const button=dialog.getByRole('button',{name,exact:true});
    assert.equal(await button.isVisible(),true,`${name} must remain visible in either capture mode`);
    const bounds=await button.boundingBox();
    assert.ok(bounds&&bounds.y>=0&&bounds.y+bounds.height<=844,`${name} must remain within the phone viewport`);
   }
   assert.equal(await dialog.getByRole('button',{name:/^(Pause|Resume)$/}).isVisible(),true,'pause/resume control must stay visible in either mode');
  };
  await assertToolbar();
  await dialog.getByRole('button',{name:'Pause',exact:true}).click();
  await dialog.getByRole('status').filter({hasText:'Paused'}).waitFor();
  await dialog.getByLabel('Automatic capture',{exact:true}).uncheck();
  dialog=page.getByRole('dialog',{name:'Batch Scan',exact:true});await dialog.waitFor();await assertToolbar();
  assert.match(await dialog.getByRole('status').innerText(),/Manual mode/,'manual status must update immediately, even on a slow worker');
  await page.screenshot({path:'/tmp/automatic-toolbar-manual.png'});
  assert.equal(await dialog.getByRole('button',{name:/^(Pause|Resume)$/}).isDisabled(),true,'manual mode keeps the pause control visibly disabled');
  await dialog.getByLabel('Automatic capture',{exact:true}).check();
  dialog=page.getByRole('dialog',{name:'Auto Scan',exact:true});await dialog.waitFor();await assertToolbar();
  assert.doesNotMatch(await dialog.getByRole('status').innerText(),/Paused|Manual mode/,'reenabling auto must immediately clear stale manual/pause text');
  await page.screenshot({path:'/tmp/automatic-toolbar-auto.png'});
  assert.equal(await dialog.getByRole('button',{name:'Pause',exact:true}).isEnabled(),true,'turning automatic capture on must arm it unpaused');
  await page.waitForTimeout(2200);
  assert.equal(await page.evaluate(()=>window.captureCount),1,'slow analysis must preserve duplicate locking');
  await show(0);await dialog.getByRole('status').filter({hasText:'Ready for next sheet'}).waitFor({timeout:30000});
  await page.evaluate(()=>window.startHandheld(2));await count(2);
  await dialog.getByRole('status').filter({hasText:'Captured — remove sheet'}).waitFor();
  assert.equal(await page.evaluate(()=>window.stillAttempts),2,'two real still photos must occur without shutter taps');
  assert.equal(await page.evaluate(()=>window.mediaCalls),calls,'slow capture must retain one camera stream');
  await show(0);await dialog.getByRole('status').filter({hasText:'Ready for next sheet'}).waitFor({timeout:30000});
  await show(3,'blurred');
  await dialog.getByRole('alert').filter({hasText:/blurry|detail|focus/i}).waitFor({timeout:30000});
  assert.equal(await dialog.getByText('2 sheets captured',{exact:true}).count(),1,'a genuinely blurred photo must never be added');
  assert.equal(await page.evaluate(()=>window.stillAttempts),3,'actual blur is validated after taking a candidate');
  await dialog.getByRole('link',{name:'Download rejected original',exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Finish Scanning',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'Review scanned sheets',exact:true});await dialog.waitFor();
  assert.equal(await dialog.getByRole('article').count(),2);
  assert.equal(await page.evaluate(()=>window.autoTracks.every(t=>t.readyState==='ended')),true);
  assert.equal(await page.evaluate(()=>window.autoWorkers.size),0);
  await dialog.getByRole('button',{name:'Confirm batch',exact:true}).click();await dialog.waitFor({state:'detached',timeout:180000});
  await page.getByRole('heading',{name:'Loaded pages (2)',exact:true}).waitFor();
  console.log('Handheld slow phone: two automatic still captures during tremor/rotation/drift with 600ms delayed real inspection; soft-preview/sharp-still acceptance, actual blur rejection, duplicate/removal latch, import and cleanup passed without Capture clicks.');
 }else{
 await page.waitForTimeout(2200);assert.equal(await page.evaluate(()=>window.captureCount),1,'same stationary page duplicated');
 for(const [kind,shift] of [['page',70],['covered',0],['partial',0]]){
  await show(1,kind,shift);await page.waitForTimeout(1800);
  assert.equal(await page.evaluate(()=>window.captureCount),1,`${kind} unlocked a captured page`);
 }
 await dialog.getByRole('button',{name:'Pause',exact:true}).click();
 await dialog.getByRole('status').filter({hasText:'Paused'}).waitFor();
 await show(0);await page.waitForTimeout(1500);
 assert.equal(await page.evaluate(()=>window.captureCount),1,'pause captured');
 await dialog.getByRole('button',{name:'Resume',exact:true}).click();
 await dialog.getByRole('status').filter({hasText:'Ready for next sheet'}).waitFor({timeout:10000});
 await show(2,'partial');await page.waitForTimeout(1800);assert.equal(await page.evaluate(()=>window.captureCount),1,'partial page captured');
 for(let i=0;i<10;i++){await show(2,'page',i%2?160:0);await page.waitForTimeout(180);}
 assert.equal(await page.evaluate(()=>window.captureCount),1,'moving page captured');
 await show(2);await count(2);
 await dialog.getByRole('status').filter({hasText:'Captured — remove sheet'}).waitFor();
 // Pause does not disable manual fallback; its success still locks automatic capture.
 await dialog.getByRole('button',{name:'Pause',exact:true}).click();
 await show(0);await page.waitForTimeout(1200);await show(3);
 await dialog.getByRole('button',{name:'Capture',exact:true}).click();await count(3);
 await dialog.getByRole('button',{name:'Resume',exact:true}).click();await page.waitForTimeout(1700);
 assert.equal(await page.evaluate(()=>window.captureCount),3,'manual capture did not lock');
 const total=Number(process.env.AUTO_TEST_COUNT||30);
 for(let i=4;i<=total;i++){
  await show(0);await dialog.getByRole('status').filter({hasText:'Ready for next sheet'}).waitFor({timeout:15000});
  if(i===4)await page.evaluate(()=>window.failStill=true);
  await show(i);
  if(i===4){
   await dialog.getByRole('alert').waitFor({timeout:120000});
   assert.match(await dialog.getByRole('alert').innerText(),/Full-resolution photo capture failed|No preview frame was substituted/);
   assert.equal(await dialog.getByText('3 sheets captured',{exact:true}).count(),1,'failed capture incremented count');
   assert.equal(await page.evaluate(()=>window.captureCount),3,'still failure must not fall back to processing a video frame');
   await dialog.getByRole('button',{name:'Resume',exact:true}).click();
  }
  await count(i);
  await dialog.getByRole('status').filter({hasText:'Captured — remove sheet'}).waitFor();
  if(i%5===0)console.log(`auto: ${i} corrected sheets without capture taps`);
 }
 assert.equal(await page.evaluate(()=>window.mediaCalls),calls,'camera reopened between automatic captures');
 assert.equal(await page.evaluate(()=>window.captureCount),total,'capture overlap or duplicates');
 assert.equal(await page.evaluate(()=>window.stillAttempts),total+1,'one explicit still failure plus successful captures expected');
 assert.equal(await page.evaluate(()=>window.autoWorkers.size),1,'analysis created another worker');
 // Switching modes preserves both the batch and removal latch.
 await dialog.getByLabel('Automatic capture',{exact:true}).uncheck();
 dialog=page.getByRole('dialog',{name:'Batch Scan',exact:true});await dialog.waitFor();
 await dialog.getByLabel('Automatic capture',{exact:true}).check();
 dialog=page.getByRole('dialog',{name:'Auto Scan',exact:true});await dialog.waitFor();await page.waitForTimeout(1600);
 assert.equal(await page.evaluate(()=>window.captureCount),total,'switching modes dropped duplicate latch');
 await dialog.getByRole('button',{name:'Finish Scanning',exact:true}).click();
 dialog=page.getByRole('dialog',{name:'Review scanned sheets',exact:true});await dialog.waitFor();
 assert.equal(await dialog.getByRole('article').count(),total);
 assert.equal(await page.evaluate(()=>window.autoTracks.every(t=>t.readyState==='ended')),true);
 assert.equal(await page.evaluate(()=>window.autoWorkers.size),0);
 await dialog.getByRole('button',{name:'Confirm batch',exact:true}).click();await dialog.waitFor({state:'detached',timeout:180000});
 await page.getByRole('heading',{name:`Loaded pages (${total})`,exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Continue to calibration',exact:true}).isDisabled(),true,'capture requested an answer key or started marking');
 console.log(`Auto camera: ${total} captures; stable/moving/partial/occlusion, removal, pause/manual, switch-mode lock, one stream/worker and existing handoff passed.`);
 }
}catch(error){if(page)console.log('auto failure state: '+await page.locator('body').innerText());throw error;}finally{await browser.close();await server.close();}
