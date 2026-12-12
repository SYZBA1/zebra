import { Router, Request, Response } from "express";
import type { PoolClient } from "pg";
import pool from "../lib/db";
import { authMiddleware } from "../middleware/authMiddleware";
import { adminMiddleware } from "../middleware/adminMiddleware";
import { roleMiddleware } from "../middleware/roleMiddleware";

const router = Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bookingStatuses = new Set(["pending", "pending_approval", "confirmed", "completed", "rejected", "cancelled"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validExpertProfile(body: unknown): body is Record<string, unknown> {
  if (!isRecord(body)) return false;
  const stringFields = ["name", "title", "industry", "bio", "offering", "deliverable"];
  return stringFields.every((field) => typeof body[field] === "string")
    && Array.isArray(body.tags)
    && body.tags.every((tag) => typeof tag === "string")
    && typeof body.price_etb === "number" && Number.isFinite(body.price_etb) && body.price_etb >= 0
    && Number.isInteger(body.years_experience) && (body.years_experience as number) >= 0
    && typeof body.online === "boolean";
}

function validBooking(body: unknown): body is Record<string, unknown> {
  if (!isRecord(body) || typeof body.expert_id !== "string" || !uuidPattern.test(body.expert_id)) return false;
  return typeof body.full_name === "string" && body.full_name.trim().length >= 2 && body.full_name.length <= 100
    && typeof body.email === "string" && body.email.length <= 255
    && typeof body.topic === "string" && body.topic.trim().length >= 2 && body.topic.length <= 150
    && ["telebirr", "cbe", "stripe"].includes(String(body.payment_method))
    && typeof body.transaction_ref === "string" && body.transaction_ref.length >= 6 && body.transaction_ref.length <= 100
    && (body.phone === undefined || body.phone === null || typeof body.phone === "string")
    && (body.description === undefined || body.description === null || typeof body.description === "string")
    && (body.preferred_date === undefined || body.preferred_date === null || typeof body.preferred_date === "string")
    && (body.preferred_time === undefined || body.preferred_time === null || typeof body.preferred_time === "string");
}

async function addNotification(
  client: PoolClient,
  userId: string,
  title: string,
  message: string,
  metadata: Record<string, string>
) {
  await client.query(
    `INSERT INTO public.notifications (user_id, type, title, message, metadata)
     VALUES ($1, 'booking', $2, $3, $4::jsonb)`,
    [userId, title, message, JSON.stringify(metadata)]
  );
}

router.get("/experts", async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT id, user_id, name, title, industry, bio, tags, price_etb, years_experience,
              rating, appointments, approval_rate, offering, deliverable, verified, online,
              accent, initials, created_at, updated_at
       FROM public.experts WHERE verified = true ORDER BY rating DESC, created_at DESC`
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load public experts:", error);
    res.status(500).json({ error: "Failed to load experts" });
  }
});

router.post("/expert-applications", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 100) : "";
  const industry = typeof req.body?.industry === "string" ? req.body.industry.trim().slice(0, 100) : "";
  if (!name || !industry) {
    res.status(400).json({ error: "Name and industry are required" });
    return;
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO public.experts
        (user_id, name, title, industry, bio, verified, online, initials)
       VALUES ($1, $2, 'New Consultant', $3, 'Pending profile completion.', false, false, $4)
       ON CONFLICT (user_id) DO NOTHING
       RETURNING id`,
      [req.user!.id, name, industry, name.slice(0, 2).toUpperCase()]
    );
    if (!rows[0]) {
      res.status(409).json({ error: "An expert application already exists for this account" });
      return;
    }
    res.status(201).json({ id: rows[0].id });
  } catch (error) {
    console.error("Failed to submit expert application:", error);
    res.status(500).json({ error: "Failed to submit expert application" });
  }
});

router.get("/experts/me", authMiddleware, roleMiddleware("expert"), async (req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM public.experts WHERE user_id = $1 LIMIT 1",
      [req.user!.id]
    );
    res.json(rows[0] ?? null);
  } catch (error) {
    console.error("Failed to load expert profile:", error);
    res.status(500).json({ error: "Failed to load expert profile" });
  }
});

