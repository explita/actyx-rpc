"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useId,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  ErrorResponse,
  ExtractInfiniteItem,
  InfiniteQueryPage,
  UseInfiniteQueryOpts,
  InfiniteQueryResult,
  HasRequiredKeys,
  WithoutCursor,
  Prettify,
  ExtractProcInput,
  ExtractProcArgs,
  PaginationArgs,
  QueryCacheMutationOpts,
} from "../types/main.js";
import { useQueryClient } from "../provider.js";
import { globalRequestManager } from "../lib/request-manager.js";
import { normalizeKey, parseWindow } from "../lib/utils.js";
import { Timeout } from "../types/misc.js";
import type { QueryState } from "../types/query-client.js";
import { useClientFilter } from "./use-client-filter.js";

type InfData<TPage, TFullPage = InfiniteQueryPage<TPage>> = {
  pages: TFullPage[];
  pageParams: (string | number)[];
};

/**
 * React hook for managing discrete page-by-page paginated queries (Procedure with input schema).
 *
 * Supports bi-directional page navigation (`fetchNextPage`, `fetchPreviousPage`, `hasNextPage`, `hasPreviousPage`),
 * page state retention, cursor tracking, and single-item selection.
 *
 * @template TProc - The RPC procedure function.
 * @template TInput - Inferred input schema payload type.
 * @template TArgs - Inferred additional arguments accepted by the procedure.
 * @template TFullPage - Full page payload returned by each fetch.
 * @template TPage - Individual item type extracted from the paginated collection.
 * @template TQueryKey - Tuple type of the query cache key.
 *
 * @param proc - The RPC query procedure.
 * @param opts - Paginated query options including `input`, `getNextPageParam`, `getPreviousPageParam`, and cache settings.
 * @param extraArgs - Additional positional arguments forwarded to the procedure call.
 * @returns An `InfiniteQueryResult` object with bi-directional navigation controls and loaded pages.
 *
 * @example
 * ```tsx
 * const { data, fetchNextPage, fetchPreviousPage, hasNextPage, hasPreviousPage } = usePaginatedQuery(
 *   getUsers,
 *   {
 *     input: { role: "admin" },
 *     getNextPageParam: (page) => page.nextCursor,
 *     getPreviousPageParam: (page) => page.prevCursor,
 *   }
 * );
 * ```
 */
export function usePaginatedQuery<
  TProc extends (...args: any[]) => Promise<any>,
  TInput = ExtractProcInput<TProc>,
  TArgs extends unknown[] = ExtractProcArgs<TProc>,
  TReturn = Awaited<ReturnType<TProc>>,
  TFullPage = [Extract<TReturn, [any, null]>] extends [never]
    ? TReturn
    : Extract<TReturn, [any, null]>[0],
  TPage = ExtractInfiniteItem<TFullPage>,
  TQueryKey extends unknown[] = unknown[],
>(
  proc: TProc,
  opts: [TInput] extends [void | undefined | never]
    ? never
    : HasRequiredKeys<WithoutCursor<TInput>> extends true
      ? UseInfiniteQueryOpts<
          NoInfer<TInput>,
          TPage,
          TQueryKey,
          TFullPage,
          NoInfer<TArgs>
        > & {
          input:
            | WithoutCursor<NoInfer<TInput>>
            | NoInfer<TInput>
            | ((pageParam: any) => NoInfer<TInput>);
        }
      : UseInfiniteQueryOpts<
          NoInfer<TInput>,
          TPage,
          TQueryKey,
          TFullPage,
          NoInfer<TArgs>
        > & {
          input?:
            | WithoutCursor<NoInfer<TInput>>
            | NoInfer<TInput>
            | ((pageParam: any) => NoInfer<TInput>);
        },
  ...extraArgs: NoInfer<TArgs>
): Prettify<InfiniteQueryResult<TPage, TFullPage>>;

