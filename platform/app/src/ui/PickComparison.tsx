import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {choiceTone} from '../insights/resultView';
import './pick-comparison.css';

export function PickComparison({pick,answer}:{pick:string;answer?:string}){
  const {lang,t}=useLang(),tr=inlineText(lang);
  return <span className="pick-comparison">
    <span className="rs-choice">{tr('내 답','My pick','自分の回答','Tôi chọn')}{' '}
      <b data-tone={choiceTone(pick)}>{pick}</b>
    </span>
    {answer && <span className="rs-correct">{t('r.x.answer')}{' '}
      <b data-tone={choiceTone(answer)}>{answer}</b>
    </span>}
  </span>;
}
