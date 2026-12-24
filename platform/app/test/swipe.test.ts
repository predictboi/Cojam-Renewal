import {describe,expect,it} from 'vitest';
import {releaseSpeed,swipePreview,swipeSide,swipeTransform} from '../src/deck/swipe';

describe('daily and extra prediction gestures',()=>{
  it('maps left to side 1 and right to side 2 at 35% of the card width',()=>{
    expect(swipeSide(-126,0,360)).toBe(1);
    expect(swipeSide(126,0,360)).toBe(2);
    expect(swipeSide(125,0,360)).toBeNull();
  });
  it('rejects scrolling, diagonal drags and small movements even at high speed',()=>{
    expect(swipeSide(100,240,300,2)).toBeNull();
    expect(swipeSide(-130,100,300,2)).toBeNull();
    expect(swipeSide(-47,0,300,2)).toBeNull();
    expect(swipeSide(0,0,300)).toBeNull();
  });
  it('matches preview and answer on both sides, including a direction reversal',()=>{
    for (const width of [280,360,680]) {
      for (const sign of [-1,1,-1]) {
        const side = sign < 0 ? 1 : 2;
        expect(swipePreview(sign*30,0,width)).toEqual({side,armed:false});
        const dx=sign*width*0.4;
        expect(swipePreview(dx,0,width)).toEqual({side:swipeSide(dx,0,width),armed:true});
        expect(swipePreview(dx,dx,width)).toBeNull();
        expect(swipePreview(sign*9,0,width)).toBeNull();
      }
    }
  });
  it('keeps both choices in view without limiting gesture distance',()=>{
    expect(swipeTransform(-2000)).toContain('translateX(-8px)');
    expect(swipeTransform(2000)).toContain('translateX(8px)');
    expect(swipeSide(-2000,0,380)).toBe(1);
    expect(swipeSide(2000,0,380)).toBe(2);
  });
  it('requires a recent flick in the selected direction',()=>{
    const points=[{x:140,t:30},{x:92,t:110}];
    expect(swipeSide(-48,8,360,releaseSpeed(points,115,-48))).toBe(1);
    expect(swipeSide(48,8,360,releaseSpeed(points,115,48))).toBeNull();
    expect(swipeSide(-48,8,360,releaseSpeed(points,225,-48))).toBeNull();
  });
});
