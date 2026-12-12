import { Router, Request, Response } from "express";
import pool from "../lib/db";
import { authMiddleware } from "../middleware/authMiddleware";
import { adminMiddleware } from "../middleware/adminMiddleware";
import { searchKnowledge } from "../lib/knowledge-search";

const router = Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.get("/admin/users", authMiddleware, adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT p.*, COALESCE(array_agg(DISTINCT r.role) FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
       FROM public.profiles p
       LEFT JOIN public.user_roles r ON r.user_id = p.user_id
       GROUP BY p.id
       ORDER BY p.created_at DESC`
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load admin users:", error);
    res.status(500).json({ error: "Failed to load users" });
  }
});

router.get("/admin/dashboard", authMiddleware, adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT
         (SELECT count(*)::int FROM public.profiles) AS users,
         (SELECT count(*)::int FROM public.consultant_appointments) AS appointments,
         (SELECT count(*)::int FROM public.visitor_feedback) AS feedback,
         (SELECT count(*)::int FROM public.marketplace_templates) AS templates,
         (SELECT count(*)::int FROM public.budgets) AS budgets,
         (SELECT count(*)::int FROM public.blog_posts) AS posts,
         (SELECT count(*)::int FROM public.knowledge_documents) AS documents,
         (SELECT count(*)::int FROM public.consultant_appointments WHERE status = 'pending') AS pending_appointments,
         (SELECT COALESCE(json_agg(f), '[]'::json) FROM (
            SELECT * FROM public.visitor_feedback ORDER BY created_at DESC LIMIT 5
          ) f) AS recent_feedback,
         (SELECT COALESCE(json_agg(a), '[]'::json) FROM (
            SELECT * FROM public.consultant_appointments ORDER BY created_at DESC LIMIT 5
          ) a) AS recent_appointments`
    );
    res.json(rows[0]);
  } catch (error) {
    console.error("Failed to load admin dashboard:", error);
    res.status(500).json({ error: "Failed to load dashboard" });
  }
});

router.get("/admin/feedback", authMiddleware, adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM public.visitor_feedback ORDER BY created_at DESC"
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load feedback:", error);
    res.status(500).json({ error: "Failed to load feedback" });
  }
});

router.delete("/admin/feedback/:feedbackId", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  if (!uuidPattern.test(req.params.feedbackId)) {
    res.status(400).json({ error: "Invalid feedback ID" });
    return;
  }
  try {
    const { rowCount } = await pool.query(
      "DELETE FROM public.visitor_feedback WHERE id = $1",
      [req.params.feedbackId]
    );
    if (!rowCount) {
      res.status(404).json({ error: "Feedback not found" });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to delete feedback:", error);
    res.status(500).json({ error: "Failed to delete feedback" });
  }
});

router.get("/admin/budgets", authMiddleware, adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM public.budgets ORDER BY created_at DESC"
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load budgets:", error);
    res.status(500).json({ error: "Failed to load budgets" });
  }
});

router.post("/admin/budgets", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  const { name, sector, currency, total_amount, notes } = req.body ?? {};
  if (typeof name !== "string" || !name.trim()
    || (sector !== undefined && sector !== null && typeof sector !== "string")
    || (currency !== undefined && typeof currency !== "string")
    || (total_amount !== undefined && (typeof total_amount !== "number" || !Number.isFinite(total_amount) || total_amount < 0))
    || (notes !== undefined && notes !== null && typeof notes !== "string")) {
    res.status(400).json({ error: "Invalid budget fields" });
    return;
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO public.budgets (name, sector, currency, total_amount, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [name.trim().slice(0, 200), sector || null, currency || "ETB", total_amount ?? 0, notes || null, req.user!.id]
    );
    res.status(201).json(rows[0]);
  } catch (error) {
    console.error("Failed to create budget:", error);
    res.status(500).json({ error: "Failed to create budget" });
  }
});

