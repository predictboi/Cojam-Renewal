export type QuestionStat={
  title:string;labels:[string,string];players:number;right:number|null;mine:number|null;answer:number|null;
};
export type ParticipationDay={day:string;players:number|null;completed:number|null;closed:boolean;markets:QuestionStat[]};
export type Participation={days:ParticipationDay[];minimum:number;personal:boolean;asOf:number};

// Compare exact counts so a 501/499 result never turns into a tie through rounding.
export function majority(q:QuestionStat){
  if(q.right===null||2*q.right===q.players)return null;
  return 2*q.right>q.players?2:1;
}
export function scores(days:ParticipationDay[]){
  const group={n:0,hits:0},mine={n:0,hits:0},agree={n:0,hits:0};
  for(const day of days)for(const q of day.markets){
    const side=majority(q);
    if(side&&q.answer){group.n++;if(side===q.answer)group.hits++}
    if(q.mine&&q.answer){mine.n++;if(q.mine===q.answer)mine.hits++}
    if(side&&q.mine){agree.n++;if(side===q.mine)agree.hits++}
  }
  return {group,mine,agree};
}
