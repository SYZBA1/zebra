import { Router, Request, Response } from "express";
import pool from "../lib/db";
import { authMiddleware } from "../middleware/authMiddleware";
import { adminMiddleware } from "../middleware/adminMiddleware";

const router = Router();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const appointmentStatuses = new Set(["pending", "confirmed", "completed", "cancelled"]);

function isOptionalString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === "string";
}

router.post("/consultant-appointments", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)
    || typeof body.full_name !== "string" || body.full_name.trim().length < 2
    || typeof body.email !== "string" || !body.email.includes("@")
    || typeof body.topic !== "string" || body.topic.trim().length < 2
    || !isOptionalString(body.conversation_id) || !isOptionalString(body.phone)
    || !isOptionalString(body.description) || !isOptionalString(body.preferred_date)
    || !isOptionalString(body.preferred_time)
    || (body.language !== undefined && typeof body.language !== "string")) {
    res.status(400).json({ error: "Invalid appointment details" });
    return;
  }
  if (body.conversation_id && !uuidPattern.test(body.conversation_id)) {
    res.status(400).json({ error: "Invalid conversation ID" });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `INSERT INTO public.consultant_appointments
        (user_id, conversation_id, full_name, email, phone, topic, description,
         preferred_date, preferred_time, language)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        req.user!.id,
        body.conversation_id || null,
        body.full_name.trim().slice(0, 100),
        body.email.trim().slice(0, 255),
        body.phone?.trim().slice(0, 30) || null,
        body.topic.trim().slice(0, 150),
        body.description?.trim().slice(0, 1000) || null,
        body.preferred_date || null,
        body.preferred_time?.slice(0, 20) || null,
        typeof body.language === "string" ? body.language.slice(0, 10) : "en",
      ]
    );
    await client.query(
      `INSERT INTO public.appointment_audit_log (appointment_id, changed_by, old_status, new_status)
       VALUES ($1, $2, NULL, $3)`,
      [rows[0].id, req.user!.id, rows[0].status]
    );
    await client.query("COMMIT");
    res.status(201).json(rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Failed to create consultant appointment:", error);
    res.status(500).json({ error: "Failed to create appointment" });
  } finally {
    client.release();
  }
});

router.get("/admin/consultant-appointments", authMiddleware, adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM public.consultant_appointments ORDER BY created_at DESC"
    );
    res.json(rows);
  } catch (error) {
    console.error("Failed to load consultant appointments:", error);
    res.status(500).json({ error: "Failed to load appointments" });
  }
});

router.get(
  "/admin/consultant-appointments/:appointmentId/audit",
  authMiddleware,
  adminMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    if (!uuidPattern.test(req.params.appointmentId)) {
      res.status(400).json({ error: "Invalid appointment ID" });
      return;
    }
    try {
      const { rows } = await pool.query(
        `SELECT a.id, a.changed_by, a.old_status, a.new_status, a.created_at,
                p.display_name AS changer_name
         FROM public.appointment_audit_log a
         LEFT JOIN public.profiles p ON p.user_id = a.changed_by
         WHERE a.appointment_id = $1 ORDER BY a.created_at DESC`,
        [req.params.appointmentId]
      );
      res.json(rows);
    } catch (error) {
      console.error("Failed to load appointment audit log:", error);
      res.status(500).json({ error: "Failed to load appointment history" });
    }
  }
);

router.patch(
  "/admin/consultant-appointments/:appointmentId",
  authMiddleware,
  adminMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    const { appointmentId } = req.params;
    const { status } = req.body ?? {};
    if (!uuidPattern.test(appointmentId) || typeof status !== "string" || !appointmentStatuses.has(status)) {
      res.status(400).json({ error: "Invalid appointment status or ID" });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query<{ status: string }>(
        "SELECT status FROM public.consultant_appointments WHERE id = $1 FOR UPDATE",
        [appointmentId]
      );
      if (!current.rows[0]) {
        await client.query("ROLLBACK");
        res.status(404).json({ error: "Appointment not found" });
        return;
      }
      const { rows } = await client.query(
        `UPDATE public.consultant_appointments SET status = $2, updated_at = now()
         WHERE id = $1 RETURNING *`,
        [appointmentId, status]
      );
      if (current.rows[0].status !== status) {
        await client.query(
          `INSERT INTO public.appointment_audit_log (appointment_id, changed_by, old_status, new_status)
           VALUES ($1, $2, $3, $4)`,
          [appointmentId, req.user!.id, current.rows[0].status, status]
        );
      }
      await client.query("COMMIT");
      res.json(rows[0]);
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("Failed to update consultant appointment:", error);
      res.status(500).json({ error: "Failed to update appointment" });
    } finally {
      client.release();
    }
  }
);

export default router;