router.delete("/admin/budgets/:budgetId", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  if (!uuidPattern.test(req.params.budgetId)) {
    res.status(400).json({ error: "Invalid budget ID" });
    return;
  }
  try {
    const { rowCount } = await pool.query("DELETE FROM public.budgets WHERE id = $1", [req.params.budgetId]);
    if (!rowCount) {
      res.status(404).json({ error: "Budget not found" });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to delete budget:", error);
    res.status(500).json({ error: "Failed to delete budget" });
  }
});

router.get("/admin/blog-posts", authMiddleware, adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query("SELECT * FROM public.blog_posts ORDER BY created_at DESC");
    res.json(rows);
  } catch (error) {
    console.error("Failed to load blog posts:", error);
    res.status(500).json({ error: "Failed to load blog posts" });
  }
});

router.post("/admin/blog-posts", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  const { title, excerpt, content, cover_image_url, published, slug } = req.body ?? {};
  if (typeof title !== "string" || !title.trim() || typeof slug !== "string" || !slug.trim()
    || (excerpt !== undefined && excerpt !== null && typeof excerpt !== "string")
    || (content !== undefined && typeof content !== "string")
    || (cover_image_url !== undefined && cover_image_url !== null && typeof cover_image_url !== "string")
    || (published !== undefined && typeof published !== "boolean")) {
    res.status(400).json({ error: "Invalid blog post fields" });
    return;
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO public.blog_posts (title, slug, excerpt, content, cover_image_url, published, author_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        title.trim().slice(0, 300),
        slug.trim().slice(0, 350),
        excerpt || null,
        content ?? "",
        cover_image_url || null,
        published ?? false,
        req.user!.id,
      ]
    );
    res.status(201).json(rows[0]);
  } catch (error) {
    console.error("Failed to create blog post:", error);
    res.status(500).json({ error: "Failed to create blog post" });
  }
});

router.patch("/admin/blog-posts/:postId", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  if (!uuidPattern.test(req.params.postId) || typeof req.body?.published !== "boolean") {
    res.status(400).json({ error: "Invalid post ID or published value" });
    return;
  }
  try {
    const { rows } = await pool.query(
      `UPDATE public.blog_posts SET published = $2, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.postId, req.body.published]
    );
    if (!rows[0]) {
      res.status(404).json({ error: "Blog post not found" });
      return;
    }
    res.json(rows[0]);
  } catch (error) {
    console.error("Failed to update blog post:", error);
    res.status(500).json({ error: "Failed to update blog post" });
  }
});

router.delete("/admin/blog-posts/:postId", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  if (!uuidPattern.test(req.params.postId)) {
    res.status(400).json({ error: "Invalid post ID" });
    return;
  }
  try {
    const { rowCount } = await pool.query("DELETE FROM public.blog_posts WHERE id = $1", [req.params.postId]);
    if (!rowCount) {
      res.status(404).json({ error: "Blog post not found" });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to delete blog post:", error);
    res.status(500).json({ error: "Failed to delete blog post" });
  }
});

router.get("/admin/knowledge/documents", authMiddleware, adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM public.knowledge_documents ORDER BY created_at DESC"
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load knowledge documents:", error);
    res.status(500).json({ error: "Failed to load knowledge documents" });
  }
});

router.delete(
  "/admin/knowledge/documents/:documentId",
  authMiddleware,
  adminMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    if (!uuidPattern.test(req.params.documentId)) {
      res.status(400).json({ error: "Invalid document ID" });
      return;
    }
    try {
      const { rowCount } = await pool.query(
        "DELETE FROM public.knowledge_documents WHERE id = $1",
        [req.params.documentId]
      );
      if (!rowCount) {
        res.status(404).json({ error: "Knowledge document not found" });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      console.error("Failed to delete knowledge document:", error);
      res.status(500).json({ error: "Failed to delete knowledge document" });
    }
  }
);

router.get("/knowledge/sectors", async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query("SELECT * FROM public.knowledge_sectors ORDER BY name");
    res.json(rows);
  } catch (error) {
    console.error("Failed to load knowledge sectors:", error);
    res.status(500).json({ error: "Failed to load knowledge sectors" });
  }
});

router.post("/admin/knowledge/sectors", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  const { name, description, color } = req.body ?? {};
  if (typeof name !== "string" || !name.trim()
    || (description !== undefined && description !== null && typeof description !== "string")
    || (color !== undefined && color !== null && typeof color !== "string")) {
    res.status(400).json({ error: "Invalid knowledge sector fields" });
    return;
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO public.knowledge_sectors (name, description, color)
       VALUES ($1, $2, $3) RETURNING *`,
      [name.trim().slice(0, 120), description || null, color || "#3B82F6"]
    );
    res.status(201).json(rows[0]);
  } catch (error) {
    console.error("Failed to create knowledge sector:", error);
    res.status(500).json({ error: "Failed to create knowledge sector" });
  }
});

