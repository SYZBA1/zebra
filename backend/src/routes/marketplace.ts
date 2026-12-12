import { Router, Request, Response } from "express";
import pool from "../lib/db";
import { authMiddleware, getAuthenticatedUser } from "../middleware/authMiddleware";
import { adminMiddleware } from "../middleware/adminMiddleware";
import { roleMiddleware } from "../middleware/roleMiddleware";

const router = Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidTransactionRef(value: string) {
  const ref = value.trim().replace(/\s+/g, "").toUpperCase();
  return ref.length >= 8 && ref.length <= 64 && /^[A-Z0-9]+$/.test(ref) && !/^(.)\1+$/.test(ref);
}

function isStringOrNull(value: unknown): boolean {
  return value === undefined || value === null || typeof value === "string";
}

router.get("/marketplace/templates", async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT id, title, description, sector, category, document_type, is_premium,
              price_cents, owner_name, owner_type, is_verified, rating, rating_count,
              summary, cover_image_url, created_at, review_status
       FROM public.marketplace_templates
       WHERE review_status = 'approved'
       ORDER BY is_verified DESC, rating DESC, created_at DESC`
    );
    res.json(rows.map((row) => ({ ...row, full_document: null })));
  } catch (error) {
    console.error("Failed to load marketplace templates:", error);
    res.status(500).json({ error: "Failed to load marketplace templates" });
  }
});

router.get("/marketplace/templates/:templateId/document", async (req: Request, res: Response): Promise<void> => {
  const { templateId } = req.params;
  if (!uuidPattern.test(templateId)) {
    res.status(400).json({ error: "Invalid template ID" });
    return;
  }

  let userId: string | null = null;
  const authorization = req.headers.authorization;
  if (authorization) {
    if (!authorization.startsWith("Bearer ")) {
      res.status(401).json({ error: "Invalid authorization header" });
      return;
    }
    try {
      const { data: { user }, error } = await getAuthenticatedUser(authorization.slice(7));
      if (error || !user) {
        res.status(401).json({ error: "Invalid or expired token" });
        return;
      }
      userId = user.id;
    } catch (error) {
      console.error("Template document authentication failed:", error);
      res.status(401).json({ error: "Authentication failed" });
      return;
    }
  }

  try {
    const { rows } = await pool.query<{
      full_document: string | null;
      is_premium: boolean;
      submitted_by_user_id: string | null;
      review_status: string;
    }>(
      `SELECT full_document, is_premium, submitted_by_user_id, review_status
       FROM public.marketplace_templates WHERE id = $1`,
      [templateId]
    );
    const template = rows[0];
    if (!template || template.review_status !== "approved") {
      res.status(404).json({ error: "Template not found" });
      return;
    }
    if (template.is_premium) {
      if (!userId) {
        res.status(401).json({ error: "Sign in to access this template" });
        return;
      }
      const { rowCount } = await pool.query(
        `SELECT 1 FROM public.user_roles WHERE user_id = $1 AND role = 'admin'
         UNION ALL
         SELECT 1 WHERE $1 = $2
         UNION ALL
         SELECT 1 FROM public.template_purchases
          WHERE user_id = $1 AND template_id = $3
            AND status IN ('approved', 'paid', 'delivered', 'confirmed')
         LIMIT 1`,
        [userId, template.submitted_by_user_id, templateId]
      );
      if (!rowCount) {
        res.status(403).json({ error: "Purchase required to access premium template content" });
        return;
      }
    }
    res.json({ full_document: template.full_document ?? "" });
  } catch (error) {
    console.error("Failed to load template document:", error);
    res.status(500).json({ error: "Failed to load template document" });
  }
});

router.post("/marketplace/submissions", authMiddleware, roleMiddleware("expert"), async (req: Request, res: Response): Promise<void> => {
  const body = req.body ?? {};
  const required = ["title", "description", "sector", "category", "document_type"];
  if (!required.every((field) => typeof body[field] === "string" && body[field].trim())
    || !isStringOrNull(body.summary)
    || !isStringOrNull(body.submission_file_name)
    || !isStringOrNull(body.submission_file_path)
    || (body.price_cents !== undefined && (!Number.isInteger(body.price_cents) || body.price_cents < 0))) {
    res.status(400).json({ error: "Invalid marketplace submission" });
    return;
  }
  try {
    const { rows: profileRows } = await pool.query<{ display_name: string | null }>(
      "SELECT display_name FROM public.profiles WHERE user_id = $1",
      [req.user!.id]
    );
    const { rows } = await pool.query(
      `INSERT INTO public.marketplace_templates
        (title, description, sector, category, document_type, summary, owner_name, owner_type,
         is_premium, price_cents, contents, custom_titles, submitted_by_user_id,
         submission_file_name, submission_file_path, review_status, review_ready_at, is_verified)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'expert', $8, $9, '{}'::jsonb, '{}'::jsonb,
               $10, $11, $12, 'under_review', now() + interval '2 hours', false)
       RETURNING id, title, sector, document_type, review_status, review_ready_at,
                 reviewed_at, review_note, submission_file_name, submission_file_path, created_at`,
      [
        body.title.trim().slice(0, 200),
        body.description.trim().slice(0, 5000),
        body.sector.trim().slice(0, 120),
        body.category.trim().slice(0, 80),
        body.document_type.trim().slice(0, 60),
        body.summary || null,
        profileRows[0]?.display_name || "Expert",
        Number(body.price_cents ?? 0) > 0,
        Number(body.price_cents ?? 0),
        req.user!.id,
        body.submission_file_name || null,
        body.submission_file_path || null,
      ]
    );
    res.status(201).json(rows[0]);
  } catch (error) {
    console.error("Failed to create marketplace submission:", error);
    res.status(500).json({ error: "Failed to create marketplace submission" });
  }
});

router.get("/marketplace/submissions/mine", authMiddleware, roleMiddleware("expert"), async (req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT id, title, sector, document_type, review_status, review_ready_at, reviewed_at,
              review_note, submission_file_name, submission_file_path, created_at
       FROM public.marketplace_templates
       WHERE submitted_by_user_id = $1 ORDER BY created_at DESC`,
      [req.user!.id]
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load expert marketplace submissions:", error);
    res.status(500).json({ error: "Failed to load submissions" });
  }
});

