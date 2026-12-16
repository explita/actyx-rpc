/**
 * All built-in error reason strings emitted by the Actyx RPC runtime.
 *
 * Covers authentication, validation, network, circuit-breaker, batching,
 * and internal failure categories.
 */
export type BuiltinFailureReason =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "MAINTENANCE_MODE"
  | "VALIDATION_ERROR"
  | "UNEXPECTED_ERROR"
  | "INTERNAL_ERROR"
  | "INVALID_SESSION"
  | "ABORTED"
  | "INVALID_CACHE_KEY"
  | "EMPTY_CACHE_KEY"
  | "TIMEOUT"
  | "RETRY_EXHAUSTED"
  | "CIRCUIT_OPEN"
  | "RATE_LIMITED"
  | "BAD_REQUEST"
  | "CONFLICT"
  | "NOT_FOUND"
  | "STREAM_BATCH_UNSUPPORTED"
  | "CLIENT_ERROR"
  | "SERVER_ERROR"
  | "NETWORK_ERROR"
  | "HTTP_ERROR"
  | "MAX_RETRIES_EXCEEDED"
  | "BATCH_RESULT_MISSING"
  | "INVALID_BATCH_RESPONSE"
  | "DISABLED";

declare global {
  namespace ActyxRPC {
    /**
     * Ambient namespace to register custom error reasons globally for both
     * `@explita/actyx-rpc` and `@explita/actyx-rpc-react`.
     *
     * @example
     * declare global {
     *   namespace ActyxRPC {
     *     interface RegisterCustomErrors {
     *       reasons: "KYC_REQUIRED" | "INSUFFICIENT_FUNDS";
     *     }
     *   }
     * }
     */
    interface RegisterCustomErrors {}

    /**
     * Ambient namespace to register the global cursor type for infinite and paginated queries.
     * Defaults to `unknown` if omitted.
     *
     * @example
     * declare global {
     *   namespace ActyxRPC {
     *     interface RegisterCursor {
     *       cursor: number; // or string, or { id: string; createdAt: Date }
     *     }
     *   }
     * }
     */
    interface RegisterCursor {}
  }
}

/**
 * Register global cursor type via declaration merging.
 *
 * @example
 * ```ts
 * declare module "@explita/actyx-rpc-react" {
 *   interface RegisterCursor {
 *     cursor: number;
 *   }
 * }
 * ```
 */
export interface RegisterCursor extends ActyxRPC.RegisterCursor {}

export type RegisteredCursor = RegisterCursor extends { cursor: infer TCursor }
  ? TCursor
  : unknown;

/**
 * Register custom error reasons globally via declaration merging.
 *
 * Supports both styles:
 *
 * Style 1 (Union property):
 * ```ts
 * declare module "@explita/actyx-rpc-react" {
 *   interface RegisterCustomErrors {
 *     reasons: "KYC_REQUIRED" | "INSUFFICIENT_FUNDS";
 *   }
 * }
 * ```
 *
 * Style 2 (Object keys):
 * ```ts
 * declare module "@explita/actyx-rpc-react" {
 *   interface RegisterCustomErrors {
 *     KYC_REQUIRED: true;
 *     INSUFFICIENT_FUNDS: true;
 *   }
 * }
 * ```
 */
export interface RegisterCustomErrors extends ActyxRPC.RegisterCustomErrors {}

export type CustomFailureReason =
  | (RegisterCustomErrors extends { reasons: infer R extends string }
      ? R
      : never)
  | (Exclude<keyof RegisterCustomErrors, "reasons"> extends never
      ? never
      : Extract<Exclude<keyof RegisterCustomErrors, "reasons">, string>);

export type FailureReason = BuiltinFailureReason | CustomFailureReason;

/**
 * Identity-mapped type that forces TypeScript to eagerly resolve and display
 * the full shape of `T` in tooltips instead of showing intersection chains.
 */
export type Prettify<T> = {
  [K in keyof T]: T[K];
} & {};

/** A value that may be synchronous or wrapped in a `Promise`. */
export type MaybePromise<T> = Promise<T> | T;

/**
 * A time duration expressed as either a plain number (milliseconds) or a
 * human-readable string with a unit suffix (`"5s"`, `"30m"`, `"2h"`, `"1d"`, `"1w"`, `"1M"`).
 */
export type WindowTime =
  | `${number}${"ms" | "s" | "m" | "h" | "d" | "w" | "M"}`
  | number;

/**
 * Base shape present on every error response from the RPC runtime.
 *
 * All error responses extend this with additional structured fields.
 */
export type BaseError = {
  /** Whether the operation succeeded (always `false` for errors). */
  success: boolean;
  /** The name of the server-side handler that produced the error. */
  handlerName: string;
  /** HTTP status code associated with the error. */
  statusCode: number;
  /** Additional arbitrary metadata attached by the server. */
  [key: string]: unknown;
};

/**
 * A mutation result tuple returned by RPC mutation procedures.
 *
 * Returns `[data, null]` on success or `[null, error]` on failure.
 * Carries phantom type brands for type-level inference in hooks and client proxy types.
 *
 * @template T - The resolved data type on success.
 * @template TInput - The validated input type (phantom brand).
 * @template TArgs - Extra positional arguments tuple (phantom brand).
 */
export type MutationResult<
  T = unknown,
  TInput = undefined,
  TArgs extends unknown[] = unknown[],
> = ([T, null] | [null, ErrorResponse]) & {
  readonly _type?: "mutation";
  readonly _input?: TInput;
  readonly _args?: TArgs;
};

/**
 * Structured error response returned in the failure branch of query/mutation result tuples.
 *
 * Includes a human-readable `message`, a machine-readable `reason` code, and optional
 * field-level `errors` for validation failures.
 */
export type ErrorResponse = {
  /** Human-readable error message. */
  message: string;
  /** Machine-readable failure reason code. */
  reason: FailureReason;
  /** Optional field-level validation error messages keyed by field name. */
  errors?: Record<string, string>;
} & BaseError;

/**
 * Lifecycle status of a mutation.
 * - `"idle"` — no mutation has run yet.
 * - `"pending"` — a mutation is currently executing.
 * - `"success"` — the last mutation completed successfully.
 * - `"error"` — the last mutation failed.
 */
export type MutationStatus = "idle" | "pending" | "success" | "error";

/**
 * Context type accepted by mutation action handlers or returned by `onMutate`.
 * Handlers can also accept plain context objects naturally without using this type helper.
 */
export type MutationCtx<T = unknown> = T;

/**
 * Strips a trailing context parameter from an argument tuple if it matches `TContext`.
 */
export type DropActionContext<
  TParams extends any[],
  TContext,
> = unknown extends TContext
  ? TParams
  : [TContext] extends [Record<string, any>]
    ? TParams extends [...infer TUserArgs, infer TLast]
      ? 0 extends 1 & TLast
        ? TParams
        : [TContext] extends [NonNullable<TLast>]
          ? TUserArgs
          : TParams
      : TParams
    : TParams;

export type DropMutationCtx<
  TParams extends any[],
  TContext = any,
> = DropActionContext<TParams, TContext>;

/**
 * Configuration options for the `useMutation` hook.
 *
 * @template TOutput - Data type returned by the procedure on success.
 * @template TArgs - Tuple of arguments accepted by the action procedure.
 * @template TContext - Value returned by `onMutate` and forwarded to callbacks.
 * @template TMutationKey - Shape of the mutation key array used for tracking/invalidation.
 * @template TAction - The action passed to the hook (a procedure function or a URL string).
 */
export type UseMutationOpts<
  TOutput,
  TArgs extends any[] = any[],
  TContext = unknown,
  TMutationKey extends unknown[] = unknown[],
  TAction extends ((...args: any[]) => Promise<any>) | string = any,
