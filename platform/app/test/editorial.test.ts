import {existsSync} from 'node:fs';
import {editorial} from '../../staging/editorial-topics.mjs';
import {inventory} from '../src/ui/editorial';
import {describe,expect,it} from 'vitest';
import {artwork, illustration, resolveTopic} from '../src/ui/editorial';

describe('reusable prediction artwork',()=>{
  it('uses the player before the league and avoids partial name matches',()=>{
    const sport=(s:string,title:string)=>resolveTopic('sports',s,title);
    expect(sport('EPL','Son Heung-min at Tottenham')).toBe('son-spurs');
    expect(sport('MLS','Will Heung-min Son score for LAFC?')).toBe('son-lafc');
    expect(sport('FIFA_World_Cup','대한민국 손흥민이 득점할까요?')).toBe('son-kr');
    expect(sport('Son_Heung-min','page views')).toBe('son');
    expect(sport('views-sports','ソン・フンミン')).toBe('son');
    expect(sport('EPL','season opener')).toBe('epl');
    expect(sport('NBA','Spurs vs Thunder')).toBe('nba');
    expect(sport('MLB','World Series')).toBe('world-series');
    expect(sport('FIFA_World_Cup','views')).toBe('world-cup');
  });
  it('distinguishes domestic and international competitions',()=>{
    for(const [title,id] of Object.entries({
      'K리그1':'k-league','J.LEAGUE':'j-league','Serie A':'serie-a',Bundesliga:'bundesliga',
      'La Liga':'la-liga','Ligue 1':'ligue-1','AFC Champions League':'afc','UEFA Champions League':'ucl',
      'Europa League':'uel','Saudi Pro League':'saudi','Major League Soccer':'mls',KBO:'kbo',NPB:'npb',MLB:'mlb',WBC:'wbc',CPBL:'cpbl'
    })){
      expect(resolveTopic('sports','unknown',title)).toBe(id);
      expect(illustration('editorial:'+id)).toContain('pop-league');
    }
  });
  it('matches structured assets and canonical titles, ignoring HTML',()=>{
    expect(artwork('culture',{symbol:'views-culture',key:'BTS',text:{en:{title:'BTS on Wikipedia'}}})).toBe('editorial:bts');
    expect(resolveTopic('markets','ecb','', 'KRW')).toBe('eur-krw');
    expect(resolveTopic('crypto','okx','BTC/USDT price')).toBe('btc');
    expect(resolveTopic('crypto','okx','ETH to BTC')).toBe('blockchain');
    expect(resolveTopic('crypto','SOL','USD')).toBe('sol');
    expect(resolveTopic('markets','stock','NVIDIA shares')).toBe('nvda');
    expect(resolveTopic('politics','','President Xi')).toBe('xi');
    expect(resolveTopic('politics','','Trump and Putin')).toBe('summit');
    expect(resolveTopic('world','','Việt Nam')).toBe('vn');
    expect(illustration('editorial:<img onerror>')).toBeUndefined();
    expect(illustration('editorial:son-lafc')).toContain('SON · LAFC');
  });
});
it('maps 168 topics to distinct existing cells, with persisted variants',()=>{
  const cells=new Set<string>();
  expect(inventory.length).toBe(168);
  for(const topic of inventory)for(const variant of [0,1,2]){
    const html=illustration('editorial:'+topic+(variant?'@'+variant:''));
    const url=html?.match(/src="([^"]+)"/)?.[1];
    expect(url&&existsSync('public'+url)).toBe(true);
    cells.add(html!.split('</span>')[0].split('<span')[0]);
  }
  expect(cells.size).toBe(504);
  for(const {id,category,key,en} of editorial){
    const input={symbol:key?'views-'+category:id,key:key??undefined,variant:2,text:{en:{title:en}}};
    expect(artwork(category,input)).toEqual('editorial:'+id+'@2');
  }
  expect(illustration('editorial:son@1" hidden')).toBeUndefined();
});
