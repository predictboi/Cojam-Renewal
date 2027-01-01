import {editorial} from '../../../staging/editorial-topics.mjs';
// Fixed local art inventory. Resolve the structured provider key before looking
// at the canonical English title. No generated text is interpolated into HTML.
const groups=[
  ['bts','world-cup','eur-usd','white-house','aurora','nhl'],
  ['btc','eth','sol','xrp','doge','usdt'],
  ['aapl','tsla','nvda','msft','googl','amzn'],
  ['nba','mlb','f1','epl','taylor','netflix'],
  ['fed','imf','congress','eu','commons','un'],
  ['ai','spacex','chatgpt','climate','fx','blockchain'],
  ['meta','amd','nflx','samsung','tsm','stocks'],
  ['bnb','ada','sui','avax','link','trx'],
  ['gold','oil','music','news','sports','election'],
  ['trump','xi','putin','summit','trade','agreement'],
  ['kr','jp','cn','vn','us','europe'],
  ['uk','fr','de','in','tw','br'],
  ['ru','ca','au','sg','id','ae'],
  ['k-league','j-league','serie-a','bundesliga','la-liga','ligue-1'],
  ['ucl','uel','mls','saudi','afc','friendly'],
  ['kbo','npb','world-series','wbc','cpbl','baseball'],
  ['son-kr','son-lafc','son-spurs','son','lafc','kr-fans'],
] as const;
type Topic=typeof groups[number][number]|typeof editorial[number]["id"];
const keys=new Map<string,Topic>(Object.entries({
  BTS:'bts',FIFA_World_Cup:'world-cup',Formula_One:'f1',White_House:'white-house',whitehouse:'white-house',
  kp:'aurora',Taylor_Swift:'taylor',Netflix:'netflix',Federal_Reserve:'fed',International_Monetary_Fund:'imf',
  United_States_Congress:'congress',European_Parliament:'eu',European_Union:'eu',United_Nations:'un',
  Artificial_intelligence:'ai',SpaceX:'spacex',ChatGPT:'chatgpt',Climate_change:'climate',GOOG:'googl',
  '005930':'samsung',TSMC:'tsm'
} as const));
export const inventory:Topic[]=[...editorial.map(e=>e.id),...groups.flat()];
const editorialKeys=new Map(editorial.flatMap(e=>e.key?[[e.key,e.id] as const]:[]));
const titleNames=editorial.filter(e=>e.key&&e.en.length>=5).map(e=>[e.en.toLowerCase(),e.id] as const);
const topics=new Map<string,Topic>(inventory.map(k=>[k.toUpperCase(),k]));
const stocks:[RegExp,Topic][]=[
  [/\b(apple|aapl)\b/i,'aapl'],[/\btesla\b|\bTSLA\b/i,'tsla'],[/\b(nvidia|nvda)\b/i,'nvda'],
  [/\b(microsoft|msft)\b/i,'msft'],[/\b(alphabet|google|googl?)\b/i,'googl'],[/\b(amazon|amzn)\b/i,'amzn'],
  [/\bmeta\b/i,'meta'],[/\bAMD\b/i,'amd'],[/\b(netflix|nflx)\b/i,'nflx'],
  [/\b(samsung|005930)\b/i,'samsung'],[/\b(tsmc?|taiwan semiconductor)\b/i,'tsm'],
];
const people:[RegExp,Topic][]=[
  [/\bTrump\b|트럼프|トランプ|特朗普/i,'trump'],
  [/\bXi Jinping\b|\bPresident Xi\b|시진핑|習近平|习近平|Tập Cận Bình/i,'xi'],
  [/\bPutin\b|푸틴|プーチン|普京/i,'putin'],
];
const countries:[RegExp,Topic][]=[
  [/\b(South Korea|Republic of Korea|Seoul)\b|대한민국|한국|韓国|Hàn Quốc/i,'kr'],
  [/\b(Japan|Japanese|Tokyo)\b|일본|日本|Nhật Bản/i,'jp'],
  [/\b(China|Chinese|Beijing)\b|중국|中国|Trung Quốc/i,'cn'],
  [/\b(Vietnam|Viet Nam|Vietnamese|Hanoi)\b|베트남|ベトナム|Việt Nam/i,'vn'],
  [/\b(United States|USA|American)\b|\bUS\b|\bU\.S\.|미국|米国|アメリカ|Hoa Kỳ/,'us'],
  [/\b(EU|Europe|European Union|Eurozone)\b|유럽|欧州|ヨーロッパ|châu Âu/i,'europe'],
  [/\b(UK|United Kingdom|Britain|British)\b|영국|英国/i,'uk'],
  [/\b(France|French)\b|프랑스|フランス/i,'fr'],
  [/\b(Germany|German)\b|독일|ドイツ/i,'de'],
  [/\b(India|Indian)\b|인도(?!네시아)|インド(?!ネシア)/i,'in'],
  [/\b(Taiwan|Taiwanese)\b|대만|台湾/i,'tw'],
  [/\b(Brazil|Brazilian)\b|브라질|ブラジル/i,'br'],
  [/\b(Russia|Russian)\b|러시아|ロシア/i,'ru'],
  [/\b(Canada|Canadian)\b|캐나다|カナダ/i,'ca'],
  [/\b(Australia|Australian)\b|호주|オーストラリア/i,'au'],
  [/\b(Singapore|Singaporean)\b|싱가포르|シンガポール/i,'sg'],
  [/\b(Indonesia|Indonesian)\b|인도네시아|インドネシア/i,'id'],
  [/\b(UAE|United Arab Emirates|Dubai)\b|아랍에미리트/i,'ae'],
];
const badges:Partial<Record<Topic,string>>={
  'k-league':'K LEAGUE','j-league':'J.LEAGUE','serie-a':'SERIE A',bundesliga:'BUNDESLIGA',
  'la-liga':'LALIGA','ligue-1':'LIGUE 1',epl:'EPL',ucl:'UEFA CHAMPIONS LEAGUE',uel:'UEFA EUROPA LEAGUE',
  mls:'MLS',saudi:'SAUDI PRO LEAGUE',afc:'AFC CHAMPIONS LEAGUE','world-cup':'FIFA WORLD CUP',
  kbo:'KBO',npb:'NPB',mlb:'MLB','world-series':'MLB WORLD SERIES',wbc:'WBC',cpbl:'CPBL',
  nhl:'NHL',nba:'NBA',f1:'F1',lafc:'LAFC','son-kr':'SON · KOREA','son-lafc':'SON · LAFC','son-spurs':'SON · SPURS',son:'SON',
};
const leagues:[RegExp,Topic][]=[
  [/\b(WBC|world baseball classic)\b/i,'wbc'],
  [/\b(KBO|Korea baseball organization)\b|한국\s*프로야구/i,'kbo'],
  [/\b(NPB|Nippon Professional Baseball)\b|日本プロ野球|일본\s*프로야구/i,'npb'],
  [/\b(CPBL|Chinese Professional Baseball League)\b|대만\s*프로야구/i,'cpbl'],
  [/\b(MLB|major league baseball)\b|메이저리그/i,'mlb'],
  [/\bK[ .]?league(?: ?[12])?\b|K리그|케이리그/i,'k-league'],
  [/\bJ[ .]?[123]? ?league\b|J리그|제이리그|Jリーグ/i,'j-league'],
  [/\bSerie A\b|세리에\s*A|セリエA/i,'serie-a'],
  [/\bBundesliga\b|분데스리가|ブンデスリーガ/i,'bundesliga'],
  [/\bla ?liga\b|라리가|ラ・リーガ/i,'la-liga'],
  [/\bligue ?1\b|리그\s*1/i,'ligue-1'],
  [/\b(AFC Champions League|ACL Elite)\b|아시아 챔피언스리그/i,'afc'],
  [/\b(UCL|Champions League)\b|챔피언스리그/i,'ucl'],
  [/\b(UEL|Europa League)\b|유로파리그/i,'uel'],
  [/\b(MLS|major league soccer)\b/i,'mls'],
  [/\bSaudi Pro League\b|사우디 프로리그/i,'saudi'],
  [/\b(EPL|Premier League)\b|프리미어리그/i,'epl'],
  [/\bfriendly\b|친선전/i,'friendly'],
  [/\bbaseball\b|야구|野球/i,'baseball'],
];
function sportTopic(source:string,title:string):Topic|undefined{
  const text=(source+' '+title).replace(/[_-]/g,' ');
  const lafc=/\b(LAFC|Los Angeles FC)\b|로스앤젤레스 FC/i.test(text);
  if(/\b(Son Heung ?min|Heung ?min Son)\b|손흥민|ソン・?フンミン|孫興慜|孙兴慜/i.test(text)){
    if(/\b(Tottenham|Spurs)\b|토트넘|トッテナム/i.test(text))return 'son-spurs';
    if(lafc||/\bMLS\b/i.test(text))return 'son-lafc';
    if(/Korea|national team|한국|대한민국|국가대표|韓国/i.test(text))return 'son-kr';
    return 'son';
  }
  if(lafc)return 'lafc';
  if(/붉은 악마|Korean fans/i.test(text))return 'kr-fans';
  if(/\bworld series\b|월드\s*시리즈/i.test(text))return 'world-series';
  const key=topics.get(source.toUpperCase());
  if(key&&badges[key])return key;
  return leagues.find(([pattern])=>pattern.test(text))?.[1];
}
export function resolveTopic(cat:string,source:string,title:string,currency?:string):Topic{
  const exact=editorialKeys.get(source);
  if(exact)return exact;
  if(source==='ecb'&&currency&&['KRW','JPY','GBP'].includes(currency))return 'eur-'+currency.toLowerCase();
  const structured=topics.get(source.toUpperCase());
  if(structured&&editorial.some(e=>e.id===structured))return structured;
  if(!structured&&!keys.has(source)){
    const found=titleNames.filter(([name])=>title.toLowerCase().includes(name));
    if(found.length===1)return found[0][1];
  }
  if(cat==='sports')return sportTopic(source,title)??keys.get(source)??'sports';
  const named=people.filter(([pattern])=>pattern.test(title));
  if(named.length)return named.length===1?named[0][1]:'summit';
  if(source==='ecb')return currency==='USD'||(!currency&&/\bUSD\b/.test(title))?'eur-usd':'fx';
  const key=keys.get(source)??topics.get(source.toUpperCase());
  if(key)return key;
  if(['markets','stocks','equity'].includes(cat)){
    const found=stocks.filter(([re])=>re.test(title));
    if(found.length===1)return found[0][1];
    if(/\b(gold|XAU)\b/i.test(title))return 'gold';
    if(/\b(crude|oil|WTI|Brent)\b/i.test(title))return 'oil';
    return /\b(exchange rate|forex|currency)\b/i.test(title)?'fx':'stocks';
  }
  if(cat==='crypto'){
    const base=title.replace(/([A-Z])[ /-]?USDT\b/gi,'$1');
    const found=[...groups[1],...groups[7]].filter(coin=>new RegExp('\\b'+coin+'\\b','i').test(base));
    return found.length===1?found[0]:'blockchain';
  }
  if(cat==='culture')return 'music';
  if(cat==='tech')return 'ai';
  if(cat==='weather')return 'climate';
  if(/\b(tariffs?|exports?|imports?|trade)\b/i.test(title))return 'trade';
  if(/\b(treaty|agreement|deal)\b/i.test(title))return 'agreement';
  const places=countries.filter(([pattern])=>pattern.test(title));
  if(places.length)return places.length===1?places[0][1]:'summit';
  if(/\b(election|ballot|vote)\b/i.test(title))return 'election';
  return 'news';
}
export function artwork(cat:string,m:{symbol:string;variant?:number;key?:string;coin?:string;c?:string;text:{en:{title:string}}}){
  const topic=resolveTopic(cat,m.coin??m.key??m.symbol,m.text.en.title,m.c);
  return 'editorial:'+topic+(m.variant===1||m.variant===2?'@'+m.variant:'');
}
export function illustrationFrame(image:string|null){
  if(!image?.startsWith('editorial:'))return;
  const match=/^editorial:([a-z0-9-]+)(?:@([12]))?$/.exec(image);
  if(!match)return;
  const n=inventory.indexOf(match[1]);
  if(n<0)return;
  const version=Number(match[2]??0);
  const legacy=version===0&&n>=editorial.length;
  const index=legacy?n-editorial.length:n+version*inventory.length;
  const count=legacy?6:12;
  const page=(legacy?'v1-':'p2-')+Math.floor(index/count);
  const badge=badges[inventory[n]];
  const rev=import.meta.env.CARD_ART_REV;
  if(rev)return {src:'/assets/cards/'+rev+'-'+page+'-'+index%count+'.webp',cell:legacy?'pop-single pop-legacy':'pop-single',badge};
  const cell=(legacy?'pop-cell-':'pop-wide pop-frame-')+index%count;
  return {src:'/assets/pop/'+page+'.webp',cell,badge};
}
export function illustration(image:string|null, overlay='', lead=true){
  const frame=illustrationFrame(image);
  if(!frame)return;
  const {src,cell,badge}=frame;
  const label=badge?'<span class="pop-league" translate="no">'+badge+'</span>':'';
  return '<div class="daily-scene pop-scene" aria-hidden="true"><img class="'+cell+'" fetchpriority="'+(lead?'high':'low')+'" src="'+src+'" alt="" decoding="async" draggable="false">'+label+overlay+'</div>';
}
