"use strict";

// Projection is orthographic, in metres. The source glTF's -Z is north.
const $ = id => document.getElementById(id);
const stage = $("stage"), canvas = $("terrain"), map = $("map");
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const mix = (a,b,t) => a+(b-a)*t;
const ease = t => t*t*(3-2*t);
const rad = Math.PI/180;
const basis = (angle,tilt) => {
  const a=Math.sin(angle), b=Math.cos(angle), c=Math.sin(tilt), d=Math.cos(tilt);
  return [[b,0,-a], [-a*c,d,-b*c], [a*d,c,b*d]];
};
let width=1, height=1, render, daylight=true, demo=false, diagram=false;
let angle=.30, tilt=.745, cx=0, cz=0, span=0, tracking=false;
let playing=false, trainAge=0, auto=false, labels=true, fly=null, lastTime=0, pending=0;
let ready=false, dragMode="orbit", centerY=0, wasMode="orbit";
const movement = new Set();
const motion=matchMedia('(prefers-reduced-motion: reduce)');
function pixelScale() { return Math.min(width,height*1.48)/span; }
function fit(yaw, pitch) {
  const a=Math.abs(Math.cos(yaw)), b=Math.abs(Math.sin(yaw));
  const wide=a*1080+b*860, tall=(a*860+b*1080)*Math.sin(pitch)+70*Math.cos(pitch);
  const margin=width<580?30:50;
  return Math.min(width,height*1.48)*Math.max(wide/(width-margin),tall/(height-margin));
}
function camera() {
  const [right,up,eye]=basis(angle,tilt);
  return {right,up,eye,center:[cx,centerY,cz],scale:pixelScale()};
}
async function buildMap() {
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true});
  if(!gl) throw Error("WebGL 2 is unavailable.");
  const packed=Uint8Array.fromBase64 ? Uint8Array.fromBase64(atropiaScene.data) :
    Uint8Array.from(atob(atropiaScene.data),ch=>ch.charCodeAt(0));
  const raw=await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
  const vertex=`#version 300 es
    layout(location=0) in vec3 point;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec3 tint;
    layout(location=3) in vec3 light;
    layout(location=4) in mat4 model;
    uniform vec3 right, up, eye, center;
    uniform vec3 sunRight, sunUp, sun;
    uniform vec2 scale;
    uniform float travel;
    uniform bool depthOnly;
    out vec3 N,albedo,glow,P,shadowPoint;
    void main(){
      P=(model*vec4(point,1.)).xyz;
      P.x-=travel;
      vec3 d=P-center;
      mat3 m=mat3(model);
      vec3 inv=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
      N=normalize(m*(normal/max(inv,vec3(.00001))));
      albedo=tint; glow=light;
      shadowPoint=vec3(dot(P,sunRight)/727.,dot(P,sunUp)/727.,-dot(P,sun)/820.);
      if(depthOnly) gl_Position=vec4(shadowPoint,1.);
      else gl_Position=vec4(dot(d,right)*scale.x,dot(d,up)*scale.y,-dot(d,eye)/1500.,1.);
    }`;
  const fragment=`#version 300 es
    precision highp float;
    precision highp sampler2DShadow;
    in vec3 N,albedo,glow,P,shadowPoint;
    uniform vec3 sun,eye;
    uniform sampler2DShadow depthMap;
    uniform bool depthOnly, dusk;
    uniform float travel;
    out vec4 result;
    void main(){
      if(travel>0. && P.x < -540.) discard;
      if(depthOnly){result=vec4(1.);return;}
      vec3 n=normalize(N);
      float nd=max(0.,dot(n,sun));
      vec3 coord=shadowPoint*.5+.5;
      coord.z-=.00008+(.0002*(1.-nd));
      float vis=texture(depthMap,coord);
      vec3 fill=normalize(vec3(.7,.26,-.5));
      float light=.64+.095*n.y+.35*nd*vis+.15*max(dot(n,fill),0.)-.105*(1.-vis);
      vec3 color=albedo*light*vec3(1.018,1.006,.98);
      color=mix(vec3(dot(color,vec3(.2126,.7152,.0722))),color,1.08);
      if(dusk){
        vec3 moon=color*vec3(.37,.475,.66);
        float rim=pow(1.-clamp(dot(n,eye),0.,1.),3.);
        moon+=rim*vec3(.032,.047,.066);
        vec3 lamps=pow(1.-exp(-3.2*pow(glow,vec3(2.2))),vec3(.455));
        color=moon*(1.-.68*max(lamps.x,max(lamps.y,lamps.z)))+lamps;
      }else color+=glow*.10;
      result=vec4(color,1.);
    }`;
  const program=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const u={};
  for(let i=0;i<gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);i++){
    const name=gl.getActiveUniform(program,i).name;
    u[name]=gl.getUniformLocation(program,name);
  }
  const src=gl.createBuffer(),indices=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,src);gl.bufferData(gl.ARRAY_BUFFER,raw,gl.STATIC_DRAW);
  const runs=atropiaScene.batches;
  const indexCount=runs.reduce((n,b)=>n+b[2],0);
  const flat=new Uint32Array(indexCount);
  let first=0;
  const objects=runs.map(([at,index,n,transforms,instances,layer,x,y,z,r])=>{
    const vao=gl.createVertexArray();gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);
    function attrib(k,size,type,stride,off) {
      gl.enableVertexAttribArray(k);
      gl.vertexAttribPointer(k,size,type,type!==gl.FLOAT,stride,off);
    }
    attrib(0,3,gl.FLOAT,24,at);
    attrib(1,3,gl.BYTE,24,at+12);
    attrib(2,3,gl.UNSIGNED_BYTE,24,at+16);
    attrib(3,3,gl.UNSIGNED_BYTE,24,at+20);
    for(let j=0;j<4;j++){
      attrib(4+j,4,gl.FLOAT,64,transforms+j*16);
      gl.vertexAttribDivisor(4+j,1);
    }
    flat.set(new Uint32Array(raw,index,n),first);
    const offset=first*4;first+=n;
    return {vao,offset,n,instances,layer,x,y,z,r};
  }).sort((a,b)=>a.layer-b.layer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,flat,gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  const [sr,su,sun]=basis(-.94,.91);
  gl.uniform3fv(u.sunRight,sr);gl.uniform3fv(u.sunUp,su);gl.uniform3fv(u.sun,sun);
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
  gl.clearColor(0,0,0,0);
  const size=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),width<600?2048:3072);
  function depthTexture(s){
    const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,s,s);
    for(const [property,value] of [[gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE],[gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,property,value);
    return tex;
  }
  const depth=depthTexture(size),dummy=depthTexture(1),target=gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0);
  gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Depth buffer incomplete');
  const draw=o=>{gl.bindVertexArray(o.vao);gl.drawElementsInstanced(gl.TRIANGLES,o.n,gl.UNSIGNED_INT,o.offset,o.instances)};
  let shadowLayout;
  return function(cam,travel){
    if(shadowLayout!==demo){
      gl.bindTexture(gl.TEXTURE_2D,dummy);gl.bindFramebuffer(gl.FRAMEBUFFER,target);
      gl.viewport(0,0,size,size);gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1i(u.depthOnly,1);gl.uniform1f(u.travel,0);
      gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.15,2);
      for(const o of objects)if(o.layer===0||(o.layer===2&&demo))draw(o);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindTexture(gl.TEXTURE_2D,depth);
      gl.uniform1i(u.depthOnly,0);shadowLayout=demo;
    }
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const {right,up,eye,center,scale}=cam;
    gl.uniform3fv(u.right,right);gl.uniform3fv(u.up,up);gl.uniform3fv(u.eye,eye);gl.uniform3fv(u.center,center);
    gl.uniform2f(u.scale,2*scale/width,2*scale/height);gl.uniform1i(u.dusk,+!daylight);
    gl.uniform1f(u.travel,0);
    for(const o of objects){
      if(o.layer===2&&!demo)continue;
      const offset=o.layer===1?travel:0;
      const x=o.x-offset-cx,y=o.y-centerY,z=o.z-cz;
      if(Math.abs(x*right[0]+z*right[2])>width/(2*scale)+o.r ||
         Math.abs(x*up[0]+y*up[1]+z*up[2])>height/(2*scale)+o.r || o.r*scale<.55)continue;
      if(offset)gl.uniform1f(u.travel,offset);
      draw(o);
      if(offset)gl.uniform1f(u.travel,0);
    }
  };
}
const overviewAngles=()=>width<height?[.085,1.08]:[.20,.745];
const points={
  overview:["District overview",0,0,0,"Select a label or choose a location to look closer. Example layout shows where buildings could go."],
  terrace:["Player terrace",-310,-210,337,"The southwest terrace has a 180 × 140 m main pad. Its southern extension adds another twelve 10 m grid squares.",-.21,.9],
  basin:["Enemy terrace",240,230,351,"Two adjoining pads form the northeast terrace. The east airstrip sits beside the fields to the north.",.23,.93],
  heights:["Qaya Heights",-454,190,120,"Families have added upper floors and shared decks to the container homes along the mountain road.",-.25,.51],
  bazaar:["Yeni Bazaar",190,-8,142,"Market stalls and flats line the road between the plateau airport and the coast. The clinic occupies a prefab trailer.",.31,.52],
  camp:["Sahil Camp",197,-312,119,"Three-storey dormitories, a prefab mess hall and a fire station serve the crews at Sahil Pier.",-.22,.58],
  airport:["Qaya Airport",-30,30,229,"The plateau has a shared 110 × 50 m apron. West Gate and Plateau bridges connect it to the far side of the gorge.",.23,.82],
  gorge:["Dry gorge",-168,4,252,"Steep banks and a bed of loose rock block ground vehicles. All traffic must use one of the four bridges.",-.44,.72],
  power:["Sahil Power",469,-355,156,"The district’s only generating station and its switchyard sit beyond the docks in the southeast corner.",-.65,.55],
  rail:["Qaya freight yard",-464,354,198,"A locomotive and four wagons head west from the platform, then return. The train runs as scenery.",-.21,.51],
  quay:["Duz Quay",402,-87,153,"Cranes and cargo stacks mark the north quay. The port has no export service yet.",.62,.49],
  pier:["Sahil Pier",351,-286,148,"The south pier handles oil storage. A short spur links the tank farm and refinery to the road from Sahil Camp.",-.37,.59],
  refinery:["Old ANOC refinery",431,-271,107,"The refinery has closed. Pipe racks still connect the idle columns to the tanks beside Sahil Pier.",-.38,.47],
  beacon:["Sahil light",489,-275,115,"The harbour beacon marks the coast between the refinery and the power station.",-.3,.45],
  weather:["Weather station",-483,276,129,"The weather mast stands along the winding road to the rail terminal.",.31,.66],
  shelf:["North shelf outpost",-215,293,101,"A short track leads from the north highway to the container homes above High Pass.",.38,.55],
  post:["West Gate outpost",-280,35,95,"A converted container and a crew trailer sit on the west bank south of the crossing.",.52,.56],
  high:["High Pass Bridge",-140,259,185,"The northern road crosses the gorge near the coal and scrap yards.",.3,.49],
  gate:["West Gate Bridge",-171,80,206,"The western approach runs from Qaya Heights to the airport plateau.",.26,.52],
  plateau:["Plateau Bridge",-26,-109,219,"The highway south of the airport connects to the farms on the southern bank.",1.13,.5],
  salt:["Salt Quay Bridge",275,-207,226,"The last bridge before the Caspian inlet carries the coastal road between the two ports.",1.31,.48]
};
let focus="overview";
const places=$("place");
function addGroup(title,entries) {
  const group=document.createElement('optgroup');group.label=title;
  for(const [key,label] of entries)group.append(new Option(label,key));
  places.append(group);
}
places.append(new Option(points.overview[0],"overview"));
addGroup("Around Qaya Pass",Object.entries(points).slice(1).map(([k,p])=>[k,p[0]]));
const groups={Base:"Starting areas",Airfield:"Airfields",Resource:"Resource plots",Construction:"Construction lots"};
for(const [category,heading] of Object.entries(groups)){
  const rows=atropiaScene.sites.filter(row=>row[0]===category);
  const details=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('div');
  summary.textContent=heading+' ('+rows.length+')';list.className='sites';details.append(summary,list);
  const options=[];
  for(const row of rows){
    const [,name,x,north,w,h,gate]=row;
    const key='site-'+atropiaScene.sites.indexOf(row);
    const label=name;
    const bearings={N:"north",E:"east",S:"south",W:"west"};
    const access=gate?' · '+[...gate].map(g=>bearings[g]).join(' and ')+(gate.length>1?' gates':' gate'):'';
    const coords='X '+x+' · Z '+north,dim=w+' × '+h+' m'+access;
    let info=coords+' · '+dim+'.';
    if(category==="Resource") info+=" The collection lane faces the first gate.";
    if(category==="Construction") info+=" Reserved for construction.";
    points[key]=[label,x,north,category==="Resource"?95:Math.max(94,Math.max(w,h)*1.6),info,.24,category==='Base'?.95:.71];
    options.push([key,label]);
    const btn=document.createElement("button");btn.type="button";btn.dataset.jump=key;
    for(const [i,text] of [label,coords,dim,'↗'].entries()){
      const el=document.createElement(i===0?'strong':'span');
      el.textContent=text;if(i===3)el.setAttribute('aria-hidden','true');btn.append(el);
    }
    list.append(btn);
  }
  addGroup(heading,options);
  $("siteGroups").append(details);
}

