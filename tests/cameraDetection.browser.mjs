import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';
const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage();await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/camera.html');
 const results=await page.evaluate(async()=>{
  const {CameraProcessor}=await import('/src/utils/camera/scanner.ts');const processor=new CameraProcessor();const reports=[];
  for(const variant of ['sharp','blurred','noisy-blurred','blank','shadow','printed-table','clipped','far']){
   const original=document.createElement('canvas');original.width=600;original.height=800;const ctx=original.getContext('2d');
   ctx.fillStyle=variant==='printed-table'?'#f4f4f4':'#344350';ctx.fillRect(0,0,600,800);
   const box=variant==='far'?[200,220,200,290]:variant==='clipped'?[-20,70,520,700]:[80,70,440,660];
   const [px,py,pw,ph]=box;
   ctx.fillStyle='#f7f7f7';ctx.fillRect(px,py,pw,ph);
   if(variant!=='blank'){
    ctx.strokeStyle='#3d3d3d';ctx.lineWidth=1.5;ctx.fillStyle='#333';ctx.font='13px sans-serif';
    for(let row=0;row<18;row++)for(let col=0;col<4;col++){
     const x=px+pw*.17+col*pw*.16,y=py+ph*.29+row*ph*.032;
     ctx.strokeRect(x,y,pw*.105,ph*.025);ctx.fillText('ABCD'[col],x+4,y+ph*.02);
    }
   }
   if(variant==='printed-table'){
    ctx.strokeStyle='black';ctx.lineWidth=3;ctx.strokeRect(80,70,440,660);
   }
   if(variant==='shadow'){
    const shade=ctx.createLinearGradient(px,py,px+pw,py);shade.addColorStop(0,'rgba(0,0,0,.42)');shade.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=shade;ctx.fillRect(px,py,pw,ph);
   }
   let canvas=original;
   if(variant==='blurred'||variant==='noisy-blurred') {canvas=document.createElement('canvas');canvas.width=600;canvas.height=800;const b=canvas.getContext('2d');b.filter='blur(5px)';b.drawImage(original,0,0);}
   if(variant==='noisy-blurred'){
    const pixels=canvas.getContext('2d').getImageData(0,0,600,800);let seed=42;
    for(let i=0;i<pixels.data.length;i+=4){seed=(seed*1664525+1013904223)>>>0;const noise=(seed%17)-8;for(let ch=0;ch<3;ch++)pixels.data[i+ch]+=noise;}
    canvas.getContext('2d').putImageData(pixels,0,0);
   }
   const scene=await processor.inspect(canvas.getContext('2d').getImageData(0,0,600,800));
   reports.push({variant,corners:scene.corners,quality:scene.quality});
  }
  const {loadExamFile,getExamPage,releaseUnusedSources}=await import('/src/utils/pdfProcessor.ts');
  for(const sample of ['IBSample','IGSample']){
   const input=await(await fetch(`/samples/${sample}.pdf`)).blob();
   const files=await loadExamFile(new File([input],`${sample}.pdf`,{type:'application/pdf'}));
   const lease=await getExamPage(files[0],900),img=new Image();
   await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=lease.url;});
   const canvas=document.createElement('canvas');canvas.width=600;canvas.height=800;const ctx=canvas.getContext('2d');
   ctx.fillStyle='#344350';ctx.fillRect(0,0,600,800);ctx.drawImage(img,80,70,440,660);
   const scene=await processor.inspect(ctx.getImageData(0,0,600,800));
   reports.push({variant:sample,corners:scene.corners,quality:scene.quality});
   lease.release();releaseUnusedSources(files,[]);
  }
  processor.dispose();return reports;
 });
 console.log(JSON.stringify(results.map(({variant,corners,quality})=>({variant,detected:!!corners,sharpness:quality?.sharpness,brightness:quality?.brightness}))));
 const by=Object.fromEntries(results.map(r=>[r.variant,r]));
 assert.ok(by.sharp.corners);assert.ok(by.shadow.corners);assert.ok(by.far.corners);
 for(const variant of ['sharp','shadow','IBSample','IGSample']){
  const expected=[{x:80/599,y:70/799},{x:519/599,y:70/799},{x:519/599,y:729/799},{x:80/599,y:729/799}];
  assert.ok(by[variant].corners.every((p,i)=>Math.hypot(p.x-expected[i].x,p.y-expected[i].y)<.02),`${variant}: outline must track the paper, not its printed table`);
 }
 assert.equal(by.clipped.corners,undefined,'partial sheet must not be labelled complete');
 assert.equal(by['printed-table'].corners,undefined,'table on paper is not an outer sheet');
 assert.ok(by.IBSample.corners&&by.IBSample.quality.sharpness>25,'IBDP sample print must pass focus');
 assert.ok(by.IGSample.corners&&by.IGSample.quality.sharpness>25,'IGCSE sample print must pass focus');
 assert.ok(by.sharp.quality.sharpness>25);assert.ok(by.blank.quality.sharpness<1,'outer border must not make blank paper sharp');
 assert.ok(!by.blurred.corners||by.blurred.quality.sharpness<25,'blurred print must not pass focus gate');
 assert.ok(!by['noisy-blurred'].corners||by['noisy-blurred'].quality.sharpness<25,'sensor grain must not make blurred print sharp');
 for(const r of results) if(r.corners)assert.ok(Object.values(r.quality).every(Number.isFinite));
 console.log('Document outline, printed-table rejection, clipped-page rejection, shadow and interior-focus checks passed.');
}finally{await browser.close();await server.close();}
