import {validTime} from './core.js';
import {validPurposeText} from './purpose.js';

// A complete date and time can stand alone. Dangling "に" or punctuation
// still looks like an unfinished instruction and must not turn into a call.
const days=new Map([['今日',0],['明日',1],['明後日',2],['today',0],['tomorrow',1]]);
function fail(code){throw Error(code);}
function localInstant(y,m,d,h,min,now){
  const local=new Date(y,m-1,d,h,min);
  const when=local.getTime();
  const matches=t=>t.getFullYear()===y&&t.getMonth()===m-1&&t.getDate()===d&&
    t.getHours()===h&&t.getMinutes()===min;
  // A local Date silently normalizes nonexistent dates and spring-forward gaps.
  if(!matches(local)||!validTime(when,now))fail('time');
  // Check both offsets around a rollback, including half-hour DST changes.
  for(const side of [-86400000,86400000]){
    const delta=new Date(when+side).getTimezoneOffset()-local.getTimezoneOffset();
    if(delta&&matches(new Date(when+delta*60000)))fail('ambiguous');
  }
  return when;
}

export function parseRequest(input,now=Date.now()){
  if(typeof input!=='string'||input.length>1024)fail('syntax');
  const raw=input.trim();
  // One-to-one substitutions keep indices stable. Return the original purpose.
  const s=raw.replace(/[０-９：]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0));
  if(/毎(?:朝|晩|日|夕|夜|週|月|年|時)|繰り返し|くり返し|\b(?:every|daily|weekly|monthly|weekdays|repeating)\b/i.test(s))fail('ambiguous');
  const date=/^(今日|明日|明後日|today\b|tomorrow\b|\d{4}-\d{2}-\d{2}(?=\s)|\d{4}年\d{1,2}月\d{1,2}日)/i.exec(s);
  if(!date)fail('syntax');
  const day=date[1].toLowerCase();
  let y,m,d;
  if(days.has(day)){
    const t=new Date(now);
    const calendar=new Date(Date.UTC(t.getFullYear(),t.getMonth(),t.getDate()+days.get(day)));
    y=calendar.getUTCFullYear();m=calendar.getUTCMonth()+1;d=calendar.getUTCDate();
  }else [y,m,d]=day.match(/\d+/g).map(Number);

  const rest=s.slice(day.length).trimStart();
  const clock=/^(?:の\s*|at\s+)?(午前|朝|午後|夜)?\s*(\d{1,2})(?:(時)(?:(\d{1,2})分|(半))?|:(\d{2}))?(?:\s*([ap])\.?m\b\.?)?/i.exec(rest);
  if(!clock)fail('syntax');
  const [,prefix,hours,ji,minutes,half,colon,suffix]=clock;
  if(!ji&&!colon&&!suffix)fail('syntax');
  if(prefix&&suffix)fail('ambiguous');
  let h=Number(hours);
  const min=Number(minutes||colon||(half?30:0));
  if(prefix||suffix){
    if(h<1||h>12)fail('time');
    if((prefix==='夜'&&(h<6||h===12))||(prefix==='朝'&&h===12))fail('ambiguous');
    h=h%12+(/^(午後|夜|p)$/i.test(prefix||suffix)?12:0);
  }
  if(h>23||min>59)fail('time');
  const tail=rest.slice(clock[0].length);
  if(tail&&!/^(?:\s|に|、|,|，)/.test(tail))fail('syntax');
  const body=tail.replace(/^に?\s*[,，、]?\s*/,'');
  const extraClock=/^(?:[ap]\.?m\b|午前|午後|ごろ|頃|から|まで|または|か\d|(?:or|and|until|to)\b|[-+~〜～]\s*\d|\d{1,2}(?::\d\d|時)(?!間))/i;
  // "9時の会議" describes the occasion, not a second wake-up.
  const occasion=/^(?:午前|午後)?\d{1,2}(?:時(?:\d{1,2}分|半)?|:\d{2})の[^\s、。]/.test(body);
  const zone=/^(?:(?:utc|gmt|jst|[pemc][sd]t|cet|cest|bst|ist|aest)\b|日本時間|現地時間)/i;
  if((!occasion&&extraClock.test(body))||zone.test(body)||(ji&&!minutes&&!half&&/^\s+(?:半|\d{1,2}分)/.test(tail)))fail('ambiguous');
  const purpose=raw.slice(raw.length-body.length);
  if(tail!==''&&!validPurposeText(purpose))fail('purpose');
  return {when:localInstant(y,m,d,h,min,now),purpose};
}