/**
 * React hook for managing discrete page-by-page paginated queries (Procedure without input schema).
 *
 * When a procedure does not define an input schema, `opts.input` is omitted, and procedure parameters
 * are supplied directly via trailing `...extraArgs`.
 *
 * @template TProc - The RPC procedure function.
 * @template TArgs - Inferred positional arguments accepted by the procedure.
 * @template TFullPage - Full page payload returned by each fetch.
 * @template TPage - Individual item type extracted from the paginated collection.
 * @template TQueryKey - Tuple type of the query cache key.
 *
 * @param proc - The RPC query procedure.
 * @param opts - Paginated query options (e.g. `getNextPageParam`, `getPreviousPageParam`, `queryKey`).
 * @param extraArgs - Positional arguments passed to the procedure call (e.g. pagination options).
 * @returns An `InfiniteQueryResult` object with bi-directional navigation controls and loaded pages.
 *
 * @example
 * ```tsx
 * const { data, fetchNextPage, fetchPreviousPage } = usePaginatedQuery(
 *   getNewsItems,
 *   {
 *     getNextPageParam: (page) => page.nextCursor,
 *   },
 *   { limit: 10 }
 * );
 * ```
 */
export function usePaginatedQuery<
  TProc extends (...args: any[]) => Promise<any>,
  TInput = ExtractProcInput<TProc>,
  TArgs extends unknown[] = ExtractProcArgs<TProc>,
  TReturn = Awaited<ReturnType<TProc>>,
  TFullPage = [Extract<TReturn, [any, null]>] extends [never]
    ? TReturn
    : Extract<TReturn, [any, null]>[0],
  TPage = ExtractInfiniteItem<TFullPage>,
  TQueryKey extends unknown[] = unknown[],
>(
  proc: TProc,
  opts?: [TInput] extends [void | undefined | never]
    ? UseInfiniteQueryOpts<
        undefined,
        TPage,
        TQueryKey,
        TFullPage,
        NoInfer<PaginationArgs<TArgs>>
      > & {
        input?: undefined;
      }
    : never,
  ...extraArgs: NoInfer<PaginationArgs<TArgs>>
): Prettify<InfiniteQueryResult<TPage, TFullPage>>;

export function usePaginatedQuery<
  TPage = any,
  TFullPage = any,
  TQueryKey extends unknown[] = any[],
  TInput = any,
  TArgs extends unknown[] = any[],
