import * as THREE from './vendor/three.module.js';
import {OrbitControls} from './vendor/OrbitControls.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {sequence,viewDirection,pose,framing,frameAt} from './assembly.js?v=e1-10';
import {groupModel,previewOf,framePreview} from './modules.js';

const $ = id => document.getElementById(id);
const shapes = {
  wheeled: ['小四轮','前后各一组双臂模块，每组带两个轮子。一个运控模块连接前后两组，交互头装在前端。'],
  biped: ['双足','肩胸和两臂组成双臂模块。运控模块装在胸部下方，与带腰的双足模块相连。'],
  quadruped: ['大四足','先装好前后两组运控模块和双足模块。最后从下方升起中间连接件，两端向内合拢。'],
  compact: ['小四足','前后两组双臂模块作为四足，中间装一个运控模块，前端装交互头。']
};
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const loader = new GLTFLoader();
const cache = new Map();
function model(key) {
  if (!cache.has(key)) {
    const pending = loader.loadAsync('./assets/'+key+'.glb?v=e1-10')
      .then(gltf=>groupModel(gltf.scene,key))
      .catch(error=>{cache.delete(key);throw error});
    cache.set(key,pending);
  }
  return cache.get(key);
}

function studio(camera,preview=false) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xf9fbff,0xb0bfd2,1.5));
  for (const [x,y,z,power] of [[4,7,5,2.5],[-4,3,-3,2.1],[-3,1,4,.65]]) {
    const light = new THREE.DirectionalLight(0xffffff,power);
    light.position.set(x,y,z);
    scene.add(light);
  }
  const renderer = new THREE.WebGLRenderer({antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  const controls = new OrbitControls(camera,renderer.domElement);
  // Leave unmodified wheel and vertical swipe gestures to page scrolling.
  renderer.domElement.style.touchAction='pan-y';
  renderer.domElement.addEventListener('wheel',event=>{
    if(!event.ctrlKey)event.stopImmediatePropagation();
  },{capture:true,passive:true});
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.autoRotateSpeed = .7;
  controls.enableZoom = !preview;
  return {scene,renderer,controls,camera};
}

const camera = new THREE.PerspectiveCamera(35,1,.01,120);
camera.position.set(3,2,6);
const {scene,renderer,controls} = studio(camera);
controls.minDistance=1.5;
controls.maxDistance=90;
controls.maxPolarAngle=Math.PI*.9;
$('canvas').append(renderer.domElement);
const grid = new THREE.GridHelper(12,32,0xc2c9d1,0xd6dae0);
grid.material.transparent = true;
grid.material.opacity = .24;
grid.position.y = -.015;
scene.add(grid);

let current,kind,loadTicket=0,animation=null,steps=[],frame,spread=0;
const play=$('play-assembly');
const below=$('play-below');
const slider=$('explode');
const stage=document.querySelector('.model-stage');
const status=$('assembly-status');
const rotate=$('rotate');
const ease=t=>THREE.MathUtils.smoothstep(t,0,1);

function buttons(text='播放组装演示'){
  play.querySelector('b').textContent=text;
  play.querySelector('span').textContent=animation&&!animation.paused?'Ⅱ':'▶';
  below.textContent=text;
}
function message(text,active=-1){
  $('viewlabel').textContent=shapes[kind][0]+' · '+text;
  status.textContent=text;
  $('assembly').classList.toggle('is-playing',active>=0);
  steps.forEach((step,i)=>{
    const chip=$('assembly').children[i*2];
    chip.classList.toggle('is-current',i===active);
    chip.classList.toggle('is-in',i<=active);
  });
}
function updateControls(){
  controls.enabled=!animation || Boolean(animation.paused);
  controls.autoRotate=!animation && rotate.getAttribute('aria-pressed')==='true';
  rotate.disabled=!!animation;
}
function stop(){
  animation=null;
  updateControls();
  buttons();
}
function showSpread(value,cameraSpread=value){
  spread=THREE.MathUtils.clamp(value,0,1);
  pose(current,steps,spread);
  frameAt(camera,controls.target,frame,steps,cameraSpread);
  grid.material.opacity=.24*Math.max(0,1-spread*steps.length);
  const percent=Math.round(spread*100);
  slider.value=percent;
  slider.style.setProperty('--fill',percent+'%');
  $('amount').textContent=percent+'%';
}
function reframe(direction=viewDirection(kind)){
  // Flush any pending orbit damping before taking over the camera.
  const damping=controls.enableDamping, auto=controls.autoRotate;
  controls.enableDamping=controls.autoRotate=false;
  controls.update();
  controls.enableDamping=damping;
  controls.autoRotate=auto;
  frame=framing(current,steps,direction,camera);
  showSpread(spread);
}
function resize(){
  const {clientWidth:w,clientHeight:h}=$('canvas');
  if(!w||!h)return;
  renderer.setSize(w,h);
  camera.aspect=w/h;
  camera.updateProjectionMatrix();
  if(current)reframe(camera.position.clone().sub(controls.target).normalize());
}
new ResizeObserver(resize).observe($('canvas'));
resize();

async function load(key){
  const ticket=++loadTicket;
  stop();
  if(current){
    pose(current,steps,0);
    scene.remove(current);
  }
  current=null;
  spread=0;
  kind=key;
  steps=sequence(key);
  updateVariant();
  document.querySelectorAll('[data-kind]').forEach(button=>{
    const chosen=button.dataset.kind===key;
    button.classList.toggle('active',chosen);
    button.setAttribute('aria-pressed',chosen);
  });
  $('description').textContent=shapes[key][1];
  $('assembly').innerHTML=steps.map(({type,name})=>
    '<span class="assembly-step"><span class="assembly-chip '+(type==='control'?'core':type)+'">'+name+'</span></span>'
  ).join('<i class="assembly-plus" aria-hidden="true">→</i>');
  message('三维模型');
  status.textContent='共 '+steps.length+' 步';
  slider.disabled=play.disabled=below.disabled=true;
  $('loading').hidden=false;
  $('loading').textContent='正在加载模型…';
  try{
    const root=await model(key);
    if(ticket!==loadTicket)return;
    root.scale.setScalar(1);
    root.position.set(0,0,0);
    const box=new THREE.Box3().setFromObject(root);
    const center=box.getCenter(new THREE.Vector3());
    const scale=3/Math.max(...box.getSize(new THREE.Vector3()).toArray());
    root.scale.setScalar(scale);
    root.position.set(-center.x,-box.min.y,-center.z).multiplyScalar(scale);
    scene.add(root);
    current=root;
    reframe();
    $('loading').hidden=true;
    slider.disabled=play.disabled=below.disabled=false;
  }catch(error){
    if(ticket===loadTicket)$('loading').textContent='模型加载失败，请重新选择形态。';
    console.error(error);
  }
}

function playAssembly(){
  if(!current)return;
  const rect=stage.getBoundingClientRect();
  if(rect.top<50 || rect.bottom>innerHeight){
    stage.scrollIntoView({behavior:reduced.matches?'instant':'smooth',block:'center'});
  }
  const now=performance.now();
  if(animation){
    if(animation.paused){
      animation.start+=now-animation.paused;
      animation.paused=0;
      reframe();
    }else{
      animation.paused=now;
    }
  }else{
    reframe();
    animation={start:now,paused:0,from:spread,opening:(1-spread)*steps.length*510,active:-2};
  }
  updateControls();
  buttons(animation.paused?'继续组装':'暂停组装');
  updateAssembly(now);
}
function updateAssembly(now){
  if(!animation||animation.paused)return;
  const {start,opening,from}=animation;
  const elapsed=Math.max(0,now-start);
  // Allow the final lift and the two-sided docking motion their own time.
  const last=steps.length-1;
  const extra=steps[last].type==='connector'?960:0;
  const time=elapsed-opening-480;
  let progress=time/1360;
  if(extra && time>last*1360){
    const finalTime=time-last*1360;
    progress=finalTime<1360+extra ? last+finalTime/(1360+extra) : (time-extra)/1360;
  }
  if(progress>=steps.length+.60){
    showSpread(0);
    stop();
    buttons('再看一次');
    message('组装完成');
    return;
  }
  const active=Math.max(-1,Math.floor(progress));
  if(active>=steps.length){
    const distance=extra ? .45 : 1;
    showSpread(0,distance*(1-ease((progress-steps.length)/.6))/steps.length);
  }else if(active<0){
    const t=opening?Math.min(1,elapsed/opening):1;
    const reverse=t*(1-from)*steps.length;
    const whole=Math.floor(reverse);
    const partial=reverse-whole;
    const duration=Math.min(1,(1-from)*steps.length-whole);
    showSpread(from+(whole+(duration>0?ease(partial/duration)*duration:0))/steps.length);
  }else{
    const phase=(progress-active-.07)/.8;
    const travel=steps[active].type==='connector'?THREE.MathUtils.clamp(phase,0,1):ease(phase);
    const value=1-(active+travel)/steps.length;
    showSpread(value,Math.max(value,1/steps.length));
  }
  if(animation.active!==active){
    animation.active=active;
    message(active<0?'展开模块':active>=steps.length?'组装完成':(active+1)+' / '+steps.length+'　'+steps[active].name,active);
  }
}
slider.addEventListener('input',()=>{
  if(!current)return;
  const value=Number(slider.value)/100;
  stop();
  rotate.setAttribute('aria-pressed','false');
  updateControls();
  const direction=camera.position.clone().sub(controls.target).normalize();
  if(frame.direction.distanceToSquared(direction)>1e-9)reframe(direction);
  showSpread(value);
  message(value===0?'三维模型':value===1?'全部展开':'展开 '+slider.value+'%');
});
$('reset').onclick=()=>{
  if(!current)return;
  rotate.setAttribute('aria-pressed','false');
  stop();
  spread=0;
  reframe();
  message('三维模型');
};
rotate.onclick=()=>{
  rotate.setAttribute('aria-pressed',rotate.getAttribute('aria-pressed')!=='true');
  updateControls();
};
play.onclick=below.onclick=playAssembly;


const cards=[...document.querySelectorAll('[data-module]')];
let preview,activeCard,pinned,previewTicket=0;
const previewCache=new Map();
function updateVariant(){
  const wheel=kind==='wheeled';
  const arms=document.querySelector('[data-module="arms"]');
  arms.querySelector('.module-preview-label b').textContent=wheel?'带轮双臂模块':'双臂模块';
  arms.querySelector('.module-card-note').textContent=wheel?'翻面查看带轮款':'小四轮使用带轮款';
  if(activeCard===arms)showPreview(arms);
}

function fitPreview(){
  const {host,root,camera,renderer}=preview;
  const w=host.clientWidth,h=host.clientHeight;
  if(!root||!w||!h)return;
  renderer.setSize(w,h,false);
  preview.aspect=w/h;
  framePreview(camera,root,w/h);
}

async function showPreview(card){
  const ticket=++previewTicket;
  const host=card.querySelector('.module-preview');
  const hint=host.querySelector('.preview-loading');
  const key=card.dataset.module;
  const type=key==='arms'&&kind==='wheeled'?'arms-wheel':key;
  const source=type==='control'?'quadruped':type==='arms-wheel'?'wheeled':'biped';
  hint.hidden=false;
  hint.textContent='正在加载…';
  try{
    if(!preview){
      const cam=new THREE.OrthographicCamera(-2,2,2,-2,.01,50);
      cam.position.set(2,1,5);
      preview=studio(cam,true);
      preview.observer=new ResizeObserver(fitPreview);
      preview.controls.addEventListener('start',()=>{preview.controls.autoRotate=false});
    }
    const view=preview;
    view.observer.disconnect();
    view.host=host;
    if(view.root)view.scene.remove(view.root);
    view.root=null;
    view.renderer.domElement.hidden=true;
    if(!previewCache.has(type)){
      const root=await model(source);
      if(ticket!==previewTicket)return;
      previewCache.set(type,previewOf(root,type));
    }
    if(ticket!==previewTicket)return;
    view.root=previewCache.get(type);
    view.scene.add(view.root);
    view.controls.autoRotate=false;
    view.controls.reset();
    view.camera.position.set(2.6,1.55,6);
    view.controls.update();
    view.controls.autoRotate=!reduced.matches;
    view.controls.autoRotateSpeed=.6;
    host.append(view.renderer.domElement);
    fitPreview();
    view.observer.observe(host);
    view.renderer.render(view.scene,view.camera);
    hint.hidden=true;
    view.renderer.domElement.hidden=false;
  }catch(error){
    if(ticket===previewTicket)hint.textContent='预览加载失败，请重试';
    console.error(error);
  }
}

function flip(card){
  if(activeCard===card)return;
  activeCard=card;
  for(const other of cards){
    other.classList.toggle('active',card===other);
    other.setAttribute('aria-pressed',card===other);
  }
  if(card)showPreview(card);
  else ++previewTicket;
}
for(const card of cards){
  let startPoint,dragged=false;
  card.setAttribute('aria-pressed','false');
  card.addEventListener('pointerenter',event=>{
    if(event.pointerType==='mouse'&&!pinned)flip(card);
  });
  card.addEventListener('pointerleave',event=>{
    if(event.pointerType==='mouse'&&!pinned&&activeCard===card&&!startPoint)flip(null);
  });
  card.addEventListener('pointerdown',event=>{
    startPoint=[event.clientX,event.clientY];dragged=false;
  },true);
  card.addEventListener('pointermove',event=>{
    if(startPoint&&Math.hypot(event.clientX-startPoint[0],event.clientY-startPoint[1])>4)dragged=true;
  });
  for(const evt of ['pointerup','pointercancel','lostpointercapture'])card.addEventListener(evt,()=>startPoint=null);
  card.addEventListener('click',event=>{
    startPoint=null;
    if(event.detail&&dragged)return;
    pinned=pinned===card?null:card;
    flip(pinned);
  });
}
document.addEventListener('pointerdown',event=>{
  if(!event.target.closest('[data-module]')){pinned=null;flip(null)}
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'){pinned=null;flip(null)}
});
document.querySelectorAll('[data-kind]').forEach(button=>button.onclick=()=>load(button.dataset.kind));
$('compare').onclick=()=>{
  const keys=Object.keys(shapes);
  load(keys[(keys.indexOf(kind)+1)%keys.length]);
  stage.scrollIntoView({block:'center'});
};

let onScreen=true;
new IntersectionObserver(([entry])=>onScreen=entry.isIntersecting).observe(stage);
function animate(time){
  requestAnimationFrame(animate);
  updateAssembly(time);
  if(onScreen){
    if(controls.enabled)controls.update();
    renderer.render(scene,camera);
  }
  if(activeCard&&preview?.root){
    preview.controls.update();
    framePreview(preview.camera,preview.root,preview.aspect);
    preview.renderer.render(preview.scene,preview.camera);
  }
}
load('biped');
requestAnimationFrame(animate);
