import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';import {chromium} from 'playwright';
const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage();page.on('console',m=>{if(m.text().startsWith('assistance:'))console.log(m.text());});
 await page.goto(server.resolvedUrls.local[0]);
 const report=await page.evaluate(async({quick})=>{
  const {getCV}=await import('/src/utils/cvLoader.ts'),cv=await getCV();
  const {suggestCalibration,suggestEmptyBox,chooseCalibrationMatch}=await import('/src/utils/assistedCalibration.ts');
  const {alignQuestionArea}=await import('/src/utils/calibrationPreview.ts');
  const {measureSelectedBox}=await import('/src/utils/calibrationSelection.ts');
  const e=await import('/src/utils/omrEngine.ts');
  const {drawMat}=await import('/src/utils/rasterIO.ts');
  const {loadExamFile,getExamPage,releaseUnusedSources}=await import('/src/utils/pdfProcessor.ts');
  const check=(condition,message)=>{if(!condition)throw Error(message);};
  const report={pages:[],variants:[],negative:[],comparisons:[]};
  check(!chooseCalibrationMatch([{kind:'igcse',score:.95},{kind:'ibdp',score:.8}]),'Ambiguous formats must defer to manual');
  check(!chooseCalibrationMatch([{kind:'igcse',score:.9},{kind:'igcse',score:.85}]),'Competing grid placements must defer to manual');
  check(!chooseCalibrationMatch([{kind:'ibdp',score:.59}]),'Weak evidence must remain unknown');const originals={};
  for(const [name,kind] of [['IGSample','igcse'],['IBSample','ibdp']]){
   const source=new File([await(await fetch('/samples/'+name+'.pdf')).blob()],name+'.pdf',{type:'application/pdf'}),pages=await loadExamFile(source);
   for(const [i,file] of pages.slice(0,quick?1:pages.length).entries()){
    const low=await getExamPage(file,1200),small=await e.renderScanMat(cv,low.url);low.release();
    if(i===0){const c=document.createElement('canvas');drawMat(cv,c,small);originals[kind]=c;}
    const start=performance.now(),suggestion=await suggestCalibration(cv,small);small.delete();
    check(!suggestion||suggestion.kind===kind,'False-positive template on '+name+' '+(i+1));
    const outcome={name,page:i+1,kind:suggestion?.kind||'unknown',milliseconds:performance.now()-start,box:false};
    if(suggestion&&!quick){
     const native=await getExamPage(file),raw=await e.renderToCanonicalMat(cv,native.url);
     const {rotated,angle,rect}=e.rotation(cv,raw);raw.delete();
     try{
      const emptyStart=performance.now(),selected=suggestEmptyBox(cv,rotated,suggestion,angle);outcome.emptyBoxMilliseconds=performance.now()-emptyStart;
      if(selected){
       const box=measureSelectedBox(cv,rotated,selected.x1,selected.y1,selected.x2,selected.y2);
       check(box.w>0&&box.h>0&&box.inner.length>0,'Native empty-box validation failed');
       outcome.box=true;outcome.boxSize=[box.w,box.h];
       const area=alignQuestionArea(suggestion.area,angle);
       check(selected.x1>=area.x1&&selected.x2<=area.x2&&selected.y1>=area.y1&&selected.y2<=area.y2,'Box outside suggested grid');
       if(i===0){
        // Manual and assisted paths measure the same actual selection. Assistance
        // supplies coordinates only, never substitutes calibrated geometry.
        const manual=e.set_box(cv,rotated,selected.x1,selected.y1,selected.x2,selected.y2);
        for(const key of ['w','h','outer','inner','fill_limit','text_shift','font_size'])check(JSON.stringify(box[key])===JSON.stringify(manual[key]),'Manual/native measurement changed '+key);
        const key=Object.fromEntries(Array.from({length:kind==='igcse'?27:30},(_,q)=>[q,'A']));
        const params={...box,...area,rect,key,names:[],box_x1:box.x,box_y1:box.y,box_x2:box.x+box.w,box_y2:box.y+box.h};
        const {setup}=await import('/tests/helpers/sampleCalibration.ts');
        const independent=(await setup(name,source)).params;
        const intersection=Math.max(0,Math.min(area.x2,independent.x2)-Math.max(area.x1,independent.x1))*Math.max(0,Math.min(area.y2,independent.y2)-Math.max(area.y1,independent.y1));
        const iou=intersection/((area.x2-area.x1)*(area.y2-area.y1)+(independent.x2-independent.x1)*(independent.y2-independent.y1)-intersection);
        check(iou>.88,'Suggested grid does not match the independently measured manual grid');
        const manualParams={...params,x1:independent.x1,y1:independent.y1,x2:independent.x2,y2:independent.y2};
        const before=await e.processStudentScan(cv,native.url,'Manual',0,manualParams).catch(error=>{throw error;});
        const after=await e.processStudentScan(cv,native.url,'Assisted',0,{...params,...manual});
        check(JSON.stringify(before.responses)===JSON.stringify(after.responses)&&before.score===after.score,'Assisted/manual marking diverged');
        check(before.total===Object.keys(key).length,'Printed 40 rows changed assessed question count');
        report.comparisons.push({kind,total:before.total,score:before.score,equal:true,questionAreaIoU:iou});
        const {releaseResultImages}=await import('/src/utils/imageStore.ts');releaseResultImages([before,after]);
       }
      }
     }finally{rotated.delete();native.release();}
    }
    report.pages.push(outcome);console.log('assistance: '+name+' '+(i+1)+' '+outcome.kind+' box='+outcome.box);
   }
   releaseUnusedSources(pages,[]);
  }
  const inspect=async(canvas)=>{const mat=cv.imread(canvas);try{return await suggestCalibration(cv,mat);}finally{mat.delete();}};
  for(const kind of ['igcse','ibdp']){
   const original=originals[kind];
   for(const variant of ['header','shift','scale','skew','dim','low-resolution','annotations','crossed-column','blank-grid','heavily-marked','perspective-corrected']){
    const c=document.createElement('canvas');c.width=original.width;c.height=original.height;const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.save();
    if(variant==='shift')ctx.translate(22,-55);
    if(variant==='scale'){ctx.translate(c.width*.06,c.height*.04);ctx.scale(.88,.88);}
    if(variant==='skew'){ctx.translate(c.width/2,c.height/2);ctx.rotate(3*Math.PI/180);ctx.translate(-c.width/2,-c.height/2);}
    ctx.drawImage(original,0,0);ctx.restore();
    if(variant==='header'){ctx.fillStyle='#27434d';ctx.fillRect(0,0,c.width,c.height*.31);ctx.fillStyle='white';ctx.font='40px sans-serif';ctx.fillText('Different school and candidate details',20,90);}
    if(variant==='dim'){ctx.fillStyle='rgba(0,0,0,.25)';ctx.fillRect(0,0,c.width,c.height);}
    if(variant==='annotations'){ctx.strokeStyle='green';ctx.lineWidth=2;for(let y=600;y<1050;y+=40)ctx.strokeRect(c.width*.4,y,25,20);}
    if(variant==='crossed-column'){ctx.strokeStyle='black';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(c.width*.67,c.height*.6);ctx.lineTo(c.width*.82,c.height*.83);ctx.moveTo(c.width*.82,c.height*.6);ctx.lineTo(c.width*.67,c.height*.83);ctx.stroke();}
    if(variant==='low-resolution'){const t=document.createElement('canvas');t.width=Math.round(c.width*.65);t.height=Math.round(c.height*.65);t.getContext('2d').drawImage(c,0,0,t.width,t.height);c.width=t.width;c.height=t.height;c.getContext('2d').drawImage(t,0,0);}
    if(variant==='blank-grid'||variant==='heavily-marked'){
     const mat=cv.imread(c),gray=new cv.Mat(),bw=new cv.Mat(),contours=new cv.MatVector(),hierarchy=new cv.Mat();
     try{
      cv.cvtColor(mat,gray,cv.COLOR_RGBA2GRAY);cv.threshold(gray,bw,0,255,cv.THRESH_BINARY_INV|cv.THRESH_OTSU);cv.findContours(bw,contours,hierarchy,cv.RETR_LIST,cv.CHAIN_APPROX_SIMPLE);
      ctx.fillStyle=variant==='blank-grid'?'white':'black';
      for(let i=0;i<contours.size();i++){
       const contour=contours.get(i),b=cv.boundingRect(contour),ratio=b.height/b.width;
       const size=kind==='igcse'?b.width>c.width*.014&&b.width<c.width*.025&&ratio>.12&&ratio<.55:b.width>c.width*.032&&b.width<c.width*.048&&ratio>.7&&ratio<1.25;
       if(size&&b.y>c.height*.4&&cv.contourArea(contour)>b.width*b.height*.6)ctx.fillRect(b.x+1,b.y+1,b.width-2,b.height-2);
       contour.delete();
      }
     }finally{mat.delete();gray.delete();bw.delete();contours.delete();hierarchy.delete();}
    }
    if(variant==='perspective-corrected'){
     const mat=cv.imread(c),warped=new cv.Mat(),restored=new cv.Mat();
     const from=cv.matFromArray(4,1,cv.CV_32FC2,[0,0,c.width-1,0,c.width-1,c.height-1,0,c.height-1]);
     const to=cv.matFromArray(4,1,cv.CV_32FC2,[20,35,c.width-25,10,c.width-5,c.height-30,10,c.height-10]);
     const a=cv.getPerspectiveTransform(from,to),b=cv.getPerspectiveTransform(to,from);
     try{cv.warpPerspective(mat,warped,a,new cv.Size(c.width,c.height));cv.warpPerspective(warped,restored,b,new cv.Size(c.width,c.height));drawMat(cv,c,restored);}finally{for(const m of [mat,warped,restored,from,to,a,b])m.delete();}
    }
    const suggestion=await inspect(c);check(!suggestion||suggestion.kind===kind,'Wrong classification under '+variant);
    if(variant==='heavily-marked'&&suggestion)for(const a of suggestion.candidates)check(ctx.getImageData(Math.floor((a.x1+a.x2)/2/4800*c.width),Math.floor((a.y1+a.y2)/2/6840*c.height),1,1).data[0]>=80,'Black-filled areas must not be offered as empty');
    if(variant==='header')check(suggestion?.kind===kind,'Header influenced recognition');
    report.variants.push({kind,variant,result:suggestion?.kind||'unknown'});c.width=c.height=0;
   }
  }
  for(const variant of ['blank','text','unlabelled-grid','unsupported-column-lengths']){
   const c=document.createElement('canvas');c.width=842;c.height=1200;const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
   if(variant==='text'){ctx.fillStyle='black';ctx.font='14px sans-serif';for(let y=100;y<1100;y+=25)ctx.fillText('An unrelated document with paragraphs and a school logo.',60,y);}
   if(variant==='unlabelled-grid'||variant==='unsupported-column-lengths'){
    ctx.strokeStyle='black';ctx.lineWidth=1;
    for(let group=0;group<3;group++)for(let r=0;r<14;r++)for(let col=0;col<4;col++)ctx.strokeRect(100+group*210+col*36,450+r*34,32,27);
   }
   const suggestion=await inspect(c);check(!suggestion,'False positive on '+variant);report.negative.push({variant,result:'unknown'});
  }
  for(const c of Object.values(originals))c.width=c.height=0;
  return report;
 },{quick:process.env.ASSISTANCE_VARIANTS_ONLY==='1'});
 await mkdir('work/assisted-calibration',{recursive:true});await writeFile(process.env.ASSISTANCE_VARIANTS_ONLY?'work/assisted-calibration/variants.json':'work/assisted-calibration/report.json',JSON.stringify(report,null,2));
 const known=report.pages.filter(p=>p.kind!=='unknown');
 assert.equal(report.pages.length,process.env.ASSISTANCE_VARIANTS_ONLY?2:25);assert.ok(known.length>=(process.env.ASSISTANCE_VARIANTS_ONLY?2:20));
 console.log(JSON.stringify({pages:report.pages.length,recognized:known.length,unknown:report.pages.filter(p=>p.kind==='unknown').map(p=>p.name+' '+p.page),nativeBoxes:known.filter(p=>p.box).length,falsePositives:0,comparisons:report.comparisons,variants:report.variants},null,2));
}finally{await browser.close();await server.close();}