router.put("/experts/me", authMiddleware, roleMiddleware("expert"), async (req: Request, res: Response): Promise<void> => {
  if (!validExpertProfile(req.body)) {
    res.status(400).json({ error: "Invalid expert profile" });
    return;
  }
  const profile = req.body;
  try {
    const { rows } = await pool.query(
      `INSERT INTO public.experts
        (user_id, name, title, industry, bio, tags, price_etb, years_experience,
         offering, deliverable, online, initials)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (user_id) DO UPDATE SET
         name = EXCLUDED.name, title = EXCLUDED.title, industry = EXCLUDED.industry,
         bio = EXCLUDED.bio, tags = EXCLUDED.tags, price_etb = EXCLUDED.price_etb,
         years_experience = EXCLUDED.years_experience, offering = EXCLUDED.offering,
         deliverable = EXCLUDED.deliverable, online = EXCLUDED.online,
         initials = EXCLUDED.initials, updated_at = now()
       RETURNING *`,
      [
        req.user!.id,
        String(profile.name).trim().slice(0, 100),
        String(profile.title).trim().slice(0, 150),
        String(profile.industry).trim().slice(0, 100),
        String(profile.bio).slice(0, 5000),
        profile.tags,
        profile.price_etb,
        profile.years_experience,
        String(profile.offering).slice(0, 500),
        String(profile.deliverable).slice(0, 500),
        profile.online,
        String(profile.name).split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "EX",
      ]
    );
    res.json(rows[0]);
  } catch (error) {
    console.error("Failed to save expert profile:", error);
    res.status(500).json({ error: "Failed to save expert profile" });
  }
});

router.get("/admin/experts", authMiddleware, adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT e.*, p.display_name AS account_name
       FROM public.experts e
       LEFT JOIN public.profiles p ON p.user_id = e.user_id
       ORDER BY e.created_at DESC`
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load expert applications:", error);
    res.status(500).json({ error: "Failed to load expert applications" });
  }
});

router.post("/admin/experts/:expertId/approve", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  if (!uuidPattern.test(req.params.expertId)) {
    res.status(400).json({ error: "Invalid expert ID" });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ user_id: string | null }>(
      "UPDATE public.experts SET verified = true, updated_at = now() WHERE id = $1 RETURNING user_id",
      [req.params.expertId]
    );
    if (!rows[0]?.user_id) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Expert application not found or has no linked account" });
      return;
    }
    await client.query(
      `INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'expert')
       ON CONFLICT (user_id, role) DO NOTHING`,
      [rows[0].user_id]
    );
    await client.query("COMMIT");
    res.json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Failed to approve expert:", error);
    res.status(500).json({ error: "Failed to approve expert" });
  } finally {
    client.release();
  }
});

router.delete("/admin/experts/:expertId", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  if (!uuidPattern.test(req.params.expertId)) {
    res.status(400).json({ error: "Invalid expert ID" });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ user_id: string | null }>(
      "DELETE FROM public.experts WHERE id = $1 RETURNING user_id",
      [req.params.expertId]
    );
    if (!rows[0]) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Expert not found" });
      return;
    }
    if (rows[0].user_id) {
      await client.query("DELETE FROM public.user_roles WHERE user_id = $1 AND role = 'expert'", [rows[0].user_id]);
    }
    await client.query("COMMIT");
    res.json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Failed to deny expert application:", error);
    res.status(500).json({ error: "Failed to deny expert application" });
  } finally {
    client.release();
  }
});

router.post("/admin/experts/:expertId/revoke", authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  if (!uuidPattern.test(req.params.expertId)) {
    res.status(400).json({ error: "Invalid expert ID" });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ user_id: string | null }>(
      `UPDATE public.experts SET verified = false, online = false, updated_at = now()
       WHERE id = $1 RETURNING user_id`,
      [req.params.expertId]
    );
    if (!rows[0]) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Expert not found" });
      return;
    }
    if (rows[0].user_id) {
      await client.query("DELETE FROM public.user_roles WHERE user_id = $1 AND role = 'expert'", [rows[0].user_id]);
    }
    await client.query("COMMIT");
    res.json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Failed to revoke expert access:", error);
    res.status(500).json({ error: "Failed to revoke expert access" });
  } finally {
    client.release();
  }
});

router.post("/expert-bookings", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  if (!validBooking(req.body)) {
    res.status(400).json({ error: "Invalid booking details" });
    return;
  }
  const body = req.body;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const expertResult = await client.query<{ user_id: string | null; price_etb: string }>(
      "SELECT user_id, price_etb FROM public.experts WHERE id = $1 AND verified = true",
      [body.expert_id]
    );
    const expert = expertResult.rows[0];
    if (!expert) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Verified expert not found" });
      return;
    }
    const { rows } = await client.query(
      `INSERT INTO public.expert_bookings
        (user_id, expert_id, expert_user_id, full_name, email, phone, topic, description,
         preferred_date, preferred_time, amount_etb, payment_method, transaction_ref, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'pending_approval')
       RETURNING *`,
      [
        req.user!.id, body.expert_id, expert.user_id, String(body.full_name).trim(),
        String(body.email).trim(), body.phone || null, String(body.topic).trim(),
        body.description || null, body.preferred_date || null, body.preferred_time || null,
        expert.price_etb, body.payment_method, String(body.transaction_ref).trim().toUpperCase(),
      ]
    );
    const booking = rows[0];
    const admins = await client.query<{ user_id: string }>(
      "SELECT user_id FROM public.user_roles WHERE role = 'admin'"
    );
    for (const admin of admins.rows) {
      await addNotification(client, admin.user_id, "New expert booking — payment pending verification",
        `${booking.full_name} booked: ${booking.topic} (ETB ${booking.amount_etb}, Tx ${booking.transaction_ref})`,
        { booking_id: booking.id, expert_id: String(body.expert_id) });
    }
    await client.query("COMMIT");
    res.status(201).json(booking);
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Failed to create expert booking:", error);
    res.status(500).json({ error: "Failed to create expert booking" });
  } finally {
    client.release();
  }
});

router.get("/expert-bookings/mine", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT b.*, json_build_object('name', e.name, 'title', e.title, 'industry', e.industry) AS experts
       FROM public.expert_bookings b
       LEFT JOIN public.experts e ON e.id = b.expert_id
       WHERE b.user_id = $1 ORDER BY b.created_at DESC`,
      [req.user!.id]
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load user bookings:", error);
    res.status(500).json({ error: "Failed to load bookings" });
  }
});