> = {
  /**
   * Whether the procedure should be executed.
   */
  enabled?: boolean | ((...args: TArgs) => MaybePromise<boolean>);
  /**
   * Callback function to be executed when the procedure is successful.
   * @param data The data returned by the procedure.
   */
  onSuccess?: (data: TOutput, context: TContext, ...args: TArgs) => void;
  /**
   * Callback function to be executed when the procedure fails.
   * @param error The error message.
   */
  onError?: (error: ErrorResponse, context: TContext, ...args: TArgs) => void;
  /**
   * Callback function to be executed when the procedure fails due to validation errors.
   * @param errors The validation errors.
   */
  onValidationErrors?: (
    errors: Partial<Record<keyof TArgs[0], string>>,
  ) => void;
  /**
   * Callback function to be executed when the procedure progress changes.
   * @param progress The progress percentage (0-100).
   */
  onProgress?: (progress: number) => void;
  /**
   * Callback function to be executed when the procedure is settled.
   */
  onSettled?: (
    data: TOutput | undefined,
    error: ErrorResponse | undefined,
    context: TContext,
    ...args: TArgs
  ) => void;
  /**
   * Callback function to be executed before the procedure is mutated.
   * If it throws an error or returns any non-void/non-undefined value, execution halts and is passed as the error to onError.
   */
  onBefore?: (...args: TArgs) => Promise<any> | any;
  /**
   * Callback function to be executed before the procedure is mutated.
   * @param args The arguments for the procedure.
   * @returns The context for the procedure.
   */
  onMutate?: (...args: TArgs) => MaybePromise<TContext>;

  /**
   * Optimistic update function.
   * @param args The arguments for the procedure.
   * @returns A partial representation of the expected output (without `message` or `success` fields).
   */
  optimisticUpdate?: (
    ...args: TArgs
  ) =>
    | Omit<TOutput, "message" | "success">
    | Promise<Omit<TOutput, "message" | "success">>;
  /**
   * Debounce time in milliseconds.
   */
  debounceMs?: number;
  /**
   * Whether to throw an error when the procedure fails.
   */
  throwOnError?: boolean;
  /**
   * Optional key to identify the mutation, allowing `useIsMutating` to filter by this key.
   */
  mutationKey?: TMutationKey;

  /**
   * An external `AbortController` to cancel the mutation from outside the hook.
   *
   * Only available when `action` is a URL string — not applicable for server action functions.
   *
   * When provided, the hook uses this controller instead of creating an internal one:
   * - Calling `controller.abort()` cancels the in-flight `XMLHttpRequest` immediately.
   * - The hook's returned `abort()` method also calls `.abort()` on this controller.
   * - The controller persists across calls (not recreated per mutation).
   * - `AbortController` is one-shot — once aborted, it's permanent. However, subsequent
   *   `mutate()` calls still work: they fall back to a fresh internal controller.
   *   Pass a new `AbortController` if you need external cancellation again.
   *
   * @example
   * ```tsx
   * const controller = useRef(new AbortController()).current;
   * const mutation = useMutation("/api/upload", { abortController: controller });
   *
   * mutation.mutate(file);
   * controller.abort(); // cancel the upload
   *
   * // Next mutate() still works — uses an internal controller
   * mutation.mutate(otherFile);
   * ```
   */
  abortController?: TAction extends string ? AbortController : undefined;
};

/**
 * Return type of the `useMutation` hook.
 *
 * @template TOutput - data returned by the procedure on success.
 * @template TArgs - tuple of arguments accepted by `mutate`/`mutateAsync`.
 * @template TContext - value returned by `onMutate`.
 * @template TAction - the action passed to the hook (function or URL string).
 *   `abort` is only defined when `TAction` is a string (URL-based mutation).
 */
export interface UseMutationResult<
  TOutput,
  TArgs extends any[] = any[],
  TContext = unknown,
  TAction extends ((...args: any[]) => Promise<any>) | string = string,
  TInput = TArgs extends [infer First, ...any[]] ? First : undefined,
> {
  /**
   * Execute the mutation.
   * Returns `[data, null]` on success and `[null, error]` on failure.
   * @param args - The arguments accepted by the procedure.
   */
  mutate: (
    ...args: TArgs
  ) => Promise<
    MutationResult<
      TOutput,
      TInput,
      TArgs extends [any, ...infer Rest] ? Rest : []
    >
  >;
  /**
   * Execute the mutation and resolve with the data, throwing on failure.
   * @param args - The arguments accepted by the procedure.
   */
  mutateAsync: (...args: TArgs) => Promise<TOutput>;
  /** Whether a mutation is currently executing. */
  isPending: boolean;
  /** The current lifecycle status of the mutation. */
  status: MutationStatus;
  /** The data returned by the last successful mutation, or `null`. */
  data: TOutput | null;
  /** The error response of the last failed mutation, or `null`. */
  error: ErrorResponse | null;
  /** Field-level validation errors from the last failure, or `null`. */
  validationErrors: Partial<Record<keyof TArgs[0], string>> | null;
  /** Upload progress percentage (0-100). Only populated for URL-based mutations. */
  progress: number;
  /** Resets the mutation back to its idle state and clears data/error/context. */
  reset: () => void;
  /**
   * Abort the in-flight request. Only available for URL (string) mutations.
   * Not applicable (undefined) for procedure (function) actions.
   */
  abort: TAction extends string ? () => void : undefined;
  /** The context value returned by `onMutate`, if any. */
  context: TContext;
}

/**
 * Removes the `cursor` key from an input shape.
 * Used by paginated/infinite queries to keep page params separate from the base input.
 */
export type WithoutCursor<TInput> = [TInput] extends [void | undefined | never]
  ? undefined
  : Omit<TInput, "cursor">;

/**
 * Checks whether an input type has at least one required property.
 */
export type HasRequiredKeys<T> = [T] extends [void | undefined | never]
  ? false
  : [keyof T] extends [never]
    ? false
    : {} extends T
      ? false
      : true;

/**
 * For paginated procedures without an input schema:
 * If the first argument is an object containing `cursor` (e.g. `{ cursor: number }`),
 * strips `cursor` and relaxes the argument so the caller doesn't have to pass `cursor`.
 */
export type PaginationArgs<TArgs extends unknown[]> = TArgs extends [
  infer First,
  ...infer Rest,
]
  ? [First] extends [Function | readonly any[]]
    ? TArgs
    : [First] extends [object]
      ? HasRequiredKeys<WithoutCursor<First>> extends true
        ? [WithoutCursor<First>, ...Rest]
        : [WithoutCursor<First>?, ...Rest]
      : TArgs
  : TArgs;

/**
 * A single page of data produced by infinite/paginated queries.
 * The `success` key is stripped from the raw page shape.
 *
 * @template TData - The type of items contained in the page.
 */
export type InfiniteQueryPage<TData> = Omit<
  {
    data: TData[];
    nextCursor?: RegisteredCursor | null;
    previousCursor?: RegisteredCursor;
    hasMore: boolean;
  },
  "success"
>;

export type SearchFilterFn<TItem> = (
  item: TItem,
  query: string,
  index: number,
  array: TItem[],
) => boolean;

export type SearchOpts<TItem = any> = {
  /**
   * Client-side filter predicate applied against the dataset when searching.
   *
   * @param item - The item being evaluated.
   * @param query - The current search query string from `search` / `setSearch`.
   * @param index - The index of the item in the unfiltered array.
   * @param array - The full unfiltered array.
   */
  filter?: SearchFilterFn<TItem>;

  /**
   * Initial search query on mount.
   * @default ""
   */
  initial?: string;

  /**
   * - `"auto"` (default): Searches on the server when more pages exist (`hasNext === true`),
   *   and seamlessly switches to instant zero-latency client filtering once the entire dataset is loaded (`hasNext === false`).
   * - `"client-only"`: Never calls the server for search queries; filters cached items in memory via `filter`.
   * - `"server-only"`: Always executes search queries against the server, resetting pagination to page 1.
   * @default "auto"
   */
  mode?: "auto" | "client-only" | "server-only";

  /**
   * Debounce time in milliseconds (or WindowTime e.g. "300ms") for server search queries.
   * @default 300
   */
  debounce?: number | WindowTime;
};

export type QueryCacheMutationOpts<TItem = any> = {
  dedupKey?: (item: TItem) => unknown;
};

/**
 * Configuration options for infinite query hooks
 * @template TInput - The input type for the query function (excluding cursor/page params)
 * @template TPage - The type of data contained in each individual page
 * @template TQueryKey - The type of the query key array for cache identification (defaults to unknown[])
 */
export type UseInfiniteQueryOpts<
  TInput,
  TPage,
  TQueryKey extends unknown[] = unknown[],
  TFullPage = InfiniteQueryPage<TPage>,
  TArgs extends unknown[] = [],
