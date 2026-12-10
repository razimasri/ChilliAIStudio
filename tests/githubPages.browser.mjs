import { loadSample } from './helpers/loadSample.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright';
import { build } from 'vite';

const base = '/ChilliAIStudio/';
const outDir = resolve('work/pages-test-dist');
await build({ base, build: { outDir, emptyOutDir: true,
  rollupOptions: { input: { app: resolve('index.html'), fixture: resolve('tests/fixtures/githubPages.html') } } } });
const failures = [], requests = [];
const mime = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript',
  '.css':'text/css', '.json':'application/json', '.png':'image/png', '.ico':'image/x-icon',
  '.svg':'image/svg+xml', '.wasm':'application/wasm', '.pdf':'application/pdf' };
// No Vite middleware or root fallback: deployment paths must work as built.
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  requests.push(path);
  if (!path.startsWith(base)) {
    failures.push(path); response.writeHead(404).end('Outside project path'); return;
  }
  const relative = decodeURIComponent(path.slice(base.length)) || 'index.html';
  const file = resolve(outDir, relative);
  if (!file.startsWith(outDir + sep)) { response.writeHead(403).end(); return; }
  try {
    if (!(await stat(file)).isFile()) throw Error('Not a file');
    const bytes = await readFile(file);
    response.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' }); response.end(bytes);
  } catch {
    failures.push(path); response.writeHead(404).end('Missing built asset');
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args:['--no-sandbox','--disable-dev-shm-usage'] });
try {
  const page = await browser.newPage({ viewport:{width:1440,height:1000} });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({contentType:'text/css',body:''}));
  await page.goto(origin + base);
  await loadSample(page, 'ibdp');
  const proceed = page.getByRole('button', {name:'Continue to calibration', exact:true});
  await proceed.waitFor({timeout:120000});
  await page.waitForFunction(() => Array.from(document.images).some(image => image.src.includes('icons/') && image.complete && image.naturalWidth > 0));
  await proceed.click({timeout:120000});
  const canvas = page.getByLabel('Question area selection', {exact:true});
  await canvas.waitFor({timeout:120000});
  await page.getByRole('button', {name:'Next: Select Box',exact:true}).click({timeout:120000});
  // The quick thumbnail appears first; the status disappearing proves native
  // PDF decoding, calibration worker startup and SIMD WASM loading completed.
  await page.locator('#calibration-preparation').waitFor({state:'hidden',timeout:120000});
  await page.waitForFunction(() => !document.querySelector('[aria-label="Scan workspace"] [role="alert"]'),null,{timeout:120000});
  const ui = await page.evaluate(() => ({
    images: Array.from(document.images).filter(image => image.src.includes('/icons/')).map(image => ({src:image.src,width:image.naturalWidth})),
    favicon: document.querySelector('link[rel="icon"]')?.href,
    alerts: Array.from(document.querySelectorAll('[role="alert"]')).map(element => element.textContent),
  }));
  assert.ok(ui.images.every(image => image.src.startsWith(origin + base) && image.width > 0),'UI logos load under project path');
  assert.equal(ui.favicon, origin + base + 'icons/Icon16.png');
  assert.deepEqual(ui.alerts,[],'Calibration must not report missing assets or worker failures');
  assert.ok(requests.includes(base + 'samples/IBSample.pdf'),'Real sample PDF fetched from the project path');
  assert.ok(requests.some(path => path.startsWith(base+'assets/calibration.worker-')),'Calibration worker loaded');
  assert.ok(requests.includes(base+'opencv-simd/opencv-5.0.0-simd.wasm'),'SIMD engine loaded under project path');
  assert.ok(requests.some(path=>path.startsWith(base+'assets/pdf.worker.min-')),'PDF.js worker loaded');
  await page.close();

  const fixture = await browser.newPage();
  fixture.on('pageerror', error => errors.push(error.message));
  await fixture.goto(origin + base + 'tests/fixtures/githubPages.html');
  await fixture.waitForFunction(() => window.pagesFixture);
  const result = await fixture.evaluate(async () => {
    const {getCV,addWatermark,exportAnnotatedPdf,PDFDocument,PDFName} = window.pagesFixture;
    const cv=await getCV(), image=new cv.Mat(600,4600,cv.CV_8UC4,new cv.Scalar(255,255,255,255));
    let ink=0;
    try {
      await addWatermark(cv,image);
      for(let y=256;y<512;y++)for(let x=4271;x<4544;x++){
        const pixel=image.ucharPtr(y,x);if(pixel[0]<240||pixel[1]<240||pixel[2]<240)ink++;
      }
    } finally {image.delete();}
    const canvas=document.createElement('canvas');canvas.width=40;canvas.height=60;
    const context=canvas.getContext('2d');context.fillStyle='white';context.fillRect(0,0,40,60);
    const report={students:[{name:'Pages test',score:1,total:1,percentage:100,responses:['A'],annotatedDataUrl:canvas.toDataURL()}],
      stats:[{questionNumber:0,correctAnswer:'A',totalAnswered:1,distribution:{A:1},percentages:{A:100},correctCount:1,correctPercent:100}],answerKey:{0:'A'}};
    const blob=await exportAnnotatedPdf(report,()=>{});
    const pdf=await PDFDocument.load(await blob.arrayBuffer());
    const reportResources=pdf.getPages()[1].node.Resources();
    const xobjects=reportResources?.lookup(PDFName.of('XObject'));
    return {ink,pdfPages:pdf.getPageCount(),reportLogo:!!xobjects?.keys().length,pdfType:blob.type};
  });
  assert.ok(result.ink>100,'Print watermark is actually drawn from the deployed logo');
  assert.ok(result.pdfPages>=2,'PDF worker builds work plus statistics report');
  assert.equal(result.reportLogo,true,'PDF report embeds its print logo');
  assert.equal(result.pdfType,'application/pdf');
  assert.ok(requests.some(path=>path.startsWith(base+'assets/pdf.worker-')&&!path.includes('pdf.worker.min-')),'PDF export worker loaded');
  assert.deepEqual(errors,[],'No browser runtime errors');
  assert.deepEqual(failures,[],'All app/runtime requests resolve only within the project subdirectory');
  console.log('GitHub Pages: built project-subpath app, real PDF sample/calibration, SIMD/PDF workers, UI logos, watermark and exported report logo passed.');
} finally {
  await browser.close(); await new Promise(resolve => server.close(resolve));
}
