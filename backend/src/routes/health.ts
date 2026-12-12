import { Router, Request, Response } from "express";
import pool from "../lib/db";
import { authMiddleware } from "../middleware/authMiddleware";
import { generateContent, GeminiTool } from "../lib/ai";
import { searchKnowledge } from "../lib/knowledge-search";

const router = Router();

const DIAGNOSE_TOOL: GeminiTool = {
  functionDeclarations: [
    {
      name: "diagnose",
      description: "Return structured business health diagnosis.",
      parameters: {
        type: "object",
        properties: {
          overall_score: { type: "integer", minimum: 0, maximum: 100 },
          rating: { type: "string", description: "One of: Critical, At Risk, Stable, Healthy, Thriving" },
          summary: { type: "string", description: "2-4 sentence executive summary" },
          pillar_scores: {
            type: "object",
            properties: {
              Market:        { type: "integer", minimum: 0, maximum: 100 },
              Technical:     { type: "integer", minimum: 0, maximum: 100 },
              Financial:     { type: "integer", minimum: 0, maximum: 100 },
              Organizational:{ type: "integer", minimum: 0, maximum: 100 },
              Legal:         { type: "integer", minimum: 0, maximum: 100 },
              Strategic:     { type: "integer", minimum: 0, maximum: 100 },
            },
            required: ["Market", "Technical", "Financial", "Organizational", "Legal", "Strategic"],
          },
          gaps: {
            type: "array",
            items: {
              type: "object",
              properties: {
                pillar:        { type: "string" },
                title:         { type: "string" },
                current_state: { type: "string" },
                target_state:  { type: "string" },
                severity:      { type: "string", description: "low | medium | high" },
                solutions: {
                  type: "array",
                  minItems: 3,
                  maxItems: 3,
                  items: { type: "string" },
                },
              },
              required: ["pillar", "title", "current_state", "target_state", "severity", "solutions"],
            },
          },
        },
        required: ["overall_score", "rating", "summary", "pillar_scores", "gaps"],
      },
    },
  ],
};

router.post("/health-diagnose", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    const { businessName, sector, language = "en", answers, projectId } = req.body;

    if (!businessName || !sector || !answers) {
      res.status(400).json({ error: "businessName, sector and answers are required" });
      return;
    }

    // RAG retrieval
    let knowledge = "";
    const summary = Object.entries(answers as Record<string, string>)
      .map(([q, a]) => `${q}: ${a}`)
      .join("; ");

    const matches = await searchKnowledge(
      `Business health diagnosis for ${sector}: ${summary}`,
      6,
      language,
      sector
    );
    if (matches.length) {
      knowledge = matches
        .map((row, i) => `[Ref ${i + 1}] ${row.content}`)
        .join("\n\n---\n\n");
    }

    const langLine =
      language === "am"
        ? "Respond entirely in Amharic (አማርኛ). Use proper Ethiopian business terminology."
        : "Respond in professional English.";

    const systemPrompt = `You are the Zebra Business Intelligence Engine running the Business Health Diagnostic.

Apply the 6-pillar framework (Market, Technical, Financial, Organizational, Legal, Schedule). Use Ethiopian context (Telebirr, CBE, Awash, Chapa, local regulations).

${knowledge ? `RELEVANT KNOWLEDGE (apply, do not quote):\n${knowledge}\n\n` : ""}

Analyze the entrepreneur's diagnostic answers, identify gaps (where they ARE vs where they SHOULD BE), score each pillar 0-100, give an overall score and rating, and propose 3 actionable solutions per gap.

${langLine}

Return STRICTLY valid JSON via the diagnose tool. No prose outside the tool call.`;

    const userPrompt = `Business: ${businessName}
Sector: ${sector}
Diagnostic answers:
${Object.entries(answers as Record<string, string>)
  .map(([q, a]) => `- ${q}\n  Answer: ${a}`)
  .join("\n")}`;

    const result = await generateContent(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      [DIAGNOSE_TOOL]
    );

    if (!result.toolCall) {
      console.error("No tool call in Gemini response");
      res.status(500).json({ error: "Diagnostic could not be structured" });
      return;
    }

    const diagnosis = result.toolCall.args as {
      overall_score: number;
      rating: string;
      summary: string;
      pillar_scores: Record<string, number>;
      gaps: Array<{ pillar: string; title: string; current_state: string; target_state: string; severity: string; solutions: string[] }>;
    };

    // Persist to health_assessments table
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO public.health_assessments
        (user_id, project_id, business_name, sector, language, answers, overall_score,
         rating, pillar_scores, gaps, solutions, summary)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12)
       RETURNING id`,
      [
        req.user!.id,
        projectId ?? null,
        businessName,
        sector,
        language,
        JSON.stringify(answers),
        diagnosis.overall_score,
        diagnosis.rating,
        JSON.stringify(diagnosis.pillar_scores),
        JSON.stringify(diagnosis.gaps),
        JSON.stringify(diagnosis.gaps.flatMap((gap) => gap.solutions)),
        diagnosis.summary,
      ]
    );

    res.json({ ok: true, assessment_id: rows[0].id, ...diagnosis });
  } catch (err: unknown) {
    const error = err as Error & { status?: number };
    console.error("health-diagnose route error:", error);
    res.status(error.status ?? 500).json({ error: error.message ?? "Internal server error" });
  }
});

export default router;