> = {
  /**
   * Input parameters for the query (excluding cursor/page parameters).
   * Merged into every page fetch alongside the cursor.
   */
  input?: WithoutCursor<TInput>;

  /**
   * Whether the query should be enabled and automatically fetch
   * @default true
   */
  enabled?: boolean;

  /**
   * Initial page parameter/cursor for the first page fetch
   * Used when no cached data exists
   */
  initialPageParam?: string | number;

  /**
   * Initial data to populate the cache on mount
   * Useful for SSR or pre-filled state
   */
  initialData?:
    | {
        pages: InfiniteQueryPage<TPage>[];
        pageParams: (string | number)[];
      }
    | (() => {
        pages: InfiniteQueryPage<TPage>[];
        pageParams: (string | number)[];
      });

  /**
   * Function to extract the next page parameter from the last page
   * @param lastPage - The most recently fetched page
   * @returns Next page cursor/parameter, or null/undefined if no more pages
   */
  getNextPageParam?: (
    lastPage: TFullPage,
    allPages: TFullPage[],
  ) => string | number | null | undefined;

  /**
   * Maximum number of pages to keep in the cache
   * Older pages beyond this limit will be discarded
   * @example Setting to 5 keeps only the 5 most recent pages
   */
  maxPages?: number;

  /**
   * Whether to automatically refetch data when the window regains focus
   * @default false
   */
  refetchOnWindowFocus?: boolean;

  /**
   * Interval in milliseconds for automatic background refetching
   * @example 5000 refetches every 5 seconds
   */
  refetchInterval?: number;

  /**
   * Maximum number of pages to store in the cache
   * Controls memory usage for large paginated datasets
   */
  cacheSize?: number;

  /**
   * Callback triggered when the query successfully fetches data
   * @param data - Object containing all pages and their parameters
   */
  onSuccess?: (data: {
    pages: TFullPage[];
    pageParams: (string | number)[];
  }) => void;

  /**
   * Callback triggered when the query encounters an error
   * @param error - The error response object
   */
  onError?: (error: ErrorResponse) => void;

  /**
   * Callback triggered when the query completes (success or error)
   * Runs after onSuccess or onError
   */
  onSettled?: () => void;

  /**
   * Optional callback to arrange the flattened data.
   * @param data - The flattened data array.
   * @returns The arranged flattened data array.
   */
  arrange?: (data: TPage[]) => TPage[];

  /**
   * Search evaluation mode, debounce settings, and client filtering predicate for hybrid pagination search.
   * Accepts either a filter predicate function shorthand or a configuration object.
   *
   * @example
   * ```tsx
   * // Function shorthand:
   * search: (user, query) => user.name.includes(query)
   *
   * // Object configuration:
   * search: {
   *   filter: (user, query) => user.name.includes(query),
   *   initial: "ade",
   *   mode: "auto",
   *   debounce: "300ms",
   * }
   * ```
   */
  search?: SearchFilterFn<TPage> | SearchOpts<TPage>;

  /**
   * Whether to keep the previous data while fetching new data.
   * If `true`, the UI will continue showing the old data during refetch
   * instead of flashing an empty state. Only applies to refetches, not initial fetch.
   * @default true
   */
  keepPreviousData?: boolean;

  /**
   * Unique key for identifying this query in the cache
   * Used for manual invalidation and refetching
   */
  queryKey?: TQueryKey;

  /**
   * Time in milliseconds before data is considered stale
   * Stale data will be refetched on next usage
   * @default 0 (always stale)
   */
  staleTime?: WindowTime;

  /**
   * Time in milliseconds before inactive cache data is garbage collected
   * @default 5 * 60 * 1000 (5 minutes)
   */
  gcTime?: WindowTime;

  /**
   * Whether to refetch when the network reconnects
   * - `true`: Refetch if data is stale
   * - `"always"`: Always refetch regardless of staleness
   * @default true
   */
  refetchOnReconnect?: boolean | "always";

  /**
   * Whether to refetch cached data on mount
   * - `true`: Refetch if data is stale
   * - `false`: Never refetch if cached data exists
   * - `"always"`: Always refetch on mount regardless of staleness
   * @default true
   */
  refetchOnMount?: boolean | "always";

  /**
   * Keeps `selectedItem` in sync with the current data.
   *
   * When enabled, `selectedItem` automatically updates to point to the
   * latest matching instance in the data after changes (e.g., mutations,
   * refetches). If the item is no longer present, selection is cleared.
   *
   * You can also pass a custom equality function to match items across
   * different object references (useful when data is re-fetched).
   *
   * @example
   * ```ts
   * // Use default matcher (by `id` property)
   * syncSelection: true
   *
   * // Use a custom comparator (e.g. by `uuid`)
   * syncSelection: (a, b) => a.uuid === b.uuid
   * ```
   *
   * When `true`, the default matcher assumes items have an `id` property:
   * `(a, b) => a.id === b.id`. See {@link defaultSyncSelection}.
   *
   * @default false
   */
  syncSelection?: boolean | ((a: TPage, b: TPage) => boolean);

  /**
   * Key selector for deduplication during append/prepend operations.
   * If an item with the same dedupKey already exists in the cache, it is updated in-place
   * instead of being appended/prepended again.
   */
  dedupKey?: (item: TPage) => unknown;
};

/**
 * Return type for infinite query hooks that handle paginated data fetching
 * @template TPage - The type of data contained in each individual page
 */
export type InfiniteQueryResult<TPage, TFullPage = InfiniteQueryPage<TPage>> = {
  /**
   * Flattened data from all pages for convenient access
   * @example
   * // If pages contain [{items: [1,2]}, {items: [3,4]}]
   * // data would be [1,2,3,4]
   */
  data: TPage[];

  /** Array of all fetched pages with their original structure */
  pages: TFullPage[];

  /**
   * The currently selected item from the flattened data.
   *
   * Can be undefined if no item is selected.
   */
  selectedItem: TPage | undefined;

  /** Callback to select an item from the flattened data.
   * @param item - The item to select, or undefined/null to clear selection
   */
  selectItem: (item: TPage | undefined | null) => void;

  /** Parameters used for each page fetch (cursors/offsets) */
  pageParams: (string | number)[];

  /**
   * Fetches the next page of data
   * @returns Promise resolving to the next page or undefined if no more pages
   */
  fetchNext: () => Promise<TFullPage | undefined>;

  /**
   * Fetches the previous page of data
   * @returns Promise resolving to the previous page or undefined if no more pages
   */
  fetchPrevious: () => Promise<TFullPage | undefined>;

  /** Whether there are more pages available to fetch forward */
  hasNext: boolean;

  /** Whether there are more pages available to fetch backward */
  hasPrevious: boolean;

  /** Whether the initial fetch is in progress (no data fetched yet) */
  isLoading: boolean;

  /** Whether a fetch operation is currently in progress */
  isFetching: boolean;

  /** Whether a refetch operation is currently in progress */
  isRefetching: boolean;

  /** Whether the last query operation resulted in an error */
  isError: boolean;

  /** Whether the last query operation was successful */
  isSuccess: boolean;

  /** Error object if the last operation failed, undefined otherwise */
  error: ErrorResponse | undefined;

  /** Whether the query has fetched at least once from the network */
  isFetched: boolean;

  /** Whether the query has fetched and the data is empty */
  isEmpty: boolean;

  /**
   * Manually refetches the current page data
   *
   * @returns Promise that resolves when refetch is complete
   */
  refetch: () => Promise<void>;

  /**
   * Resets the query state to its initial values
   *
   * Clears all fetched data and page parameters
   */
  reset: () => void;

  /**
   * Manually removes an item from the cached pages.
   *
   * Supports passing either the item's index in the flattened `data` array or a predicate function.
   *
   * Returns a rollback function to revert this update.
   */
  remove: (arg: number | ((item: TPage) => boolean)) => () => void;

  /**
   * Manually updates an item in the cached pages.
   *
   * Supports passing either the item's index in the flattened `data` array or a predicate function to locate the item,
   * along with an updater function or a new item object.
   *
   * Returns a rollback function to revert this update.
   */
  update: (
    arg: number | ((item: TPage) => boolean),
    updater: TPage | ((item: TPage) => TPage),
  ) => () => void;

  /**
   * Manually prepends an item to the first page.
   *
   * Returns a rollback function to revert this update.
   */
  prepend: (
    item: TPage | TPage[],
    options?: QueryCacheMutationOpts<TPage>,
  ) => () => void;

  /**
   * Manually appends an item to the last page.
   *
   * Returns a rollback function to revert this update.
   */
  append: (
    item: TPage | TPage[],
    options?: QueryCacheMutationOpts<TPage>,
  ) => () => void;

  /**
   * Manually inserts an item at a specific flattened index.
   *
   * Returns a rollback function to revert this update.
   */
  insert: (
    index: number,
    item: TPage | TPage[],
    options?: QueryCacheMutationOpts<TPage>,
  ) => () => void;

  /**
   * Manually updates the cached pages structure using an updater function.
   *
   * Returns a rollback function to revert this update.
   */
  setPages: (updater: (oldPages: TFullPage[]) => TFullPage[]) => () => void;

  /**
   * Takes a snapshot of the current query cache state.
   *
   * Returns a rollback function to restore the cache to this snapshot state.
   */
  snapshot: () => () => void;

  /**
   * The current client-side search query string.
   * Can be bound directly to controlled inputs: `<input value={search} onChange={e => setSearch(e.target.value)} />`.
   */
  search: string;

  /**
   * Updates the client-side search query and re-filters `data`.
   */
  setSearch: (query: string) => void;

  /**
   * Resets the client-side search query back to `""` (or `initialSearch`).
   */
  resetSearch: () => void;

  /**
   * Whether client-side filtering is currently active (`search.trim().length > 0`).
   */
  isFiltered: boolean;

  /**
   * The full, unfiltered dataset before client-side `filter` was applied.
   * Useful for displaying total counts (e.g. "Showing {data.length} of {unfilteredData.length}").
   */
  unfilteredData: TPage[];
};

