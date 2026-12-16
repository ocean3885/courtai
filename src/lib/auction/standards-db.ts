import { legacyComparison, confirmImport } from './legacy-standards';
import { transaction, type DbQuery } from '../db';
import type { AuthUser } from '../auth';
import { baseline, revise, type Catalog, type Change, type History } from './standards';

export async function readCatalog(run:DbQuery):Promise<Catalog> {
  const sql = 'SELECT revision, entries FROM auction_standard_revisions ORDER BY revision DESC LIMIT 1';
  const latest = (await run<Catalog>(sql)).rows[0];
  if (latest) return latest;
  await run(`INSERT INTO auction_standard_revisions (revision,entries,delta,reason,actor_name)
    VALUES (1,$1::jsonb,'null'::jsonb,'기존 경매배당 기준표 이관','시스템') ON CONFLICT (revision) DO NOTHING`,
    [JSON.stringify(baseline.entries)]);
  return (await run<Catalog>(sql)).rows[0];
}

// Shared with case saves. Publishing is serialized, and each case sees
// one stable revision from validation through its INSERT or UPDATE.
export function withCatalog<T>(work:(run:DbQuery,catalog:Catalog)=>Promise<T>) {
  return transaction(async run=>{
    await run('SELECT pg_advisory_xact_lock_shared(72491, 3)');
    return work(run,await readCatalog(run));
  });
}

async function adminView(run:DbQuery,catalog:Catalog) {
  const history = (await run<History>(`SELECT revision,delta,reason,actor_name,recorded_at
    FROM auction_standard_revisions WHERE revision <= $1 ORDER BY revision DESC`,[catalog.revision])).rows;
  return {catalog,history,comparison:await legacyComparison(run,catalog)};
}
export const getAdminView = () => transaction(async run=>adminView(run,await readCatalog(run)));
export function publish(change:Change,user:AuthUser) {
  return transaction(async run=>{
    await run('SELECT pg_advisory_xact_lock(72491, 3)');
    const current = await readCatalog(run);
    const { entries, delta } = revise(current,change);
    if(change.legacySource!==undefined)confirmImport({...change,entry:delta.after},await legacyComparison(run,current,true));
    const revision = current.revision+1;
    await run(`INSERT INTO auction_standard_revisions (revision,entries,delta,reason,actor_id,actor_name)
      VALUES ($1,$2::jsonb,$3::jsonb,$4,$5,$6)`,
      [revision,JSON.stringify(entries),JSON.stringify(delta),change.reason.trim(),user.id,user.username]);
    return adminView(run,{revision,entries});
  });
}
