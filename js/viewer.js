"use strict";

// Each entry points to a deflated preview by bundle number, byte offset and length.
// Share requests between the main view and the thumbnails, including during a faction change.
const previews = new Map();
async function readPreview([number, offset, length]) {
  if (!previews.has(number)) {
    const category = document.body.dataset.collection;
    const request = fetch("data/" + category + "-" + number + ".bin")
      .then(response => {
        if (!response.ok) throw new Error("Preview unavailable: " + response.status);
        return response.arrayBuffer();
      })
      .catch(error => {
        previews.delete(number);
        throw error;
      });
    previews.set(number, request);
  }
  return new Uint8Array(await previews.get(number), offset, length);
}

// Keep the selected item in view without moving the surrounding page.
function revealSelection(item) {
  const list = document.getElementById("list");
  const area = list.getBoundingClientRect();
  const row = item.getBoundingClientRect();
  if (row.top < area.top) list.scrollTop += row.top - area.top;
  if (row.bottom > area.bottom) list.scrollTop += row.bottom - area.bottom;
}

const viewer = document.querySelector(".viewer");
const expand = document.getElementById("expand");
// Narrow screens can open the same categorized list as the desktop sidebar.
const browseModels = document.getElementById("browse-models");
const modelPanel = document.getElementById("model-panel");
const modelPreview = viewer.querySelector(".preview");
const compactViewer = matchMedia("(max-width: 965px)");

function setBrowsing(open) {
  viewer.classList.toggle("browsing", open);
  modelPreview.inert = open;
  browseModels.setAttribute("aria-expanded", String(open));
  browseModels.querySelector("span").textContent = open ? "Close" : "Browse";
  if (open) {
    const selected = modelPanel.querySelector('[aria-current="true"]');
    if (selected) {
      revealSelection(selected);
      selected.focus({ preventScroll: true });
    }
    if (typeof thumbnails === "function") thumbnails().catch(error);
  } else if (compactViewer.matches) {
    browseModels.focus({ preventScroll: true });
  }
}

browseModels.addEventListener("click", () => setBrowsing(!viewer.classList.contains("browsing")));
modelPanel.addEventListener("click", event => {
  if (compactViewer.matches && event.target.closest("button")) setBrowsing(false);
});
compactViewer.addEventListener("change", () => {
  if (viewer.classList.contains("browsing")) setBrowsing(false);
  const selected = modelPanel.querySelector('[aria-current="true"]');
  if (selected && !compactViewer.matches) revealSelection(selected);
});

function setExpanded(expanded) {
  viewer.classList.toggle("expanded", expanded);
  document.documentElement.classList.toggle("viewer-open", expanded);
  const siblings = document.querySelectorAll(".site-container > :not(main), main > :not(.viewer)");
  for (const element of siblings) element.inert = expanded;
  expand.setAttribute("aria-pressed", String(expanded));
  expand.title = expanded ? "Restore viewer" : "Expand viewer";
  expand.setAttribute("aria-label", expand.title);
  expand.focus({ preventScroll: true });
}
expand.addEventListener("click", () => setExpanded(!viewer.classList.contains("expanded")));
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  if (viewer.classList.contains("browsing")) setBrowsing(false);
  else if (viewer.classList.contains("expanded")) setExpanded(false);
});

// Comparison links can select a different model without a page reload.
for (const link of document.querySelectorAll(".example-pair a")) {
  link.addEventListener("click", event => {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      viewer.scrollIntoView({ block: "center" });
      canvas.focus({ preventScroll: true });
    }
  });
}

// Rotation is independent of an attachment's own animation.
const rotation = document.getElementById("rotate");
let rotationFrame = 0;
function stopRotation() {
  cancelAnimationFrame(rotationFrame);
  rotationFrame = 0;
  rotation.setAttribute("aria-pressed", "false");
}
rotation.addEventListener("click", () => {
  if (rotationFrame) return stopRotation();
  rotation.setAttribute("aria-pressed", "true");
  mark(-1);
  let last = performance.now();
  function step(now) {
    yaw += Math.min(64, now - last) * 0.00038;
    last = now;
    frame();
    rotationFrame = requestAnimationFrame(step);
  }
  rotationFrame = requestAnimationFrame(step);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopRotation();
});