/**
 * Configuration options for the `useQuery` hook.
 *
 * @template TOutput - The raw output type returned by the procedure.
 * @template TQueryKey - The type of the query key array (defaults to `unknown[]`).
 * @template TUnwrap - Whether `unwrap: true` was passed.
 * @template TSelectData - The final data type after `select` (defaults to `Unwrap<TOutput, TUnwrap>`).
 * @template TInput - The procedure's input payload type (defaults to `any`).
 */
export type UseQueryOpts<
  TOutput,
  TQueryKey extends unknown[] = unknown[],
  TUnwrap extends boolean = false,
  TSelectData = Unwrap<TOutput, TUnwrap>,
  TInput = any,
> = {
  /**
   * Input payload passed as the first argument to the procedure.
   */
  input?: TInput;

  /**
   * Whether the query is enabled and should automatically fetch data.
   * If false, the query will not run automatically.
   * @default true
   */
  enabled?: boolean;

  /**
   * Callback triggered when the query successfully fetches data.
   * @param data - The successfully fetched and selected query data.
   */
  onSuccess?: (data: TSelectData) => void;

  /**
   * Callback triggered when the query encounters an error.
   * @param error - The error response returned by the procedure.
   */
  onError?: (error: ErrorResponse) => void;

  /**
   * Callback triggered when the query completes (either successfully or with an error).
   * @param data - The fetched query data on success, otherwise null.
   * @param error - The error response on failure, otherwise null.
   */
  onSettled?: (data: TSelectData | null, error: ErrorResponse | null) => void;

  /**
   * Interval in milliseconds for automatic background refetching.
   * If set to 0 or undefined, automatic background refetching is disabled.
   */
  refetchInterval?: number;

  /**
   * Whether to automatically refetch data when the browser window regains focus.
   * @default false
   */
  refetchOnWindowFocus?: boolean;
  /**
   * Refetch on network reconnect
   * @default true
   */
  refetchOnReconnect?: boolean | "always";
  /**
   * The time in milliseconds after data is considered stale. If set to Infinity, the data will never be considered stale.
   * @default 0
   */
  staleTime?: WindowTime;
  /**
   * If true, refetches on mount if the data is stale. If "always", refetches on mount unconditionally. If false, disables refetch on mount.
   * @default true
   */
  refetchOnMount?: boolean | "always";
  /**
   * The time in milliseconds that unused/inactive cache data remains in memory.
   * @default 300000 (5 minutes)
   */
  gcTime?: WindowTime;
  /**
   * Automatically unwrap the 'data' field from standard RPC success responses.
   * @default false
   */
  unwrap?: TUnwrap;

  /**
   * Whether to keep the previous data while fetching new data.
   * If `true`, the UI will continue showing the old data during refetch
   * instead of flashing an empty state.
   * @default true
   */
  keepPreviousData?: boolean;

  /**
   * Unique key for this query. If provided, simultaneous requests for the same key will be deduplicated.
   */
  queryKey?: TQueryKey;
  /**
   * Transform the data before it is returned to the component.
   */
  select?: (data: NoInfer<Unwrap<TOutput, TUnwrap>>) => TSelectData;

  /**
   * Search evaluation and client filtering predicate.
   * Accepts either a filter predicate function shorthand or a configuration object.
   *
   * @example
   * ```tsx
   * // Function shorthand:
   * search: (item, query) => item.name.includes(query)
   *
   * // Object configuration:
   * search: {
   *   filter: (item, query) => item.name.includes(query),
   *   initial: "active",
   * }
   * ```
   */
  search?:
    | SearchFilterFn<
        [NonNullable<NoInfer<TSelectData>>] extends [readonly (infer Item)[]]
          ? Item
          : any
      >
    | {
        filter?: SearchFilterFn<
          [NonNullable<NoInfer<TSelectData>>] extends [readonly (infer Item)[]]
            ? Item
            : any
        >;
        initial?: string;
      };

  /**
   * Key selector for deduplication during append/prepend operations.
   * If an item with the same dedupKey already exists in the cache, it is updated in-place
   * instead of being appended/prepended again.
   */
  dedupKey?: (
    item: [NonNullable<NoInfer<TSelectData>>] extends [readonly (infer Item)[]]
      ? Item
      : any,
  ) => unknown;
};

export type ExtractTupleData<R> = Extract<R, [any, null]>[0];

/**
 * Extract the output type of a procedure or result tuple.
 * @template TProc The procedure to extract the output type from, or the tuple result.
 * @returns The output data type.
 * @example
 * type Output = ExtractProcOutput<typeof rpc.todos.list>;
 */
export type ExtractProcOutput<TProc> = TProc extends (
  ...args: any[]
) => Promise<infer R>
  ? ExtractTupleData<R>
  : ExtractTupleData<TProc>;

/**
 * Extract the full page type from a procedure or async function.
 * Handles both RPC `QueryResult` tuples (`[TPage, null] | [null, ErrorResponse]`)
 * and direct async return types.
 */
export type ExtractInfinitePage<TProc> = TProc extends (
  ...args: any[]
) => Promise<infer R>
  ? [Extract<R, [any, null]>] extends [never]
    ? R
    : Extract<R, [any, null]>[0]
  : unknown;

/**
 * Extract the individual item type from a full page shape.
 * Handles `{ data: TItem[] }`, `TItem[]`, or any paginated container.
 */
export type ExtractInfiniteItem<TFullPage> = TFullPage extends {
  data: (infer TItem)[];
}
  ? TItem
  : TFullPage extends (infer TItem)[]
    ? TItem
    : any;

/**
 * Extract the validated input type from a procedure's result phantom brand or function signature.
 *
 * Returns `undefined` when the procedure has no input schema.
 */
export type ExtractProcInput<R> = R extends { readonly _input?: infer I }
  ? [I] extends [void | undefined | never]
    ? undefined
    : I
  : R extends (...args: any[]) => Promise<infer Res>
    ? Res extends { readonly _input?: infer I }
      ? [I] extends [void | undefined | never]
        ? undefined
        : I
      : undefined
    : undefined;

/**
 * Extract the extra positional arguments tuple from a procedure's result phantom brand
 * or by inspecting the function parameters (with the input parameter stripped).
 */
export type ExtractProcArgs<TProc> = TProc extends {
  readonly _args?: infer P extends unknown[];
}
  ? [unknown[]] extends [P]
    ? TProc extends (...args: infer FnArgs) => any
      ? ExtractProcInput<TProc> extends infer I
        ? [I] extends [void | undefined | never]
          ? FnArgs
          : FnArgs extends [any, ...infer Rest]
            ? Rest
            : []
        : FnArgs
      : []
    : P
  : TProc extends (...args: infer FnArgs) => Promise<infer Res>
    ? Res extends { readonly _args?: infer P extends unknown[] }
      ? [unknown[]] extends [P]
        ? ExtractProcInput<TProc> extends infer I
          ? [I] extends [void | undefined | never]
            ? FnArgs
            : FnArgs extends [any, ...infer Rest]
              ? Rest
              : []
          : FnArgs
        : P
      : ExtractProcInput<TProc> extends infer I
        ? [I] extends [void | undefined | never]
          ? FnArgs
          : FnArgs extends [any, ...infer Rest]
            ? Rest
            : []
        : FnArgs
    : TProc extends (...args: infer FnArgs) => any
      ? FnArgs
      : [];

/**
 * Type-level predicate that returns `true` when `O` has a paginated shape
 * (`{ data: unknown[]; hasMore: boolean }`).
 *
 * Used by client proxy types to conditionally expose infinite/paginated query hooks.
 */
export type IsPaginated<O> = boolean extends (O extends never ? true : false)
  ? true
  : [O] extends [{ data: unknown[]; hasMore: boolean }]
    ? true
    : false;

/**
 * Extract the individual item type from a paginated output shape.
 * Falls back to `ExtractInfiniteItem` for non-standard page shapes.
 */
export type ExtractPaginatedItem<O> = O extends { data: (infer TItem)[] }
  ? TItem
  : ExtractInfiniteItem<O>;

/**
 * Acceptable `initialData` shapes for a query: the resolved data itself or a
 * lazy initializer that returns it.
 *
 * @template T - The resolved data type (the `success` key is stripped).
 */