>(proc: any, opts?: any, ...extraArgs: any[]): any {
  const [selectedItem, setSelectedItem] = useState<TPage | undefined>(
    undefined,
  );
  const queryClient = useQueryClient();
  const localId = useId();

  const queryKey = opts?.queryKey
    ? normalizeKey(opts.queryKey)
    : `__local_pag__${localId}`;

  const queryDefaults = queryClient.getQueryDefaults(queryKey);

  const {
    input: baseInput,
    enabled = queryDefaults?.enabled ?? true,
    initialPageParam,
    initialData,
    getNextPageParam,
    maxPages,
    refetchOnWindowFocus = queryDefaults?.refetchOnWindowFocus ?? false,
    refetchInterval = queryDefaults?.refetchInterval ?? 0,
    onSuccess,
    onError,
    onSettled,
    dedupKey,
    search: searchInput,
  } = opts || {};

  const isSearchFn = typeof searchInput === "function";
  const searchOpts = isSearchFn ? undefined : searchInput;
  const filter = isSearchFn ? searchInput : searchOpts?.filter;

  const searchMode = searchOpts?.mode ?? queryDefaults?.search?.mode ?? "auto";
  const searchDebounce =
    searchOpts?.debounce ?? queryDefaults?.search?.debounce;
  const searchDebounceMs = parseWindow(searchDebounce);
  const resolvedInitialSearch = searchOpts?.initial ?? "";
  const initialServerSearch =
    resolvedInitialSearch !== "" && searchMode !== "client-only"
      ? resolvedInitialSearch
      : undefined;

  const resolvedArgs = extraArgs as unknown as TArgs;

  const staleTime = opts?.staleTime ?? queryDefaults?.staleTime ?? 0;
  const gcTime = opts?.gcTime ?? queryDefaults?.gcTime;
  const refetchOnMount =
    opts?.refetchOnMount ?? queryDefaults?.refetchOnMount ?? true;
  const refetchOnReconnect =
    opts?.refetchOnReconnect ?? queryDefaults?.refetchOnReconnect ?? true;

  const callbacksRef = useRef({
    onSuccess: (data: any) => {
      onSuccess?.(data);
      queryDefaults?.onSuccess?.(data);
    },
    onError: (err: ErrorResponse) => {
      onError?.(err);
      queryDefaults?.onError?.(err);
    },
    onSettled: (data?: any, err?: ErrorResponse | null) => {
      (onSettled as any)?.();
      queryDefaults?.onSettled?.(data, err ?? null);
    },
    proc,
    baseInput,
    args: resolvedArgs,
    initialData,
    filter,
    initialSearch: resolvedInitialSearch,
    searchMode,
    searchDebounceMs,
  });
  const resetSearchRef = useRef<() => void>(() => {});
  const serverSearchRef = useRef<string | undefined>(initialServerSearch);
  const fullDatasetLoadedRef = useRef<boolean>(false);
  const searchGenerationRef = useRef<number>(0);

  if (dedupKey) {
    queryClient.setQueryOptions(queryKey, { dedupKey });
  }

  useEffect(() => {
    callbacksRef.current = {
      onSuccess: (data: any) => {
        onSuccess?.(data);
        queryDefaults?.onSuccess?.(data);
      },
      onError: (err: ErrorResponse) => {
        onError?.(err);
        queryDefaults?.onError?.(err);
      },
      onSettled: (data?: any, err?: ErrorResponse | null) => {
        (onSettled as any)?.();
        queryDefaults?.onSettled?.(data, err ?? null);
      },
      proc,
      baseInput,
      args: resolvedArgs,
      initialData,
      filter,
      initialSearch: resolvedInitialSearch,
      searchMode,
      searchDebounceMs,
    };
  });

  // Initialize cache
  let existingState = queryClient.getQueryState(queryKey);
  if (!existingState && queryKey.endsWith("|paginated")) {
    const baseKey = queryKey.slice(0, -10);
    const baseState = queryClient.getQueryState(baseKey);
    if (baseState?.isSuccess && baseState.data !== undefined) {
      existingState = baseState;
    }
  }

  const existingData = existingState?.data;
  const hasValidInfData =
    existingData !== null &&
    typeof existingData === "object" &&
    Array.isArray((existingData as any).pages);

  const resolvedInitialData =
    typeof initialData === "function" ? initialData() : initialData;

  const hasInitialData =
    resolvedInitialData !== undefined &&
    resolvedInitialData !== null &&
    Array.isArray((resolvedInitialData as any).pages) &&
    (resolvedInitialData as any).pages.length > 0;

  if (enabled || hasInitialData || !!existingState) {
    if (existingState?.isSuccess && existingData && !hasValidInfData) {
      const liftedData = {
        pages: [existingData],
        pageParams: [initialPageParam].filter(Boolean) as (string | number)[],
      };
      queryClient.setQueryState(
        queryKey,
        {
          data: liftedData,
          error: undefined,
          isFetching: false,
          isError: false,
          isSuccess: true,
          updatedAt: existingState.updatedAt || Date.now(),
          isFetched: true,
        },
        { silent: true },
      );
    } else if (
      !queryClient.getQueryState(queryKey) &&
      existingState &&
      hasValidInfData
    ) {
      queryClient.setQueryState(
        queryKey,
        {
          ...existingState,
        },
        { silent: true },
      );
    } else if (!existingState || !hasValidInfData) {
      queryClient.setQueryState(
        queryKey,
        {
          data: resolvedInitialData || {
            pages: [],
            pageParams: [initialPageParam].filter(Boolean),
          },
          error: undefined,
          isFetching: false,
          isError: false,
          isSuccess: !!resolvedInitialData,
          updatedAt: resolvedInitialData ? Date.now() : undefined,
          isFetched: !!resolvedInitialData,
        },
        { silent: true },
      );
    }
  }

  const defaultSnapshotRef = useRef<QueryState>({
    data: undefined,
    error: undefined,
    isFetching: false,
    isError: false,
    isSuccess: false,
    updatedAt: 0,
    isFetched: false,
  });

  const subscribe = useCallback(
    (onChange: () => void) => queryClient.subscribe(queryKey, onChange, gcTime),
    [queryClient, queryKey, gcTime],
  );
  const getSnapshot = useCallback(
    () => queryClient.getQueryState(queryKey) ?? defaultSnapshotRef.current,
    [queryClient, queryKey],
  );

  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const data = (state.data as InfData<TPage, TFullPage>) || {
    pages: [],
    pageParams: [],
  };
  const pages = data.pages;
  const pageParams = data.pageParams;

  const intervalRef = useRef<Timeout | null>(null);
  const fetchedCursorsRef = useRef<Set<string | number>>(new Set());
  // Use a ref for the authoritative index to avoid stale closures in callbacks.
  // State only exists to trigger re-renders when the index changes.
  const pageIndexRef = useRef(0);
  const [, forceRender] = useState(0);
  const setPageIndex = useCallback((value: number) => {
    pageIndexRef.current = value;
    forceRender((n) => n + 1);
  }, []);

  const [lastKey, setLastKey] = useState(queryKey);
  if (queryKey !== lastKey) {
    setLastKey(queryKey);
    pageIndexRef.current = 0;
    forceRender((n) => n + 1);
    fetchedCursorsRef.current.clear();
  }

  // Bound the index to valid range (handles pages shrinking after maxPages slice, etc.)
  let adjustedIndex = pageIndexRef.current;
  if (pages.length === 0) {
    adjustedIndex = 0;
  } else if (adjustedIndex >= pages.length) {
    adjustedIndex = pages.length - 1;
  } else if (adjustedIndex < 0) {
    adjustedIndex = 0;
  }
  // Sync ref if it was out of bounds
  if (pageIndexRef.current !== adjustedIndex) {
    pageIndexRef.current = adjustedIndex;
  }

  const currentPage = pages[adjustedIndex];
  const currentPageData: TPage[] = currentPage
    ? Array.isArray((currentPage as any).data)
      ? (currentPage as any).data
      : []
    : [];

  const hasNext =
    adjustedIndex < pages.length - 1 ||
    !!(
      currentPage &&
      (getNextPageParam?.(currentPage, pages) ??
        (currentPage as any)?.nextCursor)
    );
  const hasPrevious = adjustedIndex > 0 || !!(pages[0] as any)?.previousCursor;

  const fetchPage = useCallback(
    async (
      cursor?: string | number,
      currentSearch?: string,
    ): Promise<TFullPage> => {
      const hasBaseInput =
        callbacksRef.current.baseInput !== undefined &&
        callbacksRef.current.baseInput !== null;
      const pageInput = hasBaseInput
        ? {
            ...callbacksRef.current.baseInput,
            cursor,
            search: currentSearch,
          }
        : {
            cursor,
            search: currentSearch,
          };

      const fetcher = async () => {
        const callArgs = (callbacksRef.current.args as any[]) || [];
        if (hasBaseInput) {
          return await callbacksRef.current.proc(
            pageInput as TInput,
            ...(callArgs as TArgs),
          );
        }
        if (callArgs.length > 0) {
          if (typeof callArgs[0] === "object" && callArgs[0] !== null) {
            const firstArg = {
              ...callArgs[0],
              cursor,
              search: currentSearch,
            };
            return await callbacksRef.current.proc(
              firstArg,
              ...callArgs.slice(1),
            );
          }
          return await callbacksRef.current.proc(
            pageInput as TInput,
            ...(callArgs as TArgs),
          );
        }
        return await callbacksRef.current.proc(pageInput as TInput);
      };

      const searchPart = currentSearch ? `|s:${currentSearch}` : "";
      const cursorPart = cursor !== undefined ? `|${cursor}` : "";
      const subKey = `${queryKey}${cursorPart}${searchPart}`;
      let resultTuple: [TFullPage, null] | [null, ErrorResponse];

      if (!queryKey.startsWith("__local__")) {
        resultTuple = (await globalRequestManager.fetch(
          subKey,
          fetcher,
        )) as any;
      } else {
        resultTuple = (await fetcher()) as any;
      }

      const [result, err] = resultTuple;

      if (err) throw err;
      return result as TFullPage;
    },
    [queryKey],
  );

  const fetchNext = useCallback(async () => {
    const currentPageIndex = pageIndexRef.current;

    // Cache hit: navigate to next already-loaded page
    if (currentPageIndex < pages.length - 1) {
      const targetIndex = currentPageIndex + 1;
      setPageIndex(targetIndex);
      return pages[targetIndex];
    }

    // Nothing more to fetch
    if (!hasNext || state.isFetching) return undefined;
    queryClient.setQueryState(queryKey, { isFetching: true });

    const lastPage = pages[pages.length - 1];
    const nextCursor =
      getNextPageParam?.(lastPage, pages) ?? (lastPage as any)?.nextCursor;

    if (!nextCursor || fetchedCursorsRef.current.has(nextCursor)) {
      queryClient.setQueryState(queryKey, { isFetching: false });
      return undefined;
    }

    try {
      const newPage = await fetchPage(nextCursor, serverSearchRef.current);
      fetchedCursorsRef.current.add(nextCursor);

      let newPages = [...pages, newPage];
      let newParams = [...pageParams, nextCursor];
      if (maxPages && newPages.length > maxPages) {
        newPages = newPages.slice(-maxPages);

        // Remove old cursors from fetched set
        const removedCursors = pageParams.slice(
          0,
          pageParams.length - maxPages + 1,
        );
        removedCursors.forEach((c) => fetchedCursorsRef.current.delete(c));

        newParams = newParams.slice(-maxPages);
      }

      const newData = { pages: newPages, pageParams: newParams };
      queryClient.setQueryState(queryKey, {
        data: newData,
        isFetching: false,
        isError: false,
        isSuccess: true,
        error: undefined,
        updatedAt: Date.now(),
        isFetched: true,
      });
      setPageIndex(newPages.length - 1);
      callbacksRef.current.onSuccess?.(newData);
      callbacksRef.current.onSettled?.();
      return newPage;
    } catch (err) {
      const errorRes = err as ErrorResponse;
      queryClient.setQueryState(queryKey, {
        isFetching: false,
        error: errorRes,
        isError: true,
        isFetched: true,
      });
      callbacksRef.current.onError?.(errorRes);
      callbacksRef.current.onSettled?.();
      return undefined;
    }
  }, [
    hasNext,
    state.isFetching,
    pages,
    pageParams,
    fetchPage,
    getNextPageParam,
    maxPages,
    queryClient,
    queryKey,
    setPageIndex,
  ]);

  const fetchPrevious = useCallback(async () => {
    const currentPageIndex = pageIndexRef.current;

    // Cache hit: navigate to previous already-loaded page
    if (currentPageIndex > 0) {
      const targetIndex = currentPageIndex - 1;
      setPageIndex(targetIndex);
      return pages[targetIndex];
    }

    // Nothing more to fetch
    if (!hasPrevious || state.isFetching) return undefined;
    queryClient.setQueryState(queryKey, { isFetching: true });

    const firstPage = pages[0];
    if (!firstPage) {
      queryClient.setQueryState(queryKey, { isFetching: false });
      return undefined;
    }

    const previousCursor = (firstPage as any)?.previousCursor;

    if (!previousCursor || fetchedCursorsRef.current.has(previousCursor)) {
      queryClient.setQueryState(queryKey, { isFetching: false });
      return undefined;
    }

    try {
      const newPage = await fetchPage(previousCursor, serverSearchRef.current);
      fetchedCursorsRef.current.add(previousCursor);

      let newPages = [newPage, ...pages];
      let newParams = [previousCursor, ...pageParams];
      if (maxPages && newPages.length > maxPages) {
        newPages = newPages.slice(0, maxPages);

        // Remove old cursors from fetched set
        const removedCursors = pageParams.slice(maxPages - 1);
        removedCursors.forEach((c) => fetchedCursorsRef.current.delete(c));

        newParams = newParams.slice(0, maxPages);
      }

      const newData = { pages: newPages, pageParams: newParams };
      queryClient.setQueryState(queryKey, {
        data: newData,
        isFetching: false,
        isError: false,
        isSuccess: true,
        error: undefined,
        updatedAt: Date.now(),
        isFetched: true,
      });
      // Explicitly set index to 0 — prepended page is now at index 0
      setPageIndex(0);
      callbacksRef.current.onSuccess?.(newData);
      callbacksRef.current.onSettled?.();
      return newPage;
    } catch (err) {
      const errorRes = err as ErrorResponse;
      queryClient.setQueryState(queryKey, {
        isFetching: false,
        error: errorRes,
        isError: true,
        isFetched: true,
      });
      callbacksRef.current.onError?.(errorRes);
      callbacksRef.current.onSettled?.();
      return undefined;
    }
  }, [
    hasPrevious,
    state.isFetching,
    pages,
    pageParams,
    fetchPage,
    maxPages,
    queryClient,
    queryKey,
    setPageIndex,
  ]);

  const refetch = useCallback(async () => {
    queryClient.setQueryState(queryKey, {
      isFetching: true,
      error: undefined,
    });
    fetchedCursorsRef.current.clear();

    try {
      const firstPage = await fetchPage(
        initialPageParam,
        serverSearchRef.current,
      );
      if (initialPageParam !== undefined)
        fetchedCursorsRef.current.add(initialPageParam);

      const newData = {
        pages: [firstPage],
        pageParams: [initialPageParam].filter(Boolean) as (string | number)[],
      };

      queryClient.setQueryState(queryKey, {
        data: newData,
        isFetching: false,
        isError: false,
        isSuccess: true,
        updatedAt: Date.now(),
        isFetched: true,
      });
      setPageIndex(0);
      callbacksRef.current.onSuccess?.(newData);
    } catch (err) {
      const errorRes = err as ErrorResponse;
      queryClient.setQueryState(queryKey, {
        error: errorRes,
        isError: true,
        isFetching: false,
        isFetched: true,
      });
      callbacksRef.current.onError?.(errorRes);
    } finally {
      callbacksRef.current.onSettled?.();
    }
  }, [fetchPage, initialPageParam, queryClient, queryKey, setPageIndex]);

  const fetchSearch = useCallback(
    async (searchQuery: string) => {
      const generation = ++searchGenerationRef.current;
      serverSearchRef.current = searchQuery;
      queryClient.setQueryState(queryKey, {
        isFetching: true,
        error: undefined,
      });
      fetchedCursorsRef.current.clear();

      try {
        const firstPage = await fetchPage(initialPageParam, searchQuery);
        if (generation !== searchGenerationRef.current) return;

        if (initialPageParam !== undefined)
          fetchedCursorsRef.current.add(initialPageParam);

        const newData = {
          pages: [firstPage],
          pageParams: [initialPageParam].filter(Boolean) as (string | number)[],
        };

        queryClient.setQueryState(queryKey, {
          data: newData,
          isFetching: false,
          isError: false,
          isSuccess: true,
          updatedAt: Date.now(),
          isFetched: true,
        });
        setPageIndex(0);
        callbacksRef.current.onSuccess?.(newData);
      } catch (err) {
        if (generation !== searchGenerationRef.current) return;
        const errorRes = err as ErrorResponse;
        queryClient.setQueryState(queryKey, {
          error: errorRes,
          isError: true,
          isFetching: false,
          isFetched: true,
        });
        callbacksRef.current.onError?.(errorRes);
      } finally {
        if (generation === searchGenerationRef.current) {
          callbacksRef.current.onSettled?.();
        }
      }
    },
    [fetchPage, initialPageParam, queryClient, queryKey, setPageIndex],
  );

  const reset = useCallback(() => {
    searchGenerationRef.current++;
    resetSearchRef.current?.();
    serverSearchRef.current = initialServerSearch;
    fullDatasetLoadedRef.current = false;
    const initData = callbacksRef.current.initialData;
    const resolvedInitData =
      typeof initData === "function" ? initData() : initData;
    queryClient.setQueryState(queryKey, {
      data: resolvedInitData || {
        pages: [],
        pageParams: [initialPageParam].filter(Boolean),
      },
      isFetching: false,
      error: undefined,
      isError: false,
      isSuccess: !!resolvedInitData,
      // updatedAt: resolvedInitData ? Date.now() : undefined,
      isFetched: false,
    });
    setPageIndex(0);
    fetchedCursorsRef.current.clear();
  }, [initialPageParam, queryClient, queryKey, setPageIndex]);

  const snapshot = useCallback(
    () => queryClient.snapshot(queryKey),
    [queryClient, queryKey],
  );

  const remove = useCallback(
    (arg: number | ((item: TPage) => boolean)) => {
      return queryClient.remove(queryKey, arg);
    },
    [queryClient, queryKey],
  );

  const update = useCallback(
    (
      arg: number | ((item: TPage) => boolean),
      updater: TPage | ((item: TPage) => TPage),
    ) => {
      return queryClient.update(queryKey, arg, updater);
    },
    [queryClient, queryKey],
  );

  const prepend = useCallback(
    (item: TPage | TPage[], overrideOpts?: QueryCacheMutationOpts) =>
      queryClient.prepend(queryKey, item, overrideOpts),
    [queryClient, queryKey],
  );

  const append = useCallback(
    (item: TPage | TPage[], overrideOpts?: QueryCacheMutationOpts) =>
      queryClient.append(queryKey, item, overrideOpts),
    [queryClient, queryKey],
  );

  const insert = useCallback(
    (
      index: number,
      item: TPage | TPage[],
      overrideOpts?: QueryCacheMutationOpts,
    ) => queryClient.insert(queryKey, index, item, overrideOpts),
    [queryClient, queryKey],
  );

  const setPages = useCallback(
    (updater: (oldPages: TFullPage[]) => TFullPage[]) => {
      const currentState = queryClient.getQueryState(queryKey);
      const previousData = currentState?.data;
      const rollback = () => {
        queryClient.setQueryState(queryKey, { data: previousData });
      };

      if (!currentState || !currentState.data) return rollback;

      const oldPages = (currentState.data as any).pages as TFullPage[];
      const newPages = updater(oldPages);

      queryClient.setQueryState(queryKey, {
        data: {
          ...(currentState.data as any),
          pages: newPages,
        },
      });

      return rollback;
    },
    [queryClient, queryKey],
  );

  useEffect(() => {
    if (enabled === false) return;

    // Invalidate listener
    const unsubscribe = queryClient.onInvalidate(queryKey, () => {
      refetch();
    });

    const currentState = queryClient.getQueryState(queryKey);
    const parsedStaleTime = parseWindow(staleTime);
    let shouldFetch = true;
    if (currentState?.isSuccess && currentState?.updatedAt) {
      if (refetchOnMount === false) {
        shouldFetch = false;
      } else if (refetchOnMount !== "always") {
        const isStale = Date.now() - currentState.updatedAt >= parsedStaleTime;
        if (!isStale) {
          shouldFetch = false;
        }
      }
    }

    const currentData = currentState?.data as InfData<TPage> | undefined;
    if ((currentData?.pages?.length || 0) === 0) {
      shouldFetch = true;
    }

    if (shouldFetch) refetch();

    return unsubscribe;
  }, [enabled, queryClient, queryKey, refetch, staleTime, refetchOnMount]);

  // Sync pageParams into fetchedCursorsRef to prevent double-fetching cached pages
  useEffect(() => {
    for (const param of pageParams) {
      if (param !== undefined && param !== null) {
        fetchedCursorsRef.current.add(param);
      }
    }
  }, [pageParams]);

  // Clear fetched cursors when queryKey changes
  useEffect(() => {
    fetchedCursorsRef.current.clear();
    serverSearchRef.current = initialServerSearch;
    fullDatasetLoadedRef.current = false;
  }, [queryKey]);

  // Refetch interval
  useEffect(() => {
    if (refetchInterval && enabled !== false && pages.length > 0) {
      intervalRef.current = setInterval(() => refetch(), refetchInterval);
      return () => {
        if (intervalRef.current) clearInterval(intervalRef.current);
      };
    }
  }, [refetchInterval, enabled, pages.length, refetch]);

  // Refetch on window focus
  useEffect(() => {
    if (!refetchOnWindowFocus) return;
    const handleFocus = () => {
      if (enabled !== false) refetch();
    };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [refetchOnWindowFocus, enabled, refetch]);

  // Refetch on network reconnect
  useEffect(() => {
    if (!refetchOnReconnect) return;

    const handleOnline = () => {
      if (enabled === false) return;
      const currentState = queryClient.getQueryState(queryKey);
      const parsedStaleTime = parseWindow(staleTime);
      if (
        refetchOnReconnect === "always" ||
        !currentState?.updatedAt ||
        Date.now() - currentState.updatedAt >= parsedStaleTime
      ) {
        refetch();
      }
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [refetchOnReconnect, enabled, staleTime, refetch, queryKey, queryClient]);

  useEffect(() => {
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, []);

  const flattenedData = pages.flatMap((page) =>
    page && Array.isArray((page as any).data) ? (page as any).data : [],
  );

  useEffect(() => {
    if (
      !hasNext &&
      (!serverSearchRef.current || serverSearchRef.current === "")
    ) {
      if (pages.length > 0) {
        fullDatasetLoadedRef.current = true;
      }
    }
  }, [hasNext, pages.length]);

  const isDatasetFullyLoaded =
    fullDatasetLoadedRef.current ||
    (!hasNext &&
      (!serverSearchRef.current || serverSearchRef.current === "") &&
      pages.length > 0);

  if (isDatasetFullyLoaded && !fullDatasetLoadedRef.current) {
    fullDatasetLoadedRef.current = true;
  }

  const isServerSearch =
    searchMode === "server-only" ||
    (searchMode !== "client-only" &&
      (!isDatasetFullyLoaded ||
        typeof callbacksRef.current.filter !== "function"));

  const isClientFilterActive = !isServerSearch;

  const {
    search,
    setSearch: setClientSearch,
    resetSearch: resetClientSearch,
    isFiltered,
    data: filteredData,
    isSourceEmpty,
    isEmpty,
  } = useClientFilter(currentPageData, {
    filter: isClientFilterActive ? callbacksRef.current.filter : undefined,
    initialSearch: resolvedInitialSearch,
    isFetched: state.isFetched,
    resetKey: queryKey,
  });

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const setSearch = useCallback(
    (query: string) => {
      setClientSearch(query);

      const mode = callbacksRef.current.searchMode ?? "auto";
      if (mode === "client-only") {
        return;
      }

      const isServer =
        mode === "server-only" ||
        !fullDatasetLoadedRef.current ||
        typeof callbacksRef.current.filter !== "function";

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      if (isServer) {
        if (query !== serverSearchRef.current) {
          if (query === "") {
            fetchSearch("");
          } else {
            const delay = callbacksRef.current.searchDebounceMs;
            if (delay > 0) {
              debounceTimerRef.current = setTimeout(() => {
                fetchSearch(query);
              }, delay);
            } else {
              fetchSearch(query);
            }
          }
        }
      } else {
        if (serverSearchRef.current && query === "") {
          fetchSearch("");
        }
      }
    },
    [fetchSearch, setClientSearch],
  );

  const resetSearch = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    resetClientSearch();
    const initSearch = callbacksRef.current.initialSearch;
    const mode = callbacksRef.current.searchMode ?? "auto";
    if (
      mode === "server-only" ||
      (serverSearchRef.current !== undefined &&
        serverSearchRef.current !== initSearch)
    ) {
      fetchSearch(initSearch ?? "");
    }
  }, [fetchSearch, resetClientSearch]);

  resetSearchRef.current = resetSearch;

  // Whether ANY fetch is in flight (initial, refetch, or pagination)
  const isFetching = state.isFetching;
  // Whether subsequent pages or background refreshes are in flight
  const isRefetching = state.isFetching && flattenedData.length > 0;
  // Whether initial data is still loading
  const isLoading =
    (!state.isFetched || (state.isFetching && isSourceEmpty)) &&
    enabled !== false;

  return {
    data: filteredData as TPage[],
    unfilteredData: currentPageData,
    search,
    setSearch,
    resetSearch,
    isFiltered,
    pages,
    pageParams,
    fetchNext,
    fetchPrevious,
    hasNext,
    hasPrevious,
    isLoading,
    isFetching,
    isRefetching,
    isError: state.isError,
    isSuccess: state.isSuccess,
    error: state.error,
    isFetched: state.isFetched,
    isEmpty,
    selectedItem,
    selectItem: (item: any) => setSelectedItem(item ?? undefined),
    refetch,
    reset,
    remove,
    update,
    prepend,
    append,
    insert,
    setPages,
    snapshot,
  };
}