const pins=[];
for(const [key,dx,dy,caption,side] of [
  ['terrace',-1,1,'Player terrace','player'],['basin',1,-1,'Enemy terrace','enemy'],
  ['airport',-1,-1,'Qaya Airport'],['heights',-1,-1],['bazaar',1,-1],['camp',-1,1],
  ['rail',1,-1,'Freight yard'],['refinery',1,-1,'Old refinery'],['gorge',-1,1],['power',1,1],['quay',1,1],['pier',1,1],['shelf',-1,1],['post',1,1],['weather',-1,-1],['high',1,1,'High Pass'],['gate',1,-1,'West Gate'],['plateau',1,1,'Plateau'],['salt',-1,1,'Salt Quay']
]){
  const pin=document.createElement("button");pin.type="button";pin.className="pin";pin.textContent=caption||points[key][0];
  pin.dataset.jump=key;pin.dataset.side=side||'';
  pin.setAttribute('aria-label','Go to '+points[key][0]);
  $("pins").append(pin);
  const line=document.createElementNS('http://www.w3.org/2000/svg','line');
  const dot=document.createElementNS('http://www.w3.org/2000/svg','circle');dot.setAttribute('r','3.2');
  $("leaders").append(line,dot);
  pins.push({pin,key,dx,dy,line,dot,w:0,h:0});
}
function drawLabels(cam){
  const visible=labels&&!diagram;
  $("pins").hidden=!visible;
  $("leaders").style.display=visible?'':'none';
  if(!visible)return;
  const occupied=[[0,0,172,65],[width-74,0,width,78],[width-69,height-109,width,height],[0,height-64,104,height]];
  const limit=width<550?4:width<760?6:9;
  const close=span<480;
  let used=0;
  for(const e of pins){
    const {pin,key,line,dot,dx,dy}=e;
    const [,x,north]=points[key];
    const px=width*.5+((x-cx)*cam.right[0]+(-north-cz)*cam.right[2])*cam.scale;
    const py=height*.5-((x-cx)*cam.up[0]+(-north-cz)*cam.up[2]-centerY*cam.up[1])*cam.scale;
    if(!e.w){pin.hidden=false;e.w=pin.offsetWidth;e.h=pin.offsetHeight}
    const w=e.w,h=e.h;
    let show=used<limit&&px>7&&py>7&&px<width-7&&py<height-7&&!(key===focus&&close);
    if(span<180)show=false;
    let tx,ty;
    if(show){
      show=false;
      const len=width>780?36:12;
      for(const [sx,sy] of [[dx,dy],[dx,-dy],[-dx,dy],[-dx,-dy]]){
        tx=Math.round(px+sx*len-(sx<0?w:0));
        ty=Math.round(py+sy*(width>600?21:13)-(sy<0?h:0));
        if(tx<6||ty<6||tx+w>width-6||ty+h>height-6)continue;
        if(occupied.some(([l,t,r,b])=>l<tx+w+6&&r>tx-6&&t<ty+h+6&&b>ty-6))continue;
        occupied.push([tx,ty,tx+w,ty+h]);show=true;break;
      }
    }
    pin.hidden=!show;line.style.display=dot.style.display=show?'':'none';
    if(!show)continue;
    used++;
    pin.style.transform='translate('+tx+'px,'+ty+'px)';
    dot.setAttribute('cx',px);dot.setAttribute('cy',py);
    line.setAttribute('x1',px);line.setAttribute('y1',py);
    line.setAttribute('x2',tx+w/2);line.setAttribute('y2',ty+h/2);
  }
}

