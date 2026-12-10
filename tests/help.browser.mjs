import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
try {
  for(const [width,height] of [[1440,900],[768,1024],[390,844],[844,390],[320,640]]) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:width<1000,isMobile:width<500});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(server.resolvedUrls.local[0]);
    const trigger=page.getByRole('button',{name:'Guide',exact:true});await trigger.click();
    const dialog=page.getByRole('dialog',{name:'ChilliMark',exact:true});await dialog.waitFor();
    const guide=dialog.getByRole('tab',{name:'Guide',exact:true});
    const about=dialog.getByRole('tab',{name:'About',exact:true});
    const guidePanel=dialog.getByRole('tabpanel',{name:'Guide',exact:true});
    const aboutPanel=dialog.getByRole('tabpanel',{name:'About',exact:true});
    assert.equal(await guide.getAttribute('aria-selected'),'true');
    assert.equal(await about.getAttribute('tabindex'),'-1');
    assert.equal(await guidePanel.locator('li').count(),6);
    assert.equal(await guidePanel.getByText(/QR codes|v2\.7/).count(),0,'Product details belong in About');
    const bounds=await dialog.boundingBox();
    await about.click();
    assert.equal(await guidePanel.isVisible(),false);assert.equal(await aboutPanel.isVisible(),true);
    await aboutPanel.getByText('v2.7 Birdseye',{exact:true}).waitFor();
    await aboutPanel.getByRole('heading',{name:'Your files stay in your browser'}).waitFor();
    assert.match(await aboutPanel.innerText(),/not uploaded to a server or stored there/);
    assert.match(await aboutPanel.innerText(),/not saved between visits/);
    assert.match(await aboutPanel.innerText(),/before refreshing or closing/);
    assert.equal(await dialog.getByRole('tabpanel').count(),1,'Only selected tab is exposed');
    assert.equal(Math.round((await dialog.boundingBox()).height),Math.round(bounds.height),'Switching tabs keeps the dialog steady');
    if(width===390)await page.screenshot({path:'/tmp/chillimark-about-mobile.png'});
    await about.focus();
    for(const [key,name] of [['ArrowLeft','Guide'],['End','About'],['Home','Guide'],['ArrowLeft','About'],['ArrowRight','Guide']]) {
      await page.keyboard.press(key);
      const tab=dialog.getByRole('tab',{name,exact:true});
      assert.equal(await tab.getAttribute('aria-selected'),'true');
      assert.equal(await tab.evaluate(el=>el===document.activeElement),true,'Keyboard selection moves focus');
    }
    for(const control of [guide,about,dialog.getByRole('button',{name:'Close guide'}),dialog.getByRole('button',{name:'Got it'})]) {
      const box=await control.boundingBox();
      assert.ok(box&&box.y>=0&&box.y+box.height<=height+1,'Tabs and close actions remain visible on short screens');
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Help does not overflow horizontally');
    if(width===390)await page.screenshot({path:'/tmp/chillimark-guide-mobile.png'});
    await dialog.getByRole('button',{name:'Got it'}).focus();await page.keyboard.press('Tab');
    assert.equal(await dialog.getByRole('button',{name:'Close guide'}).evaluate(el=>el===document.activeElement),true,'Tab wraps within dialog');
    await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
    assert.equal(await trigger.evaluate(el=>el===document.activeElement),true,'Closing restores focus');
    await trigger.click();await about.click();await dialog.getByRole('button',{name:'Got it'}).click();
    await trigger.click();assert.equal(await guide.getAttribute('aria-selected'),'true','Reopening starts on instructions');
    await dialog.getByRole('button',{name:'Close guide'}).click();
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('Help tabs: Guide/About content, privacy wording, keyboard navigation, focus, stable layout and visible close controls at five desktop/mobile/short-screen sizes passed.');
}finally{await browser.close();await server.close();}