export type QueryData<T> =
  | (T extends readonly any[] ? T : Omit<T, "success">)
  | (() => T extends readonly any[] ? T : Omit<T, "success">);

/**
 * Automatically unwrap the 'data' field from standard RPC success responses.
 */
export type Unwrap<T, DoUnwrap extends boolean = false> = DoUnwrap extends true
  ? T extends { data: infer D }
    ? D
    : T
  : T;

/**
 * The argument accepted by {@link QueryResult.update}: either the new data
 * value directly, or an updater function that receives the current value and
 * returns the new one. Mirrors React's `SetStateAction` updater.
 *
 * @template T - The resolved (selected) data type.
 * @template TAlwaysDefined - Whether the query always has data (i.e. `initialData`
 *   was provided). When `true`, `undefined` is excluded from both the value and
 *   the updater's `prev` parameter.
 */
type QuerySetStateAction<
  T,
  TAlwaysDefined extends boolean = false,
> = TAlwaysDefined extends true
  ? T | ((prev: T) => T)
  : T | undefined | ((prev: T | undefined) => T | undefined);

/**
 * The result object returned by the useQuery hook.
 *
 * @template TOutput - The raw output type returned by the procedure.
 * @template TInitialData - The type of initial data provided to the hook.
 * @template TUnwrap - Whether the response is automatically unwrapped.
 * @template TSelectData - The type of the selected data after transformation.
 */
export type QueryResult<
  TOutput,
  TInitialData,
  TUnwrap extends boolean = false,
  TSelectData = Unwrap<TOutput, TUnwrap>,
> = {
  /**
   * The cached data returned by the query.
   * If `initialData` is provided, this is guaranteed to be defined (non-undefined) on mount.
   */
  data: TInitialData extends undefined ? TSelectData | undefined : TSelectData;

  /**
   * The error response object if the query failed, otherwise undefined.
   */
  error: ErrorResponse | undefined;

  /**
   * Whether the query is currently loading (initial fetch or refetch on empty data).
   */
  isLoading: boolean;

  /**
   * Whether a fetch operation is currently in progress (including background fetches).
   */
  isFetching: boolean;

  /**
   * Whether a refetch operation is currently in progress on an already-cached value.
   */
  isRefetching: boolean;

  /**
   * Whether the last query operation resulted in an error.
   */
  isError: boolean;

  /**
   * Whether the last query operation succeeded.
   */
  isSuccess: boolean;

  /**
   * Whether the query has fetched at least once from the network.
   */
  isFetched: boolean;

  /**
   * Whether the query has fetched and the data is empty.
   */
  isEmpty: boolean;

  /**
   * Triggers a manual refetch of the query data.
   *
   * @returns A promise resolving to the updated query data.
   */
  refetch: TInitialData extends undefined
    ? () => Promise<TSelectData | undefined>
    : () => Promise<TSelectData>;

  /**
   * Resets the query state to its initial values.
   */
  reset: () => void;

  /**
   * Optimistically updates the query's cached data.
   *
   * Accepts either the new data directly or an updater function that receives
   * the current cached data and returns the new data — mirroring React's
   * `setState`. The resolved value is
   * written straight into the query cache, so this component — and any other
   * consumer of the same `queryKey` — re-renders immediately. Useful for
   * optimistic updates after a mutation, or for adjusting cached values
   * without a network round-trip.
   *
   * The value/updater operates on the raw cached data (after `unwrap`, before
   * `select`) — identical to the exposed `data` only when no `unwrap`/`select`
   * is configured. When `select` is used, pass/return the raw (untransformed)
   * cached data; `select` is re-applied when reading `data`.
   *
   * When `initialData` is provided, the data (and the updater's `prev`) is
   * always defined; otherwise it may be `undefined` until the first successful
   * fetch.
   *
   * @param value - The new raw cached data, or a function `(prev) => next` producing it.
   * @returns The new raw cached data stored in the cache.
   * @example
   * ```ts
   * const query = useQuery(getTodos, { queryKey: ["todos"] });
   *
   * query.update((todos) => [...(todos ?? []), newTodo]); // functional
   * query.update([newTodo]);                             // direct value
   * ```
   */
  update: (
    value: QuerySetStateAction<
      Unwrap<TOutput, TUnwrap>,
      TInitialData extends undefined ? false : true
    >,
  ) => () => void;
} & ([NonNullable<TSelectData>] extends [readonly (infer Item)[]]
  ? {
      /**
       * Prepends an item or array of items to the start of the cached array.
       *
       * Returns a rollback function to revert this update.
       */
      prepend: (
        item: Item | Item[],
        options?: QueryCacheMutationOpts<Item>,
      ) => () => void;

      /**
       * Appends an item or array of items to the end of the cached array.
       *
       * Returns a rollback function to revert this update.
       */
      append: (
        item: Item | Item[],
        options?: QueryCacheMutationOpts<Item>,
      ) => () => void;

      /**
       * Inserts an item or array of items at a specific index in the cached array.
       *
       * Returns a rollback function to revert this update.
       */
      insert: (
        index: number,
        item: Item | Item[],
        options?: QueryCacheMutationOpts<Item>,
      ) => () => void;

      /**
       * Removes an item from the cached array by index or predicate function.
       *
       * Returns a rollback function to revert this update.
       */
      remove: (arg: number | ((item: Item) => boolean)) => () => void;

      /**
       * Surgically updates a single item in the cached array by index or predicate function.
       *
       * @param arg - The index or predicate function `(item) => boolean` matching the item to update.
       * @param updater - The new item, or a function `(item) => item` producing it.
       * @returns A rollback function to revert this update.
       *
       * @example
       * ```ts
       * // Update by predicate
       * const rollback = todos.update((t) => t.id === "1", (t) => ({ ...t, completed: true }));
       *
       * // Update by index
       * todos.update(0, (t) => ({ ...t, completed: true }));
       * ```
       */
      update: {
        (
          arg: number | ((item: Item) => boolean),
          updater: Item | ((item: Item) => Item),
        ): () => void;
        (
          value: QuerySetStateAction<
            Unwrap<TOutput, TUnwrap>,
            TInitialData extends undefined ? false : true
          >,
        ): () => void;
      };

      /**
       * The current client-side search query string.
       * Can be bound directly to controlled inputs: `<input value={search} onChange={e => setSearch(e.target.value)} />`.
       */
      search: string;

      /**
       * Updates the client-side search query and re-filters `data`.
       */
      setSearch: (query: string) => void;

      /**
       * Resets the client-side search query back to `""` (or `initialSearch`).
       */
      resetSearch: () => void;

      /**
       * Whether client-side filtering is currently active (`search.trim().length > 0`).
       */
      isFiltered: boolean;

      /**
       * The full, unfiltered dataset before client-side `filter` was applied.
       * Useful for displaying total counts (e.g. "Showing {data.length} of {unfilteredData.length}").
       */
      unfilteredData: TInitialData extends undefined
        ? TSelectData | undefined
        : TSelectData;
    }
  : {});

/**
 * A user currently typing in a real-time WebSocket channel.
 */
export type TypingUser<T = Record<string, any>> = Prettify<
  {
    id: string | number;
    name?: string;
  } & T
>;

/**
 * Utility type to automatically extract a user/author structure from a message or output payload.
 * Inspects standard properties: `data.user`, `data.sender`, `data.author`.
 * Supports both required and optional properties (e.g. `user?: { id, name }`).
 */
export type ExtractTypingUserFromOutput<T> = 0 extends 1 & T
  ? any
  : T extends object
    ? "user" extends keyof T
      ? NonNullable<T["user"]> extends object
        ? NonNullable<T["user"]>
        : any
      : "sender" extends keyof T
        ? NonNullable<T["sender"]> extends object
          ? NonNullable<T["sender"]>
          : any
        : "author" extends keyof T
          ? NonNullable<T["author"]> extends object
            ? NonNullable<T["author"]>
            : any
          : any
    : any;

/**
 * Normalizes any returned user shape from `getUser` into a valid object type for `TypingUser`.
 */
export type NormalizeTypingUser<T> = T extends object
  ? T extends { id: any }
    ? T
    : { id: string | number } & T
  : Record<string, any>;

/**
 * Extracts typing user shape from hook options:
 * - If `opts.typing.getUser` is provided: infers directly from its return type.
 * - Otherwise: infers from message payload `ExtractTypingUserFromOutput<TOutput>`.
 */
export type ExtractTypingUserFromOpts<TOpts, TOutput> = TOpts extends {
  typing: { getUser: (data: any) => infer R };
}
  ? NormalizeTypingUser<R>
  : ExtractTypingUserFromOutput<TOutput>;

/**
 * Configuration options for automated typing indicator management in `useWS`.
 */
