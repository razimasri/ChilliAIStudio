import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from 'playwright';
const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
const timing=[];
try{
 for(const mode of ['automatic','clear','manual-first','manual-before-warm','alignment-change','unavailable-reference']){
  const page=await browser.newPage({viewport:{width:mode==='automatic'?390:1440,height:900}});
  await page.addInitScript(mode=>{
   window.events=[];window.pendingAssist=[];window.pendingNative=[];window.pendingWarm=[];window.holdWarm=mode==='manual-before-warm';window.holdAssist=mode==='manual-first'||mode==='alignment-change';window.holdNative=mode==='clear';window.calibrationWorkers=new Set();
   const Native=Worker;window.Worker=class extends Native{
    constructor(url,...args){super(url,...args);this.calibration=String(url).includes('calibration.worker');if(this.calibration)window.calibrationWorkers.add(this);}
    postMessage(data,...args){this.action=data.action;if(this.calibration)window.events.push({action:data.action||'native',time:performance.now(),area:data.area});return super.postMessage(data,...args);}
    set onmessage(handler){super.onmessage=event=>{
     if(this.calibration&&event.data.type==='ready'){
      if(this.action==='warm'&&window.holdWarm){window.pendingWarm.push(()=>handler(event));return;}
      window.events.push({reply:true,time:performance.now(),suggestion:!!event.data.suggestion,image:!!event.data.image});
      if(event.data.suggestion&&!event.data.image&&window.holdAssist){window.pendingAssist.push(()=>handler(event));return;}
      if(event.data.image)window.preparedAngle=event.data.angle;
      if(event.data.image&&window.holdNative){window.pendingNative.push(()=>handler(event));return;}
     }
     handler?.(event);
    };}
    get onmessage(){return super.onmessage;}
    terminate(){window.calibrationWorkers.delete(this);super.terminate();}
   };
   const paint=()=>{const c=document.querySelector('canvas[aria-label="Question area selection"]');if(c?.getContext('2d').getImageData(0,0,1,1).data[3]&&!window.previewPainted)window.previewPainted=performance.now();requestAnimationFrame(paint);};requestAnimationFrame(paint);
  },mode);
  if(mode==='unavailable-reference')await page.route('**/calibration-templates/template-seeds.json',r=>r.fulfill({status:404,body:''}));
  await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/calibrationPreview.html');
  await page.waitForFunction(()=>window.mountCalibration);await page.evaluate(()=>window.mountCalibration('IGSample'));
  const canvas=page.getByLabel('Question area selection',{exact:true}),next=page.getByRole('button',{name:'Next: Select Box',exact:true});await canvas.waitFor({timeout:60000});
  if(mode==='manual-first'||mode==='alignment-change')await page.waitForFunction(()=>window.pendingAssist.length===1,null,{timeout:60000});
  else if(mode!=='unavailable-reference'&&mode!=='manual-before-warm')await page.getByText('Suggested calibration area. Review, then continue.',{exact:true}).waitFor({timeout:60000});
  if(mode==='alignment-change'){
   await page.getByLabel('Alignment settings',{exact:true}).click();
   await page.getByLabel('Alignment reference',{exact:true}).selectOption('skip');
   await page.waitForFunction(()=>window.pendingAssist.length===2,null,{timeout:60000});
  }
  if(mode==='automatic'){
   assert.equal(await page.getByRole('heading',{name:'Select question area',exact:true}).isVisible(),true,'Assistance never advances a stage');
   const events=await page.evaluate(()=>({events:window.events,painted:window.previewPainted}));
   const suggestion=events.events.find(e=>e.reply&&e.suggestion&&!e.image);
   timing.push({previewToSuggestion:Math.max(0,suggestion.time-events.painted)});
   assert.equal(events.events.some(e=>e.action==='native'),false,'A suggested outline must await teacher confirmation before native preparation');
   await next.click();
   const mark=page.getByRole('button',{name:'Mark Exams',exact:true});await page.waitForFunction(()=>window.calibrationParams.w>0,null,{timeout:120000});
   assert.equal(await mark.isEnabled(),true,'Suggested empty box is measured by the existing native path');
   const visible=await page.getByLabel('Empty box selection',{exact:true}).evaluate(canvas=>{const viewport=canvas.closest('[aria-busy]'),c=canvas.getBoundingClientRect(),v=viewport.getBoundingClientRect(),p=window.calibrationParams;const x=c.left+(p.box_x1+p.w/2-p.x1)/(p.x2-p.x1)*c.width,y=c.top+(p.box_y1+p.h/2-p.y1)/(p.y2-p.y1)*c.height;return x>=v.left&&x<=v.right&&y>=v.top&&y<=v.bottom;});
   assert.equal(visible,true,'Teacher must be able to inspect the suggested box without hunting off-screen');
   assert.equal(await page.getByRole('heading',{name:'Select one empty box',exact:true}).isVisible(),true,'No automatic marking');
   await page.screenshot({path:'/tmp/assisted-calibration-mobile.png'});
  }else if(mode==='clear'){
   await next.click();
   await page.waitForFunction(()=>window.pendingNative.length===1,null,{timeout:120000});
   await page.getByRole('button',{name:'1. Question area',exact:true}).click();
   await page.getByRole('button',{name:'Clear selection',exact:true}).click();
   assert.equal(await next.isDisabled(),true);
   await page.waitForFunction(()=>window.pendingNative.length===1,null,{timeout:120000});
   await page.evaluate(()=>{window.holdNative=false;window.pendingNative.splice(0).forEach(fn=>fn());});
   await page.waitForFunction(()=>window.calibrationParams.templateDataUrl,null,{timeout:120000});
   assert.equal(await page.evaluate(()=>window.calibrationParams.x2),0,'Late native suggestion cannot undo Clear');
   assert.equal(await next.isDisabled(),true);
  }else{
   const b=await canvas.boundingBox();await page.mouse.move(b.x+b.width*.2,b.y+b.height*.3);await page.mouse.down();await page.mouse.move(b.x+b.width*.8,b.y+b.height*.85,{steps:5});await page.mouse.up();
   assert.equal(await next.isEnabled(),true,'Manual drawing remains available');
   assert.equal(await page.evaluate(()=>window.events.some(e=>e.action==='native')),false,'Drawing alone must not submit calibration');
   await next.click();
   if(mode==='manual-before-warm'){
    await page.waitForFunction(()=>window.pendingWarm.length===1,null,{timeout:60000});
    await page.evaluate(()=>{window.holdWarm=false;window.pendingWarm.splice(0).forEach(fn=>fn());});
    await page.waitForFunction(()=>window.calibrationParams.templateDataUrl,null,{timeout:120000});
    assert.equal(await page.evaluate(()=>window.events.some(e=>e.action==='assist')),false,'Skip recognition completely once the teacher has started drawing');
   }
   if(mode==='manual-first'||mode==='alignment-change'){
    await page.evaluate(()=>{window.holdAssist=false;window.pendingAssist.splice(0).forEach(fn=>fn());});
    await page.waitForFunction(()=>window.calibrationParams.templateDataUrl,null,{timeout:120000});
    const expected=await page.evaluate(()=>window.calibrationFixture.alignQuestionArea({x1:960,y1:2052,x2:3840,y2:5814},window.preparedAngle));
    const actual=await page.evaluate(()=>window.calibrationParams);
    if(mode==='alignment-change')assert.equal(actual.alignmentMode,'skip','Recognition must preserve the teacher alignment mode');
    for(const axis of ['x1','y1','x2','y2'])assert.ok(Math.abs(actual[axis]-expected[axis])<=2,'Late recognition cannot replace teacher '+axis);
    assert.equal(await page.getByText('Suggested calibration area. Review, then continue.',{exact:true}).count(),0);
   }
   await page.waitForFunction(()=>window.calibrationParams.templateDataUrl,null,{timeout:120000});
   assert.equal(await page.getByRole('alert').count(),0,'Unavailable assistance is not an error');
  }
  assert.equal(await page.evaluate(()=>window.calibrationWorkers.size),1,'One calibration runtime is reused');
  await page.evaluate(()=>window.clearCalibration());assert.equal(await page.evaluate(()=>window.calibrationWorkers.size),0,'Leaving releases the shared runtime');
  await page.close();console.log('Assisted UI: '+mode+' passed');
 }
 console.log('Assisted preview timing (includes delivery/UI): '+JSON.stringify(timing));
}finally{await browser.close();await server.close();}
