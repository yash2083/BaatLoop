## Project rules

- UI reads and writes data only through `service` from `src/services` (contract in `src/services/types.ts`), via the query options in `src/services/queries.ts`. Why: the sample-data (`src/services/mock`) and FastAPI (`src/services/http.ts`) implementations must stay swappable.
- `src/lib/api/client.ts` is the only place that calls the backend; it picks demo mode when `VITE_API_BASE_URL` is unset. Why: one place for auth header, error mapping and uploads.
- Shared data shapes live in `src/types`; reusable UI in `src/components/<area>`. Why: the design spec's component inventory is reused across screens.
- The signed-in area (`/app`, `/onboarding`, `/dev`) renders in the browser only (`ssr: false`) and is guarded by the browser session in `src/features/session`. Why: sign-in is a placeholder until Supabase Auth is connected; the backend must enforce access itself.
- The spec asked for React Router; this stack uses TanStack Router instead. Why: it is the only router supported here.
