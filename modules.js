import * as THREE from './vendor/three.module.js';

// The last field of each GLB node name is its source FBX node index.
// Lists follow the original arm/leg branches, including the paired torso shells.
const head = [49,63,64,65,66,97,98,99,100];
const front = [20,23,25,26,41,43,44,45,46,47,60,61,
  50,81,82,102,103,117,118,129, 52,85,86,106,107,121,122,131];
const rear = [11,14,16,17,30,32,33,34,35,36,54,55,
  37,71,72,90,91,109,110,125, 39,75,76,94,95,113,114,127];

export const labels = {
  head:'交互头模块', arms:'双臂模块', 'arms-wheel':'双臂模块（带轮）',
  control:'运控模块', feet:'双足模块', connector:'中间连接件'
};

export const layouts = {
  biped: [
    ['head', [34,46,47,48,49,76,77,78,79]],
    ['arms', [11,14,16,17,24,26,27,28,29,30,31,32,43,44,
      37,64,65,85,86,105,106,127,144,145, 41,72,73,93,94,118,119,135,157,158]],
    ['control', [4]],
    ['feet', [5, 35,60,61,96,97,98,99,100,101,102,141,142,159,160,
      39,68,69,109,110,111,112,113,114,115,154,155,165,166]]
  ],
  quadruped: [
    ['feet', [17,30,32,50,51,54,55,92,93,94,95,96,97,98,101,102,103,104,105,106,107,154,155,165,166,176,177,182,183]],
    ['control', [6]],
    ['connector', [9,11,18,19,20,21]],
    ['control', [7]],
    ['feet', [14,26,28,42,43,46,47,74,75,76,77,78,79,80,83,84,85,86,87,88,89,136,137,147,148,168,169,174,175]]
  ],
  compact: [
    ['head', head],
    ['arms', [...front,137,138,139,140]],
    ['control', [7]],
    ['arms', [...rear,133,134,135,136]]
  ],
  wheeled: [
    ['head', head],
    ['arms-wheel', [...front,145,146,151,152,165,166,167,168,169,170,171,172]],
    ['control', [7]],
    ['arms-wheel', [...rear,133,134,139,140,157,158,159,160,161,162,163,164]]
  ]
};

const materials = new Map();
function finish(type, part) {
  const base = part.replace(/_\d+$/, '');
  let color = 0xbac7cf;
  if (type === 'control' || ['面罩','72431','装饰','踝关节','肘关节','侧摆关节','前后摆','72849','71917','后背圆环','71465','71467'].includes(base)) color = 0x393e49;
  if (type === 'head') color = base==='面罩' ? 0x171c24 : base.includes('耳_外壳') ? 0xc6cfd5 : 0x474d58;
  if (base.startsWith('内衬') || ['71993','72719','72245','72603','71287','71289','颜色'].includes(base)) color = 0x515963;
  if (['腹部指示灯','胸前三角','左耳_装饰','右耳_装饰','72225','72227','71339','71345'].includes(base)) color = 0xf39937;
  if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({
    color, metalness:0.24, roughness:color===0x171c24 ? .2 : .44, side:THREE.DoubleSide
  }));
  return materials.get(color);
}

export function groupModel(source, kind) {
  const byId = new Map();
  source.traverse(mesh => {
    if (!mesh.isMesh) return;
    const [, part, id] = (mesh.userData.name || mesh.name).split('|');
    if (!id || byId.has(+id)) throw new Error('Invalid FBX node: '+mesh.name);
    byId.set(+id, {mesh,part});
  });
  const root = new THREE.Group();
  for (const [type, ids] of layouts[kind]) {
    const group = new THREE.Group();
    group.name = type;
    for (const id of ids) {
      const entry = byId.get(id);
      if (!entry) throw new Error('Missing or reused node '+kind+' '+id);
      const {mesh,part} = entry;
      if ((type==='control') !== /^腹部(_\d+)?$/.test(part)) throw new Error('Control mismatch '+part);
      if (!mesh.geometry.hasAttribute('normal')) mesh.geometry.computeVertexNormals();
      mesh.material = finish(type, part);
      group.add(mesh);
      byId.delete(id);
    }
    root.add(group);
  }
  if (byId.size) throw new Error('Unassigned nodes '+[...byId.keys()]);
  return root;
}

// A preview shares the exact geometry of one assembly step. Only its pose changes.
export function previewOf(root, type) {
  const piece = root.children.find(child => child.name===type).clone();
  piece.position.set(0,0,0);
  if (type==='control') piece.rotation.x = Math.PI/2;
  if (type==='arms-wheel') piece.rotation.y = -Math.PI/2;
  const bounds = new THREE.Box3().setFromObject(piece);
  piece.position.sub(bounds.getCenter(new THREE.Vector3()));
  const frame = new THREE.Group();
  frame.add(piece);
  frame.scale.setScalar(2 / Math.max(...bounds.getSize(new THREE.Vector3()).toArray()));
  // A cylinder encloses the model at every yaw, including the wheel rims and soles.
  frame.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let radius = 0, height = 0;
  piece.traverse(mesh=>{
    if (!mesh.isMesh) return;
    const positions = mesh.geometry.attributes.position;
    for (let i=0;i<positions.count;i++) {
      v.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);
      radius = Math.max(radius,Math.hypot(v.x,v.z));
      height = Math.max(height,Math.abs(v.y));
    }
  });
  frame.userData = {radius,height};
  return frame;
}

export function framePreview(camera,root,aspect) {
  const {radius,height}=root.userData;
  const tilt=Math.abs(camera.position.y)/camera.position.length();
  const vertical=height*Math.sqrt(Math.max(0,1-tilt*tilt))+radius*tilt;
  const half=Math.max(vertical,radius/aspect)/.88;
  if(Math.abs(camera.top-half)<1e-6 && Math.abs(camera.right-half*aspect)<1e-6)return;
  camera.left=-half*aspect;
  camera.right=half*aspect;
  camera.top=half;
  camera.bottom=-half;
  camera.updateProjectionMatrix();
}
