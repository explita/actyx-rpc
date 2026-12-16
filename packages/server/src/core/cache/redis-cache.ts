import type { Redis } from "ioredis";
import type {
  CacheAdapter,
  CacheEntry,
  CacheSetOpts,
  RedisCacheOptions,
  RedisInstance,
  WindowTime,
} from "./types.js";
import { getStaleAt, isStale, parseWindow } from "../../lib/utils.js";

function isWrongTypeError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === "object" &&
      "message" in err &&
      String((err as any).message).includes("WRONGTYPE"),
  );
}

export class RedisCache implements CacheAdapter {
  private static readonly NO_EXPIRY_SCORE = 8_640_000_000_000_000;
  public redis: Redis;
  private prefix: string;
  private defaultTTL: number;
  private defaultStaleTime: number;
  private serializer: {
    serialize: (value: any) => string;
    deserialize: <T>(value: string) => T;
  };

  constructor(redis: RedisInstance, options: RedisCacheOptions) {
    this.redis = typeof redis === "function" ? redis() : redis;
    this.prefix = options.prefix ?? "_actyx:cache:";
    this.defaultTTL = parseWindow(options.defaultTTL ?? "1m"); // milliseconds
    this.defaultStaleTime = parseWindow(options.defaultStaleTime ?? "0m");
    this.serializer = options.serializer ?? {
      serialize: (value) => JSON.stringify(value),
      deserialize: <T>(value: string): T => JSON.parse(value) as T,
    };
  }

  private getKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  private getTagKey(tag: string): string {
    return `${this.prefix}:tag:${tag}`;
  }

  private isTagKey(redisKey: string): boolean {
    return redisKey.startsWith(`${this.prefix}:tag:`);
  }

  async sets<T>(
    key: string,
    data: T,
    options?: { ttl?: WindowTime; staleTime?: WindowTime },
  ): Promise<void> {
    if (!data) return;
    const ttl = parseWindow(options?.ttl ?? this.defaultTTL);
    const staleTime = parseWindow(options?.staleTime ?? this.defaultStaleTime);
    const now = Date.now();
    const redisKey = this.getKey(key);

    const pipeline = this.redis.pipeline();

    // Store metadata
    const metadata = {
      expiresAt: now + ttl * 1000,
      staleAt: getStaleAt(staleTime),
      lastAccessed: now,
      createdAt: now,
    };

    // Store data with metadata
    pipeline.set(redisKey, this.serializer.serialize({ data, metadata }));

    if (ttl > 0) {
      pipeline.expire(redisKey, ttl);
    }

    await pipeline.exec();
  }

  async set<T>(key: string, data: T, options?: CacheSetOpts): Promise<void> {
    if (data === undefined || data === null) return;
    const ttl = parseWindow(options?.ttl ?? this.defaultTTL);
    const staleTime = parseWindow(options?.staleTime ?? this.defaultStaleTime);
    const now = Date.now();
    const redisKey = this.getKey(key);

    // Store metadata
    const metadata = {
      expiresAt: now + ttl,
      staleAt: getStaleAt(staleTime),
      lastAccessed: now,
      createdAt: now,
    };

    const serialized = this.serializer.serialize({ data, metadata });

    const ttlSeconds = Math.ceil(ttl / 1000);

    if (ttlSeconds > 0) {
      await this.redis.set(redisKey, serialized, "EX", ttlSeconds);
    } else {
      await this.redis.set(redisKey, serialized);
    }

    if (options?.tags) {
      await this.addTag(key, options.tags, ttl);
    }
  }

