import type {
  SimilarityProvider,
  SimilarityRequest,
} from "../ai-recommendation/src/ai/provider.ts";
import { parseResponse } from "../ai-recommendation/src/ai/parseResponse.ts";

/** 같은 비교 입력의 중복 AI 호출을 합치고, 정상 응답만 5분간 보관한다. */
export class CachedProvider implements SimilarityProvider {
  private cache = new Map<string, { until: number; value: Promise<string> }>();
  constructor(
    private provider: SimilarityProvider,
    private ttl = 300000,
  ) {}
  compare(request: SimilarityRequest): Promise<string> {
    const key = JSON.stringify(request);
    const now = Date.now();
    for (const [key, item] of this.cache)
      if (item.until <= now) this.cache.delete(key);
    const existing = this.cache.get(key);
    if (existing) return existing.value;
    if (this.cache.size >= 100)
      this.cache.delete(this.cache.keys().next().value!);
    const value = this.provider
      .compare(request)
      .then((raw) => {
        if (parseResponse(raw, request.menus, request.liked) === null)
          this.cache.delete(key);
        return raw;
      })
      .catch((error) => {
        this.cache.delete(key);
        throw error;
      });
    this.cache.set(key, { until: now + this.ttl, value });
    return value;
  }
}