function press(id,value){$(id).setAttribute("aria-pressed",String(value))}
function setSpin(value){auto=value;press('spin',auto);request()}
function setDrag(mode){
  dragMode=mode;press("orbit",mode==="orbit");press("pan",mode==="pan");
  map.classList.toggle("panning",mode==="pan");
}
function cancelFlight(){fly=null;tracking=false;setSpin(false)}
function describe(key){
  const p=points[key];focus=key;places.value=key;
  $("focusTitle").textContent=p[0];$("focusInfo").textContent=p[4];
}
function jump(key,instant=false){
  if(!points[key])return;
  if(diagram){
    describe(key);
    framePlan(key);
    return;
  }
  cancelFlight();describe(key);
  const defaults=overviewAngles();
  const [,x,north,d,,yaw=defaults[0],pitch=defaults[1]]=points[key];
  const target=[x,-north,key==="gorge"?-10:key==="refinery"?9:["camp","heights","bazaar","power"].includes(key)?5:0,yaw,pitch,d||fit(yaw,pitch)];
  const start=[cx,cz,centerY,angle,tilt,span];
  start[3]=yaw+Math.atan2(Math.sin(angle-yaw),Math.cos(angle-yaw));
  if(instant||motion.matches||!ready)[cx,cz,centerY,angle,tilt,span]=target;
  else fly={start,target,time:performance.now()};
  tracking=!d;
  request();
}
function lookAt(key){
  if(!map.classList.contains("expanded"))map.scrollIntoView({block:"center",behavior:motion.matches?"instant":"smooth"});
  if(diagram&&ready)showDiagram(false);
  jump(key);(diagram?$("plan"):canvas).focus({preventScroll:true});
}
document.querySelectorAll("[data-jump]").forEach(b=>b.addEventListener("click",()=>lookAt(b.dataset.jump)));
places.addEventListener('change',()=>jump(places.value));
$("orbit").onclick=()=>setDrag('orbit');
$("pan").onclick=()=>setDrag('pan');
$("spin").onclick=()=>{fly=null;tracking=false;setSpin(!auto)};
$("night").onclick=()=>{daylight=!daylight;map.classList.toggle('dusk',!daylight);press('night',!daylight);request()};
$("labels").onclick=()=>{labels=!labels;press('labels',labels);request()};
$("layout").onclick=()=>{demo=!demo;press('layout',demo);request()};
$("north").onclick=()=>{
  cancelFlight();angle=0;tilt=Math.PI/2;
  if(span>740){cx=cz=centerY=0;span=fit(angle,tilt);tracking=true;describe("overview")}
  request();
};
$("rail").onclick=()=>{
  playing=!playing;press("rail",playing);
  $("rail").textContent=playing?"Pause train":"Run train";
  if(playing){
    if(focus!=="rail")lookAt("rail");
    if(trainAge===0)trainAge=6.25;
  }
  request();
};

