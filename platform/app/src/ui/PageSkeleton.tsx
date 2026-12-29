import {t} from '../i18n';
import '../styles/loading.css';

type Layout = 'flash' | 'board' | 'dock' | 'chart' | 'balances' | 'balance' | 'wallet' | 'earn' | 'send' | 'staking' |
  'profile' | 'rewards' | 'missions' | 'briefing' | 'report' | 'oracle' | 'rows' | 'access';

function block(height: number, width = '100%') {
  return <span className="skel" style={{height,width}}/>;
}
function cells(count: number, height: number) {
  return <div className="load-cells">{Array.from({length:count}, (_, i) =>
    <span key={i} className="skel" style={{height}}/>)}</div>;
}
function rows(count: number) {
  return Array.from({length:count}, (_, i) => <div key={i} className="load-row">
    <div>{block(13,i%2 ? '58%':'76%')}{block(10,'39%')}</div>{block(22,'19%')}
  </div>);
}

// Always reserve the footprint. CSS delays only the paint, never usable content.
function layout(kind: Layout) {
  switch (kind) {
    case 'flash': return <>{cells(5,36)}<div className="load-plot">{block(14,'40%')}{block(30,'60%')}</div>{cells(3,46)}{block(10,'85%')}{rows(1)}</>;
    case 'board': return <>{block(42)}{cells(2,143)}{cells(2,143)}{cells(2,143)}</>;
    case 'dock': return cells(3,48);
    case 'balances': return rows(4);
    case 'chart': return block(98);
    case 'wallet':
    case 'balance': return <><div className="load-center">{block(14,'30%')}{block(39,'54%')}{block(12,'28%')}</div>{block(48)}{block(78)}{kind==='wallet' && rows(4)}</>;
    case 'earn': return <>{block(174)}{cells(3,38)}{rows(2)}{block(29,'34%')}{block(98)}{rows(1)}</>;
    case 'send': return <>{block(12,'74%')}{block(16,'26%')}{block(54)}{block(16,'23%')}{block(54)}{block(46)}</>;
    case 'staking': return <>{block(24)}{block(202)}{block(16,'28%')}{cells(4,74)}{rows(1)}</>;
    case 'profile': return <>{block(210)}{block(19,'35%')}{block(49)}{block(13,'32%')}{cells(2,49)}{rows(3)}</>;
    case 'rewards': return <>{block(22,'65%')}{block(14,'80%')}{block(12)}{rows(2)}{block(46)}{block(19,'40%')}{cells(7,48)}{rows(2)}</>;
    case 'missions': return <>{block(142)}{cells(3,40)}{rows(6)}</>;
    case 'briefing': return <>{block(20,'58%')}{block(13,'84%')}{block(46)}</>;
    case 'report': return <>{block(152)}{block(18,'36%')}{block(99)}{rows(7)}</>;
    case 'oracle': return <>{block(46)}{block(188)}{rows(2)}</>;
    case 'access': return <>{block(22,'53%')}{block(16,'75%')}{block(46)}</>;
    case 'rows': return rows(6);
  }
}

export function PageSkeleton({kind,label}:{kind:Layout;label?:string}) {
  return <div className={'ui-loading load-'+kind} role="status" aria-busy="true" aria-label={label || t('common.loading')}>
    <div aria-hidden="true">{layout(kind)}</div>
  </div>;
}
