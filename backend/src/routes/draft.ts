import { Router, Request, Response } from "express";
import { authMiddleware } from "../middleware/authMiddleware";
import { generateContentStream } from "../lib/ai";
import { buildDraftMessages } from "../lib/draft-prompt";
import { searchKnowledge } from "../lib/knowledge-search";

const router = Router();

async function retrieveContext(
  query: string,
  language: string,
  sector?: string
): Promise<{ knowledge: string; sourceCount: number }> {
  const rows = await searchKnowledge(query, 5, language, sector);
  const knowledge = rows
    .map((row, i) => `[Source ${i + 1}] ${row.content}`)
    .join("\n\n---\n\n");
  return { knowledge, sourceCount: rows.length };
}

router.post("/draft", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      sectionId,
      sectionTitle,
      projectName,
      sector,
      language = "en",
      documentType = "feasibility",
      serviceDescription,
      phase1Answers,
      existingContent,
    } = req.body;

    if (!sectionTitle || !projectName || !sector) {
      res.status(400).json({ error: "sectionTitle, projectName and sector are required" });
      return;
    }

    // Retrieve RAG context
    const retrievalQuery = `${sectionTitle} for ${documentType} in ${sector} sector, project ${projectName}${typeof serviceDescription === "string" ? `: ${serviceDescription.slice(0, 300)}` : ""}`;
    const { knowledge, sourceCount } = await retrieveContext(retrievalQuery, language, sector);
    const messages = buildDraftMessages({
      sectionId,
      sectionTitle,
      projectName,
      sector,
      language,
      documentType,
      serviceDescription,
      phase1Answers,
      existingContent,
      knowledge,
    });

    const stream = await generateContentStream(messages);

    // Pipe the SSE stream directly to the response
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Zebra-Retrieval-Source-Count", String(sourceCount));

    const reader = stream.getReader();
    const pump = async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(value);
      }
      res.end();
    };

    pump().catch((err) => {
      console.error("Stream pump error:", err);
      res.end();
    });
  } catch (err: unknown) {
    const error = err as Error & { status?: number };
    console.error("draft route error:", error);
    const status = error.status ?? 500;
    res.status(status).json({ error: error.message ?? "Internal server error" });
  }
});

export default router;
