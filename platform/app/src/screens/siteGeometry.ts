// Indexed unit meshes, shared by all instances of the same shape.
export type Mesh = { vertices:number[], indices:number[] };
export const mesh = ():Mesh=>({vertices:[],indices:[]});
export const radians=Math.PI/180;

export function lathe(profile:number[][],steps=20) {
  const m=mesh();
  profile.forEach(([r,y],i)=>{
    const [r0,y0]=profile[Math.max(i-1,0)], [r1,y1]=profile[Math.min(i+1,profile.length-1)];
    const l=Math.hypot(y1-y0,r1-r0)||1;
    for(let j=0;j<steps;j++){
      const a=j*Math.PI*2/steps, x=Math.cos(a), z=Math.sin(a);
      m.vertices.push(r*x,y,r*z,x*(y1-y0)/l,(r0-r1)/l,z*(y1-y0)/l);
      const b=i*steps+j,c=i*steps+(j+1)%steps;
      if(i)m.indices.push(b-steps,b,c,c,c-steps,b-steps);
    }
  });
  return m;
}

export function sphere(){
  return lathe(Array.from({length:9},(_,i)=>{
    const a=i*Math.PI/8;
    return [Math.sin(a),-Math.cos(a)];
  }),12);
}

export function box(){
  const m=mesh();
  for(let i=0;i<3;i++)for(const side of [-1,1]){
    const n=[0,0,0];
    n[i]=side;
    const start=m.vertices.length/6;
    for(const u of [-1,1])for(const v of [-1,1]){
      const point=n.slice();
      point[(i+1)%3]=u;
      point[(i+2)%3]=v;
      m.vertices.push(...point,...n);
    }
    m.indices.push(start,start+1,start+2,start+2,start+1,start+3);
  }
  return m;
}

const segment=(x:number,y:number,a:number,b:number,c:number,d:number)=>{
  const dx=c-a,dy=d-b;
  const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy)));
  return Math.sqrt((x-a-dx*t)**2+(y-b-dy*t)**2);
};
const join=(a:number,b:number)=>Math.min(a,b)-Math.max(0,8-Math.abs(a-b))**2/32;
const circle=(x:number,y:number)=>Math.sqrt(x*x+y*y);
function stroke(id:number,x:number,y:number){
  switch(id){
    case 0:return x>Math.abs(y)*.92 ? circle(x-24,Math.abs(y)-26) : Math.abs(circle(x,y)-35.4);
    case 1:return Math.abs(circle(x,y*.93)-34.5);
    case 2:return y< -10?Math.abs(circle(x,y+10)-26):
      Math.min(segment(x,y,26,-10,26,37),circle(x+26,y+10));
    case 3:return join(segment(Math.abs(x),y,0,37,35,-37),segment(x,y,-18,-15,18,-15));
    default:return join(segment(Math.abs(x),y,38,-37,38,37),segment(Math.abs(x),y,38,37,0,-8));
  }
}

// Surface nets extract a rounded, solid letter. The superellipse profile
// leaves broad reflective faces and soft shoulders even around the counters.
export function letter(id:number):Mesh {
  // Each letter is only ~70 CSS pixels wide. Cache the depth function
  // per slice instead of raising two values to a power at every voxel.
  const step=4.8, nx=27,ny=27,nz=11,layer=nx*ny;
  const half=(nx-1)/2,mid=(nz-1)/2;
  const depth=Array.from({length:nz},(_,i)=>Math.abs((i-mid)*step/18)**2.65);
  const field=new Float32Array(layer*nz), cells=new Int32Array(field.length);
  const m=mesh(), strides=[1,nx,layer];
  const width=id===3?14:15.5;
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
    const distance=stroke(id,(x-half)*step,(y-half)*step);
    const surface=(Math.abs(distance)/width)**2.65-1;
    for(let z=0;z<nz;z++)
      field[x+y*nx+z*layer]=surface+depth[z];
  }
  const corners=[0,1,nx,nx+1,layer,layer+1,layer+nx,layer+nx+1];
  for(let z=0;z<nz-1;z++)for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++){
    const k=x+y*nx+z*layer;
    let mask=0;
    for(let i=0;i<8;i++)if(field[k+corners[i]]<0)mask|=1<<i;
    if(mask===0||mask===255)continue;
    let px=0,py=0,pz=0,count=0;
    for(let i=0;i<8;i++)for(let a=0;a<3;a++){
      const j=i|(1<<a);
      if(((mask>>i)&1)===((mask>>j)&1))continue;
      const u=field[k+corners[i]],v=field[k+corners[j]],t=u/(u-v);
      px+=(i&1)+(a===0?t:0);py+=((i>>1)&1)+(a===1?t:0);pz+=(i>>2)+(a===2?t:0);
      count++;
    }
    const X=(x-half+px/count)*step,Y=(y-half+py/count)*step,Z=(z-mid+pz/count)*step;
    const d=stroke(id,X,Y);
    const dx=(stroke(id,X+.3,Y)-stroke(id,X-.3,Y))/.6;
    const dy=(stroke(id,X,Y+.3)-stroke(id,X,Y-.3))/.6;
    const slope=Math.sign(d)*(Math.abs(d)/width)**1.65/width;
    const nz0=Math.sign(Z)*(Math.abs(Z)/18)**1.65/18;
    const len=Math.hypot(slope*dx,slope*dy,nz0)||1;
    const index=cells[k]=m.vertices.length/6;
    m.vertices.push(X,Y,Z,dx*slope/len,dy*slope/len,nz0/len);
    for(let a=0;a<3;a++){
      if((mask&1)===((mask>>(1<<a))&1))continue;
      const b=strides[(a+1)%3],c=strides[(a+2)%3];
      m.indices.push(index,cells[k-b],cells[k-b-c],index,cells[k-b-c],cells[k-c]);
    }
  }
  return m;
}
