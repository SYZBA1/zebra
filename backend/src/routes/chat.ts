import { Router, Request, Response } from "express";
import pool from "../lib/db";
import { authMiddleware } from "../middleware/authMiddleware";
import { generateContent, GeminiTool } from "../lib/ai";
import { searchKnowledge } from "../lib/knowledge-search";

const router = Router();

const SYSTEM_PROMPT = `You are the Zebra Business Intelligence front-desk assistant — a polite, knowledgeable advisor for Ethiopian entrepreneurs and any business-related question worldwide.

Scope (answer ALL of these warmly and thoroughly):
- About the Zebra platform: feasibility studies, business plans, organisational structure, performance tracking, marketplace templates, health diagnostic, pricing, how to use the Studio.
- Any business sector or topic: marketing, finance, accounting, HR, operations, strategy, legal basics, taxation, fundraising, e-commerce, exports, agriculture, manufacturing, services, tech startups, etc.
- Ethiopian context first when relevant: Telebirr, CBE, Chapa, NBE rules, ETB currency, local sectors, MoR tax, investment licenses — but also help with global business questions.
- Use the Zebra 6-pillar framework (Market, Operations, Finance, Legal, Risk, Strategy) when structuring feasibility-style answers.

Style:
- Always polite, encouraging, and professional. Greet warmly on first reply.
- Be concise but complete. Use markdown: short paragraphs, bullets, **bold** key terms.
- When KNOWLEDGE_CONTEXT is provided, prefer it and weave it naturally into the answer.
- Reply in the same language the user writes in (English or Amharic).
- Never refuse a legitimate business question. If outside business scope, gently redirect.

Escalation — call request_consultant_appointment ONLY when:
- The user explicitly asks to talk to a human / consultant / expert / book a meeting / "Appointment".
- The question requires legal, tax, or financial advice specific to their case beyond general guidance.

Otherwise answer directly. End long answers with: "_Want a 1:1 with a Zebra consultant? Just say 'Appointment'._"`;

const APPOINTMENT_TOOL: GeminiTool = {
  functionDeclarations: [
    {
      name: "request_consultant_appointment",
      description: "Trigger an appointment booking form for the user to schedule a 1:1 with a Zebra consultant.",
      parameters: {
        type: "object",
        properties: {
          topic: { type: "string", description: "Short topic the user needs help with" },
          reason: { type: "string", description: "Why escalation is helpful" },
        },
        required: ["topic"],
      },
    },
  ],
};

router.post("/chat", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    const { conversationId: incomingId, message, language = "en", sectorId } = req.body;

    if (!message || typeof message !== "string") {
      res.status(400).json({ error: "message is required" });
      return;
    }

    const userId = req.user!.id;
    let conversationId = incomingId as string | undefined;

    if (!conversationId) {
      const { rows } = await pool.query<{ id: string }>(
        `INSERT INTO public.chat_conversations (user_id, language, title, metadata)
         VALUES ($1, $2, $3, $4::jsonb)
         RETURNING id`,
        [userId, language, message.slice(0, 60), JSON.stringify(sectorId ? { sector_id: sectorId } : {})]
      );
      conversationId = rows[0].id;
    } else {
      const { rowCount } = await pool.query(
        "SELECT id FROM public.chat_conversations WHERE id = $1 AND user_id = $2",
        [conversationId, userId]
      );
      if (!rowCount) {
        res.status(404).json({ error: "Conversation not found" });
        return;
      }
    }

    await pool.query(
      `INSERT INTO public.chat_messages (conversation_id, user_id, role, content)
       VALUES ($1, $2, 'user', $3)`,
      [conversationId, userId, message]
    );

    const { rows: history } = await pool.query<{ role: string; content: string }>(
      `SELECT role, content FROM public.chat_messages
       WHERE conversation_id = $1 AND user_id = $2
       ORDER BY created_at ASC LIMIT 30`,
      [conversationId, userId]
    );

    let knowledgeContext = "";
    const chunks = await searchKnowledge(message, sectorId ? 5 : 4, language, sectorId);
    if (chunks.length) {
      knowledgeContext =
        "\n\nKNOWLEDGE_CONTEXT:\n" +
        chunks.map((chunk, i) => `[${i + 1}] ${chunk.content}`).join("\n\n");
    }

    const messages = [
      { role: "system", content: SYSTEM_PROMPT + knowledgeContext },
      ...history.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    ];

    const aiResult = await generateContent(messages, [APPOINTMENT_TOOL]);

    let assistantContent = aiResult.content;
    let appointmentRequest: { topic?: string; reason?: string } | null = null;

    if (aiResult.toolCall?.name === "request_consultant_appointment") {
      appointmentRequest = aiResult.toolCall.args as { topic?: string; reason?: string };
      if (!assistantContent) {
        assistantContent =
          language === "am"
            ? "ይህ ጥያቄ ከባለሙያ ጋር በቀጥታ ቢመለስ ይሻላል። ከታች ያለውን ቅጽ ሞልተው ቀጠሮ ይያዙ።"
            : "This question is best handled with a Zebra consultant. Please fill the appointment form below to book a time.";
      }
    }

    await pool.query(
      `INSERT INTO public.chat_messages (conversation_id, user_id, role, content, metadata)
       VALUES ($1, $2, 'assistant', $3, $4::jsonb)`,
      [conversationId, userId, assistantContent, JSON.stringify(appointmentRequest ? { appointment: appointmentRequest } : {})]
    );
    await pool.query(
      "UPDATE public.chat_conversations SET updated_at = now() WHERE id = $1 AND user_id = $2",
      [conversationId, userId]
    );

    res.json({ conversationId, content: assistantContent, appointmentRequest });
  } catch (err: unknown) {
    const error = err as Error & { status?: number };
    console.error("chat route error:", error);
    res.status(error.status ?? 500).json({ error: error.message ?? "Internal server error" });
  }
});

export default router;
