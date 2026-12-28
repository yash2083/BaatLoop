import { DEMO_MODE } from "@/lib/api/client";
import { httpService } from "./http";
import { mockService } from "./mock";
import type { BaatLoopService } from "./types";

/** The one place UI code gets data from. Sample data until VITE_API_BASE_URL is set. */
export const service: BaatLoopService = DEMO_MODE ? mockService : httpService;
export { DEMO_MODE };