router.get("/admin/marketplace/templates", authMiddleware, adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT id, title, description, sector, category, price_cents, is_premium, created_at,
              review_status, review_ready_at, reviewed_at, review_note, submission_file_name,
              submission_file_path, owner_name, is_verified, owner_type
       FROM public.marketplace_templates ORDER BY created_at DESC`
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load admin marketplace:", error);
    res.status(500).json({ error: "Failed to load marketplace templates" });
  }
});

router.post("/admin/marketplace/templates", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  const body = req.body ?? {};
  if (typeof body.title !== "string" || !body.title.trim()
    || typeof body.description !== "string" || typeof body.sector !== "string" || !body.sector.trim()
    || typeof body.category !== "string"
    || (body.price_cents !== undefined && (!Number.isInteger(body.price_cents) || body.price_cents < 0))) {
    res.status(400).json({ error: "Invalid marketplace template fields" });
    return;
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO public.marketplace_templates
        (title, description, sector, category, is_premium, price_cents, contents, custom_titles)
       VALUES ($1, $2, $3, $4, $5, $6, '{}'::jsonb, '{}'::jsonb)
       RETURNING *`,
      [
        body.title.trim().slice(0, 200),
        body.description.slice(0, 5000),
        body.sector.trim().slice(0, 120),
        body.category.trim().slice(0, 80),
        Number(body.price_cents ?? 0) > 0,
        Number(body.price_cents ?? 0),
      ]
    );
    res.status(201).json(rows[0]);
  } catch (error) {
    console.error("Failed to create marketplace template:", error);
    res.status(500).json({ error: "Failed to create marketplace template" });
  }
});

router.post("/admin/marketplace/templates/promote-ready", authMiddleware, adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `UPDATE public.marketplace_templates
       SET review_status = 'pending_admin', updated_at = now()
       WHERE review_status = 'under_review' AND review_ready_at <= now()`
    );
    res.json({ promoted: result.rowCount ?? 0 });
  } catch (error) {
    console.error("Failed to promote marketplace submissions:", error);
    res.status(500).json({ error: "Failed to update review queue" });
  }
});