export type WSTypingOptions<TTypingUser = any, TOutput = any> = {
  /**
   * Event type name that represents typing signals.
   * @default "typing"
   */
  event?: string;

  /**
   * Duration before a typing indicator automatically expires if no new typing event is received.
   * Can be a number in milliseconds or a WindowTime string (e.g. "2s", 2000).
   * @default "2s"
   */
  timeout?: WindowTime;

  /**
   * Current user's identifier used to exclude their own typing events from `typingUsers` and `isTyping`.
   *
   * In 1-on-1 chats between two users, specifying `currentUserId` is all you need:
   * - Automatically stamps outgoing `sendTyping()` calls with `{ user: { id: currentUserId } }`.
   * - Excludes local typing events so `isTyping` cleanly indicates whether the other person is typing.
   *
   * In group chats where you display who is typing by name or avatar, pass standard user payloads
   * (`user`, `author`, `sender`) or use `getUser`.
   */
  currentUserId: string | number;
  // | ((user: TypingUser<TTypingUser>) => boolean);

  /**
   * Function to extract user identity from typing or message event payloads.
   *
   * By default, checks standard `data.user` ({ id, name }) or flat `data.userId`.
   * Root `data.id` is intentionally ignored to prevent message/entity IDs from being mistaken for user IDs.
   * Provide this callback if your application uses a custom user property (e.g. `data.sender` or `data.author`).
   *
   * Parameter `data` autocompletes known fields from `TOutput` while allowing arbitrary keys.
   * The return type is automatically inferred as the item type in `typingUsers`.
   */
  getUser?: (
    data: (TOutput extends object ? TOutput : Record<string, any>) &
      Record<string, any>,
  ) =>
    | TTypingUser
    | TypingUser<TTypingUser>
    | string
    | number
    | Record<string, any>;

  /**
   * Whether to automatically remove a user from `typingUsers` when an actual message/data event arrives.
   * @default true
   */
  clearOnMessage?: boolean;

  /**
   * Minimum interval between outgoing typing signals when calling `sendTyping()`.
   * Avoids flooding the WebSocket on every keystroke.
   * @default "1.5s"
   */
  throttle?: WindowTime;
};

/**
 * Options for the `useWS` hook.
 *
 * @template TOutput - The type of data received over the WebSocket.
 */
export type UseWSOpts<
  TOutput = any,
  TEvent extends { type: string; data?: any } = { type: string; data: TOutput },
  TTypingUser = ExtractTypingUserFromOutput<TOutput>,
> = {
  /**
   * The WebSocket server URL to connect to.
   */
  url: string;

  /**
   * Optional schema or type witness used to infer `TOutput` when generic parameters are omitted.
   */
  schema?: TOutput;

  /**
   * Optional event type marker used to specify or infer the discriminated union of incoming WebSocket events (`TEvent`).
   */
  events?: TEvent;

  /**
   * Initial data to prepopulate the data array with.
   * Must be an array — the same shape as `data`.
   */
  initialData?: TOutput[] | (() => MaybePromise<TOutput[]>);

  /**
   * Whether the WebSocket ws should be active.
   * @default true
   */
  enabled?: boolean;

  /**
   * Callback triggered whenever new data or event is received over the ws.
   * @param event - The incoming event object with `{ type, data }`.
   * @param action - Whether the item was `"added"` (new) or `"updated"` (dedup key matched an existing item). Only meaningful if `dedupKey` is provided; otherwise always `"added"`.
   */
  onData?: (event: TEvent, action: "added" | "updated") => void;

  /**
   * Callback triggered when a connection or ws error occurs.
   */
  onError?: (error: ErrorResponse) => void;

  /**
   * Callback triggered when the ws connection is successfully established.
   */
  onConnected?: () => void;

  /**
   * Callback triggered when the ws connection is closed.
   * @param evt - Info about the close event, including code, reason, and whether the close was clean.
   */
  onDisconnected?: (evt: CloseEvent) => void;

  /**
   * Callback triggered when the browser window regains focus.
   * Receives the current accumulated data array.
   * @param data - The current data array accumulated so far.
   */
  onWindowFocus?: (data: TOutput[]) => void;

  /**
   * Callback triggered when the network connection is restored after being offline.
   * Receives the current accumulated data array.
   * @param data - The current data array accumulated so far.
   */
  onReconnect?: (data: TOutput[]) => void;

  /**
   * Callback fired before each reconnection attempt.
   * @param attempt - The current attempt number (1-indexed).
   */
  onReconnectAttempt?: (attempt: number) => void;

  /**
   * Callback fired when all reconnection attempts are exhausted.
   */
  onReconnectFailed?: () => void;

  /**
   * Optional filter function to decide whether to include incoming data in the state.
   * The data is still passed to `onData` regardless.
   * @param data - The received data payload.
   * @returns `true` to include the data in state, `false` to skip it.
   */
  filter?: (data: TOutput) => boolean;

  /**
   * Function to extract a deduplication key from a data item.
   * When provided, incoming items with the same key as an existing item
   * will update it in-place instead of being appended.
   * Useful for real-time updates where the server sends updated versions of records.
   * @param item - The data item.
   * @returns A unique key for the item.
   */
  dedupKey?: (item: TOutput) => unknown;

  /**
   * Optional callback to arrange the data array.
   * @param data - The data array to arrange.
   * @returns The arranged data array.
   */
  arrange?: (data: TOutput[]) => TOutput[];

  /**
   * Configuration for automatic reconnection when the connection is lost.
   */
  reconnect?: {
    /**
     * The maximum number of reconnect attempts before giving up.
     * @default 5
     */
    maxAttempts?: number;
    /**
     * The delay in milliseconds between reconnect attempts.
     * Can be a number or a function that receives the current attempt count (0-indexed).
     * @default (attempt) => Math.min(1000 * Math.pow(2, attempt), 30000)
     */
    delay?: WindowTime | ((attempt: number) => WindowTime);
  };

  /**
   * Built-in typing indicator management for real-time chat and collaboration.
   * When configured with `{ currentUserId, ... }` (or `false` to disable), incoming typing events are
   * intercepted and managed automatically, keeping `data` clean of transient typing signals.
   */
  typing?: false | WSTypingOptions<TTypingUser, TOutput>;
};

export type WsStatus =
  | "idle"
  | "connecting"
  | "reconnecting"
  | "connected"
  | "error";

/**
 * Return shape of the `useWS` hook.
 *
 * @template TOutput - The type of data received over the WebSocket.
 */
export type UseWSResult<TOutput, TTypingUser = any> = {
  /**
   * All data payloads received since the connection was established.
   * Accumulated in order of arrival.
   */
  data: TOutput[];

  /**
   * The current state of the ws connection.
   */
  status: WsStatus;

  /**
   * The connection error if the status is "error", otherwise undefined.
   */
  error: ErrorResponse | undefined;

  /**
   * Initiates or re-establishes the WebSocket connection.
   */
  connect: () => void;

  /**
   * Cleanly closes the WebSocket connection.
   */
  disconnect: () => void;

  /**
   * Sends a message over the WebSocket connection.
   * Safe to call before the connection is established (message will be queued and sent on open).
   * @param data - The data to send. Will be JSON-stringified.
   */
  send: <TData = any>(data: TData) => void;

  /**
   * Whether the initial data is being fetched (only applies if `initialData` is a function that returns a Promise).
   */
  isFetchingInitialData: boolean;

  /**
   * Whether any other user is currently typing.
   */
  isTyping: boolean;

  /**
   * List of other users currently typing (excluding `currentUserId` if configured).
   */
  typingUsers: TTypingUser[];

  /**
   * Sends a throttled typing indicator event over the WebSocket.
   * Automatically respects `typing.throttle` (default: 1.5s).
   * @param payload - Optional data to attach to the typing event.
   */
  sendTyping: <TPayload = any>(payload?: TPayload) => void;
};

/**
 * Per-element config used by `useQueries` overloads.
 *
 * Leverages `UseQueryOpts` directly so that `unwrap` and `select` flow through
 * properly — just like `useQuery`.
 *
 * @template TOutput  – raw proc output (inferred from `proc._def.output` or
 *                      the callable return type).
 * @template TUnwrap  – whether `unwrap: true` was passed (defaults `false`).
 * @template TSelectData – the final data type after `select` (defaults to
 *                          `Unwrap<TOutput, TUnwrap>` when no `select`).
 */
export type UseQueriesItem<
  TProc extends (...args: any[]) => Promise<any> = (
    ...args: any[]
  ) => Promise<any>,
  TOutput = ExtractProcOutput<TProc>,
  TQueryKey extends unknown[] = unknown[],
  TUnwrap extends boolean = false,
  TSelectData = Unwrap<TOutput, TUnwrap>,
  TInitialData extends QueryData<Unwrap<TOutput, TUnwrap>> | undefined =
    undefined,
