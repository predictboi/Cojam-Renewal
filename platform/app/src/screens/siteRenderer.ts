import {box,lathe,letter,sphere,type Mesh} from './siteGeometry';

const vertex=`#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 normal;
layout(location=2) in mat4 model;
layout(location=6) in vec4 finish;
uniform vec3 camera;
out vec3 N,P;
out vec4 material;
out vec2 uv;
void main(){
  P=(model*vec4(pos,1.)).xyz;
  mat3 m=mat3(model);
  N=normalize(m*(normal/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]))));
  material=finish;
  uv=pos.xz;
  vec3 delta=P-vec3(0.,102.,15.);
  vec3 side=vec3(cos(camera.x),0.,-sin(camera.x));
  vec3 forward=vec3(-side.z*cos(camera.y),sin(camera.y),side.x*cos(camera.y));
  float w=1.-dot(delta,forward)/1250.;
  gl_Position=vec4(dot(side,delta)/290.,(dot(cross(forward,side),delta)+camera.z)/215.,-dot(delta,forward)/580.,w);
}`;
const fragment=`#version 300 es
precision highp float;
in vec3 N,P;
in vec4 material;
in vec2 uv;
uniform vec3 eye;
out vec4 outColor;
float band(float v,float start,float end,float blur){
  return smoothstep(start-blur,start+blur,v)*(1.-smoothstep(end-blur,end+blur,v));
}
vec3 studio(vec3 r){
  float h=r.y, x=r.x+.28*r.z;
  vec3 wall=mix(vec3(.37,.4,.46),vec3(.96,.97,1.),smoothstep(.02,.67,h));
  wall-=.22*band(x,-.42,.32,.22)*band(h,.29,.53,.12);
  wall+=.61*band(x,-.92,-.48,.065)*band(h,.01,.82,.04);
  wall+=.48*band(x,.38,.54,.026)*band(h,.0,.7,.06);
  wall-=.43*band(x,.70,.84,.043)*band(h,.0,.86,.12);
  wall+=.35*band(h,.67,.87,.045);
  vec3 ground=mix(vec3(.87,.86,.84),vec3(.16,.17,.21),smoothstep(.15,.98,-h));
  ground-=.52*band(x,.31,.58,.055)*band(h,-.87,-.19,.08);
  ground-=.39*band(x,-.88,-.72,.042);
  ground+=.28*band(x,-.32,.05,.11);
  ground-=band(x,-.65,-.26,.13)*.26;
  vec3 c=mix(ground,wall,smoothstep(-.14,.02,h));
  float horizon=h+.012*sin(23.*x)+.018*sin(7.*x)+.06*x;
  c=mix(c,vec3(.045,.05,.07),band(horizon,-.16,.022,.039));
  c+=.45*band(horizon,-.235,-.19,.018);
  return c;
}
void main(){
  if(material.w<0.){
    float d=dot(uv,uv);
    outColor=vec4(.085,.073,.065,-material.w*max(0.,exp(-4.5*d)-.012));
    return;
  }
  vec3 view=normalize(eye-P),n=normalize(N),ref=reflect(-view,n);
  vec3 light=normalize(vec3(-.55,.87,.65));
  float ndv=clamp(dot(n,view),0.,1.);
  float rim=pow(1.-ndv,3.);
  float ao=.52+.48*smoothstep(0.,18.,P.y);
  vec3 col;
  if(material.w>1.5){
    col=studio(ref);
    col=mix(col,vec3(.12,.135,.16),rim*.63);
    col+=.61*band(ref.x+.12*ref.z,.09,.14,.022)*band(ref.y,.08,.72,.035);
    col=mix(col,vec3(.8,.91,.24),.24*band(ref.y,-.59,-.38,.09)*pow(max(0.,cos(P.x*.062)),5.));
  }else{
    float diffuse=max(0.,dot(n,light));
    float glow=pow(max(dot(ref,light),0.),38.);
    float edge=pow(max(0.,dot(ref,normalize(vec3(.79,.57,-.52)))),9.);
    col=material.rgb*(.53+.43*diffuse+.19*n.y)+(.13+material.w*.57)*glow+
      vec3(.78,.85,1.)*(edge*.55+rim*.19);
    col+=material.w*.35*band(ref.y,.24,.49,.052)*band(ref.x,-.8,.25,.14);
  }
  outColor=vec4(col*ao,1.);
}`;

// Column-major rigid frames. Scale is applied only at the leaf mesh.
export type Frame=number[];
export const identity=[1,0,0,0,1,0,0,0,1,0,0,0];
export function frame(m:Frame,x:number,y:number,z:number,rx=0,ry=0,rz=0):Frame{
  const a=Math.cos(rx),b=Math.sin(rx),c=Math.cos(ry),d=Math.sin(ry),e=Math.cos(rz),f=Math.sin(rz);
  const p=[c*e+b*d*f,a*f,-d*e+b*c*f,-c*f+b*d*e,a*e,d*f+b*c*e,d*a,-b,c*a,x,y,z];
  const o:Frame=[];
  for(let i=0;i<12;i+=3)for(let r=0;r<3;r++)
    o.push(m[r]*p[i]+m[r+3]*p[i+1]+m[r+6]*p[i+2]+(i===9?m[9+r]:0));
  return o;
}

