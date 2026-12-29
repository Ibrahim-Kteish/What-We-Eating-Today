import db from '../../shared/db.ts'
import { ingredientCatalogService } from '../catalog/catalog.service.ts'
import type { RowDataPacket } from 'mysql2'

interface DietRow extends RowDataPacket {
  diet: string
}

interface ExclusionRow extends RowDataPacket {
  ingredientId: number
  name: string
}

export interface UserPreferences {
  diets: string[]
  exclusions: { ingredientId: number; name: string }[]
}

export type PreferenceReplaceResult =
  | { ok: true; preferences: UserPreferences }
  | { ok: false; reason: 'missing-ingredient' }

export class PreferenceService {
  async get(userId: number): Promise<UserPreferences> {
    const [dietRows] = await db.query<DietRow[]>(
      'SELECT diet FROM user_diets WHERE user_id = ?',
      [userId]
    )
    const [exclusionRows] = await db.query<ExclusionRow[]>(
      `SELECT e.ingredient_id AS ingredientId, i.name
       FROM user_exclusions e
       JOIN ingredients i ON i.id = e.ingredient_id
       WHERE e.user_id = ?`,
      [userId]
    )
    return {
      diets: dietRows.map(row => row.diet),
      exclusions: exclusionRows.map(row => ({ ingredientId: row.ingredientId, name: row.name }))
    }
  }

  async replace(
    userId: number,
    diets: string[],
    exclusionIds: number[]
  ): Promise<PreferenceReplaceResult> {
    for (const id of exclusionIds) {
      if (!(await ingredientCatalogService.exists(id))) {
        return { ok: false, reason: 'missing-ingredient' }
      }
    }
    const connection = await db.getConnection()
    try {
      await connection.beginTransaction()
      await connection.query('DELETE FROM user_diets WHERE user_id = ?', [userId])
      if (diets.length > 0) {
        await connection.query('INSERT INTO user_diets (user_id, diet) VALUES ?', [
          diets.map(diet => [userId, diet])
        ])
      }
      await connection.query('DELETE FROM user_exclusions WHERE user_id = ?', [userId])
      if (exclusionIds.length > 0) {
        await connection.query('INSERT INTO user_exclusions (user_id, ingredient_id) VALUES ?', [
          exclusionIds.map(id => [userId, id])
        ])
      }
      const [dietRows] = await connection.query<DietRow[]>(
        'SELECT diet FROM user_diets WHERE user_id = ?',
        [userId]
      )
      const [exclusionRows] = await connection.query<ExclusionRow[]>(
        `SELECT e.ingredient_id AS ingredientId, i.name
         FROM user_exclusions e
         JOIN ingredients i ON i.id = e.ingredient_id
         WHERE e.user_id = ?`,
        [userId]
      )
      await connection.commit()
      return {
        ok: true,
        preferences: {
          diets: dietRows.map(row => row.diet),
          exclusions: exclusionRows.map(row => ({ ingredientId: row.ingredientId, name: row.name }))
        }
      }
    } catch (err) {
      await connection.rollback()
      throw err
    } finally {
      connection.release()
    }
  }
}

export const preferenceService = new PreferenceService()
