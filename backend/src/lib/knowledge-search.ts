import pool from "./db";

export async function searchKnowledge(
  query: string,
  limit: number,
  language?: string,
  sector?: string
): Promise<Array<{ content: string; document_title: string; similarity: number }>> {
  const { rows } = await pool.query<{ content: string; document_title: string; similarity: number }>(
    `SELECT kc.content, kd.title AS document_title,
            ts_rank(to_tsvector('simple', kc.content), plainto_tsquery('simple', $1)) AS similarity
     FROM public.knowledge_chunks kc
     JOIN public.knowledge_documents kd ON kd.id = kc.document_id
     WHERE ($2::text IS NULL OR kd.language = $2)
       AND ($3::text IS NULL OR kd.sector = $3 OR kd.sector_id::text = $3)
       AND to_tsvector('simple', kc.content) @@ plainto_tsquery('simple', $1)
     ORDER BY ts_rank(to_tsvector('simple', kc.content), plainto_tsquery('simple', $1)) DESC,
              kc.created_at DESC
     LIMIT $4`,
    [query.slice(0, 4000), language ?? null, sector ?? null, Math.max(1, Math.min(limit, 20))]
  );
  return rows;
}
