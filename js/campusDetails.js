import { Mesh, BoxGeometry, MeshStandardMaterial, InstancedMesh, Matrix4, Color, Group, CanvasTexture, PlaneGeometry, MeshBasicMaterial, Vector3, CylinderGeometry, SphereGeometry } from 'three';

// An 8 metre grid keeps the movement checks local, including on older CPUs.
function makeWorld(app, buildings) {
  const { campus, character: player } = app;
  const cells = new Map(), empty = [], all = [];
  const index = x => Math.floor(x / 8);
  const key = (i,j) => i * 4096 + j;
  const near = (x,z) => cells.get(key(index(x),index(z))) || empty;
  const add = item => {
    const c = item.type === 'circle'
      ? { ...item, x0:item.x-item.r, x1:item.x+item.r, z0:item.z-item.r, z1:item.z+item.r }
      : { ...item };
    c.y0 = c.y0 ?? -0.1;
    c.y1 = c.y1 ?? 5;
    all.push(c);
    for (let i=index(c.x0-.5); i<=index(c.x1+.5); i++) {
      for (let j=index(c.z0-.5); j<=index(c.z1+.5); j++) {
        const id=key(i,j);
        if (!cells.has(id)) cells.set(id,[]);
        cells.get(id).push(c);
      }
    }
  };
  function box(label,x0,x1,z0,z1,y0,y1) {
    add({type:'box',label,x0,x1,z0,z1,y0,y1});
  }
  // The coarse whole-building bounds are only for the old map fallback.
  for (const c of campus.grounds.colliders) add({label:'Outdoor obstacle',...c});
  for (const c of campus.interiorColliders) add({label:'Furniture',...c});
  for (const {group} of campus.buildings.values()) {
    for (const bounds of group.userData.walls || []) box('Wall',...bounds);
  }
  for (const x of [-3.7,3.7]) for (const z of [-23.3,-30.7])
    box('Stone pier',x-.8,x+.8,z-.8,z+.8,0,6);
  for (const x of [-3.4,3.4]) box('Porch',x-1,x+1,-18,-17.4,0,7);
  for (const x of [-4.15,4.15]) for (const z of [-21.45,-17.95])
    box('Porch',x-.25,x+.25,z-.45,z+.45,0,7);
  for (let x=-26;x<=26;x+=4) {
    if (Math.abs(x)<4) continue;
    for (const side of [-1,1]) {
      const p=x+side*1.68;
      box('Arcade',p-.34,p+.34,-22.65,-21.82,0,11.4);
    }
  }
  for (let x=47;x<=77;x+=3) if(x!==62) box('Column',x-.36,x+.36,-18.5,-17.7,0,10.5);
  for (const z of [40.2,47.8]) box('Foyer canopy',-42.74,-42.46,z-.14,z+.14,0,5.5);
  for (const x of [-70,-62]) box('Canopy column',x-.12,x+.12,-38.72,-38.48,0,4);
  for (const z of [-6,-2,2,6]) add({type:'circle',label:'Terrace table',x:-71,z,r:.56,y1:2.55});
  for(const x of [-76.85,-55.15]) box('Glass',x-.05,x+.05,-62,-42,0,26);
  box('Glass',-77,-55,-62,-61.8,0,26);
  box('Glass',-77,-67.1,-42.2,-41.9,0,26);
  box('Glass',-64.9,-55,-42.2,-41.9,0,26);
  box('Glass',-67.1,-64.9,-42.2,-41.9,3.25,26);
  for (const x of [-62.25,-59.75]) box('Lift shaft',x-.08,x+.08,-57.3,-54.7,0,26);
  box('Lift shaft',-62.3,-59.7,-57.3,-57.16,0,26);
  // Discrete rail sections follow the incline, leaving both landings open.
  for (const edge of app.graph.edges) {
    if (edge.type !== 'stairs') continue;
    const it=app.graph.node(edge.a).building==='IT', path=app.graph.edgePolyline(edge);
    for(let i=1;i<path.length;i++){
      const a=path[i-1], b=path[i], rise=b.y-a.y;
      if(Math.abs(rise)<.01) continue;
      const count=Math.ceil(Math.abs(b.z-a.z)/.48);
      for (const direction of [-1,1]) for (let j=0;j<count;j++){
        const x=a.x+direction*(it?.68:.94), t=.15+.7*(j+.5)/count;
        const y=a.y+rise*t, z=a.z+(b.z-a.z)*t;
        const half=Math.abs(b.z-a.z)/count*.35;
        box('Handrail',x-.04,x+.04,z-half,z+half,y-.1,y+1.05);
      }
    }
  }
  function floor(x,y,z) {
    for (const b of Object.values(buildings)) {
      const f=b.footprint;
      if (x<f.x0 || x>f.x1 || z<f.z0 || z>f.z1) continue;
      const k=Math.round((y-b.baseY)/b.floorH);
      const level=b.baseY+k*b.floorH;
      if(k<0 || k>=b.floors || Math.abs(level-y)>.24) continue;
      if (b.id==='IT' && ((x>-73.8&&x<-70.2&&z<-56.45&&z>-60.9) ||
          (x>-62.7&&x<-59.3&&z<-54.35&&z>-57.6))) continue;
      if (b.id==='TH' && x>70.8 && x<73.2 && z<-23 && z>-31) continue;
      if (b.id==='MB' && x>-32.16 && x<-29.84 && z<-36 && z>-44) continue;
      if (b.id==='MB' && k && z>-50 && !(x<-26.4 || x>26.4 || (x<-18.4 && z<-44))) continue;
      if (b.id==='AUX' && (k || !(z>=36&&x<-58.25 || x>=-62&&z<=40 || x>-58&&z<48))) continue;
      return level;
    }
    return null;
  }
  // A swept ray also catches thin glass, posts, lintels and desk tops.
  function clipCamera(eye, end) {
    const dx=end.x-eye.x, dy=end.y-eye.y, dz=end.z-eye.z;
    const distance=Math.hypot(dx,dy,dz);
    if (distance<.06) return;
    let limit=1;
    const axes=['x','y','z'];
    for (const b of all) {
      if (Math.min(eye.x,end.x)>b.x1+.16 || Math.max(eye.x,end.x)<b.x0-.16 ||
          Math.min(eye.z,end.z)>b.z1+.16 || Math.max(eye.z,end.z)<b.z0-.16) continue;
      let enter=0, exit=limit;
      for (const a of axes) {
        const d=end[a]-eye[a], low=b[a+'0']-.14-eye[a], high=b[a+'1']+.14-eye[a];
        if(Math.abs(d)<1e-7) { if(low>0||high<0) exit=-1; }
        else {
          enter=Math.max(enter,Math.min(low/d,high/d));
          exit=Math.min(exit,Math.max(low/d,high/d));
        }
        if(enter>exit) break;
      }
      if(enter<=exit && exit>0) limit=Math.min(limit, Math.max(0,enter-.06/distance));
    }
    if (limit<1) end.set(eye.x+dx*limit, eye.y+dy*limit, eye.z+dz*limit);
  }
  const blocked=(x,y,z)=>player._collisionNormal(near(x,z),x,y,z);
  function clear(a,b) {
    const n=Math.max(1,Math.ceil(a.distanceTo(b)/.12));
    for(let i=1;i<=n;i++){
      const t=i/n;
      if(blocked(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,a.z+(b.z-a.z)*t)) return false;
    }
    return true;
  }
  // If the player has walked away from a route, reconnect around obstacles.
  function detour(a,b) {
    if (Math.abs(a.y-b.y)>.24) return null;
    const start={p:a,i:0,j:0}, queue=[start], visited=new Set([0]);
    for(let head=0;head<queue.length && head<4400;head++){
      const v=queue[head];
      if(v.p.distanceTo(b)<1.4 && clear(v.p,b)){
        const path=[];
        for(let n=v;n.parent;n=n.parent) path.unshift(n.p);
        return path;
      }
      for(const [di,dj] of [[1,0],[-1,0],[0,-1],[0,1]]){
        const i=v.i+di,j=v.j+dj,id=key(i,j);
        if(visited.has(id)) continue;
        visited.add(id);
        const p=a.clone(); p.x+=i*.42; p.z+=j*.42;
        if(!clear(v.p,p)) continue;
        if(a.y>.12 && floor(p.x,a.y,p.z)==null) continue;
        queue.push({p,i,j,parent:v});
      }
    }
    return null;
  }
  function checkRoute(points) {
    for(let k=1;k<points.length;k++){
      const a=points[k-1].p,b=points[k].p;
      if(clear(a,b)) continue;
      const via=detour(a,b);
      if(!via){
        app.ui?.toast('Route blocked. Move to the open aisle and try again.');
        return false;
      }
      const steps=via.map(p=>({p,edge:null,type:'path',node:null,idx:null,treads:0}));
      points.splice(k,0,...steps);
      k+=steps.length;
    }
    return true;
  }
  return {near,all,box,blocked,floor,clipCamera,checkRoute};
}
// Low-cost architecture. Repeated parts share a mesh and material per zone.
// Coordinates are metres, with positive Z facing the main gate.
function createRooms(app, world, buildings, T) {
  const {campus}=app;
  const layers=[], unit=new T.BoxGeometry(1,1,1);
  const round=new T.CylinderGeometry(.5,.5,1,10);
  const leaf=new T.SphereGeometry(.5,8,5);
  const matte=new T.MeshStandardMaterial({roughness:.75});
  const glow=new T.MeshBasicMaterial({toneMapped:false});
  const glass=new T.MeshStandardMaterial({color:0x9fc4d7,transparent:true,opacity:.19,roughness:.14,depthWrite:false});
  const wood=0x693b25, oak=0x9c6944, chalk=0xf4e4c8, limestone=0xd6b58f, steel=0x30363b,
    gold=0xd9ae69, black=0x20262c, red=0x7a2130, green=0x234c40, warm=0xffedc0;
  const matrix=new T.Matrix4(), size=new T.Vector3();
  let layer, parts;
  function finish(){
    if(!parts) return;
    for(const [kind,rows] of parts) {
      const geo=kind==='round'?round:kind==='leaf'?leaf:unit;
      const mat=kind==='lit'?glow:kind==='glass'?glass:matte;
      const mesh=new T.InstancedMesh(geo,mat,rows.length);
      mesh.name=layer.name+' / '+kind;
      rows.forEach(([matrix,color],i)=>{
        mesh.setMatrixAt(i,matrix);
        if(kind!=='glass') mesh.setColorAt(i,new T.Color(color));
      });
      mesh.receiveShadow=mat===matte;
      mesh.computeBoundingSphere();
      layer.add(mesh);
    }
  }
  function zone(name,x,y,z,radius,parent=campus.root) {
    finish();
    layer=new T.Group();
    layer.name=name;
    parent.add(layer);
    layers.push({layer,x,y,z,radius});
    parts=new Map();
  }
  function part(color,x,y,z,w,h,d,kind='box',roll=0,yaw=0) {
    if(!parts.has(kind)) parts.set(kind,[]);
    if (roll) matrix.makeRotationZ(roll); else matrix.makeRotationY(yaw);
    matrix.scale(size.set(w,h,d)).setPosition(x,y,z);
    parts.get(kind).push([matrix.clone(),color]);
  }
  function solid(name,x,y,z,w,h,d) {
    world.box(name,x-w/2,x+w/2,z-d/2,z+d/2,y,y+h);
  }
  function board(title,subtitle,x,y,z,w,h,angle=0,style='heritage') {
    const canvas=document.createElement('canvas');
    canvas.width=512;
    canvas.height=Math.max(80,Math.min(280,Math.round(512*h/w)));
    const ctx=canvas.getContext('2d'),H=canvas.height;
    const light=style==='stone'||style==='lecture', blue=style==='tech'||style==='data';
    const bg=light?'#e8ddc5':blue?'#0b2138':style==='cafe'?'#563021':style==='gallery'?'#4f2024':'#182c36';
    const fg=light?'#272b32':'#fff8e7', accent=blue?'#63e2f4':light?'#865e38':'#dfb577';
    ctx.fillStyle=bg; ctx.fillRect(0,0,512,H);
    ctx.strokeStyle=accent;ctx.lineWidth=2;ctx.strokeRect(6,6,500,H-12);
    ctx.fillStyle=accent;ctx.fillRect(21,20,3,H-40);
    const small=Math.min(H*.15,22);
    ctx.textBaseline='middle';
    ctx.font='bold '+small+'px Arial';ctx.fillText('S M I U    /    '+subtitle,40,H*.29,blue?265:426);
    ctx.fillStyle=fg;
    ctx.font='bold '+Math.min(51,H*.34)+'px '+(style==='gallery'||style==='heritage'?'Georgia':'Arial');
    ctx.fillText(title,40,H*.63,blue?252:440);
    if(blue) {
      ctx.lineWidth=1.35;
      let previous=[];
      for(let i=0;i<5;i++){
        const next=[];
        for(let j=0;j<6;j++){
          const u=320+i*36,v=H*(.17+j*.13)+Math.sin(i*12+j)*H*.045;
          ctx.fillStyle=j%2?'#f9c570':accent;ctx.strokeStyle='#4482af';
          if(style==='data')ctx.fillRect(u,v,6+6*Math.sin(i*5+j),4);
          else {
            for(const [a,b] of previous) if(Math.abs(b-v)<H*.29){
              ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(u,v);ctx.stroke();
            }
            ctx.beginPath();ctx.arc(u,v,3,0,Math.PI*2);ctx.fill();
          }
          next.push([u,v]);
        }
        previous=next;
      }
    }
    const map=new T.CanvasTexture(canvas);map.colorSpace='srgb';map.anisotropy=2;
    const face=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map,toneMapped:false}));
    face.position.set(x,y,z);face.rotation.y=angle;face.name=title;layer.add(face);
  }
  function fern(x,y,z,s=1) {
    part(0x9d5537,x,y+.205*s,z,.5*s,.41*s,.5*s,'round');
    part(0xc88255,x,y+.4*s,z,.56*s,.075*s,.56*s,'round');
    for(let k=0;k<8;k++) {
      const a=k*Math.PI/4;
      part([0x375731,0x4d7537,0x78904b][k%3],x+.16*s*Math.cos(a),y+s*(.68+.12*(k%3)),z+.16*s*Math.sin(a),
        s*.21,s*(.64+.13*(k%3)),s*.21,'leaf',-.64*Math.cos(a));
    }
    solid('Planter',x,y,z,.49*s,.98*s,.49*s);
  }
  function lantern(x,y,z) {
    part(steel,x,y+.55,z,.04,1,.04);
    part(black,x,y+.25,z,.48,.065,.48);
    part(warm,x,y,z,.34,.44,.34,'lit');
    for(const dx of [-.19,.19]) for(const dz of [-.19,.19])
      part(steel,x+dx,y,z+dz,.034,.47,.034);
    part(gold,x,y-.25,z,.39,.06,.39);
    part(black,x,y-.34,z,.13,.14,.13,'round');
  }
  function arch(x,y,z,width,spring,band=.21) {
    const r=width/2;
    for(const s of [-1,1]) {
      const px=x+s*r;
      part(limestone,px,y+spring/2,z,band,spring,.36);
      for (const [a,w,h] of [[.18,1.7,.36],[.40,1.38,.1],[spring-.3,1.3,.11],[spring-.14,1.7,.2],[spring,1.9,.09]])
        part(chalk,px,y+a,z,band*w,h,.47);
    }
    for(let k=0;k<17;k++){
      const a=(k+.5)*Math.PI/17, rise=Math.sin(a);
      part(k%3===0?limestone:chalk,x+r*Math.cos(a),y+spring+r*rise,z,band*(k===8?1.35:1),r*.182,.4,'box',a);
    }
  }
  function shelf(x,y,z,w){
    solid('Bookcase',x,y,z,w,2.28,.44);
    part(wood,x,y+1.1,z-.14,w,2.2,.13);
    for(const s of [-1,1])part(wood,x+s*(w/2-.045),y+1.1,z,.09,2.2,.42);
    for(let i=0;i<6;i++){
      part(oak,x,y+.1+.42*i,z,w,.075,.48);
      if(i===5)break;
      for(let k=0;k<Math.floor((w-.25)/.098);k++){
        const h=.22+((i*19+k*7)%8)*.013;
        part([red,0xb89355,green,0x284260,0x986954,0xd9d3b4][(k+i*i)%6],x-w/2+.16+k*.098,y+.14+h/2+.42*i,z+.04,.088,h,.23);
      }
    }
  }
  function checker(cx,y,cz,n,m) {
    for(let i=0;i<n;i++) for(let j=0;j<m;j++){
      const x=cx+(i-(n-1)/2)*.78,z=cz+(j-(m-1)/2)*.78;
      part((i+j)%2?0x645d59:0xdfd1b8,x,y+.021,z,.768,.009,.768);
    }
  }
  function archedWindow(x,y,z,w) {
    part(wood,x,y+1.46,z,w,2.88,.09);
    part(0xb5cbbc,x,y+2.88,z+.03,w*.99,w*.88,.095,'leaf');
    for(const j of [-1,0,1])part(wood,x+w*.24*j,y+3.2,z+.095,.048,.64,.057);
    part(0xb5cbbc,x,y+1.46,z+.058,w-.14,2.7,.045);
    for(const s of [-.25,0,.25]) part(wood,x+w*s,y+1.46,z+.1,.043,2.78,.05);
    for(let j=0;j<5;j++)part(wood,x,y+.16+j*.65,z+.1,w,.051,.05);
    for(let k=0;k<13;k++) {
      const a=Math.PI*(k+.5)/13,r=w*.5;
      part(wood,x+r*Math.cos(a),y+2.9+r*Math.sin(a),z+.06,.11,r*.248,.11,'box',a);
    }
    part(chalk,x,y,z,w+.3,.14,.32);
  }
  function heritageBench(x,y,z){
    solid('Wooden bench',x,y,z,1.96,1.01,.58);
    for(let j=0;j<3;j++){
      part(oak,x,y+.46,z-.18+j*.18,1.94,.065,.17);
      part(wood,x,y+.65+j*.145,z-.26,1.94,.12,.065);
    }
    for(const dx of [-.78,.78]){
      part(steel,x+dx,y+.53,z-.26,.075,1,.065);
      part(steel,x+dx,y+.25,z+.19,.075,.49,.065);
      part(steel,x+dx,y+.65,z,.07,.06,.58);
    }
  }


  zone('Clock tower and courtyard',0,.6,-32,53);
  const m=buildings.MB.baseY;
  for(const x of [-20.1,20.1]){
    part(chalk,x,m+5.08,-28.52,31.3,.21,6.94);
    part(wood,x,m+4.9,-31.72,31.3,.22,.19);
    for(let j=-3;j<=3;j++)part(wood,x+j*4.6,m+4.92,-28.52,.18,.21,6.94);
  }
  for(const z of [-21.2,-26.8,-31]) {
    arch(0,m,z,5.1,2.79,.34);
    lantern(0,m+4.05,z);
    for(const side of [-1,1])solid('Stone pier',side*2.55,m,z,.45,3,.4);
  }
  for(let j=0;j<14;j++)part(wood,0,m+5.25,-17.9-j*.98,5.98,.18,.15);
  checker(0,m,-25.8,6,14);
  for(const side of [-1,1]){
    fern(side*2.05,m,-24.3);
    for(const x of [3,9,15,21]){
      const xx=x*side;
      for(let k=0;k<2;k++) {
        const y=m+k*5.4;
        part(k?0xa14b35:0xc99e73,xx,y+4.72,-49.48,6,.99,.5);
        arch(xx,y,-49,5.85,2.42,.34);
        part(0xa14b35,xx,y+5.1,-49,6,.47,.3);
        part(chalk,xx,y+5.33,-49,6,.14,.69);
        if(k){
          part(limestone,xx,y+.96,-48.91,5.4,.13,.16);
          for(let j=-7;j<=7;j++)part(chalk,xx+j*.34,y+.48,-48.92,.096,.91,.1);
        }
      }
      for(const offset of [-2.92,2.92])solid('Arcade',xx+offset,m,-49,.45,4.7,.5);
    }
    for(const x of [5.8,11.8,17.8])fern(side*x,m,-47.5,1.19);
  }
  for(const x of [-11,12])heritageBench(x,m,-47.65);
  // Warm offices, lit brass frames, museum lettering and classroom fittings.
  zone('Main Building east and west halls',0,m,-32,48);
  for(const [x,title] of [[-18,'Administration'],[18,'Jinnah Museum']]) {
    arch(x,m,-24.69,2.5,2.55);
    board(title,'MAIN BUILDING',x,m+3.23,-24.38,2.62,.74,0,'gallery');
  }
  board('Jinnah Museum','HERITAGE GALLERY',18,m+3.36,-31.38,5.15,1,0,'gallery');
  for(const x of [11.4,14.25,17.1,20,22.85,25.7]){
    part(gold,x,m+2.52,-31.33,1.42,.06,.12);
    part(warm,x,m+2.47,-31.33,1.32,.03,.08,'lit');
    part(gold,x,m+1.14,-31.44,.62,.095,.04);
  }
  archedWindow(-20,m+.42,-31.76,2.8);
  shelf(-8.6,m,-31.5,2.1);
  board('Admin Office','STUDENT SERVICES',-14,m+3.1,-31.64,3.55,.83);
  for (const z of [-33.6,-37,-42.6,-47.1])lantern(31,m+4.12,z);
  checker(31,m,-41,6,21);
  for(const x of [27.3,34.7])for(const z of [-33.6,-47.3])fern(x,m,z,1.18);
  for (const side of [-1,1]){
    for(const z of [-35.5,-42.2,-46.4]){
      const x=31+side*4.79;
      part(wood,x,m+2.04,z,.16,3.91,2.07);
      part(0xa3b9ae,x-side*.1,m+2.06,z,.048,3.57,1.84);
      for(const q of [-.56,0,.56])part(wood,x-side*.16,m+2.05,z+q,.075,3.57,.055);
      for(let j=0;j<6;j++)part(wood,x-side*.16,m+.4+j*.68,z,.075,.06,1.87);
    }
    part(oak,31+side*4.8,m+.25,-41,.19,.46,17.77);
    for(const z of [-34,-37.2,-43,-46])fern(31+side*3.7,m,z,.83);
  }
  arch(31,m,-48.6,4.5,2.8,.23);
  for(const x of [28.75,33.25])solid('East arch',x,m,-48.6,.27,3.3,.47);
  for(const z of [-37.6,-40,-42.4]){
    part(wood,-35.77,3.8+(z+38)*(-.42),z,.09,1.31,1.04);
    part(gold,-35.70,3.8+(z+38)*(-.42),z,.06,1.18,.92);
    part(0x57483a,-35.65,3.8+(z+38)*(-.42),z,.047,1,.81);
  }
  for(const side of [-1,1]){
    const x=-31+side*.94;
    part(wood,x,m+.63,-37.21,.17,1.26,.17);
    part(oak,x,m+1.39,-37.21,.26,.32,.26,'leaf');
    part(gold,x,m+1.22,-37.21,.2,.067,.2);
    part(wood,x,m+1.36,-37.37,.086,.62,.088);
  }
  for(const z of [-34.4,-46.7]) lantern(-31,m+4.12,z);
  for(const x of [-32.4,-29.6])fern(x,m,-46.35);
  // A balustrade encloses the open gallery beside the classroom landing.
  part(chalk,-22,5.89,-43.62,8,.22,.54);
  for(const x of [-24,-20]){
    arch(x,6,-43.51,3.92,2.62,.23);
    part(limestone,x,6.94,-43.52,3.93,.15,.25);
    for(let i=-5;i<=5;i++)part(chalk,x+i*.31,6.45,-43.52,.12,.89,.13);
  }
  solid('Gallery railing',-22,6,-43.47,8,1.06,.16);
  for(const x of [-25.96,-22,-18.04])solid('Gallery post',x,6,-43.49,.26,3.1,.24);
  for(const x of [-24.9,-19])fern(x,6,-49.18);
  lantern(-22,10.2,-46.4);
  zone('CR-A02 classroom',-22,6,-55,26);
  board('CR-A02','MAIN BUILDING   /   1F',-22,7.86,-59.38,4.2,1.06,0,'lecture');
  for(const x of [-27,-17])archedWindow(x,6.45,-59.75,2.15);
  for(const x of [-25,-19])for(const z of [-53.3,-57.4]){
    part(chalk,x,10.57,z,3.25,.095,.25);
    part(0xfff7e1,x,10.51,z,3.1,.035,.18,'lit');
  }
  part(steel,-22,10.31,-55,.55,.23,.48);
  part(steel,-22,10.77,-55,.06,.77,.06);

  const th=buildings.TH.baseY;
  zone('Talpur House',62,th,-27,39);
  for(const z of [-18.6,-21.33]){
    arch(62,th,z,3.9,2.88,.36);
    for(const s of [-1,1])solid('Sandstone column',62+s*1.95,th,z,.49,3,.43);
  }
  for(const x of [58.1,65.9])heritageBench(x,th,-21.63);
  for(const x of [59.45,64.55]) {
    for(const z of [-24.8,-28.5,-32.2]) {
      // The diagonal lab approach needs an open bay.
      if (x<60 && z===-24.8)continue;
      part(limestone,x,th+2.28,z,.44,4.56,.44);
      part(chalk,x,th+.21,z,.63,.42,.63);
      part(chalk,x,th+4.46,z,.79,.23,.79);
      solid('Veranda',x,th,z,.64,4.63,.64);
    }
  }
  checker(62,th,-27.8,5,14);
  for(const z of [-19.85,-24.6,-29.9,-33.4])lantern(62,th+3.68,z);
  for(const x of [58.8,65.2])fern(x,th,-20.21);
  for(const x of [48.7,52.1,55.5,58.9,65.5])archedWindow(x,th+.48,-35.76,2.06);
  for(const x of [49,52,55.2,58.4]){
    part(0x8a7a6c,x,th+.36,-32.92,1.82,.71,.82);
    part(steel,x,th+.82,-32.92,2,.053,.98);
    for(const d of [-.44,.44]){
      part(0xc9c0ac,x+d,th+.4,-32.494,.84,.63,.04);
      part(steel,x+d,th+.62,-32.46,.24,.026,.042);
    }
    part(0x9ca3a4,x-.72,th+1.06,-33.2,.045,.47,.045);
    part(0x9ca3a4,x-.72,th+1.29,-33.03,.05,.05,.34);
    for(let i=0;i<6;i++){
      const tx=x+.06+.118*i;
      part(0xc7e4ee,tx,th+.96,-32.64,.064,.23,.064,'round');
      part(i%2?0x218cba:0xbd7536,tx,th+.91,-32.6,.048,.109,.038);
    }
    part(steel,x+.36,th+.91,-32.64,.81,.035,.13);
  }
  board('Environmental Science Lab','TALPUR HOUSE',56.6,th+2.91,-35.49,4.95,.94,0,'stone');
  for(const x of [51,56.5])for(const z of [-32,-27]){
    part(chalk,x,th+3.95,z,3.4,.09,.29);
    part(0xfff7de,x,th+3.89,z,3.3,.036,.22,'lit');
  }
  const upstairs=th+buildings.TH.floorH;
  shelf(50.95,upstairs,-34.93,1.65);
  shelf(62.35,upstairs,-34.93,2.4);
  board('Faculty Rooms','TALPUR HOUSE   /   1F',57,upstairs+3.01,-35.36,3.35,.88);
  part(wood,55.6,upstairs+.43,-31.74,2.15,.83,.91);
  part(oak,55.6,upstairs+.89,-31.74,2.29,.11,1);
  solid('Desk',55.6,upstairs,-31.74,2.3,.95,1);
  part(gold,55,upstairs+1.17,-31.74,.036,.48,.036);
  part(green,55,upstairs+1.42,-31.74,.43,.18,.27,'leaf');
  for(const x of [68.6,75.32])fern(x,upstairs,-32.72,1.23);
  for(const x of [51.5,57,61])lantern(x,upstairs+3.64,-30.3);

  // Concrete IT Tower. Each floor is a separately culled set of instances.
  const levels=['IT Tower','Incubation Center','AI & CS Lab','Lecture Hall','Data Science Lab','Seminar Room'];
  const codes=['GROUND FLOOR','LEVEL 1','IT-201','IT-301','IT-401','IT-501'];
  for(let level=0;level<6;level++){
    const y=buildings.IT.baseY+buildings.IT.floorH*level;
    zone('IT Tower / '+codes[level],-66,y,-51,34);
    for(const x of [-75,-69,-63,-57]){
      part(0x8c8a82,x,y+3.64,-51,.38,.28,18.4);
      part(0xcfd1c9,x,y+3.42,-48,.16,.063,7);
      part(0xfffaec,x,y+3.36,-48,.143,.055,6.8,'lit');
      for(const z of [-45,-51,-56])part(steel,x,y+3.58,z,.032,.38,.038);
    }
    for(const z of [-45,-54.21]) {
      part(red,-66,y+3.38,z,20.6,.075,.084);
      part(steel,-66,y+3.58,z-.3,20.6,.12,.32);
    }
    for(const x of [-76.59,-55.41])for(const z of [-60.5,-55,-49.5,-44]){
      part(steel,x,y+1.95,z,.13,3.9,.125);
      part(steel,x,y+.83,z,.12,.09,5);
    }
    for(const x of [-62.24,-59.76]){
      part(steel,x,y+1.34,-54.62,.18,2.69,.14);
      part(0xc1b8a7,x,y+1.33,-54.51,.1,2.66,.09);
    }
    part(steel,-61,y+2.75,-54.61,2.67,.26,.17);
    board('Lift   '+(level||'G'),'IT TOWER',-61,y+3.07,-54.47,1.16,.49);
    part(black,-59.54,y+1.28,-54.68,.19,.46,.08);
    part(warm,-59.54,y+1.33,-54.625,.062,.069,.02,'lit');
    fern(-58.78,y,-54.86,1.13);
    board(level?'L '+level:'G','STAIRS',-74.63,y+1.74,-56.27,1.11,1.05,0,'stone');
    part(0xb9b6ad,-74.63,y+1.82,-56.4,1.53,3.67,.2);
    solid('Stair core',-74.63,y,-56.4,1.53,3.67,.2);
    // Glazed side partitions leave a broad center aisle on every route.
    for(const x of [-76,-64.95,-57.2]){
      const w=x===-76?1.49:x===-57.2?3.27:5.8;
      part(chalk,x,y+1.58,-54.13,w,3.17,.045,'glass');
      for(const s of [-1,1])part(black,x+s*w/2,y+1.65,-54.13,.07,3.3,.09);
      for(const h of [.11,1.14,3.21])part(steel,x,y+h,-54.13,w,.068,.088);
      solid('Glazed partition',x,y,-54.13,w,3.28,.085);
    }
    if(!level){
      part(0xaba89e,-68.7,y+1.86,-53.8,3.62,3.73,.34);
      solid('Directory',-68.7,y,-53.8,3.62,3.73,.34);
      board('SMIU IT Tower','CAMPUS DIRECTORY',-68.7,y+2.61,-53.61,3.22,1.07,0,'stone');
      board('Labs  2  /  4','LECTURE  3    •    SEMINAR  5',-68.7,y+1.43,-53.61,3.22,.87);
      fern(-70.91,y,-53.25);
    } else if (level===2||level===4) {
      board(levels[level],codes[level],-68.3,y+1.6,-52.742,4.12,1.52,0,level===2?'tech':'data');
      for (const o of campus.interiorColliders) {
        if (Math.abs(y-o.y0)>.02 || Math.abs(o.x1-o.x0-1.85)>.03) continue;
        const cx=(o.x1+o.x0)/2,cz=(o.z1+o.z0)/2;
        for(const side of [-.27,.28]){
          const sx=cx+side;
          part(0x182537,sx,y+1.056,cz-.126,.49,.267,.016);
          for(let line=0;line<6;line++){
            const len=.12+((line*37+Math.abs(cx)*9)%25)/100;
            part([0x97daff,0xe0ac6a,0x7bc3af][line%3],sx-.193+len/2,y+1.14-line*.032,cz-.115,len,.009,.006,'lit');
          }
        }
      }
    } else if(level===3) {
      board('Lecture Hall','IT-301',-73.5,y+1.59,-52.396,4.45,1.6,0,'lecture');
      part(black,-70,y+3.19,-47,.6,.24,.48);
      part(0x94dffc,-70,y+3.18,-47.25,.17,.13,.04,'lit');
    } else {
      board(levels[level],codes[level],-74.65,y+1.39,-52.49,2.71,1.17,0,level===1?'stone':'tech');
      if(level===1){
        part(oak,-59.8,y+.78,-44,2.1,.11,2.1,'round');
        part(black,-59.8,y+.38,-44,.26,.76,.26,'round');
        solid('Meeting table',-59.8,y,-44,2.1,.88,2.1);
        fern(-61.72,y,-43.32);
      } else {
        part(oak,-73.25,y+.78,-50.55,5,.15,1.38);
        for(const side of [-1,1]){
          part(steel,-73.25+side*1.84,y+.37,-50.55,.17,.74,1.17);
          for(let j=-1;j<=1;j++){
            const x=-73.25+j*1.51,z=-50.55+side*1.11;
            part(steel,x,y+.45,z,.59,.13,.56);
            part(black,x,y+.8,z+side*.23,.59,.74,.096);
            part(steel,x,y+.22,z,.09,.46,.09);
            solid('Seminar chair',x,y,z,.58,1.17,.56);
          }
        }
        solid('Seminar table',-73.25,y,-50.55,5,.88,1.38);
      }
    }
  }


  zone('Elevator cabin',-61,null,-56,21,campus.elevator.car);
  for(const x of [-1.02,1.02]){
    part(0xb4b4ae,x,1.3,.55,.052,2.57,.93);
    part(0xb8b3a9,x*.95,.96,-.36,.056,.053,1.25);
    part(warm,x*.6,2.55,0,.14,.035,1.74,'lit');
  }
  part(steel,0,.97,-1,2.02,.06,.05);
  part(steel,.785,1.33,-1.022,.33,1.67,.065);
  for(let k=0;k<6;k++)part(k===2?gold:chalk,.785,.88+k*.184,-.973,.091,.079,.026);
  board('G – 5','LIFT',.78,2,-.96,.38,.19);

  zone('Auxiliary Building',-53,.3,38,32);
  const a=buildings.AUX.baseY;
  board('Auxiliary Building','LIBRARY    /    AUDITORIUM',-52,a+3.22,40.47,5.31,1.03,0,'stone');
  for(const x of [-56.85,-47.4]){
    part(limestone,x,a+2.4,41.52,.68,4.79,.69);
    part(chalk,x,a+4.68,41.52,.93,.24,.96);
    solid('Foyer pier',x,a,41.52,.7,4.8,.7);
    fern(x,a,42.49);
  }
  for(const x of [-60.1,-56.2,-48.7])shelf(x,a,26.51,2.38);
  for(const x of [-55.93,-49.94])for(const z of [31.7,34.75]){
    part(oak,x,a+.78,z,1.52,.094,.81);
    for(const dx of [-.65,.65])part(wood,x+dx,a+.37,z,.095,.74,.68);
    solid('Study desk',x,a,z,1.52,.86,.81);
    part(steel,x,a+1.13,z-.1,.69,.42,.085);
    part(0x294c62,x,a+1.13,z-.045,.62,.34,.015);
    part(steel,x,a+.89,z-.1,.053,.25,.05);
    part(black,x,a+.84,z+.21,.44,.03,.15);
  }
  board('Library','READING HALL',-54,a+2.97,26.52,3.4,.86);
  for(const x of [-58.5,-54.5,-49.5])for(const z of [29,34.5,38.1]){
    part(steel,x,a+4.15,z,2.85,.084,.23);
    part(0xfff9ed,x,a+4.09,z,2.79,.05,.19,'lit');
  }
  zone('Sir Shahnawaz Bhutto Auditorium',-72,a,51,34);
  board('Sir Shahnawaz Bhutto Auditorium','SINDH MADRESSATUL ISLAM UNIVERSITY',-73,a+5.08,61.32,12.55,1.3,Math.PI,'stone');
  for (const x of [-82.6,-59.95]){
    for(let j=0;j<4;j++){
      part(black,x,a+4.49,39+j*6,.61,1.24,.58);
      part(gold,x,a+4.46,38.68+j*6,.33,.038,.019);
    }
  }
  for (const z of [40,45,50,55,59]){
    for(const q of [-1,1])part(steel,-71+q*6.1,a+9,z,12.45,.18,.2,'box',-q*.215);
    for(const x of [-78,-70,-64])lantern(x,a+7.24,z);
  }
  part(wood,-76.8,a+1.22,57.35,1.05,1.1,.72);
  part(oak,-76.8,a+1.82,57.35,1.14,.12,.82);
  for(const x of [-80,-65])fern(x,a,56.8,1.6);

  zone('Cafeteria',-56,.2,0,33);
  const cf=buildings.CAF.baseY;
  for(const [i,title] of ['Snacks','Meals','Beverages'].entries()){
    const z=(i-1)*3.68;
    board(title,'CAFETERIA',-61.24,cf+2.4,z,2.8,.75,Math.PI/2,'cafe');
    for(const dx of [-.97,.97])part(steel,-61.29,cf+3.48,z+dx,.036,1.45,.03);
    for(const k of [-1,0,1]){
      part(0xd9d3c8,-61.72,cf+1.11,z+k*.85,.52,.12,.67);
      part([0xd68a38,0x9b4930,0xe5bb59][i],-61.72,cf+1.2,z+k*.85,.4,.086,.56);
    }
  }
  for(const x of [-58,-52])for(const z of [-5,5]) lantern(x,cf+3.18,z);
  // Walk through the open west door, with a clear line of sight to the gate.
  zone('Gate security',12.5,0,63,30);
  part(0xdfd4be,12.5,.029,63,3.35,.058,3.1);
  for(const z of [61.56,64.44]){
    part(limestone,12.5,.52,z,3.26,1.04,.14);
    part(chalk,12.5,1.9,z,3.16,1.75,.08,'glass');
    for(const x of [10.95,12.5,14.05])part(steel,x,1.86,z,.078,1.88,.096);
    solid('Booth glazing',12.5,0,z,3.26,2.8,.14);
  }
  part(limestone,14.06,1.4,63,.12,2.8,2.9);
  solid('Booth wall',14.06,0,63,.12,2.8,2.9);
  for(const z of [61.95,64.05]){
    part(wood,10.94,1.4,z,.11,2.8,.77);
    solid('Booth door frame',10.94,0,z,.11,2.8,.77);
  }
  part(oak,12.83,.8,63.95,2.16,.1,.7);
  solid('Security desk',12.83,0,63.95,2.16,1.15,.7);
  for(const x of [11.86,13.8])part(steel,x,.42,63.95,.1,.73,.53);
  part(black,12.75,1.18,64,.93,.51,.07);
  part(steel,12.75,.97,64,.1,.37,.08);
  board('Gate camera','SECURITY',12.75,1.18,63.95,.85,.44,Math.PI,'tech');
  part(0xfff7e7,12.5,2.765,63,1.1,.04,.36,'lit');
  board('Security','MAIN GATE',12.5,2.62,61.43,1.73,.33,Math.PI);
  finish();
  // Only draw fine detail close to the camera. Preserve the campus silhouette.
  const interiors=[];
  for(const [id,record] of campus.buildings){
    const f=buildings[id].footprint;
    for(const obj of record.group.children)if(obj.userData.cutawayRole==='interior')
      interiors.push({obj,f});
  }
  return () => {
    const c=app.camera.position;
    for(const {layer,x,y,z,radius} of layers){
      layer.visible=(x-c.x)**2+(z-c.z)**2<radius*radius &&
        (y===null || (layer.name.startsWith('IT Tower / ')?Math.abs(c.y-y-1.65)<3.15:Math.abs(c.y-y)<17));
    }
    for(const {obj,f} of interiors){
      const dx=Math.max(0,f.x0-c.x,c.x-f.x1),dz=Math.max(0,f.z0-c.z,c.z-f.z1);
      obj.visible=app.state?.xray || dx*dx+dz*dz<42*42 || app.rig.mode==='drone' && c.y<58;
    }
  };
}
// Camera stops face the room, rather than looking back out of its doorway.
function installTour(app,world) {
  const views = [
    ['GATE','Main Gate',0,-1],
    ['GATE_PLAZA','Security booth',.75,1,11.55,62.16],
    ['MB_ENTRANCE','Clock Tower porch',0,-1],
    ['MB_COURTYARD','Central courtyard',.36,-1],
    ['ADMIN','Admin Office',.83,-.56,-18.43,-26.54],
    ['JINNAH_MUSEUM','Jinnah Museum',.94,-.31,12.6,-29.21],
    ['MB_WEST_HALL','West Stair Hall',0,-1,-31,-34.74],
    ['MB_STAIRS_1','First-floor landing',1,.47,-25.29,-46.22],
    ['CR_A02','CR-A02 classroom',0,-1,-22,-50.7],
    ['MB_EAST_HALL','East Hall',0,-1],
    ['TALPUR_HALL','Talpur entrance',0,1,62,-26.9],
    ['ENV_LAB','Environmental Science Lab',.26,-1],
    ['TALPUR_STAIRS_G','Talpur staircase',0,-1],
    ['FACULTY_ROOMS','Faculty Rooms',-.37,-1,57.62,-27.95],
    ['IT_LOBBY','IT Tower lobby',-.36,-1],
    ['IT_S0','IT stair core',-.23,-1,-72,-54.3],
    ['IT_LIFT_APPROACH_0','Lift landing',0,-1,-61,-51.8],
    ['IT_E0','Inside lift',0,1],
    ['INCUBATION','Incubation Center',-.29,1,-58.21,-49.5],
    ['IT_201','IT-201 · AI & CS Lab',.27,-1,-72,-43.16],
    ['IT_301','IT-301 · Lecture Hall',-.28,-1,-71.52,-43.21],
    ['IT_401','IT-401 · Data Science Lab',.26,-1,-72,-43.16],
    ['IT_501','IT-501 · Seminar Room',-.59,-1,-70.5,-46.2],
    ['AUX_FOYER','Auxiliary foyer',-.42,-1,-49.6,46.92],
    ['LIBRARY','Library',-.1,-1,-53.9,38.3],
    ['AUDITORIUM','Auditorium',-.16,1,-70,41.5],
    ['CAFETERIA','Cafeteria',-1,-.28,-50.4,2.35],
  ];
  const select=document.getElementById('exploreRoom');
  const note=document.getElementById('collisionNote');
  const bar=document.getElementById('tourBar');
  let current=0;
  const step=delta=>visit((current+delta+views.length)%views.length);
  document.getElementById('tourPrev').onclick=()=>step(-1);
  document.getElementById('tourNext').onclick=()=>step(1);
  document.getElementById('tourPhoto').onclick=()=>{
    app.capturePhoto=canvas=>savePostcard(canvas,views[current][1],current+1);
  };
  world.views=views;
  let hold=0;
  for(const [i,view] of views.entries()){
    const option=document.createElement('option');
    option.value=String(i);option.textContent=view[1];
    select.appendChild(option);
  }
  function visit(index) {
    const [id,title,x,z,px,pz]=views[index];
    const {character,rig}=app;
    app.setStart(id,true);
    const pos=character.position;
    if(px!=null&&!world.blocked(px,pos.y,pz)){
      pos.x=px;pos.z=pz;app.manualStartDirty=true;
    }
    if(id==='IT_E0')app.campus.elevator.car.position.y=pos.y;
    const heading=Math.atan2(x,z);
    character.yaw=heading;
    character.quat.setFromAxisAngle({x:0,y:1,z:0},heading);
    app.setCamera('first');
    rig.transition=null;rig.controls.enabled=false;
    rig.lookYaw=heading;rig.lookPitch=-.065;rig.followYaw=heading;
    app.camera.position.copy(pos);app.camera.position.y+=1.65;
    app.camera.lookAt(pos.x+x,pos.y+1.585,pos.z+z);
    if(!app.cleanView)app.toggleCleanView();
    select.value='';select.blur();
    current=index;
    bar.hidden=false;
    bar.style.setProperty('--progress',100*(index+1)/views.length+'%');
    document.getElementById('tourCount').textContent='SMIU  /  '+String(index+1).padStart(2,'0')+' of '+views.length;
    document.getElementById('tourTitle').textContent=title;
    note.textContent='Drag to look   ·   WASD to walk   ·   C for controls';
    note.hidden=false;hold=3.6;
  }
  world.visit=visit;
  select.addEventListener('change',()=>{if(select.value!=='')visit(Number(select.value))});
  world.contact=o=>{
    if(hold<.08||hold>.36)note.textContent=o.label+'  ·  blocked';
    hold=.35;note.hidden=false;
  };
  return dt=>{
    if(hold>0){hold-=dt;if(hold<=0)note.hidden=true}
    if(app.rig.mode==='third') {
      const eye=app.character.headPosition;
      app.character.object.visible=app.camera.position.distanceToSquared(eye)>.76;
    }
  };
}

