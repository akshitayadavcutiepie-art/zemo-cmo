const text=(name,description,max_length,required=true)=>({name,description,type:3,min_length:1,max_length,required});
const number=(name,description,min_value,max_value,required=true)=>({name,description,type:4,min_value,max_value,required});
const target={name:'member',type:6,description:'Server member',required:true};
const confirm=text('confirm','Paste the exact channel ID to confirm permanent deletion',20);
const when=text('when','ISO date and time with zone, e.g. 2027-03-04T20:00+05:30',25);
const body=text('message','Announcement text',1800);
const reason=text('reason','Reason for the audit log',300);
const cmd=(name,description,...options)=>({name,description,options,type:1});
export const commands=[
  cmd('register','Register yourself as a candidate for the current election'),
  cmd('ask','Ask Zemo privately via Cloudflare AI. Avoid sensitive information.',text('question','Your question for Zemo',1000),
    {...text('language','Reply language',10,false),choices:['Auto','English','Hinglish'].map(value=>({name:value,value}))}),
  cmd('election-start','Owner only. Start recurring server elections with public candidate signup'),
  cmd('help','Show available Plasma commands and onboarding links'),
  cmd('profile','View your XP, progress, badges and balances'),
  cmd('ticket','Open a private conversation with staff',{
    ...text('kind','Type of request',15),choices:['report','suggestion','support'].map(value=>({name:value,value}))
  }),
  cmd('close','Permanently close this ticket',confirm),
  cmd('assets','List server emoji, sticker and sound IDs',text('search','Filter by name',60,false)),
  cmd('timeout','Temporarily restrict a member',target,number('minutes','Duration in minutes',1,40320),reason),
  cmd('untimeout','Remove a member timeout',target,reason),
  cmd('purge','Delete recent messages here',number('count','Messages to delete in this channel',1,100)),
  cmd('create','Create a text room under the managed category',text('name','Lowercase letters, numbers and hyphens',60)),
  cmd('delete','Delete a bot-created room in the managed category',{name:'room',description:'Managed room',type:7,channel_types:[0],required:true},confirm),
  cmd('announce','Post in Announcements now',body),
  cmd('schedule','Queue a dated announcement or festival wish',when,body),
  cmd('queue','Show the next twelve pending or failed announcements'),
  cmd('cancel','Cancel an announcement by queue ID',number('id','Queue ID',1,2147483647)),
  cmd('event','Create a Discord event in Event Voice',text('title','Event name',100),when),
  cmd('speak','Speak a short announcement in your approved voice room',text('message','Spoken text',350)),
  cmd('sound','Play a server sound in your approved voice room',text('id','Sound ID from /assets',20)),
  cmd('sticker','Post a server sticker in Announcements',text('id','Sticker ID from /assets',20)),
  cmd('grant','Owner only • award cosmetic rewards',target,number('coins','Coins',0,100000,false),
    number('tokens','Tokens',0,100000,false),text('badge','Badge name',40,false))
];
