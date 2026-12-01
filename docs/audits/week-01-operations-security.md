# Week 1 — Operations and security audit

**Planned day:** Thursday, November 5, 2026  
**Reviewed:** November 8, 2026  
**Scope:** Backend authentication, PostgreSQL connection configuration, API operations  
**Runtime verification:** Not performed; Railway database and deployed API were not available during this review.

## Findings

| Priority | Finding | Evidence | Follow-up |
|---|---|---|---|
| High | The project API's authentication and user-scoped operations are verified at code level, but deployed login and project operations have not been runtime-tested. | `backend/src/middleware/authMiddleware.ts`, `backend/src/middleware/authMiddleware.test.ts` | With an approved test account and deployed API, verify login, list, create, update, delete, and restore before release. |
| Medium | PostgreSQL TLS verifies certificates by default. `DATABASE_SSL=false` disables TLS, and `DATABASE_TLS_REJECT_UNAUTHORIZED=false` disables certificate verification. | `backend/src/lib/db.ts` | Keep certificate verification enabled in deployed environments and verify TLS connectivity against the provisioned database. |
| Low | The backend's fallback CORS origin did not match the Vite development port documented by the project. The fallback and example configuration now use port 8080. | `backend/src/index.ts`, `backend/.env.example`, `README.md` | Keep the configured frontend origin aligned with the deployment URL. |

## Checks completed

- Project API queries scope reads and writes by the authenticated `user_id`.
- Project routes require the authentication middleware.
- An automated middleware test confirms the extracted bearer token is passed to Supabase's `getUser(token)`.
- Backend unit tests and TypeScript build pass locally.
- PostgreSQL TLS certificate verification is enabled by default.
- Local frontend CORS configuration matches Vite's documented port.
- `.env` files are excluded by `.gitignore`; no live connection string was added to this audit.
- API security headers, CORS allow-listing, and rate limiting are configured in the Express app.

## Acceptance status

Code-level findings above are resolved or documented. Runtime authentication, deployed database TLS/connectivity, backup/recovery, and production CORS remain unverified and require an approved deployment environment.
