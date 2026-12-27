export class Usage extends Error {}
export function requireThat(ok, message) { if(!ok) throw new Usage(message); }

export const actions = {
  member:['register','ask','help','profile','ticket','close','assets'],
  moderator:['timeout','untimeout','purge'],
  admin:['create','delete','announce','schedule','queue','cancel','event','speak','sound','sticker'],
  owner:['grant','election-start']
};
export function permitted(command, {owner,admin,moderator,inControl}) {
  if(actions.member.includes(command)) return true;
  if(!inControl && command!=='purge') return false;
  if(actions.owner.includes(command)) return owner;
  if(actions.admin.includes(command)) return owner || admin;
  return actions.moderator.includes(command) && (owner || admin || moderator);
}
export function mayDelete(room,target,parent,c,confirmation) {
  return Boolean(room?.kind==='managed' && room.id===target && parent && parent===c.channels.managedCategory &&
    !Object.values(c.channels).includes(target) && confirmation===target);
}
export function ticketOverwrites(guildId, bot, author, owner, staff) {
  const allow=['ViewChannel','SendMessages','ReadMessageHistory'];
  const roles=[...new Set([...staff.admins,...staff.moderators])];
  requireThat(!roles.includes(guildId),'The everyone role cannot be staff.');
  return [
    {id:guildId,type:0,deny:['ViewChannel']},
    ...roles.map(id=>({id,type:0,allow})),
    ...[...new Set([bot,owner,author])].map(id=>({id,type:1,allow}))
  ];
}
export function eligible(m,c) {
  return !m.author.bot && !m.webhookId && !m.system && c.xpChannels.includes(m.channelId);
}
export function safeRank(role, guildId) {
  // Require an explicitly designated cosmetic role. Never grant server permissions.
  return Boolean(role && role.id!==guildId && role.editable && !role.managed &&
    role.permissions.bitfield===0n && role.name.normalize('NFKC').trim().toLowerCase()!=='invader');
}
export function displayProfile(p) {
  const rank=p.tier?.name ?? 'Unranked';
  const next=p.next ? ' • '+(p.next.xp-p.xp)+' XP to '+p.next.name : '';
  return '**'+rank+'** • '+p.xp+' XP'+next+'\n'+p.coins+' coins • '+p.tokens+' tokens\nBadges • '+(p.badges.join(', ')||'None yet');
}
