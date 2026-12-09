import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const source=await readFile(new URL('../src/utils/camera/batchCapture.ts',import.meta.url),'utf8');
const javascript=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText
 .replace(/^import .*?;\n/gm,'');
const dimensions=new WeakMap(),urls=new Map();
let draws=0,released=0,serial=0,lastCanvas;
const previous={document:globalThis.document,ImageCapture:globalThis.ImageCapture,create:URL.createObjectURL,revoke:URL.revokeObjectURL};
URL.createObjectURL=blob=>{const url=`blob:test-${++serial}`;urls.set(url,blob);return url;};
URL.revokeObjectURL=url=>urls.delete(url);
const photo=(width,height)=>{const blob=new Blob(['image'],{type:'image/jpeg'});dimensions.set(blob,{width,height});return blob;};
globalThis.document={createElement:name=>{
 assert.equal(name,'canvas');
 return lastCanvas={width:0,height:0,getContext:()=>({drawImage(){draws++;}})};
}};
globalThis.captureTestIO={
 canvasBlob:async canvas=>photo(canvas.width,canvas.height),
 readRaster:async url=>({...dimensions.get(urls.get(url)),release(){released++;}}),
};
const injected='const {canvasBlob,readRaster}=globalThis.captureTestIO;\n'+javascript;
const {configureCamera,photograph,captureResolutionError,collectedPage}=await import('data:text/javascript;base64,'+Buffer.from(injected).toString('base64'));
const track=(extra={})=>({readyState:'live',getSettings:()=>({width:1920,height:1080}),...extra});
try {
 const calls=[],constraints=[];
 const original=photo(4032,3024);
 globalThis.ImageCapture=class {
  async getPhotoCapabilities(){return {imageWidth:{max:4032},imageHeight:{max:3024},fillLightMode:['off','flash']};}
  async takePhoto(settings){calls.push(settings);return original;}
 };
 const focused=track({getCapabilities:()=>({focusMode:['manual','continuous'],exposureMode:['continuous'],whiteBalanceMode:['continuous']}),applyConstraints:async value=>constraints.push(value)});
 const setup=await configureCamera(focused);
 assert.equal(setup.source,'photo');assert.equal(setup.captureAvailable,true);assert.equal(setup.focusMode,'continuous');
 assert.deepEqual(constraints,[{advanced:[{focusMode:'continuous',exposureMode:'continuous',whiteBalanceMode:'continuous'}]}]);
 assert.equal(await photograph({},focused),original,'Return original compressed still, without downsampling/re-encoding');
 assert.deepEqual(calls,[{imageWidth:4032,imageHeight:3024,fillLightMode:'off'}]);
 assert.equal(draws,0,'Still photos must never use the video preview canvas');
 assert.equal(urls.size,0,'Photo validation must release URLs');
 const withoutFocus=track({getCapabilities:()=>({focusMode:['continuous']}),applyConstraints:async()=>{throw new Error('Driver refused focus');}});
 const optionalFocus=await configureCamera(withoutFocus);
 assert.equal(optionalFocus.captureAvailable,true);assert.equal(optionalFocus.focusMode,'camera-default');assert.match(optionalFocus.warnings[0],/could not be adjusted/);
 globalThis.ImageCapture=class {async takePhoto(){throw new Error('Sensor failed');}};
 await assert.rejects(photograph({readyState:2,videoWidth:3840,videoHeight:2160},track()),/Full-resolution photo capture failed.*Sensor failed.*No preview frame was substituted/);
 assert.equal(draws,0,'A failed still must not silently use video');
 globalThis.ImageCapture=class {async takePhoto(){return photo(1280,960);}};
 await assert.rejects(photograph({},track()),/delivered only 1280 × 960 pixels/);
 assert.equal(urls.size,0);assert.equal(released,2,'Even inadequate photos must release decoded metadata');
 globalThis.ImageCapture=undefined;
 const low=await configureCamera(track());
 assert.equal(low.source,'video');assert.equal(low.captureAvailable,false);assert.match(low.warnings[0],/1920 × 1080/);
 await assert.rejects(photograph({readyState:2,videoWidth:1920,videoHeight:1080},track()),/enlarging this frame cannot recover/);
 assert.equal(draws,0,'Insufficient stream must fail before drawing/upscaling');
 const nativeVideo=track({getSettings:()=>({width:3840,height:2160})});
 const videoSetup=await configureCamera(nativeVideo);assert.equal(videoSetup.captureAvailable,true);assert.equal(videoSetup.source,'video');
 const frame=await photograph({readyState:2,videoWidth:3840,videoHeight:2160},nativeVideo);
 assert.deepEqual(dimensions.get(frame),{width:3840,height:2160});assert.equal(draws,1);assert.equal(lastCanvas.width,0);assert.equal(lastCanvas.height,0);
 const noTrackDimensions=track({getSettings:()=>({})});
 await photograph({readyState:2,videoWidth:3840,videoHeight:2160},noTrackDimensions);
 assert.equal(captureResolutionError(3840,2160),undefined,'Actual video metadata can supply dimensions when getSettings omits them');
 assert.ok(captureResolutionError(Infinity,2160));
 await assert.rejects(photograph({},track({readyState:'ended'})),/camera stopped/);
 const captured={image:photo(4800,6840),thumbnail:new Blob(),warnings:[]};
 const collected=collectedPage(captured,original);assert.equal(collected.original,original);
 assert.equal(Object.hasOwn(collectedPage(captured),'original'),false,'Legacy callers need not retain another original');
 console.log('Camera capture: maximum still resolution, continuous controls, explicit failures, actual pixel guards, native video dimensions, resource cleanup and retained originals passed.');
}finally{
 globalThis.document=previous.document;globalThis.ImageCapture=previous.ImageCapture;
 URL.createObjectURL=previous.create;URL.revokeObjectURL=previous.revoke;
 delete globalThis.captureTestIO;
}
