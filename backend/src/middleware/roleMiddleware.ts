import { Request, Response, NextFunction } from "express";
import pool from "../lib/db";

export function roleMiddleware(role: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    try {
      const { rowCount } = await pool.query(
        "SELECT 1 FROM public.user_roles WHERE user_id = $1 AND role = $2 LIMIT 1",
        [req.user.id, role]
      );
      if (!rowCount) {
        res.status(403).json({ error: `${role} access required` });
        return;
      }
      next();
    } catch (error) {
      console.error(`roleMiddleware (${role}) error:`, error);
      res.status(500).json({ error: "Authorization check failed" });
    }
  };
}