> = {
  proc: TProc;
  initialData?: TInitialData | (() => TInitialData);
} & UseQueryOpts<TOutput, TQueryKey, TUnwrap, TSelectData>;

/**
 * Check if a useQueries item has `unwrap: true` — robust to contextual
 * widening (the constraint makes `unwrap` optional, so it can become
 * `boolean | undefined` instead of literal `true`).
 *
 * Uses `true extends U` instead of `U extends true` so that
 * `true extends (boolean | undefined)` resolves correctly.
 */
type _IsUnwrapTrue<T> = T extends { unwrap: infer U }
  ? true extends U
    ? true
    : false
  : false;

/**
 * Map a single raw useQueries item into the corresponding `QueryResult`.
 * Everything is inlined and repeated per-branch so TypeScript evaluates
 * the conditionals in one pass (avoiding deferred inference with Unwrap).
 */
export type UseQueriesResult<TItem> = TItem extends { proc: infer P }
  ? ExtractProcOutput<P> extends infer TOutput
    ? TItem extends { select: (...args: any[]) => infer R }
      ? QueryResult<
          TOutput,
          TItem extends { initialData: infer I } ? I : undefined,
          _IsUnwrapTrue<TItem>,
          R
        >
      : _IsUnwrapTrue<TItem> extends true
        ? QueryResult<
            TOutput,
            TItem extends { initialData: infer I } ? I : undefined,
            true,
            TOutput extends { data: infer D } ? D : TOutput
          >
        : QueryResult<
            TOutput,
            TItem extends { initialData: infer I } ? I : undefined,
            false,
            TOutput
          >
    : never
  : QueryResult<unknown, undefined, false, unknown>;

/**
 * Map each element of a tuple of raw useQueries items to its `QueryResult`.
 * Uses a simple homomorphic mapped type — avoids recursive conditional types
 * so that `UseQueriesResult` is evaluated eagerly for each position.
 *
 * @example
 * ```ts
 * type R = QueriesResults<[{ proc: getTodos, unwrap: true }, { proc: getUser }]>
 * // → [QueryResult<Todo[], undefined, true, Todo[]>, QueryResult<User, undefined, false, User>]
 * ```
 */
export type QueriesResults<T extends readonly any[]> = T extends readonly []
  ? readonly []
  : { readonly [K in keyof T]: UseQueriesResult<T[K]> };

// ─── end TanStack-inspired helpers ───

/**
 * Options for the useSSE hook.
 *
 * @template T - The type of data received from the SSE events.
 */
export type UseSSEOpts<
  T = any,
  TEvent extends { type: string; data?: any } = { type: string; data: T },
> = {
  /**
   * The Server-Sent Events endpoint URL to connect to.
   */
  url: string;

  /**
   * Optional query parameters to append to the SSE URL.
   */
  params?: Record<string, any>;

  /**
   * Custom request headers to send when initiating the connection.
   */
  headers?: Record<string, string>;

  /**
   * An AbortSignal to cancel the active event source connection.
   */
  signal?: AbortSignal;

  /**
   * Whether the event source connection should be active.
   * @default true
   */
  enabled?: boolean;

  /**
   * The maximum number of historical events to keep in the `data` array.
   * Older events exceeding this limit will be discarded.
   * @default 100
   */
  maxHistory?: number;

  /**
   * Optional initial data to prepopulate the data array with.
   */
  initialData?: T[] | (() => MaybePromise<T[]>);

  /**
   * Optional filter function to decide whether to include incoming data in the state.
   */
  filter?: (data: T) => boolean;

  /**
   * Function to extract a deduplication key from a data item.
   */
  dedupKey?: (item: T) => unknown;

  /**
   * Callback triggered when a new event message is received.
   * Aligned with WebSocket signature: receives `(event, action)` where event has `{ type, data }`.
   * @param event - The incoming event object with `{ type, data }`.
   * @param action - Whether the item was `"added"` or `"updated"`.
   */
  onData?: (event: TEvent, action: "added" | "updated") => void;

  /**
   * Callback triggered when a connection or event source error occurs.
   */
  onError?: (error: ErrorResponse) => void;

  /**
   * Optional callback to arrange the data array.
   * @param data - The data array to arrange.
   * @returns The arranged data array.
   */
  arrange?: (data: T[]) => T[];

  /**
   * Retry delay in milliseconds when the connection is lost or the server returns an error.
   * Set to 0 to disable automatic reconnection.
   * @default 3000
   */
  retryDelay?: WindowTime;

  /**
   * HTTP method used to open the SSE request (`"POST"` supports large JSON payloads/histories).
   * @default "GET"
   */
  method?: "GET" | "POST";

  /**
   * Request body sent when `method` is `"POST"`.
   * Plain objects are JSON-serialized with `Content-Type: application/json`.
   */
  body?: unknown;

  /**
   * Whether to reconnect after the server finishes the stream gracefully (`done: true`).
   * Finite streams (like LLM responses) finish cleanly when `false`.
   * @default false
   */
  reconnectOnClose?: boolean;
};

/**
 * Return shape of the useSSE hook.
 *
 * @template T - The type of data received from the SSE events.
 */
export type UseSSEResult<T = any> = {
  /**
   * An array containing received events up to the `maxHistory` limit.
   */
  data: T[];

  /**
   * The most recently received event data payload.
   */
  lastData: T | undefined;

  /**
   * The name of the most recently received event type.
   */
  event: string | undefined;

  /**
   * Whether the event source connection is currently open and active.
   */
  isConnected: boolean;

  /**
   * The connection error if the connection failed, otherwise undefined.
   */
  error: ErrorResponse | undefined;

  /**
   * Cleanly closes the Server-Sent Events connection.
   */
  close: () => void;

  /**
   * Clears the accumulated events from the `data` and `lastData` state.
   */
  clear: () => void;
};

/**
 * Return shape of the `useSuspenseQuery` hook.
 * Data is always present; loading/error states are handled by `Suspense` and
 * the nearest error boundary rather than returned to the component.
 *
 * @template TOutput - The raw output type returned by the procedure.
 * @template TUnwrap - Whether `unwrap: true` was passed.
 * @template TSelectData - The final data type after `select`.
 */
export type UseSuspenseQueryResult<
  TOutput,
  TUnwrap extends boolean = false,
  TSelectData = Unwrap<TOutput, TUnwrap>,
> = Omit<
  QueryResult<TOutput, undefined, TUnwrap, TSelectData>,
  "data" | "isFetching" | "isError" | "isSuccess"
> & {
  data: TSelectData;
  isFetching: false;
  isError: false;
  isSuccess: true;
};

/**
 * Context passed to the `onData` callback of the WS infinite query adapters.
 * Provides the received item, the full dataset, the dedup `action`, and cache
 * mutation helpers backed by the underlying infinite query.
 *
 * @template TEvent - Incoming event structure.
 * @template TItem - The type of items flowing over the socket/stream.
 */
export interface WSEventContext<
  TEvent extends { type: string; data?: any } = any,
  TItem = any,
> {
  /** The full incoming event over the socket (e.g. { type: "message", data: ... }) */
  event: TEvent;
  /** The cached infinite query items: ALWAYS typed as TItem[] (inferred from procedure) */
  items: TItem[];
  /** Cache mutation helpers: ALWAYS typed to accept TItem (inferred from procedure) */
  action: "updated" | "added";
  append: (
    item: TItem | TItem[],
    options?: QueryCacheMutationOpts<TItem>,
  ) => void;
  prepend: (
    item: TItem | TItem[],
    options?: QueryCacheMutationOpts<TItem>,
  ) => void;
  insert: (
    index: number,
    item: TItem | TItem[],
    options?: QueryCacheMutationOpts<TItem>,
  ) => void;
  update: (
    predicate: number | ((item: TItem) => boolean),
    updater: TItem | ((item: TItem) => TItem),
  ) => void;
}

/**
 * Context passed to the `onData` callback of the SSE infinite query adapter.
 * Provides the received item, the full dataset, and cache mutation helpers.
 *
 * @template TData - The item type flowing over the SSE stream.
 */
export interface SSEEventContext<
  TEvent extends { type: string; data?: any } = any,
  TItem = any,
> {
  /** The full incoming SSE event with signature { type, data } */
  event: TEvent;
  /** The cached infinite query items: ALWAYS typed as TItem[] (inferred from procedure) */
  items: TItem[];
  /** Action description ("added" or "updated"). */
  action: "updated" | "added";
  append: (
    item: TItem | TItem[],
    options?: QueryCacheMutationOpts<TItem>,
  ) => void;
  prepend: (
    item: TItem | TItem[],
    options?: QueryCacheMutationOpts<TItem>,
  ) => void;
  insert: (
    index: number,
    item: TItem | TItem[],
    options?: QueryCacheMutationOpts<TItem>,
  ) => void;
  update: (
    predicate: number | ((item: TItem) => boolean),
    updater: TItem | ((item: TItem) => TItem),
  ) => void;
}