router.get("/expert-bookings/assigned", authMiddleware, roleMiddleware("expert"), async (req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM public.expert_bookings
       WHERE expert_user_id = $1 ORDER BY created_at DESC`,
      [req.user!.id]
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load assigned bookings:", error);
    res.status(500).json({ error: "Failed to load bookings" });
  }
});

router.get("/admin/expert-bookings", authMiddleware, adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT b.*, json_build_object('name', e.name, 'industry', e.industry) AS experts
       FROM public.expert_bookings b
       LEFT JOIN public.experts e ON e.id = b.expert_id
       ORDER BY b.created_at DESC`
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load all expert bookings:", error);
    res.status(500).json({ error: "Failed to load bookings" });
  }
});

router.patch("/expert-bookings/:bookingId", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  const { bookingId } = req.params;
  const status = req.body?.status;
  if (!uuidPattern.test(bookingId) || typeof status !== "string" || !bookingStatuses.has(status)) {
    res.status(400).json({ error: "Invalid booking status or ID" });
    return;
  }

  const userId = req.user!.id;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: currentRows } = await client.query<{
      user_id: string;
      expert_user_id: string | null;
      full_name: string;
      topic: string;
      status: string;
    }>(
      "SELECT user_id, expert_user_id, full_name, topic, status FROM public.expert_bookings WHERE id = $1 FOR UPDATE",
      [bookingId]
    );
    const current = currentRows[0];
    if (!current) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Booking not found" });
      return;
    }

    const isAdmin = await client.query(
      "SELECT 1 FROM public.user_roles WHERE user_id = $1 AND role = 'admin'",
      [userId]
    );
    const isExpert = current.expert_user_id === userId;
    const isOwner = current.user_id === userId;
    const validTransition = isAdmin.rowCount
      ? true
      : isExpert
        ? (current.status === "pending_approval" && ["confirmed", "rejected"].includes(status))
          || (current.status === "confirmed" && status === "completed")
        : isOwner && ["pending", "pending_approval"].includes(current.status) && status === "cancelled";
    if (!validTransition) {
      await client.query("ROLLBACK");
      res.status(403).json({ error: "You cannot make that booking status change" });
      return;
    }

    const { rows } = await client.query(
      `UPDATE public.expert_bookings SET status = $2, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [bookingId, status]
    );
    if (current.status !== status) {
      await addNotification(client, current.user_id, `Booking ${status}`,
        `Your booking for "${current.topic}" is now ${status}.`, { booking_id: bookingId });
      if (current.expert_user_id) {
        const title = status === "confirmed" ? "Booking confirmed — login to manage"
          : status === "rejected" ? "Booking rejected by admin" : `Booking status: ${status}`;
        await addNotification(client, current.expert_user_id, title,
          `${current.full_name} — ${current.topic}`, { booking_id: bookingId });
      }
    }
    await client.query("COMMIT");
    res.json(rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Failed to update expert booking:", error);
    res.status(500).json({ error: "Failed to update booking" });
  } finally {
    client.release();
  }
});

export default router;