let planX=0,planY=0,planZoom=1,planSite=null,viewSite="overview";
const marker=document.createElement('i'); marker.id="target";marker.hidden=true;$("plan").append(marker);
function planSize(){
  const img=$("plan").querySelector("img");
  const ratio=img.naturalWidth/img.naturalHeight||1080/860;
  const w=Math.min(width-18,(height-18)*ratio);
  return [w,w/ratio];
}
function framePlan(key){
  if(!points[key][3]) {centerPlan();return}
  const [,x,north,d]=points[key],[w,h]=planSize();
  planSite=key;
  planZoom=clamp(Math.min(1080*width/w,860*height/h)/Math.max(198,d*1.25),1.4,5);
  planX=-x*w*planZoom/1080;planY=north*h*planZoom/860;
  request();
}
function centerPlan(){
  planSite=null;planX=planY=0;planZoom=1;
  places.value="overview";$("focusTitle").textContent="Site plan";
  $("focusInfo").textContent="North is up. Choose a location above, or zoom in and drag to inspect the plots and road network.";
  request();
}
function drawPlan(){
  const img=$("plan").querySelector("img");
  const [baseWidth,baseHeight]=planSize();
  const w=baseWidth*planZoom,h=baseHeight*planZoom;
  planX=clamp(planX,-Math.max(0,(w-width)/2+18),Math.max(0,(w-width)/2+18));
  planY=clamp(planY,-Math.max(0,(h-height)/2+18),Math.max(0,(h-height)/2+18));
  marker.hidden=!planSite;
  if(planSite){
    const [,x,north]=points[planSite];
    // Frame the location instead of covering the name printed on the plan.
    const site=planSite.startsWith("site-")?atropiaScene.sites[Number(planSite.slice(5))]:null;
    const siteW=site?site[4]:68,siteH=site?site[5]:45;
    marker.style.width=clamp(siteW*w/1080+14,56,width*.55)+"px";
    marker.style.height=clamp(siteH*h/860+14,44,height*.48)+"px";
    marker.style.left=(width/2+planX+x*w/1080)+"px";
    marker.style.top=(height/2+planY-north*h/860)+"px";
  }
  img.style.width=w+"px";img.style.height=h+"px";
  img.style.transform="translate("+((width-w)/2+planX)+"px,"+((height-h)/2+planY)+"px)";
}
function showDiagram(value){
  if(value)viewSite=focus;
  diagram=value;map.classList.toggle("plan-mode",value);
  $("plan").hidden=!diagram;canvas.hidden=diagram;$("north").hidden=diagram;
  document.querySelector('.scale').hidden=diagram;
  press("terrainBtn",!diagram);press("planBtn",diagram);
  for(const id of ["orbit","spin","labels","night","layout","rail"])$(id).disabled=diagram;
  if(diagram){
    wasMode=dragMode;setDrag("pan");setSpin(false);centerPlan();
    if(viewSite!=="overview"){describe(viewSite);framePlan(viewSite)}
  } else {
    setDrag(wasMode);
    if(!planSite)jump("overview");else if(planSite!==viewSite)jump(planSite);
    else describe(viewSite);
  }
  request();
}
$("planBtn").onclick=()=>{if(!diagram)showDiagram(true)};
$("terrainBtn").onclick=()=>{if(diagram)showDiagram(false)};
$("plan").querySelector('img').onload=request;
function reset(){if(diagram)centerPlan();else{jump("overview");setDrag("orbit");if(playing){playing=false;press("rail",false);$("rail").textContent="Run train"}trainAge=0}}
$("reset").onclick=reset;
function expand(value){
  map.classList.toggle("expanded",value);document.documentElement.classList.toggle("map-open",value);
  document.querySelectorAll(".site-container > :not(main), main > :not(#map)").forEach(el=>el.inert=value);
  press("expand",value);$("expand").title=value?"Restore map":"Expand map";
  $("expand").setAttribute("aria-label",$("expand").title);
  $("expand").focus({preventScroll:true});
}
$("expand").onclick=()=>expand(!map.classList.contains("expanded"));
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&map.classList.contains("expanded"))expand(false)});

