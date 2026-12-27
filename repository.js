import {ballot,setupBallot,consumeAI} from './ballot.js';

const day = 86400000;
export function profile(row, tiers) {
  const {xp=0, coins=0, tokens=0, badges='[]'} = row ?? {};
  const tier = tiers.findLast(t=>t.xp<=xp);
  const next = tiers.find(t=>t.xp>xp);
  return {xp, coins, tokens, badges:JSON.parse(badges), tier, next};
}
export class Repository {
  constructor(db,transaction) {
    this.db=db;
    this.transaction=transaction;
    setupBallot(db);
    db.exec(`
      CREATE TABLE IF NOT EXISTS members (
        id TEXT PRIMARY KEY, xp INTEGER DEFAULT 0, coins INTEGER DEFAULT 0,
        tokens INTEGER DEFAULT 0, badges TEXT DEFAULT '[]', last INTEGER
      );
      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, creator TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS open_ticket ON rooms(creator) WHERE kind='ticket';
      CREATE TABLE IF NOT EXISTS jobs (
        id INTEGER PRIMARY KEY, source TEXT UNIQUE, due INTEGER NOT NULL,
        body TEXT NOT NULL, state TEXT DEFAULT 'waiting'
      );
    `);
  }
  ballot(action,c,input={},now=Date.now()) {
    return this.transaction(()=>ballot(this,action,c,input,now));
  }
  reserveAI(id,c,now=Date.now()) {
    return this.transaction(()=>consumeAI(this,id,c,now));
  }
  get(sql,...args) { return this.db.prepare(sql).get(...args); }
  run(sql,...args) { return this.db.prepare(sql).run(...args); }
  member(id, tiers) { return profile(this.get('SELECT * FROM members WHERE id=?',id),tiers); }
  earn(id, rule, now=Date.now()) {
    const result=this.run(`INSERT INTO members(id,xp,coins,last) VALUES(?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET xp=xp+excluded.xp, coins=coins+excluded.coins,last=excluded.last
      WHERE last IS NULL OR last<=?`,id,rule.perMessage,rule.coins,now,now-rule.cooldownSeconds*1000);
    if (result.changes) return this.member(id,rule.tiers);
  }
  grant(id, coins, tokens, badge) {
    if (![coins,tokens].every(x=>Number.isInteger(x) && x>=0 && x<=100000)) throw Error('Invalid grant');
    const badges = new Set(this.member(id,[]).badges);
    if (badge) badges.add(badge);
    if (badges.size>20 || (badge && badge.length>40)) throw Error('Badge limit reached');
    this.run(`INSERT INTO members(id,coins,tokens,badges) VALUES(?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET coins=coins+excluded.coins,tokens=tokens+excluded.tokens,badges=excluded.badges`,
      id,coins,tokens,JSON.stringify([...badges]));
  }
  track(id,kind,creator) { this.run('INSERT INTO rooms VALUES(?,?,?)',id,kind,creator); }
  room(id) { return this.get('SELECT * FROM rooms WHERE id=?',id); }
  ticket(creator) { return this.get("SELECT * FROM rooms WHERE kind='ticket' AND creator=?",creator); }
  forget(id) { this.run('DELETE FROM rooms WHERE id=?',id); }
  enqueue(due,body,source=null) {
    return this.get('INSERT INTO jobs(due,body,source) VALUES(?,?,?) ON CONFLICT(source) DO NOTHING RETURNING id',due,body,source)?.id;
  }
  calendar(c, now=Date.now()) {

    const current=new Set();
    const plan=(time,body,key)=>{
      current.add(key);
      this.enqueue(time,body,key);
    };
    for (const f of c.festivals) {
      const time=Date.parse(f.at);
      if(time>=now-day) plan(time,f.message,'festival-'+time+'-'+f.message);
    }
    for(const job of this.db.prepare("SELECT id,source FROM jobs WHERE source IS NOT NULL AND state='waiting'").all()) {
      if(!current.has(job.source)) this.run('DELETE FROM jobs WHERE id=?',job.id);
    }
  }
  pending() { return this.db.prepare("SELECT * FROM jobs WHERE state IN ('waiting','failed','sending') ORDER BY due LIMIT 12").all(); }
  cancel(id) { return this.run("UPDATE jobs SET state='cancelled' WHERE id=? AND state IN ('waiting','failed')",id).changes; }
  claim(now) {
    const row=this.get("SELECT * FROM jobs WHERE state='waiting' AND due<=? ORDER BY due LIMIT 1",now);
    if(row && this.run("UPDATE jobs SET state='sending' WHERE id=? AND state='waiting'",row.id).changes)return row;
  }
  finish(id,sent) {
    this.run("UPDATE jobs SET state=? WHERE id=? AND state='sending'",sent?'sent':'failed',id);
  }
  deliver(send,now=Date.now()) { return deliver(this,send,now); }
}
export async function deliver(repo,send,now=Date.now()) {
  for(let i=0;i<10;i++){
    const row=await repo.claim(now);
    if(!row)break;
    try {await send(row);}
    catch(e) {await repo.finish(row.id,false);throw e;}
    await repo.finish(row.id,true);
  }
}
export const operations=['member','earn','grant','ticket','room','track','forget','enqueue','calendar','cancel','pending','claim','finish','ballot','reserveAI'];
