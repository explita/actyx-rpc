export {
  createServerClient,
  type ServerClient,
  type ServerProcedure,
  type ServerRouterRecord,
  type QueryKeyOpts,
  type PrefetchOpts,
  type InfinitePrefetchOpts,
} from "./client.js";
export {
  QueryClient,
  createQueryClient,
  dehydrate,
  hydrate,
} from "../lib/query-client.js";
export type {
  DehydratedState,
  DehydrateOptions,
  HydrateOptions,
  QueryClientConfig,
} from "../types/query-client.js";
