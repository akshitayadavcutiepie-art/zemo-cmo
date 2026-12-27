import {additions} from './features.js';
import {commands} from './commands.js';
import {purgeCommand} from './purge.js';

const active=['election-start','register','ask','help','announce'];
export const freeCommands=[
  ...additions,
  purgeCommand,
  ...commands.filter(command=>active.includes(command.name)),
  {type:1,name:'election-alerts',description:'Choose whether Zemo DMs you when voting opens.',
    options:[{type:5,name:'enabled',description:'Send me a direct message when voting starts',required:true}]},
  {type:1,name:'guest',description:'Owner only. Give an invited member Chief Guest for seven days.',
    options:[{type:6,name:'member',description:'Invited server member',required:true}]},
  {type:1,name:'elder',description:'Check your six-month anniversary and claim Elder if eligible.'},
  {type:1,name:'election',description:'See registration and voting times for your server.'}
];
