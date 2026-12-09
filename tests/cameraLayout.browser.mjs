import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

// This test exercises the real video element and responsive scanner layout.
// Inspection is mocked so layout checks never take photos or run marking/CV.
const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
const cases=[[390,844],[320,640],[390,560]];
try {
  for(const [width,height] of cases) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{
      window.layoutTracks=[];window.layoutWorkers=new Set();
      navigator.mediaDevices.getUserMedia=async()=>{
        const canvas=document.createElement('canvas');canvas.width=2400;canvas.height=3400;
        const context=canvas.getContext('2d');context.fillStyle='#273640';context.fillRect(0,0,2400,3400);
        context.fillStyle='white';context.fillRect(200,200,2000,3000);
        context.fillStyle='black';context.font='90px sans-serif';context.fillText('Exam answer sheet',430,650);
        context.lineWidth=6;for(let y=1200;y<2900;y+=100)for(let x=450;x<1900;x+=150)context.strokeRect(x,y,100,65);
        const stream=canvas.captureStream(0),track=stream.getVideoTracks()[0];window.layoutTracks.push(track);
        setTimeout(()=>track.requestFrame(),50);return stream;
      };
      Object.defineProperty(window,'ImageCapture',{value:undefined});
      window.Worker=class {
        constructor(){window.layoutWorkers.add(this);}
        postMessage(request){
          if(request.type!=='inspect')throw Error('The layout test must not capture or process a photograph.');
          const frame=request.frame;
          const result={width:frame.width,height:frame.height,
            corners:[{x:.083,y:.059},{x:.917,y:.059},{x:.917,y:.941},{x:.083,y:.941}],
            pixels:new Uint8Array(32*24*3),
            quality:undefined /* Missing metrics prevent candidate shutters in this layout-only fixture. */};
          setTimeout(()=>this.onmessage?.({data:{type:'ready',result}}),10);
        }
        terminate(){window.layoutWorkers.delete(this);}
      };
    });
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('button',{name:'Batch Scan',exact:true}).click();
    let dialog=page.getByRole('dialog',{name:'Auto Scan',exact:true});await dialog.waitFor();
    const automatic=dialog.getByRole('checkbox',{name:'Automatic capture',exact:true});
    assert.equal(await automatic.isChecked(),true,'Live scanning starts automatically');
    await page.waitForFunction(()=>document.querySelector('video')?.readyState>=2);
    await dialog.getByLabel('Detected document',{exact:true}).waitFor();
    const checkLayout=async(mode)=>{
      const camera=await dialog.getByLabel('Document camera view',{exact:true}).boundingBox();
      assert.ok(camera&&camera.height>=height*.60,`${mode} camera must dominate ${width}×${height}: ${camera?.height}`);
      assert.ok(camera.y>=0&&camera.y+camera.height<=height+1,`${mode} camera must stay in the viewport`);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal page overflow');
      const status=await dialog.getByRole('status').boundingBox();
      assert.ok(status&&status.y>=0&&status.y+status.height<=height+1,'Status remains visible');
      for(const name of ['Capture','Retake Last Scan','Finish Scanning','Cancel']) {
        const button=dialog.getByRole('button',{name,exact:true});
        assert.equal(await button.isVisible(),true,`${name} is visible in ${mode}`);
        const bounds=await button.boundingBox();
        assert.ok(bounds&&bounds.y>=0&&bounds.y+bounds.height<=height+1,`${name} stays within ${height}px viewport in ${mode}`);
      }
      const pause=dialog.getByRole('button',{name:/^(Pause|Resume)$/});
      assert.equal(await pause.isVisible(),true,'Pause control remains present in both modes');
      const pauseBox=await pause.boundingBox();
      assert.ok(pauseBox&&pauseBox.y>=0&&pauseBox.y+pauseBox.height<=height+1,'Pause stays visible');
      return camera;
    };
    const autoBox=await checkLayout('automatic');
    await automatic.uncheck();
    dialog=page.getByRole('dialog',{name:'Batch Scan',exact:true});await dialog.waitFor();
    await dialog.getByRole('status').filter({hasText:'Manual mode'}).waitFor();
    const manualBox=await checkLayout('manual');
    assert.ok(Math.abs(autoBox.height-manualBox.height)<1,'Changing mode does not shrink the preview');
    if(width===390&&height===844)await page.screenshot({path:'/tmp/scanner-layout-mobile.png'});
    if(width===390&&height===560)await page.screenshot({path:'/tmp/scanner-layout-short-iframe.png'});
    await dialog.getByRole('checkbox',{name:'Automatic capture',exact:true}).check();
    dialog=page.getByRole('dialog',{name:'Auto Scan',exact:true});await dialog.waitFor();
    await checkLayout('automatic re-enabled');
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    await page.waitForFunction(()=>window.layoutTracks.every(track=>track.readyState==='ended')&&window.layoutWorkers.size===0);
    assert.deepEqual(errors,[],'No browser errors');
    console.log(`Scanner layout ${width}×${height}: preview ${Math.round(autoBox.height)}px, status/actions visible in both modes.`);
    await page.close();
  }
}finally{await browser.close();await server.close();}
