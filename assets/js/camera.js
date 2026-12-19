// Camera is opt-in. Never queue a second frame while detection is running.
(async()=>{
  const base='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const {HandLandmarker,FilesetResolver}=await import(base+'/vision_bundle.mjs');
  const detector=await HandLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(base+'/wasm'),{
    baseOptions:{modelAssetPath:new URL('../models/hand_landmarker.task',self.location.href).href},runningMode:'VIDEO',numHands:1
  });
  const canvas=new OffscreenCanvas(640,480),ctx=canvas.getContext('2d');
  self.onmessage=({data:{bitmap,time}})=>{
    canvas.width=bitmap.width;canvas.height=bitmap.height;
    ctx.setTransform(-1,0,0,1,bitmap.width,0);
    ctx.drawImage(bitmap,0,0);bitmap.close();
    self.postMessage({points:detector.detectForVideo(canvas,time).landmarks[0]});
  };
  self.postMessage({ready:true});
})().catch(()=>self.postMessage({error:true}));
