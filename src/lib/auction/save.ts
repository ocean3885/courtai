import { NextResponse } from 'next/server';
import { query, type DbQuery } from '@/lib/db';
import { prepareSave } from './storage';
import { withCatalog } from './standards-db';
import type { Catalog } from './standards';

export async function saveDistribution(body:unknown,userId:number,id?:string) {
  const advanced = !!body && typeof body==='object' && 'version' in body && body.version===3 && 'input' in body;
  async function store(run:DbQuery,catalog?:Catalog) {
    const data=prepareSave(body,catalog);
    if (!data) return NextResponse.json({error:'저장 자료의 형식이 올바르지 않습니다.'},{status:400});
    if (advanced && catalog && ('catalogRevision' in body ? body.catalogRevision : 1)!==catalog.revision) {
      return NextResponse.json({error:'기준표가 변경되어 저장하지 않았습니다. 변경된 배당액을 확인한 후 다시 저장하세요.',catalog},{status:409});
    }
    const title=data.caseNumber.trim() || data.propertyLabel.trim() || '경매배당 사건';
    const params=[title,data.court,data.caseNumber,JSON.stringify(data)];
    if (id) {
      if (advanced && catalog && catalog.revision>1) {
        const original=await run<{revision:string|null}>(`SELECT data#>>'{snapshot,catalogRevision}' AS revision
          FROM auction_distribution_cases WHERE id=$1 AND user_id=$2 FOR UPDATE`,[id,userId]);
        if (original.rows.length && Number(original.rows[0].revision || 1)!==catalog.revision)
          return NextResponse.json({error:'저장된 기준표 버전이 다릅니다. 새 사본으로 저장하세요.'},{status:409});
      }
      const result=await run(`UPDATE auction_distribution_cases
        SET title=$1, court=$2, case_number=$3, data=$4::jsonb, updated_at=CURRENT_TIMESTAMP
        WHERE id=$5 AND user_id = $6 AND data->>'version' = $7
          AND ($7 <> '2' OR data->>'editor' IS NULL OR data->>'editor' = $4::jsonb->>'editor')`,[...params,id,userId,String(data.version)]);
      if (!result.rowCount) return NextResponse.json({error:'자료를 찾을 수 없습니다.'},{status:404});
      return NextResponse.json({id:Number(id),message:'수정되었습니다.'});
    }
    const result=await run<{id:number}>(`INSERT INTO auction_distribution_cases (user_id,title,court,case_number,data)
      VALUES ($1,$2,$3,$4,$5::jsonb) RETURNING id`,[userId,...params]);
    return NextResponse.json({id:result.rows[0].id,message:'저장되었습니다.'});
  }
  return advanced ? withCatalog(store) : store(query);
}