router.post("/admin/knowledge/sectors/import", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  const sectors = req.body?.sectors;
  if (!Array.isArray(sectors) || sectors.some((sector) =>
    !sector || typeof sector.name !== "string" || !sector.name.trim()
    || (sector.description !== undefined && typeof sector.description !== "string")
    || (sector.color !== undefined && typeof sector.color !== "string")
  )) {
    res.status(400).json({ error: "Invalid knowledge sectors" });
    return;
  }
  if (sectors.length > 200) {
    res.status(400).json({ error: "At most 200 sectors can be imported at once" });
    return;
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO public.knowledge_sectors (name, description, color)
       SELECT left(trim(item.name), 120), item.description, COALESCE(item.color, '#3B82F6')
       FROM jsonb_to_recordset($1::jsonb) AS item(name text, description text, color text)
       ON CONFLICT (name) DO NOTHING
       RETURNING id, name, description, color`,
      [JSON.stringify(sectors)]
    );
    res.status(201).json(rows);
  } catch (error) {
    console.error("Failed to import knowledge sectors:", error);
    res.status(500).json({ error: "Failed to import knowledge sectors" });
  }
});

router.put("/admin/knowledge/sectors/:sectorId", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  const { name, description, color } = req.body ?? {};
  if (!uuidPattern.test(req.params.sectorId) || typeof name !== "string" || !name.trim()
    || (description !== undefined && description !== null && typeof description !== "string")
    || (color !== undefined && color !== null && typeof color !== "string")) {
    res.status(400).json({ error: "Invalid knowledge sector fields" });
    return;
  }
  try {
    const { rows } = await pool.query(
      `UPDATE public.knowledge_sectors SET name = $2, description = $3, color = $4, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.sectorId, name.trim().slice(0, 120), description || null, color || "#3B82F6"]
    );
    if (!rows[0]) {
      res.status(404).json({ error: "Knowledge sector not found" });
      return;
    }
    res.json(rows[0]);
  } catch (error) {
    console.error("Failed to update knowledge sector:", error);
    res.status(500).json({ error: "Failed to update knowledge sector" });
  }
});

router.delete("/admin/knowledge/sectors/:sectorId", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  if (!uuidPattern.test(req.params.sectorId)) {
    res.status(400).json({ error: "Invalid sector ID" });
    return;
  }
  try {
    const { rowCount } = await pool.query(
      "DELETE FROM public.knowledge_sectors WHERE id = $1",
      [req.params.sectorId]
    );
    if (!rowCount) {
      res.status(404).json({ error: "Knowledge sector not found" });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to delete knowledge sector:", error);
    res.status(500).json({ error: "Failed to delete knowledge sector" });
  }
});

router.post("/admin/knowledge/search", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  const { query, sectorId, language } = req.body ?? {};
  if (typeof query !== "string" || !query.trim()
    || (sectorId !== undefined && sectorId !== null && !uuidPattern.test(sectorId))
    || (language !== undefined && typeof language !== "string")) {
    res.status(400).json({ error: "Invalid search request" });
    return;
  }
  try {
    const chunks = await searchKnowledge(query.trim(), 5, language ?? "en", sectorId ?? undefined);
    res.json(chunks);
  } catch (error) {
    console.error("Failed to search knowledge base:", error);
    res.status(500).json({ error: "Failed to search knowledge base" });
  }
});

export default router;
