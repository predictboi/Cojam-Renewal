import assert from 'node:assert/strict';

const site='https://www.whitehouse.gov/';
const listing=site+'presidential-actions/';
export const actionsFeed=listing+'feed/';
const index=site+'sitemap_index.xml';
const hour=3600000;
const fail='unconfirmed_empty';
const action=url=>/^https:\/\/www\.whitehouse\.gov\/presidential-actions\/\d{4}\/\d{2}\/[\w-]+\/$/.test(url);

function parse(body){
  const rows=[...body.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([,s])=>({
    day:Date.parse(s.match(/<pubDate>([^<]+)<\/pubDate>/)?.[1]),
    link:s.match(/<link>(https:\/\/www\.whitehouse\.gov\/presidential-actions\/[^<]+)<\/link>/)?.[1]
  }));
  assert(rows.length&&rows.every((x,i)=>x.link&&Number.isFinite(x.day)&&(!i||x.day<=rows[i-1].day)),'malformed_feed');
  return rows;
}

// Do not keep asking the same question while its source is dormant.
export async function recentActions(read,now){
  const latest=parse(await read.raw(actionsFeed))[0].day;
  assert(latest<=now&&now-latest<36*hour,'stale_actions_feed');
}

// The feed can stop between two posts for days. Only consider an empty
// interval when the official archive agrees with the first full page of RSS,
// AND the complete post index contains newer records through the end of it.
// lastmod is a freshness check, never the publication time of an action.
async function checkArchive(rows,until,now,read,urls){
  const [page,xml]=await Promise.all([read.raw(listing),read.raw(index)]);
  const posts=page.split(/<h2 [^>]*wp-block-post-title[^>]*>/).slice(1).map(s=>({
    link:s.match(/<a href="([^"]+)"/)?.[1],day:Date.parse(s.match(/<time datetime="([^"]+)"/)?.[1])
  }));
  assert(posts.length===10&&new Set(posts.map(p=>p.link)).size===10&&
    posts.every((p,i)=>action(p.link)&&p.link===rows[i]?.link&&p.day===rows[i].day),fail);
  const maps=[...xml.matchAll(/<sitemap>\s*<loc>(https:\/\/www\.whitehouse\.gov\/post-sitemap(\d*)\.xml)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>\s*<\/sitemap>/g)];
  assert(xml.includes('</sitemapindex>')&&maps.length&&maps.every((m,i)=>Number(m[2]||1)===i+1),fail);
  const [,url,,modified]=maps.at(-1);
  const through=Date.parse(modified);
  assert(through>=until&&through<=now,fail);
  const map=await read.raw(url);
  const entries=[...map.matchAll(/<url>\s*<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)];
  assert(map.includes('</urlset>')&&entries.length===map.split('<url>').length-1&&
    entries.some(([,link,at])=>link.startsWith(site)&&Date.parse(at)===through),fail);
  const actions=entries.filter(([,link])=>link.startsWith(listing));
  assert(posts.every(p=>actions.some(([,link])=>link===p.link))&&actions.every(([,link,at])=>
    action(link)&&Number.isFinite(Date.parse(at))&&(Date.parse(at)<rows[0].day||posts.some(p=>p.link===link))),fail);
  urls.push(listing,index,url);
  return {corroboration:'actions-archive-and-post-index',through:modified,latest:posts[0].link};
}

export async function observeActions(m,now,read,urls){
  const rows=parse(await read.raw(m.sourceUrl));
  const until=m.until??m.t+24*hour;
  assert(m.t<until&&until<=now&&rows[0].day<=now,fail);
  const links=[...new Set(rows.filter(x=>x.day>=m.t&&x.day<until).map(x=>x.link))];
  const detail={links};
  if(!links.length){
    assert(rows.some(x=>x.day<m.t),fail);
    if(rows[0].day>=until)detail.bracketedBy=new Date(rows[0].day).toISOString();
    else{
      assert(m.sourceUrl===actionsFeed,fail);
      Object.assign(detail,await checkArchive(rows,until,now,read,urls));
    }
  }
  return {value:links.length,detail};
}
