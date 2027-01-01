import {describe,expect,it} from 'vitest';
import {letter,sphere} from '../src/screens/siteGeometry';

describe('maintenance meshes',()=>{
  it('keeps each letter closed, finite and inside the mobile index budget',()=>{
    for(let i=0;i<5;i++){
      const {vertices,indices}=letter(i);
      expect(vertices.every(Number.isFinite)).toBe(true);
      expect(vertices.length/6).toBeLessThan(2000);
      expect(indices.every(n=>n>=0 && n<vertices.length/6)).toBe(true);
      const edges=new Map<number,number>();
      for(let k=0;k<indices.length;k++){
        const a=indices[k],b=indices[k%3===2?k-2:k+1];
        const edge=Math.min(a,b)*65536+Math.max(a,b);
        edges.set(edge,(edges.get(edge)??0)+1);
      }
      expect(edges.size).toBeGreaterThan(0);
      expect([...edges.values()].every(n=>n===2)).toBe(true);
    }
  });
  it('limits repetitive crew parts to 200 triangles each',()=>{
    expect(sphere().indices.length/3).toBeLessThanOrEqual(200);
  });
});
