import {createHmac,randomBytes} from 'node:crypto';

const hour=3600000, day=24*hour;
export function setupBallot(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS election (singleton INTEGER PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS participation (tag TEXT PRIMARY KEY) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS ai_usage (key TEXT PRIMARY KEY, count INTEGER NOT NULL, day INTEGER NOT NULL);
  `);
}
export function consumeAI(repo,id,config,now) {
  const today=Math.floor(now/day);
  repo.run('DELETE FROM ai_usage WHERE day<?',today);
  const limit=[['server',config.perServerDaily],[id,config.perMemberDaily]];
  if(limit.some(([k,n])=>(repo.get('SELECT count FROM ai_usage WHERE key=?',k)?.count??0)>=n))return false;
  for(const [k] of limit)
    repo.run('INSERT INTO ai_usage VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1',k,today);
  return true;
}
function makeRound(start,c) {
  const entryEnd=start+c.entryHours*hour;
  return {id:String(start),phase:'signup',start,entryEnd,end:entryEnd+c.voteHours*hour,
    next:start+c.days*day,secret:randomBytes(32).toString('hex'),candidates:[],published:'',postId:null};
}
function finish(repo,r) {
  const max=Math.max(0,...r.candidates.map(x=>x.votes));
  const leaders=r.candidates.filter(x=>x.votes===max);
  r.result=!max?'empty':leaders.length===1?'winner':'tie';
  r.winner=r.result==='winner'?leaders[0].id:null;
  const runners=r.candidates.filter(x=>x.id!==r.winner && x.votes>0).sort((a,b)=>b.votes-a.votes);
  r.runner=r.winner && runners.length && runners[0].votes!==runners[1]?.votes ? runners[0].id : null;
  r.phase='closed';
  delete r.secret;
  repo.run('DELETE FROM participation');
}
function summary(r) {
  const {secret,candidates,...out}=r;
  out.candidates=candidates.map(({id,name,votes})=>r.phase==='closed'?{id,name,votes}:{id,name});
  return out;
}
// One synchronous transaction per operation. A voter tag never contains a choice.
export function ballot(repo,action,c,input,now) {
  let r=JSON.parse(repo.get('SELECT data FROM election WHERE singleton=1')?.data??'null');
  const previous=JSON.stringify(r);
  if(!r) {
    const first=c.firstAt?Date.parse(c.firstAt):null;
    if(action==='start' || (first && now>=first)) {
      const period=c.days*day;
      const start=action==='start'?now:first+Math.floor((now-first)/period)*period;
      r=makeRound(start,c);
    } else return {status:'inactive'};
  } else if(action==='start')return {status:'already'};
  if(r.phase==='closed' && r.published==='closed' && now>=r.next) {
    const period=c.days*day;
    r=makeRound(r.next+Math.floor((now-r.next)/period)*period,c);
  }
  if(r.phase==='signup' && now>=r.entryEnd)r.phase='voting';
  if(r.phase==='voting' && (now>=r.end || !r.candidates.length))finish(repo,r);
  let status='ok';
  if(input.round && input.round!==r.id)status='stale';
  else if(action==='publish' && input.phase===r.phase) {
    r.published=r.phase;
    r.postId=input.postId;
  } else if(action==='enter') {
    if(r.phase!=='signup')status='expired';
    else if(r.candidates.some(x=>x.id===input.user))status='entered';
    else if(r.candidates.length>=25)status='full';
    else r.candidates.push({id:input.user,name:input.name.slice(0,60),votes:0});
  } else if(action==='vote') {
    const choice=r.candidates.find(x=>x.id===input.candidate);
    if(r.phase!=='voting' || !choice)status='expired';
    else {
      const tag=createHmac('sha256',r.secret).update(input.user).digest('hex');
      const added=repo.run('INSERT OR IGNORE INTO participation(tag) VALUES(?)',tag);
      if(!added.changes)status='duplicate';
      else choice.votes++;
    }
  }
  const data=JSON.stringify(r);
  if(data!==previous)repo.run('INSERT INTO election VALUES(1,?) ON CONFLICT(singleton) DO UPDATE SET data=excluded.data',data);
  return {status,round:summary(r)};
}
