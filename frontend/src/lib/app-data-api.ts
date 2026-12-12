import { supabase } from "@/integrations/supabase/client";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";
type AuthMode = "required" | "optional" | "none";

async function request<T>(
  path: string,
  init: RequestInit = {},
  auth: AuthMode = "required"
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  if (auth !== "none") {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (!session && auth === "required") throw new Error("You must be signed in to continue.");
    if (session) headers.set("Authorization", `Bearer ${session.access_token}`);
  }

  const response = await fetch(`${API_URL}/api${path}`, { ...init, headers });
  const payload = await response.json() as T & { error?: string };
  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status})`);
  }
  return payload;
}

const json = (method: string, value?: unknown): RequestInit => ({
  method,
  ...(value === undefined ? {} : { body: JSON.stringify(value) }),
});

export const appDataApi = {
  profile: {
    get: () => request<Record<string, unknown> | null>("/profile"),
    update: (values: { display_name: string; company_name: string; phone_number: string }) =>
      request<Record<string, unknown>>("/profile", json("PATCH", values)),
  },
  roles: {
    mine: () => request<string[]>("/roles/me"),
  },
  notifications: {
    list: () => request<Array<Record<string, unknown>>>("/notifications"),
    markRead: (id: string) => request<{ ok: boolean }>(`/notifications/${encodeURIComponent(id)}/read`, json("PATCH")),
  },
  experts: {
    listPublic: () => request<Array<Record<string, unknown>>>("/experts", {}, "none"),
    myProfile: () => request<Record<string, unknown> | null>("/experts/me"),
    saveProfile: (values: Record<string, unknown>) => request<Record<string, unknown>>("/experts/me", json("PUT", values)),
    apply: (values: { name: string; industry: string }) => request<{ id: string }>("/expert-applications", json("POST", values)),
    listAdmin: () => request<Array<Record<string, unknown>>>("/admin/experts"),
    approve: (id: string) => request<{ ok: boolean }>(`/admin/experts/${encodeURIComponent(id)}/approve`, json("POST")),
    deny: (id: string) => request<{ ok: boolean }>(`/admin/experts/${encodeURIComponent(id)}`, json("DELETE")),
    revoke: (id: string) => request<{ ok: boolean }>(`/admin/experts/${encodeURIComponent(id)}/revoke`, json("POST")),
  },
  expertBookings: {
    create: (values: Record<string, unknown>) => request<Record<string, unknown>>("/expert-bookings", json("POST", values)),
    mine: () => request<Array<Record<string, unknown>>>("/expert-bookings/mine"),
    assigned: () => request<Array<Record<string, unknown>>>("/expert-bookings/assigned"),
    listAdmin: () => request<Array<Record<string, unknown>>>("/admin/expert-bookings"),
    update: (id: string, status: string) =>
      request<Record<string, unknown>>(`/expert-bookings/${encodeURIComponent(id)}`, json("PATCH", { status })),
  },
  appointments: {
    create: (values: Record<string, unknown>) => request<Record<string, unknown>>("/consultant-appointments", json("POST", values)),
    listAdmin: () => request<Array<Record<string, unknown>>>("/admin/consultant-appointments"),
    updateAdmin: (id: string, status: string) =>
      request<Record<string, unknown>>(`/admin/consultant-appointments/${encodeURIComponent(id)}`, json("PATCH", { status })),
    audit: (id: string) =>
      request<Array<Record<string, unknown>>>(`/admin/consultant-appointments/${encodeURIComponent(id)}/audit`),
  },
  admin: {
    users: () => request<Array<Record<string, unknown>>>("/admin/users"),
    dashboard: () => request<Record<string, unknown>>("/admin/dashboard"),
    feedback: () => request<Array<Record<string, unknown>>>("/admin/feedback"),
    budgets: () => request<Array<Record<string, unknown>>>("/admin/budgets"),
    createBudget: (values: Record<string, unknown>) => request<Record<string, unknown>>("/admin/budgets", json("POST", values)),
    deleteBudget: (id: string) => request<{ ok: boolean }>(`/admin/budgets/${encodeURIComponent(id)}`, json("DELETE")),
    blogPosts: () => request<Array<Record<string, unknown>>>("/admin/blog-posts"),
    createBlogPost: (values: Record<string, unknown>) => request<Record<string, unknown>>("/admin/blog-posts", json("POST", values)),
    setBlogPublished: (id: string, published: boolean) =>
      request<Record<string, unknown>>(`/admin/blog-posts/${encodeURIComponent(id)}`, json("PATCH", { published })),
    deleteBlogPost: (id: string) => request<{ ok: boolean }>(`/admin/blog-posts/${encodeURIComponent(id)}`, json("DELETE")),
    knowledgeDocuments: () => request<Array<Record<string, unknown>>>("/admin/knowledge/documents"),
    deleteKnowledgeDocument: (id: string) =>
      request<{ ok: boolean }>(`/admin/knowledge/documents/${encodeURIComponent(id)}`, json("DELETE")),
  },
  knowledge: {
    sectors: () => request<Array<Record<string, unknown>>>("/knowledge/sectors", {}, "none"),
    createSector: (values: Record<string, unknown>) => request<Record<string, unknown>>("/admin/knowledge/sectors", json("POST", values)),
    importSectors: (sectors: Array<{ name: string; description: string; color: string }>) =>
      request<Array<Record<string, unknown>>>("/admin/knowledge/sectors/import", json("POST", { sectors })),
    updateSector: (id: string, values: Record<string, unknown>) =>
      request<Record<string, unknown>>(`/admin/knowledge/sectors/${encodeURIComponent(id)}`, json("PUT", values)),
    deleteSector: (id: string) =>
      request<{ ok: boolean }>(`/admin/knowledge/sectors/${encodeURIComponent(id)}`, json("DELETE")),
    search: (query: string, sectorId?: string | null, language = "en") =>
      request<Array<Record<string, unknown>>>("/admin/knowledge/search", json("POST", { query, sectorId, language })),
  },
  marketplace: {
    templates: () => request<Array<Record<string, unknown>>>("/marketplace/templates", {}, "none"),
    document: (id: string) =>
      request<{ full_document: string }>(`/marketplace/templates/${encodeURIComponent(id)}/document`, {}, "optional"),
    mySubmissions: () => request<Array<Record<string, unknown>>>("/marketplace/submissions/mine"),
    submit: (values: Record<string, unknown>) => request<Record<string, unknown>>("/marketplace/submissions", json("POST", values)),
    adminTemplates: () => request<Array<Record<string, unknown>>>("/admin/marketplace/templates"),
    createTemplate: (values: Record<string, unknown>) => request<Record<string, unknown>>("/admin/marketplace/templates", json("POST", values)),
    promoteReady: () => request<{ promoted: number }>("/admin/marketplace/templates/promote-ready", json("POST")),
    review: (id: string, status: "approved" | "rejected", review_note: string | null) =>
      request<{ ok: boolean }>(`/admin/marketplace/templates/${encodeURIComponent(id)}/review`, json("PATCH", { status, review_note })),
    deleteTemplate: (id: string) =>
      request<{ ok: boolean }>(`/admin/marketplace/templates/${encodeURIComponent(id)}`, json("DELETE")),
    purchase: (values: { template_id: string; payment_method: string; transaction_ref: string }) =>
      request<Record<string, unknown>>("/marketplace/purchases", json("POST", values)),
    purchases: () => request<Array<Record<string, unknown>>>("/admin/template-purchases"),
    updatePurchase: (id: string, status: "approved" | "rejected") =>
      request<Record<string, unknown>>(`/admin/template-purchases/${encodeURIComponent(id)}`, json("PATCH", { status })),
  },
};

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  return request<T>(path, init);
}