export function installWalkthrough(app, buildings) {
  const T = { Mesh, BoxGeometry, MeshStandardMaterial, InstancedMesh, Matrix4, Color, Group, CanvasTexture, PlaneGeometry, MeshBasicMaterial, Vector3, CylinderGeometry, SphereGeometry };
  const world = makeWorld(app, buildings);
  const rooms = createRooms(app, world, buildings, T);
  const controls = installTour(app, world);
  world.update = dt => { rooms(); controls(dt); };
  return world;
}

// Copy only the requested frame. No continuous WebGL readback in Lite mode.
function savePostcard(frame,title,number) {
  const card=document.createElement('canvas');
  const w=card.width=1200, h=Math.round(w*frame.height/frame.width);
  card.height=h+156;
  const ctx=card.getContext('2d');
  ctx.fillStyle='#fbf4e6';
  ctx.fillRect(0,0,w,card.height);
  ctx.drawImage(frame,20,20,w-40,h);
  ctx.fillStyle='#772e32';
  ctx.font='bold 20px sans-serif';
  ctx.fillText('SMIU    /    KARACHI                                    CAMPUS COLLECTION     '+String(number).padStart(2,'0'),42,h+68);
  ctx.font='bold 44px Georgia, serif';
  ctx.fillStyle='#192f3f';
  ctx.fillText(title,40,h+122,965);
  ctx.strokeStyle='#ae8043';
  ctx.lineWidth=3;
  const x=w-95,y=h+87;
  for(const r of [47,53]){
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke();
  }
  ctx.font='bold 24px Georgia, serif';
  ctx.textAlign='center';
  ctx.fillStyle='#773137';
  ctx.fillText('SMIU',x,y+8);
  const link=document.createElement('a');
  link.href=card.toDataURL('image/jpeg',.92);
  link.download='SMIU-'+number+'-'+title.replace(/[^a-z0-9]+/gi,'-')+'.jpg';
  link.click();
}
