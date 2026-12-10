import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createServer} from 'vite';
assert.deepEqual(JSON.parse(await readFile('metadata.json','utf8')).requestFramePermissions,['camera']);
const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
try {
  for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
    const page=await browser.newPage({viewport});
    await page.addInitScript(()=>{
      window.cameraRequests=0;
      navigator.mediaDevices.getUserMedia=async()=>{window.cameraRequests++;throw new DOMException('Test permission denied','NotAllowedError');};
    });
    await page.goto(server.resolvedUrls.local[0]);
    const camera=page.getByRole('button',{name:'Auto Scan',exact:true});
    await camera.waitFor();
    assert.equal(await camera.count(),1,'Setup exposes one scanner entry');
    assert.equal((await camera.innerText()).trim(),'','Scanner entry displays only the camera icon');
    assert.equal(await page.getByRole('button',{name:/^(Camera Scan|Batch Scan)$/}).count(),0,'Duplicate scan buttons are removed');
    assert.equal(await page.title(),'ChilliMark — v2.7 Birdseye');
    await page.getByRole('banner').getByText('v2.7 Birdseye',{exact:true}).waitFor();
    await page.screenshot({path:`/tmp/camera-icon-${viewport.width}.png`});
    assert.equal(await page.evaluate(()=>window.cameraRequests),0,'Loading must not request camera access');
    await camera.click();
    await page.getByRole('dialog',{name:'Auto Scan',exact:true}).waitFor();
    assert.equal(await page.getByLabel('Automatic capture',{exact:true}).isChecked(),true,'Camera icon starts automatic scanning');
    await page.waitForFunction(()=>window.cameraRequests>0);
    await page.getByText('Camera access was not allowed.',{exact:false}).waitFor();
    await page.close();
  }
  console.log('Desktop and mobile: no camera request on load; clicking the Auto Scan camera icon requests access and handles denial. Studio camera delegation remains declared.');
} finally {await browser.close();await server.close();}