// Downsample bright surfaces, then add a soft separable halo at half resolution.
let lightBlur;
function makeLightBlur(){
 const pass=gl.createProgram();
 for (const [type,code] of [[gl.VERTEX_SHADER,`#version 300 es
 out vec2 uv;
 void main(){
   vec2 corner=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
   uv=corner;gl_Position=vec4(corner*2.-1.,0.,1.);
 }`],[gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float;
 in vec2 uv;
 out vec4 frag;
 uniform sampler2D src;
 uniform int stage;
 uniform vec2 delta;
 vec3 bright(vec2 p){
   vec3 c=texture(src,p).rgb;
   float peak=max(c.r,max(c.g,c.b));
   return smoothstep(.54,.91,peak)*c;
 }
 void main(){
   if(stage==0){
     vec3 a=bright(uv+delta)+bright(uv-delta);
     vec3 b=bright(uv+vec2(delta.x,-delta.y))+bright(uv+vec2(-delta.x,delta.y));
     frag=vec4((a+b)*.25,1.);
   }else{
     vec3 sum=texture(src,uv).rgb*.162;
     sum+=(texture(src,uv+delta*1.43).rgb+texture(src,uv-delta*1.43).rgb)*.268;
     sum+=(texture(src,uv+delta*3.35).rgb+texture(src,uv-delta*3.35).rgb)*.119;
     sum+=(texture(src,uv+delta*5.29).rgb+texture(src,uv-delta*5.29).rgb)*.032;
     frag=vec4(sum*(stage==2?.82:1.),0.);
   }
 }`]]){
   const shader=gl.createShader(type);gl.shaderSource(shader,code);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader));
   gl.attachShader(pass,shader);gl.deleteShader(shader);
 }
 gl.linkProgram(pass);if(!gl.getProgramParameter(pass,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(pass));
 const loc=n=>gl.getUniformLocation(pass,n);
 const stage=loc('stage'),delta=loc('delta'),src=loc('src'),surface=gl.createFramebuffer(),vao=gl.createVertexArray();
 const sceneTex=gl.createTexture(),first=gl.createTexture(),last=gl.createTexture();
 let prevW=0,prevH=0;
 const allocate=(tex,w,h)=>{
   gl.bindTexture(gl.TEXTURE_2D,tex);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 };
 return ()=>{
   const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,hw=Math.ceil(w*.5),hh=Math.ceil(h*.5);
   if(!w||!h)return;
   gl.activeTexture(gl.TEXTURE3);
   if(w!==prevW||h!==prevH){
     allocate(sceneTex,w,h);allocate(first,hw,hh);allocate(last,hw,hh);prevW=w;prevH=h;
   }
   gl.bindTexture(gl.TEXTURE_2D,sceneTex);
   gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,w,h);
   gl.disable(gl.DEPTH_TEST);gl.useProgram(pass);gl.bindVertexArray(vao);
   gl.uniform1i(src,3);
   const step=(i,source,target,x,y)=>{
     gl.bindTexture(gl.TEXTURE_2D,source);
     gl.bindFramebuffer(gl.FRAMEBUFFER,target?surface:null);
     if(target)gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0);
     gl.viewport(0,0,target?hw:w,target?hh:h);
     gl.uniform1i(stage,i);gl.uniform2f(delta,x,y);
     gl.drawArrays(gl.TRIANGLES,0,3);
   };
   const k=Math.min(2,devicePixelRatio||1);
   step(0,sceneTex,first,.5/w,.5/h);
   step(1,first,last,k/hw,0);
   gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.ONE,gl.ONE,gl.ZERO,gl.ONE);
   step(2,last,null,0,k/hh);
   gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
   gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.activeTexture(gl.TEXTURE0);
   gl.useProgram(program);
 };
}
const drawUnderLights=paint;
paint=function(){
 drawUnderLights();
 if(gl&&nightMode&&(typeof pair==='undefined'?model?.show:pair[1]?.show)){
   if(!lightBlur)lightBlur=makeLightBlur();
   lightBlur();
 }
};

function resize(){
 const d=Math.min(2,devicePixelRatio||1);
 canvas.width=Math.max(1,Math.round(canvas.clientWidth*d));canvas.height=Math.max(1,Math.round(canvas.clientHeight*d));
 frame()
}
const clamp=(z,lo,hi)=>Math.min(hi,Math.max(lo,z));
function orbit(x,y){yaw-=x*.008;pitch=clamp(pitch+y*.008,.007,Math.PI/2);mark(-1);frame()}
function magnify(f){zoom=clamp(zoom*f,.50,3.3);frame()}
angles.forEach((b,i)=>b.onclick=()=>view(i));ctl[0].onclick=()=>magnify(1/1.18);ctl[1].onclick=()=>magnify(1.18);ctl[2].onclick=()=>view(0);
const pts=new Map(),distance=()=>{const [a,b]=Array.from(pts.values());return Math.hypot(a.x-b.x,a.y-b.y)};
canvas.onpointerdown=e=>{stopRotation();canvas.setPointerCapture(e.pointerId);pts.set(e.pointerId,{x:e.clientX,y:e.clientY})};
canvas.onpointermove=e=>{
 const prior=pts.get(e.pointerId);if(!prior)return;
 const d=pts.size==2?distance():0;
 pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
 if(pts.size===2&&d>1)magnify(distance()/d);else if(pts.size===1)orbit(e.clientX-prior.x,e.clientY-prior.y)
};
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>pts.delete(e.pointerId);
canvas.onwheel=e=>{e.preventDefault();magnify(Math.exp(-.0012*e.deltaY))};canvas.ondblclick=()=>view(0);
canvas.onkeydown=e=>{
 const arrows={ArrowLeft:[18,0],ArrowRight:[-18,0],ArrowUp:[0,15],ArrowDown:[0,-15]};
 if(arrows[e.key]){stopRotation();e.preventDefault();orbit(...arrows[e.key])}else if(e.key==='+'||e.key==='=')magnify(1.18);else if(e.key==='-')magnify(1/1.18);else if(e.key==='Home')view(0)
};