// Keep the ground point under the pointer fixed during pan and zoom.
function atGround(dx,dy,scale=pixelScale()){
  const a=Math.cos(angle),b=Math.sin(angle);
  const along=dy/Math.sin(tilt);
  return [(a*dx+b*along)/scale,(-b*dx+a*along)/scale];
}
function bounds(){cx=clamp(cx,-547,547);cz=clamp(cz,-437,437)}
function pan(x,y){
  if(diagram){planX+=x;planY+=y;request();return}
  const [dx,dz]=atGround(x,y);
  cx-=dx;cz-=dz;bounds();request();
}
function zoom(f,x=0,y=0){
  cancelFlight();
  if(diagram){
    const old=planZoom;planZoom=clamp(planZoom*f,1,9);
    planX=x+(planX-x)*planZoom/old;planY=y+(planY-y)*planZoom/old;
  }else{
    const old=span;span=clamp(old/f,28,Math.max(1550,fit(angle,tilt)*1.5));
    const [dx,dz]=atGround(x,y);
    cx+=dx*(old/span-1);cz+=dz*(old/span-1);bounds();
  }
  request();
}
$("zoomIn").onclick=()=>zoom(1.34);$("zoomOut").onclick=()=>zoom(1/1.34);
const pointers=new Map();
const distance=()=>{const [a,b]=Array.from(pointers.values());return Math.hypot(a.x-b.x,a.y-b.y)};
const center=()=>{const [a,b]=Array.from(pointers.values());return [(a.x+b.x)/2,(a.y+b.y)/2]};
function screen(x,y){const r=stage.getBoundingClientRect();return [x-r.left-width*.5,y-r.top-height*.5]}
for(const target of [canvas,$("plan")]){
  target.oncontextmenu=e=>e.preventDefault();
  target.onpointerdown=e=>{
    if(pointers.size>=2)return;
    cancelFlight();target.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,pan:e.button===2||e.button===1||e.shiftKey||dragMode==="pan"});
    if(!diagram)canvas.focus({preventScroll:true});
  };
  target.onpointermove=e=>{
    const a=pointers.get(e.pointerId);if(!a)return;
    const before=pointers.size===2?[distance(),...center()]:null;
    const dx=e.clientX-a.x,dy=e.clientY-a.y;
    a.x=e.clientX;a.y=e.clientY;
    if(before){
      const [d,x,y]=before,[u,v]=center();
      if(d>2)zoom(distance()/d,...screen(x,y));pan(u-x,v-y);
    }else if(a.pan||e.shiftKey)pan(dx,dy);
    else{angle-=dx*.007;tilt=clamp(tilt+dy*.006,12*rad,Math.PI/2);request()}
  };
  target.onpointerup=target.onpointercancel=target.onlostpointercapture=e=>pointers.delete(e.pointerId);
  target.addEventListener('wheel',e=>{
    e.preventDefault();
    zoom(Math.exp(clamp(-e.deltaY*(e.deltaMode===1?.032:.00145),-.6,.6)),...screen(e.clientX,e.clientY));
  },{passive:false});
  target.ondblclick=e=>zoom(1.7,...screen(e.clientX,e.clientY));
}
canvas.onkeydown=e=>{
  if(e.ctrlKey||e.altKey||e.metaKey)return;
  const k=e.key.toLowerCase();
  if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(k)){
    e.preventDefault();cancelFlight();movement.add(k);request();
  }else if(k==="home"){e.preventDefault();reset()}
  else if(k==="+"||k==="=")zoom(1.15);
  else if(k==="-")zoom(1/1.15);
};
document.addEventListener('keyup',e=>movement.delete(e.key.toLowerCase()));
canvas.onblur=()=>movement.clear();
$("plan").onkeydown=e=>{
  if(e.ctrlKey||e.altKey||e.metaKey)return;
  const arrows={ArrowLeft:[35,0],ArrowRight:[-35,0],ArrowDown:[0,-35],ArrowUp:[0,35]};
  if(arrows[e.key])pan(...arrows[e.key]);
  else if(["=","+"].includes(e.key))zoom(1.25);
  else if(e.key==="-")zoom(.8);
  else if(e.key==="Home")centerPlan();
  else return;
  e.preventDefault();
};
document.addEventListener("visibilitychange",()=>{movement.clear();lastTime=0;if(!document.hidden)request()});
function resize(){
  width=Math.max(1,stage.clientWidth);height=Math.max(1,stage.clientHeight);
  const ratio=Math.min(2,devicePixelRatio||1,2400/Math.max(width,height));
  canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
  if(tracking||!span){
    if(tilt<Math.PI/2)[angle,tilt]=overviewAngles();
    span=fit(angle,tilt);
  }
  if(diagram&&planSite)framePlan(planSite);
  pins.forEach(e=>e.w=0);request();
}
function request(){if(!pending)pending=requestAnimationFrame(drawFrame)}
function drawFrame(now){
  pending=0;
  const dt=lastTime?Math.min(.1,(now-lastTime)/1000):0;lastTime=now;
  if(diagram){$("trainStatus").hidden=true;drawPlan();drawLabels(null);return}
  if(!ready||document.hidden)return;
  if(fly){
    const f=ease(clamp((now-fly.time)/780,0,1)),{start:a,target:b}=fly;
    [cx,cz,centerY,angle,tilt,span]=a.map((num,i)=>i===5?Math.exp(mix(Math.log(num),Math.log(b[i]),f)):mix(num,b[i],f));
    if(f===1)fly=null;
  }
  if(movement.size){
    const k=name=>Number(movement.has(name));
    angle+=(k("arrowright")-k("arrowleft"))*dt*1.25;
    tilt=clamp(tilt+(k("arrowup")-k("arrowdown"))*dt,12*rad,Math.PI/2);
    pan((k("a")-k("d"))*dt*380,(k("w")-k("s"))*dt*380);
  }
  if(auto){angle+=dt*.24;if(focus==="overview")span=fit(angle,tilt)}
  if(playing)trainAge=(trainAge+dt)%57;
  const report=$("trainStatus"); report.hidden=focus!=="rail"||trainAge===0;
  if(!report.hidden){
    const phase=trainAge<7?"At the platform":trainAge<23?"Westbound":trainAge<41?"Off map · returns in "+Math.ceil(41-trainAge)+" s":"Returning to the yard";
    const message=playing?phase:"Paused · "+phase;
    if(report.textContent!==message)report.textContent=message;
  }
  const travel=150*ease(clamp((trainAge-7)/16,0,1)-clamp((trainAge-41)/16,0,1));
  const cam=camera();render(cam,travel);drawLabels(cam);
  const metres=[1,2,5,10,20,50,100,200,500].filter(m=>m*cam.scale<=Math.min(104,width*.23)).pop()||1;
  $("length").textContent=metres+" m";$("ruler").style.width=(metres*cam.scale)+"px";
  $("dial").setAttribute('transform','rotate('+(angle/rad)+' 24 24)');
  if(auto||playing||fly||movement.size)request();
}
resize();jump("overview",true);
new ResizeObserver(resize).observe(stage);
document.fonts?.ready.then(()=>{pins.forEach(e=>e.w=0);request()});
canvas.addEventListener("webglcontextlost",event=>{
  event.preventDefault();ready=false;$("loading").hidden=false;$("loading").textContent="Restoring the 3D map…";
});
canvas.addEventListener("webglcontextrestored",()=>init());
async function init(){
  try{
    render=await buildMap();ready=true;
    $("fallback").hidden=true;$("loading").hidden=true;request();
  }catch(e){
    console.warn(e);showDiagram(true);$("loading").hidden=true;
    $("terrainBtn").disabled=true;$("focusTitle").textContent="3D view unavailable";
    $("focusInfo").textContent="Drag and zoom the site plan, or use a browser with WebGL 2 enabled to explore in 3D.";
    $("plan").setAttribute("aria-label","Site plan. Drag to pan and use plus or minus to zoom.");
  }
}
init();