export function renderer(canvas:HTMLCanvasElement){
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true,powerPreference:'low-power'});
  if(!gl)return null;
  const program=gl.createProgram()!;
  for(const [kind,code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
    const shader=gl.createShader(kind)!;
    gl.shaderSource(shader,code);gl.compileShader(shader);gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const camera=gl.getUniformLocation(program,'camera'),eye=gl.getUniformLocation(program,'eye');
  const buffers:WebGLBuffer[]=[];
  function batch({vertices,indices}:Mesh,capacity=1){
    const vao=gl!.createVertexArray();
    gl!.bindVertexArray(vao);
    function buffer(target:number){
      const b=gl!.createBuffer()!;
      gl!.bindBuffer(target,b);
      buffers.push(b);
      return b;
    }
    buffer(gl!.ARRAY_BUFFER);
    gl!.bufferData(gl!.ARRAY_BUFFER,new Float32Array(vertices),gl!.STATIC_DRAW);
    for(let i=0;i<2;i++){
      gl!.enableVertexAttribArray(i);
      gl!.vertexAttribPointer(i,3,gl!.FLOAT,false,24,i*12);
    }
    buffer(gl!.ELEMENT_ARRAY_BUFFER);
    gl!.bufferData(gl!.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl!.STATIC_DRAW);
    const instances=buffer(gl!.ARRAY_BUFFER);
    for(let i=2;i<=6;i++){
      gl!.enableVertexAttribArray(i);
      gl!.vertexAttribPointer(i,4,gl!.FLOAT,false,80,(i-2)*16);
      gl!.vertexAttribDivisor(i,1);
    }
    const data=new Float32Array(capacity*20);
    gl!.bufferData(gl!.ARRAY_BUFFER,data.byteLength,gl!.DYNAMIC_DRAW);
    return {vao,instances,count:indices.length,data,used:0};
  }
  const shapes={
    ball:batch(sphere(),160),block:batch(box(),64),
    rod:batch(lathe([[0,-1],[1,-1],[1,1],[0,1]],6),224),
    hat:batch(lathe([[0,0],[.98,0],[1,.08],[.96,.42],[.84,.72],[.57,.91],[.3,.98],[0,1]],16),8),

    shadow:batch({vertices:[-1,0,-1,0,1,0,1,0,-1,0,1,0,1,0,1,0,1,0,-1,0,1,0,1,0],indices:[0,1,2,0,2,3]},40)
  };
  const batches=[...[0,1,2,3,4].map(i=>batch(letter(i))),...Object.values(shapes)];
  function draw(kind:'ball'|'block'|'rod'|'hat'|'shadow'|number,p:Frame,x:number,y:number,z:number,color:number,gloss=0){
    const shape=typeof kind==='number'?batches[kind]:shapes[kind];
    const i=shape.used;
    if(i===shape.data.length){
      const larger=new Float32Array(i*2);
      larger.set(shape.data);
      shape.data=larger;
      gl!.bindBuffer(gl!.ARRAY_BUFFER,shape.instances);
      gl!.bufferData(gl!.ARRAY_BUFFER,larger.byteLength,gl!.DYNAMIC_DRAW);
    }
    const a=shape.data;
    for(let k=0;k<3;k++){
      a[i+k]=p[k]*x;a[i+4+k]=p[3+k]*y;a[i+8+k]=p[6+k]*z;a[i+12+k]=p[9+k];
    }
    a[i+15]=1;
    a[i+16]=(color>>16)/255;a[i+17]=((color>>8)&255)/255;
    a[i+18]=(color&255)/255;a[i+19]=gloss;
    shape.used+=20;
  }
  gl.enable(gl.DEPTH_TEST);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  function render(yaw:number,pitch:number,shake:number){
    const g=gl!;
    g.viewport(0,0,canvas.width,canvas.height);
    g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);
    g.uniform3f(camera,yaw,pitch,shake);
    g.uniform3f(eye,1250*Math.sin(yaw)*Math.cos(pitch),102+1250*Math.sin(pitch),15+1250*Math.cos(yaw)*Math.cos(pitch));
    for(const b of batches){
      if(!b.used)continue;
      if(b===shapes.shadow){g.enable(g.BLEND);g.depthMask(false)}
      g.bindVertexArray(b.vao);
      g.bindBuffer(g.ARRAY_BUFFER,b.instances);
      g.bufferSubData(g.ARRAY_BUFFER,0,b.data,0,b.used);
      g.drawElementsInstanced(g.TRIANGLES,b.count,g.UNSIGNED_SHORT,0,b.used/20);
      b.used=0;
    }
    g.depthMask(true);g.disable(g.BLEND);
  }
  function dispose(){
    batches.forEach(b=>gl!.deleteVertexArray(b.vao));
    buffers.forEach(b=>gl!.deleteBuffer(b));
    gl!.deleteProgram(program);
  }
  return {render,draw,dispose};
}
