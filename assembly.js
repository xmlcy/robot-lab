import {Vector3,Box3,MathUtils} from './vendor/three.module.js';
import {layouts,labels} from './modules.js';

// Each entry references a complete group in the physical layout, in assembly order.
// Offsets are in FBX coordinates. The two ends stay on their own side of the core.
const small = [[2,[0,19,0]], [3,[-38,0,0],'后'], [1,[38,0,0],'前'], [0,[17,39,0]]];
const paths = {
  biped:[[2,[41,0,0]], [3,[0,-25,0]], [1,[-47,49,0]], [0,[0,66,0]]],
  quadruped:[[1,[0,0,41],'前'], [3,[0,0,-41],'后'], [4,[0,0,-81],'后'],
    [0,[0,0,81],'前'], [2,[0,-25,0]]],
  compact:small, wheeled:small
};
export function sequence(kind){
  return paths[kind].map(([index,xyz,end])=>{
    const type=layouts[kind][index][0];
    return {index,type,offset:new Vector3(...xyz),name:(end?end+'端':'')+labels[type]};
  });
}

export function viewDirection(kind){
  if(kind==='quadruped')return new Vector3(1,.36,.28).normalize();
  if(kind==='biped')return new Vector3(.34,.16,1).normalize();
  return new Vector3(.27,.38,1).normalize();
}

// Traversing this one path backwards disassembles the robot for inspection.
export function pose(root,steps,spread){
  const progress=(1-spread)*steps.length;
  // The connector wraps around both controllers. Leave 25 units of axial
  // clearance on each end until the shell has risen to the socket height.
  const bridge=steps.at(-1).type==='connector';
  const remaining=spread*steps.length;
  const gap=bridge?25*MathUtils.smoothstep(remaining,0,.45):0;
  steps.forEach(({index,offset,type},i)=>{
    const amount=MathUtils.clamp(i+1-progress,0,1);
    const p=root.children[index].position.copy(offset).multiplyScalar(amount);
    if(bridge){
      if(type==='connector'){
        p.y=offset.y*MathUtils.smoothstep(remaining,.45,1);
      }else{
        p.z+=Math.sign(offset.z)*gap*(1-amount);
      }
    }
    if(type==='arms' && offset.y>0){
      // Lift clear of the waist before translating sideways.
      p.x*=amount*amount;
      p.y=offset.y*(1-(1-amount)**3);
    }
  });
}

// Fit both endpoints with the same camera direction. Keeping the expanded frame
// during intermediate steps avoids a moving target while the parts are docking.
function measure(root,direction,camera){
  const target=new Box3().setFromObject(root).getCenter(new Vector3());
  const right=new Vector3().crossVectors(camera.up,direction).normalize();
  const up=new Vector3().crossVectors(direction,right);
  const tan=Math.tan(MathUtils.degToRad(camera.fov/2));
  let distance=0;
  root.updateMatrixWorld(true);
  const point=new Vector3();
  root.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const {min,max}=mesh.geometry.boundingBox;
    for(const x of [min.x,max.x]) for(const y of [min.y,max.y]) for(const z of [min.z,max.z]){
      point.set(x,y,z).applyMatrix4(mesh.matrixWorld).sub(target);
      distance=Math.max(distance,point.dot(direction)+Math.max(
        Math.abs(point.dot(right))/(tan*camera.aspect*.88),Math.abs(point.dot(up))/(tan*.91)));
    }
  });
  return {target,distance:Math.max(2.8,distance)};
}

export function framing(root,steps,direction,camera){
  pose(root,steps,0);
  const closed=measure(root,direction,camera);
  pose(root,steps,1);
  const open=measure(root,direction,camera);
  pose(root,steps,0);
  return {direction,closed,open};
}
export function frameAt(camera,target,frame,steps,spread){
  const {closed,open,direction}=frame;
  const remaining=spread*steps.length;
  // Follow the last pair of legs in, then hold the camera still for the lift.
  const t=steps.at(-1).type==='connector'?
    .55*MathUtils.clamp(remaining/.45,0,1)+.45*MathUtils.clamp(remaining-1,0,1):
    Math.min(1,remaining);
  target.lerpVectors(closed.target,open.target,t);
  const distance=MathUtils.lerp(closed.distance,open.distance,t);
  camera.position.copy(target).addScaledVector(direction,distance);
  camera.lookAt(target);
}
