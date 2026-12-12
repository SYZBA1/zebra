import { Router, Request, Response } from "express";
import pool from "../lib/db";
import { authMiddleware } from "../middleware/authMiddleware";
import { adminMiddleware } from "../middleware/adminMiddleware";
import { embedBatch } from "../lib/embeddings";

const router = Router();

interface IngestDoc {
  title: string;
  source?: string;
  sector?: string;
  language?: string;
  description?: string;
  chunks: string[];
}

// Max characters per embedding batch (~32K chars ≈ ~8K tokens, safe for Voyage free tier)
const MAX_BATCH_CHARS = 32000;

async function embedChunks(chunks: string[]): Promise<number[][]> {
  const embeddings: number[][] = [];
  let pending: string[] = [];
  let pendingChars = 0;
  let voyageCallCount = 0;

  const flush = async () => {
    if (!pending.length) return;
    if (voyageCallCount > 0) {
      await new Promise((resolve) => setTimeout(resolve, 65000));
    }

    const batch = await embedBatch(pending, "document");
    if (batch.length !== pending.length) {
      throw new Error("Embedding service returned an unexpected number of vectors");
    }
    embeddings.push(...batch);
    voyageCallCount++;
    pending = [];
    pendingChars = 0;
  };

  for (const chunk of chunks) {
    if (pendingChars + chunk.length > MAX_BATCH_CHARS && pending.length) {
      await flush();
    }
    pending.push(chunk);
    pendingChars += chunk.length;
  }
  await flush();
  return embeddings;
}

router.post(
  "/knowledge/ingest",
  authMiddleware,
  adminMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { documents, replace = true }: { documents: IngestDoc[]; replace?: boolean } = req.body;

      if (!Array.isArray(documents) || documents.length === 0) {
        res.status(400).json({ error: "documents array is required" });
        return;
      }

      if (documents.some((doc) =>
        !doc || typeof doc.title !== "string" || !doc.title.trim() ||
        !Array.isArray(doc.chunks) || doc.chunks.length === 0 ||
        doc.chunks.some((chunk) => typeof chunk !== "string" || chunk.length === 0)
      )) {
        res.status(400).json({ error: "Each document must have a title and at least one non-empty text chunk" });
        return;
      }

      const results: Array<{ document: string; chunks_inserted: number }> = [];

      for (const doc of documents) {
        const embeddings = await embedChunks(doc.chunks);
        const client = await pool.connect();
        let documentId: string;
        try {
          await client.query("BEGIN");
          if (replace && doc.source) {
            await client.query(
              "DELETE FROM public.knowledge_documents WHERE source = $1",
              [doc.source]
            );
          }
          const { rows } = await client.query<{ id: string }>(
            `INSERT INTO public.knowledge_documents
                (title, source, sector, language, description, total_chunks, status, processed_at)
               VALUES ($1, $2, $3, $4, $5, $6, 'processed', now())
             RETURNING id`,
            [
              doc.title.trim(),
              doc.source ?? null,
              doc.sector ?? null,
              doc.language ?? "en",
              doc.description ?? null,
              doc.chunks.length,
            ]
          );
          documentId = rows[0].id;

          for (let start = 0; start < doc.chunks.length; start += 100) {
            const batchChunks = doc.chunks.slice(start, start + 100);
            const values: unknown[] = [];
            const valueRows = batchChunks.map((content, offset) => {
              const index = start + offset;
              const base = values.length;
              values.push(
                documentId,
                index,
                content,
                JSON.stringify({ source: doc.source, title: doc.title, sector: doc.sector }),
                embeddings[index]
              );
              return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}::jsonb, $${base + 5}::real[])`;
            });
            await client.query(
              `INSERT INTO public.knowledge_chunks
                (document_id, chunk_index, content, metadata, embedding)
               VALUES ${valueRows.join(", ")}`,
              values
            );
          }
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
        results.push({ document: doc.title, chunks_inserted: doc.chunks.length });
      }

      res.json({ ok: true, results });
    } catch (err: unknown) {
      const error = err as Error;
      console.error("knowledge/ingest route error:", error);
      res.status(500).json({ error: error.message ?? "Internal server error" });
    }
  }
);

export default router;
