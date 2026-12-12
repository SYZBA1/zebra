import { createClient } from "@supabase/supabase-js";
import pool from "../src/lib/db";

const sourceUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const apply = process.argv.includes("--apply");
const allowedArgs = new Set(["--apply"]);
const unexpectedArgs = process.argv.slice(2).filter((arg) => !allowedArgs.has(arg));

const tables = [
  "profiles",
  "projects",
  "notifications",
  "knowledge_sectors",
  "knowledge_documents",
  "knowledge_chunks",
  "health_questions",
  "marketplace_templates",
  "health_assessments",
  "chat_conversations",
  "chat_messages",
  "consultant_appointments",
  "user_roles",
  "appointment_audit_log",
  "visitor_feedback",
  "blog_posts",
  "budgets",
  "template_purchases",
  "experts",
  "expert_bookings",
  "business_documents",
] as const;

const pageSize = 500;

function assertEnvironment() {
  if (!sourceUrl || !serviceRoleKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured in backend/.env");
  }
  if (unexpectedArgs.length) {
    throw new Error(`Unsupported arguments: ${unexpectedArgs.join(", ")}`);
  }
}

function quoteIdentifier(identifier: string): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(identifier)) {
    throw new Error(`Unexpected database identifier: ${identifier}`);
  }
  return `"${identifier}"`;
}

function normalizeValue(table: string, column: string, value: unknown): unknown {
  if (table === "knowledge_chunks" && column === "embedding" && typeof value === "string") {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length !== 1024
      || parsed.some((item) => typeof item !== "number" || !Number.isFinite(item))) {
      throw new Error("Encountered an invalid 1024-dimension knowledge embedding");
    }
    return parsed;
  }
  return value;
}

async function main() {
  assertEnvironment();
  const supabase = createClient(sourceUrl!, serviceRoleKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const copyTable = async (table: (typeof tables)[number]): Promise<number> => {
    let start = 0;
    let copied = 0;

    while (true) {
      const { data, error } = await supabase
        .from(table)
        .select("*")
        .order("id", { ascending: true })
        .range(start, start + pageSize - 1);
      if (error) throw new Error(`Could not read ${table} from Supabase: ${error.message}`);
      if (!data?.length) break;

      if (apply) {
        const columns = Object.keys(data[0]);
        if (!columns.length || data.some((row) => Object.keys(row).some((column) => !columns.includes(column)))) {
          throw new Error(`Unexpected row shape returned for ${table}`);
        }
        const columnSql = columns.map(quoteIdentifier).join(", ");
        const values: unknown[] = [];
        const valueRows = data.map((row) => {
          const placeholders = columns.map((column) => {
            values.push(normalizeValue(table, column, row[column as keyof typeof row]));
            return `$${values.length}`;
          });
          return `(${placeholders.join(", ")})`;
        });
        const result = await pool.query(
          `INSERT INTO public.${quoteIdentifier(table)} (${columnSql})
           VALUES ${valueRows.join(", ")}
           ON CONFLICT DO NOTHING`,
          values
        );
        copied += result.rowCount ?? 0;
      } else {
        copied += data.length;
      }

      start += data.length;
      if (data.length < pageSize) break;
    }

    return copied;
  };
  let total = 0;
  try {
    const sourceErrors = await Promise.all(tables.map(async (table) => {
      const { error } = await supabase.from(table).select("*").limit(0);
      return error ? `${table}: ${error.message}` : null;
    }));
    const unavailableTables = sourceErrors.filter((error): error is string => error !== null);
    if (unavailableTables.length) {
      throw new Error(
        `Source preflight failed; no rows were imported. Could not read public tables: ${unavailableTables.join("; ")}. `
        + "Verify SUPABASE_URL points to the project containing these tables and that its API schema cache is current."
      );
    }

    for (const table of tables) {
      const rows = await copyTable(table);
      total += rows;
      console.log(`${apply ? "Imported" : "Would import"} ${rows} rows from ${table}`);
    }
    console.log(`${apply ? "Import complete" : "Dry run complete"}: ${total} source rows.`);
    if (!apply) console.log("Review the counts, then rerun with --apply to insert rows into local PostgreSQL.");
  } finally {
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  console.error("Supabase data migration failed:", error);
  process.exitCode = 1;
});