/**
 * Options for `useWSInfiniteQuery` — combines WebSocket options with the
 * underlying infinite query configuration.
 *
 * @template TInput - Input type for the query procedure (excluding cursor).
 * @template TData - Item type flowing over the socket.
 * @template TPage - Item type contained in each page.
 * @template TQueryKey - Query key array type.
 * @template TFullPage - The full page shape (defaults to `InfiniteQueryPage<TData>`).
 * @template TArgs - Extra positional args passed to the query procedure after input.
 */
export interface WSAdapterOptions<
  TInput,
  TData,
  TPage,
  TQueryKey extends unknown[] = unknown[],
  TFullPage = InfiniteQueryPage<TData>,
  TArgs extends unknown[] = [],
  TEvent extends { type: string; data?: any } = any,
  TTypingUser = ExtractTypingUserFromOutput<TData>,
> extends Omit<
  UseWSOpts<TData, TEvent, TTypingUser>,
  "onData" | "onWindowFocus" | "onReconnect"
> {
  /**
   * Configuration options forwarded to the underlying `useInfiniteQuery` instance.
   *
   * Used to specify procedure input, cursor pagination callbacks (`getNextPageParam`,
   * `getPreviousPageParam`), query keys, and caching/refetching behaviors.
   */
  queryOpts?: Omit<
    UseInfiniteQueryOpts<TInput, TPage, TQueryKey, TFullPage, TArgs>,
    "arrange"
  >;

  /**
   * Type marker used to specify or infer the discriminated union of incoming WebSocket events (`TEvent`).
   *
   * Providing this field (e.g. `events: {} as MyChatEvent`) enables automatic type inference
   * and event-type narrowing for `event` in `onData` without explicit hook type arguments.
   */
  events?: TEvent;

  /**
   * Optional schema or type witness used to infer the WebSocket live data payload (`TData`).
   */
  schema?: TData;

  /**
   * Built-in typing indicator management for real-time chat and collaboration.
   * When configured with `{ currentUserId, ... }` (or `false` to disable), incoming typing events are
   * intercepted and managed automatically, keeping `data` clean of transient typing signals.
   */
  typing?: false | WSTypingOptions<TTypingUser, TData>;

  /**
   * Callback triggered whenever new data is received over the ws.
   * Receives a context object with the data, the dedup action, the full dataset,
   * and cache manipulation helpers.
   */
  onData?: (opts: WSEventContext<TEvent, TData>) => void;

  /**
   * Callback triggered when the browser window regains focus.
   * Receives the current infinite query data and cache manipulation helpers.
   */
  onWindowFocus?: (opts: {
    data: TData[];
    pages: TFullPage[];
    pageParams: (string | number)[];
    refetch: () => Promise<void>;
    reset: () => void;
    prepend: (item: TData | TData[]) => () => void;
    append: (item: TData | TData[]) => () => void;
    insert: (index: number, item: TData | TData[]) => () => void;
    update: (
      arg: number | ((item: TData) => boolean),
      updater: TData | ((item: TData) => TData),
    ) => () => void;
    remove: (arg: number | ((item: TData) => boolean)) => () => void;
    setPages: (updater: (oldPages: TFullPage[]) => TFullPage[]) => () => void;
    snapshot: () => () => void;
  }) => void;

  /**
   * Callback triggered when the network connection is restored after being offline.
   * Receives the current infinite query data and cache manipulation helpers.
   */
  onReconnect?: (opts: {
    data: TData[];
    pages: TFullPage[];
    pageParams: (string | number)[];
    refetch: () => Promise<void>;
    reset: () => void;
    prepend: (item: TData | TData[]) => () => void;
    append: (item: TData | TData[]) => () => void;
    insert: (index: number, item: TData | TData[]) => () => void;
    update: (
      arg: number | ((item: TData) => boolean),
      updater: TData | ((item: TData) => TData),
    ) => () => void;
    remove: (arg: number | ((item: TData) => boolean)) => () => void;
    setPages: (updater: (oldPages: TFullPage[]) => TFullPage[]) => () => void;
    snapshot: () => () => void;
  }) => void;
}

/**
 * Options for `useSSEInfiniteQuery` — combines SSE options with the underlying
 * infinite query configuration.
 *
 * @template TInput - Input type for the query procedure (excluding cursor).
 * @template TData - Item type flowing over the SSE stream.
 * @template TPage - Item type contained in each page.
 * @template TQueryKey - Query key array type.
 * @template TFullPage - The full page shape (defaults to `InfiniteQueryPage<TData>`).
 */
export interface SSEAdapterOptions<
  TInput,
  TData,
  TPage,
  TQueryKey extends unknown[] = unknown[],
  TFullPage = InfiniteQueryPage<TData>,
  TArgs extends unknown[] = [],
  TEvent extends { type: string; data?: any } = any,
> extends Omit<UseSSEOpts<TData>, "onData"> {
  /**
   * Configuration options forwarded to the underlying `useInfiniteQuery` instance.
   *
   * Used to specify procedure input, cursor pagination callbacks (`getNextPageParam`,
   * `getPreviousPageParam`), query keys, and caching/refetching behaviors.
   */
  queryOpts?: Omit<
    UseInfiniteQueryOpts<TInput, TPage, TQueryKey, TFullPage, TArgs>,
    "arrange"
  >;

  /**
   * Type marker used to specify or infer the discriminated union of incoming SSE events (`TEvent`).
   */
  events?: TEvent;

  // Custom onData with query cache actions
  onData?: (opts: SSEEventContext<TEvent, TData>) => void;
}

/**
 * Return type of `useSSEInfiniteQuery`.
 *
 * Combines the standard `InfiniteQueryResult` (minus backward pagination)
 * with SSE-specific fields: live `data` stream, `lastData`, `event` name,
 * connection status, and control methods.
 *
 * @template TPage - Item type contained in each page.
 * @template TFullPage - The full page shape.
 * @template TData - Parsed SSE event data type.
 */
export type UseSSEInfiniteQueryResult<
  TPage,
  TFullPage = InfiniteQueryPage<TPage>,
  TData = TPage,
> = Prettify<
  Omit<
    InfiniteQueryResult<TPage, TFullPage>,
    "fetchPrevious" | "hasPrevious" | "data"
  > & {
    /** Flattened live data items received from the SSE stream. */
    data: TData[];
    /** The most recently received SSE event data. */
    lastData: TData | undefined;
    /** The event type name of the most recently received event. */
    event: string | undefined;
    /** Whether the SSE connection is currently active. */
    isConnected: boolean;
    /** Closes the SSE connection. */
    close: () => void;
    /** Clears accumulated SSE data from state. */
    clear: () => void;
  }
>;

/**
 * Return type of `useWSInfiniteQuery`.
 *
 * Combines the standard `InfiniteQueryResult` (minus backward pagination)
 * with WebSocket-specific fields: live `data` stream, `send` for outbound
 * messages, connection `status`, and a `queryError` for fetch failures.
 *
 * @template TPage - Item type contained in each page.
 * @template TFullPage - The full page shape.
 * @template TData - Incoming WebSocket message data type.
 */
export type UseWSInfiniteQueryResult<
  TPage,
  TFullPage = InfiniteQueryPage<TPage>,
  TData = TPage,
  TTypingUser = TypingUser<ExtractTypingUserFromOutput<TData>>,
> = Prettify<
  Omit<
    InfiniteQueryResult<TPage, TFullPage>,
    "fetchPrevious" | "hasPrevious" | "data"
  > & {
    /** Flattened live data items received from the WebSocket. */
    data: TData[];
    /** Sends a message over the WebSocket connection. */
    send: <TMsg = any>(data: TMsg) => void;
    /** Initiates or re-establishes the WebSocket connection. */
    connect: () => void;
    /** Cleanly closes the WebSocket connection. */
    disconnect: () => void;
    /** Current WebSocket connection state. */
    status: WsStatus;
    /** WebSocket connection error, if any. */
    error: ErrorResponse | undefined;
    /** Error from the underlying infinite query fetch, if any. */
    queryError: ErrorResponse | null;
    /** Whether any other user is currently typing. */
    isTyping: boolean;
    /** List of other users currently typing. */
    typingUsers: TTypingUser[];
    /** Sends a throttled typing indicator event over the WebSocket. */
    sendTyping: <TPayload = any>(payload?: TPayload) => void;
  }
>;