router.patch("/admin/marketplace/templates/:templateId/review", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  const { templateId } = req.params;
  const { status, review_note } = req.body ?? {};
  if (!uuidPattern.test(templateId) || !["approved", "rejected"].includes(status)
    || !isStringOrNull(review_note)) {
    res.status(400).json({ error: "Invalid marketplace review" });
    return;
  }
  try {
    const { rows } = await pool.query(
      `UPDATE public.marketplace_templates
       SET review_status = $2, reviewed_at = now(), reviewed_by_user_id = $3,
           review_note = $4, is_verified = ($2 = 'approved'), updated_at = now()
       WHERE id = $1 RETURNING id`,
      [templateId, status, req.user!.id, review_note || null]
    );
    if (!rows[0]) {
      res.status(404).json({ error: "Marketplace template not found" });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to update marketplace review:", error);
    res.status(500).json({ error: "Failed to update marketplace review" });
  }
});

router.delete("/admin/marketplace/templates/:templateId", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  if (!uuidPattern.test(req.params.templateId)) {
    res.status(400).json({ error: "Invalid template ID" });
    return;
  }
  try {
    const { rowCount } = await pool.query(
      "DELETE FROM public.marketplace_templates WHERE id = $1",
      [req.params.templateId]
    );
    if (!rowCount) {
      res.status(404).json({ error: "Marketplace template not found" });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to delete marketplace template:", error);
    res.status(500).json({ error: "Failed to delete marketplace template" });
  }
});

router.post("/marketplace/purchases", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  const { template_id, payment_method, transaction_ref } = req.body ?? {};
  if (typeof template_id !== "string" || !uuidPattern.test(template_id)
    || !["telebirr", "cbe", "stripe"].includes(payment_method)
    || typeof transaction_ref !== "string") {
    res.status(400).json({ error: "Invalid purchase details" });
    return;
  }
  const normalizedRef = transaction_ref.trim().replace(/\s+/g, "").toUpperCase();
  if (!normalizedRef || normalizedRef.length > 64) {
    res.status(400).json({ error: "Invalid transaction reference" });
    return;
  }
  try {
    const { rows: templateRows } = await pool.query<{ is_premium: boolean; price_cents: number | null }>(
      `SELECT is_premium, price_cents FROM public.marketplace_templates
       WHERE id = $1 AND review_status = 'approved'`,
      [template_id]
    );
    const template = templateRows[0];
    if (!template?.is_premium) {
      res.status(400).json({ error: "This template does not require a purchase" });
      return;
    }
    const status = isValidTransactionRef(normalizedRef) ? "approved" : "pending";
    const { rows } = await pool.query(
      `INSERT INTO public.template_purchases
        (user_id, template_id, amount_etb, payment_method, transaction_ref, status, delivered_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        req.user!.id, template_id, Number(template.price_cents ?? 0) / 100,
        payment_method, normalizedRef, status, status === "approved" ? new Date() : null,
      ]
    );
    res.status(201).json(rows[0]);
  } catch (error) {
    console.error("Failed to create template purchase:", error);
    res.status(500).json({ error: "Failed to create purchase" });
  }
});

router.get("/admin/template-purchases", authMiddleware, adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT p.*, json_build_object('title', t.title) AS marketplace_templates
       FROM public.template_purchases p
       LEFT JOIN public.marketplace_templates t ON t.id = p.template_id
       ORDER BY p.created_at DESC`
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load template purchases:", error);
    res.status(500).json({ error: "Failed to load purchases" });
  }
});

router.patch("/admin/template-purchases/:purchaseId", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  const { purchaseId } = req.params;
  const { status } = req.body ?? {};
  if (!uuidPattern.test(purchaseId) || !["approved", "rejected"].includes(status)) {
    res.status(400).json({ error: "Invalid purchase status or ID" });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `UPDATE public.template_purchases SET status = $2, delivered_at = $3, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [purchaseId, status, status === "approved" ? new Date() : null]
    );
    if (!rows[0]) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Purchase not found" });
      return;
    }
    await client.query(
      `INSERT INTO public.notifications (user_id, type, title, message, metadata)
       VALUES ($1, 'purchase', $2, $3, $4::jsonb)`,
      [
        rows[0].user_id,
        status === "approved" ? "Template purchase approved" : "Template purchase rejected",
        status === "approved" ? "Your template purchase has been approved." : "Your template purchase needs review.",
        JSON.stringify({ purchase_id: purchaseId, template_id: rows[0].template_id }),
      ]
    );
    await client.query("COMMIT");
    res.json(rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Failed to update template purchase:", error);
    res.status(500).json({ error: "Failed to update purchase" });
  } finally {
    client.release();
  }
});

export default router;
