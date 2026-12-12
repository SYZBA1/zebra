import { Router, Request, Response } from "express";
import pool from "../lib/db";
import { authMiddleware } from "../middleware/authMiddleware";

const router = Router();
const profileFields = new Set(["display_name", "company_name", "phone_number", "avatar_url"]);

router.get("/profile", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `INSERT INTO public.profiles (user_id)
       VALUES ($1)
       ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id
       RETURNING *`,
      [req.user!.id]
    );
    res.json(rows[0]);
  } catch (error) {
    console.error("Failed to load profile:", error);
    res.status(500).json({ error: "Failed to load profile" });
  }
});

router.patch("/profile", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    res.status(400).json({ error: "Request body must be an object" });
    return;
  }
  const entries = Object.entries(req.body as Record<string, unknown>);
  if (!entries.length || entries.some(([field]) => !profileFields.has(field))) {
    res.status(400).json({ error: "Invalid profile fields" });
    return;
  }
  if (entries.some(([, value]) => value !== null && typeof value !== "string")) {
    res.status(400).json({ error: "Profile values must be strings or null" });
    return;
  }

  try {
    const values: unknown[] = [req.user!.id];
    const assignments = entries.map(([field, value]) => {
      values.push(typeof value === "string" ? value.trim().slice(0, 500) : value);
      return `${field} = $${values.length}`;
    });
    const { rows } = await pool.query(
      `INSERT INTO public.profiles (user_id)
       VALUES ($1)
       ON CONFLICT (user_id) DO UPDATE SET ${assignments.join(", ")}, updated_at = now()
       RETURNING *`,
      values
    );
    res.json(rows[0]);
  } catch (error) {
    console.error("Failed to update profile:", error);
    res.status(500).json({ error: "Failed to update profile" });
  }
});

router.get("/roles/me", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    await pool.query(
      `INSERT INTO public.profiles (user_id)
       VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
      [req.user!.id]
    );
    const { rows } = await pool.query(
      "SELECT role FROM public.user_roles WHERE user_id = $1 ORDER BY role",
      [req.user!.id]
    );
    res.json(rows.map((row) => row.role));
  } catch (error) {
    console.error("Failed to load user roles:", error);
    res.status(500).json({ error: "Failed to load user roles" });
  }
});

router.get("/notifications", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM public.notifications
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [req.user!.id]
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load notifications:", error);
    res.status(500).json({ error: "Failed to load notifications" });
  }
});

router.patch("/notifications/:notificationId/read", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `UPDATE public.notifications SET is_read = true
       WHERE id = $1 AND user_id = $2 RETURNING id`,
      [req.params.notificationId, req.user!.id]
    );
    if (!rows[0]) {
      res.status(404).json({ error: "Notification not found" });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to mark notification as read:", error);
    res.status(500).json({ error: "Failed to update notification" });
  }
});

export default router;
