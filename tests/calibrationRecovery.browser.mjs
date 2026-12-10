import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  for (const mode of [
    'warm-crash',
    'preview-crash',
    'bad-preview',
    'bad-box',
    'native-crash',
    'persistent-crash',
    'manual-after-failure',
  ].filter(mode=>!process.env.CALIBRATION_RECOVERY_CASE||mode===process.env.CALIBRATION_RECOVERY_CASE)) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch:mode==='manual-after-failure',isMobile:mode==='manual-after-failure',
    });
    await page.addInitScript((mode) => {
      window.requests = [];
      window.nativeRequests = [];
      window.calibrationWorkers = new Set();
      window.failures = 0;
      const NativeWorker = window.Worker;
      window.Worker = class extends NativeWorker {
        constructor(url, ...args) {
          super(url, ...args);
          this.calibration = String(url).includes('calibration.worker');
          if (this.calibration) window.calibrationWorkers.add(this);
        }
        postMessage(message, ...args) {
          if (this.calibration) {
            window.requests.push(message.action || 'native');
            const native = message.input && !message.params;
            if (native)
              window.nativeRequests.push({
                mode: message.mode,
                suggestion: !!message.suggestion,
              });
            const fail =
              mode === 'warm-crash'
                ? message.action === 'warm' && window.failures < 1
                : mode === 'preview-crash'
                  ? message.action === 'assist' && window.failures < 1
                  : native &&
                    window.failures <
                      ((mode === 'persistent-crash' || mode === 'manual-after-failure')
                        ? 2
                        : mode === 'native-crash'
                          ? 1
                          : 0);
            if (fail) {
              window.failures++;
              setTimeout(
                () =>
                  this.dispatchEvent(
                    new ErrorEvent('error', {
                      message: 'Injected calibration worker failure',
                      cancelable: true,
                    }),
                  ),
                0,
              );
              return;
            }
            if (mode === 'bad-preview' && message.action === 'assist')
              message = { ...message, preview: new Blob(['not an image']) };
            if (mode === 'bad-box' && message.suggestion)
              message = {
                ...message,
                suggestion: { ...message.suggestion, candidates: null },
              };
          }
          super.postMessage(message, ...args);
        }
        set onmessage(handler) {
          super.onmessage = (event) => {
            // Keep manual-area preservation measurable for recovery scenarios.
            if (
              this.calibration &&
              event.data.suggestion &&
              !event.data.image &&
              mode !== 'bad-box'
            )
              handler({ data: { type: 'ready' } });
            else handler(event);
          };
        }
        get onmessage() {
          return super.onmessage;
        }
        terminate() {
          window.calibrationWorkers.delete(this);
          super.terminate();
        }
      };
    }, mode);
    await page.goto(
      server.resolvedUrls.local[0] + 'tests/fixtures/calibrationPreview.html',
    );
    await page.waitForFunction(() => window.mountCalibration);
    await page.evaluate(() => window.mountCalibration('IGSample'));
    const canvas = page.getByLabel('Question area selection', { exact: true });
    await canvas.waitFor({ timeout: 60000 });
    if(mode==='preview-crash')await page.waitForFunction(()=>window.failures===1,null,{timeout:60000});
    if(mode==='bad-preview')await page.waitForFunction(()=>window.requests.includes('assist'),null,{timeout:60000});
    if (mode !== 'bad-box') {
      const b = await canvas.boundingBox();
      await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.3);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * 0.8, b.y + b.height * 0.85, {
        steps: 3,
      });
      await page.mouse.up();
    }
    assert.equal(await page.evaluate(() => window.nativeRequests.length), 0, 'Question-area drawing must not submit native preparation');
    await page.getByRole('button', {name:'Next: Select Box',exact:true}).click();
    if (mode === 'persistent-crash' || mode === 'manual-after-failure') {
      const alert = page.getByRole('alert');
      await alert.waitFor({ timeout: 120000 });
      assert.ok(
        (await alert.textContent()).includes(
          'Injected calibration worker failure',
        ),
      );
      assert.ok(
        !(await alert.textContent()).includes('orientation'),
        'Worker failure must not blame the scan',
      );
      assert.equal(
        await page.evaluate(() => window.nativeRequests.length),
        2,
        'Do not loop on a persistent crash',
      );
      if(mode==='manual-after-failure') {
        await page.getByRole('button',{name:'1. Question area',exact:true}).click();
        assert.equal(await page.getByRole('alert').count(),0,'Native failure must not cover the question-area editor');
        await page.getByLabel('Alignment settings',{exact:true}).click();
        await page.getByLabel('Alignment reference',{exact:true}).selectOption('skip');
        const c=page.getByLabel('Question area selection',{exact:true});await c.waitFor();
        const b=await c.boundingBox(),touch=await page.context().newCDPSession(page);
        for(const [type,x,y] of [['touchStart',b.x+b.width*.2,b.y+b.height*.3],['touchMove',b.x+b.width*.8,b.y+b.height*.85],['touchEnd',0,0]])await touch.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
        assert.equal(await page.evaluate(()=>window.nativeRequests.length),2,'Changing alignment mode and drawing must not resubmit');
        assert.equal(await page.getByRole('heading',{name:'Select question area',exact:true}).isVisible(),true);
        await page.getByRole('button',{name:'Next: Select Box',exact:true}).click();
      } else {
        await page.getByRole('button', { name: 'Retry preparation', exact: true }).click();
      }
    }
    await page.waitForFunction(
      () => window.calibrationParams.templateDataUrl,
      null,
      { timeout: 120000 },
    );
    assert.equal(
      await page.getByRole('alert').count(),
      0,
      'Optional failures cannot block native calibration',
    );
    const state = await page.evaluate(() => ({
      params: window.calibrationParams,
      requests: window.nativeRequests,
      workers: window.calibrationWorkers.size,
    }));
    assert.equal(state.workers, 1, 'Only one live runtime');
    assert.ok(
      state.requests.every((r,index) => r.mode === (mode==='manual-after-failure'&&index===2?'skip':'contour')),
      'Recovery must preserve default contour alignment',
    );
    if (mode === 'warm-crash')
      assert.equal(
        await page.evaluate(() => window.requests.includes('assist')),
        false,
        'Do not restart optional recognition after warming failed',
      );
    if (mode === 'native-crash')
      assert.deepEqual(
        state.requests.map((r) => r.suggestion),
        [false, false],
      );
    if (mode !== 'bad-box') {
      const expected = await page.evaluate(() =>
        window.calibrationFixture.alignQuestionArea(
          { x1: 960, y1: 2052, x2: 3840, y2: 5814 },
          0,
        ),
      );
      // Original sample has a negligible deskew; actual converted dimensions still
      // identify the drawn region, rather than a late suggested grid.
      assert.ok(
        Math.abs(state.params.x1 - expected.x1) < 30 &&
          Math.abs(state.params.y1 - expected.y1) < 30,
        'Keep teacher selection through recovery',
      );
    }
    await page.evaluate(() => window.clearCalibration());
    assert.equal(await page.evaluate(() => window.calibrationWorkers.size), 0);
    await page.close();
    console.log('Calibration recovery: ' + mode + ' passed');
  }
} finally {
  await browser.close();
  await server.close();
}