  async remember<T>(
    key: string,
    fn: () => Promise<T>,
    options?: CacheSetOpts,
  ): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== undefined) {
      if (cached.isStale) {
        Promise.resolve(fn())
          .then((val) => this.set(key, val, options))
          .catch(() => {});
      }

      if (options?.tags) {
        const remainingTtl = Number.isFinite(cached.metadata.expiresAt)
          ? cached.metadata.expiresAt - Date.now()
          : 0;
        await this.addTag(
          key,
          options.tags,
          remainingTtl > 0 ? remainingTtl : options.ttl,
        );
      }

      return cached.data;
    }

    const result = await fn();
    if (result !== undefined && result !== null) {
      await this.set(key, result, options);
    }

    return result;
  }

  async get<T>(key: string): Promise<CacheEntry<T> | undefined> {
    const redisKey = this.getKey(key);
    const value = await this.redis.get(redisKey);

    if (!value) return undefined;

    const data = this.serializer.deserialize(value) as CacheEntry<T>;

    // Update last accessed time in background
    this.updateLastAccessed(key, data).catch(() => {});

    return {
      data: data.data,
      metadata: data.metadata,
      isStale: isStale(data),
    };
  }

  async isStale(key: string): Promise<boolean> {
    const cacheKey = this.getKey(key);
    const value = await this.redis.get(cacheKey);

    if (!value) return true;

    const data = this.serializer.deserialize<CacheEntry>(value);

    return Date.now() > data.metadata.staleAt;
  }

  async has(key: string): Promise<boolean> {
    const redisKey = this.getKey(key);
    const exists = await this.redis.exists(redisKey);
    if (!exists) return false;

    const isStale = await this.isStale(key);
    return !isStale;
  }

  async delete(key: string): Promise<boolean> {
    const redisKey = this.getKey(key);
    const result = await this.redis.del(redisKey);
    return result > 0;
  }

  async addTag(
    key: string,
    tags: string | string[],
    ttl?: WindowTime,
  ): Promise<void> {
    const tagList = Array.isArray(tags) ? tags : [tags];
    if (tagList.length === 0) return;

    const now = Date.now();
    const ttlMs = ttl !== undefined ? parseWindow(ttl) : this.defaultTTL;
    const hasTTL = Number.isFinite(ttlMs) && ttlMs > 0;
    const ttlSeconds = hasTTL ? Math.ceil(ttlMs / 1000) : 0;
    const expiresAt = hasTTL ? now + ttlMs : RedisCache.NO_EXPIRY_SCORE;

    const pipeline = this.redis.pipeline();
    for (const tag of tagList) {
      const tagKey = this.getTagKey(tag);
      pipeline.zremrangebyscore(tagKey, "-inf", now - 1);
      pipeline.pttl(tagKey);
      pipeline.zadd(tagKey, expiresAt, key);
    }

    const results = await pipeline.exec();
    const ttlPipeline = this.redis.pipeline();
    let hasTTLUpdates = false;
    const wrongTypeTags: string[] = [];

    for (let i = 0; i < tagList.length; i++) {
      const remErr = results?.[i * 3]?.[0];
      const pttlRes = results?.[i * 3 + 1];
      const addErr = results?.[i * 3 + 2]?.[0];

      if (
        isWrongTypeError(remErr) ||
        isWrongTypeError(pttlRes?.[0]) ||
        isWrongTypeError(addErr)
      ) {
        wrongTypeTags.push(tagList[i]);
        continue;
      }

      const currentPttl = typeof pttlRes?.[1] === "number" ? pttlRes[1] : -2;
      const tagKey = this.getTagKey(tagList[i]);

      if (!hasTTL) {
        if (currentPttl >= 0) {
          ttlPipeline.persist(tagKey);
          hasTTLUpdates = true;
        }
      } else if (
        currentPttl === -2 ||
        (currentPttl >= 0 && ttlMs > currentPttl)
      ) {
        ttlPipeline.expire(tagKey, ttlSeconds);
        hasTTLUpdates = true;
      }
    }

    for (const tag of wrongTypeTags) {
      const tagKey = this.getTagKey(tag);
      ttlPipeline.del(tagKey);
      ttlPipeline.zadd(tagKey, expiresAt, key);
      if (hasTTL) ttlPipeline.expire(tagKey, ttlSeconds);
      hasTTLUpdates = true;
    }

    if (hasTTLUpdates) {
      await ttlPipeline.exec();
    }
  }

  async invalidateByTag(tag: string): Promise<void> {
    const tagKey = this.getTagKey(tag);
    const now = Date.now();
    let keys: string[];

    try {
      keys = await this.redis.zrangebyscore(tagKey, now, "+inf");
    } catch (err) {
      if (!isWrongTypeError(err)) throw err;
      keys = await this.redis.smembers(tagKey);
    }

    const pipeline = this.redis.pipeline();

    // Delete all active cache keys
    for (const key of keys) {
      pipeline.del(this.getKey(key));
    }

    // Delete the tag index
    pipeline.del(tagKey);

    await pipeline.exec();
  }

  async invalidateByTags(tags: string | string[]): Promise<void> {
    const tagList = Array.isArray(tags) ? tags : [tags];

    for (const tag of tagList) {
      await this.invalidateByTag(tag);
    }
  }

  async clear(): Promise<void> {
    const pattern = `${this.prefix}*`;
    const keys = await this.redis.keys(pattern);
    if (keys.length > 0) {
      await this.redis.del(...keys);
    }
  }

  async clearByPattern(pattern: string): Promise<void> {
    const fullPattern = `${this.prefix}${pattern}`;
    const keys = await this.redis.keys(fullPattern);
    if (keys.length > 0) {
      await this.redis.del(...keys);
    }
  }

  private async updateLastAccessed(
    key: string,
    entry?: CacheEntry,
  ): Promise<void> {
    const redisKey = this.getKey(key);

    let parsed = entry;
    if (!parsed) {
      const value = await this.redis.get(redisKey);
      if (!value) return;
      parsed = this.serializer.deserialize(value) as CacheEntry;
    }

    parsed.metadata.lastAccessed = Date.now();

    // Refresh TTL
    const ttlSeconds = Math.ceil(
      (parsed.metadata.expiresAt - Date.now()) / 1000,
    );
    if (ttlSeconds > 0) {
      await this.redis.set(
        redisKey,
        this.serializer.serialize(parsed),
        "EX",
        ttlSeconds,
      );
    }
  }

  async size(): Promise<number> {
    const pattern = `${this.prefix}*`;
    const keys = await this.redis.keys(pattern);
    // Filter out meta and tag index keys
    return keys.filter((k) => !k.endsWith(":meta") && !this.isTagKey(k)).length;
  }

  async keys(): Promise<string[]> {
    const pattern = `${this.prefix}*`;
    const keys = await this.redis.keys(pattern);
    // Return keys without prefix and filter out meta and tag index keys
    return keys
      .filter((k) => !k.endsWith(":meta") && !this.isTagKey(k))
      .map((k) => k.slice(this.prefix.length));
  }
}
