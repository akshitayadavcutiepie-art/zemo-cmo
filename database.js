import {Repository,operations} from './repository.js';

// Match the SQLite subset used by the local repository. No arbitrary SQL over RPC.
export function cloudRepository(storage) {
  const sql=storage.sql;
  const adapter={
    exec:source=>{for(const stmt of source.split(';'))if(stmt.trim())sql.exec(stmt);},
    prepare:stmt=>({
      all:(...args)=>sql.exec(stmt,...args).toArray(),
      get:(...args)=>sql.exec(stmt,...args).toArray()[0],
      run:(...args)=>({changes:sql.exec(stmt,...args).rowsWritten})
    })
  };
  return new Repository(adapter,fn=>storage.transactionSync(fn));
}
export function dispatch(repo,{name,args}) {
  if(!operations.includes(name)||!Array.isArray(args))throw Error('Unknown storage operation');
  return {value:repo[name](...args)};
}
