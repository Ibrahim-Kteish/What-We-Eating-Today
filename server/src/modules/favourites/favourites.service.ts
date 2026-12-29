import db from '../../shared/db.ts'
import { spoonacular, SpoonacularError } from '../recipes/recipe-source/spoonacular-client.service.ts'
import { offlineRecipeCatalog } from '../recipes/recipe-source/offline-recipes.service.ts'
import { matchingEngine } from '../recipes/matching.service.ts'
import { restrictionPolicy, RESTRICTED_RECIPE_MESSAGE } from '../restrictions/restrictions.service.ts'
import type { RowDataPacket, ResultSetHeader } from 'mysql2'
import type { SpoonacularRecipe } from '../../shared/types.ts'

interface FavouriteRow extends RowDataPacket {
  id: number
  title: string
  imageUrl: string | null
  savedAt: Date | string
  hasSnapshot: number
}

export type FavouriteCreateResult =
  | { kind: 'existing' }
  | { kind: 'created' }
  | { kind: 'restricted'; message: string }
  | { kind: 'service-error'; error: unknown }

export class FavouriteService {
  async list(userId: number) {
    const [rows] = await db.query<FavouriteRow[]>(
      `SELECT spoonacular_id AS id, title, image_url AS imageUrl, created_at AS savedAt,
              (snapshot IS NOT NULL) AS hasSnapshot
       FROM favourites WHERE user_id = ?
       ORDER BY created_at DESC, id DESC`,
      [userId]
    )
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      imageUrl: row.imageUrl,
      savedAt: row.savedAt,
      hasSnapshot: row.hasSnapshot === 1
    }))
  }

  async create(userId: number, recipeId: number): Promise<FavouriteCreateResult> {
    const [existing] = await db.query<RowDataPacket[]>(
      'SELECT id FROM favourites WHERE user_id = ? AND spoonacular_id = ?',
      [userId, recipeId]
    )
    if (existing[0]) {
      return { kind: 'existing' }
    }
    let recipe: SpoonacularRecipe
    try {
      recipe = await spoonacular.getInformation(recipeId)
    } catch (err) {
      const offline = err instanceof SpoonacularError ? offlineRecipeCatalog.byId(recipeId) : null
      if (!offline) {
        return { kind: 'service-error', error: err }
      }
      recipe = offline
    }
    const matcherData = await matchingEngine.loadMatcherData()
    const restrictedIds = await restrictionPolicy.loadRestrictedIds(matcherData)
    if (restrictionPolicy.violates(recipe, matcherData, restrictedIds)) {
      return { kind: 'restricted', message: RESTRICTED_RECIPE_MESSAGE }
    }
    await db.query<ResultSetHeader>(
      `INSERT IGNORE INTO favourites (user_id, spoonacular_id, title, image_url, snapshot)
       VALUES (?, ?, ?, ?, ?)`,
      [userId, recipeId, recipe.title ?? 'Untitled recipe', recipe.image ?? null, JSON.stringify(recipe)]
    )
    return { kind: 'created' }
  }

  async remove(userId: number, recipeId: number): Promise<boolean> {
    const [result] = await db.query<ResultSetHeader>(
      'DELETE FROM favourites WHERE user_id = ? AND spoonacular_id = ?',
      [userId, recipeId]
    )
    return result.affectedRows > 0
  }

  async findSnapshot(userId: number, recipeId: number): Promise<SpoonacularRecipe | null> {
    const [rows] = await db.query<RowDataPacket[]>(
      'SELECT snapshot FROM favourites WHERE user_id = ? AND spoonacular_id = ?',
      [userId, recipeId]
    )
    return this.parseSnapshot(rows[0]?.snapshot)
  }

  private parseSnapshot(value: unknown): SpoonacularRecipe | null {
    if (typeof value !== 'string' && typeof value !== 'object') {
      return null
    }
    let parsed: unknown = value
    if (typeof value === 'string') {
      try {
        parsed = JSON.parse(value)
      } catch {
        return null
      }
    }
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as SpoonacularRecipe).id !== 'number' ||
      typeof (parsed as SpoonacularRecipe).title !== 'string'
    ) {
      return null
    }
    return parsed as SpoonacularRecipe
  }
}

export const favouriteService = new FavouriteService()
