export class RecipeCache {
  private readonly entries = new Map<string, { value: unknown; expires: number }>()

  async cached<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
    const now = Date.now()
    const hit = this.entries.get(key)
    if (hit && hit.expires > now) {
      return hit.value as T
    }
    const value = await loader()
    this.entries.set(key, { value, expires: now + ttlMs })
    return value
  }
}

export const recipeCache = new RecipeCache()
