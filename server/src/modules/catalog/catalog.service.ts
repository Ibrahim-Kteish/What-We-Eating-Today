import db from '../../shared/db.ts'
import { normalizeName } from '../../shared/normalize.ts'
import type { RowDataPacket, ResultSetHeader } from 'mysql2'

interface NameRow extends RowDataPacket {
  id: number
  name: string
}

interface AliasRow extends RowDataPacket {
  id: number
  name: string
  alias: string | null
}

interface CatalogIngredientRow extends RowDataPacket {
  id: number
  name: string
  is_staple: number
}

interface ReferenceCountRow extends RowDataPacket {
  pantry: number
  aliases: number
  groupMembers: number
  substitutions: number
  exclusions: number
  children: number
}

interface GroupListRow extends RowDataPacket {
  id: number
  name: string
  tier: number
  members: number
}

export interface CatalogIngredientSummary {
  id: number
  name: string
  isStaple: number
}

export interface ResolvedCatalogIngredient {
  id: number
  name: string
  isStaple: number
  created: boolean
}

export interface IngredientSearchResult {
  match: { id: number; name: string } | null
  suggestions: { id: number; name: string }[]
  fuzzy: { id: number; name: string; distance: number }[]
}

export type IngredientDeleteBlock =
  | 'pantry'
  | 'aliases'
  | 'group-members'
  | 'substitutions'
  | 'exclusions'
  | 'children'

export interface CatalogGroupSummary {
  id: number
  name: string
  tier: number
  members: number
}

export type IngredientUpdateResult =
  | { ok: true; ingredient: CatalogIngredientSummary }
  | { ok: false; reason: 'not-found' }
  | { ok: false; reason: 'duplicate' }

export type IngredientDeleteResult =
  | { ok: true }
  | { ok: false; reason: 'not-found' }
  | { ok: false; reason: 'blocked'; blockedBy: IngredientDeleteBlock }

function editDistance(first: string, second: string): number {
  if (first === second) return 0
  let previous = Array.from({ length: second.length + 1 }, (_, index) => index)
  for (let i = 1; i <= first.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= second.length; j += 1) {
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + (first[i - 1] === second[j - 1] ? 0 : 1)
      )
    }
    previous = current
  }
  return previous[second.length]!
}

export class IngredientCatalogService {
  async search(rawTerm: unknown): Promise<IngredientSearchResult> {
    const term = normalizeName(String(rawTerm ?? ''))
    if (!term) {
      return { match: null, suggestions: [], fuzzy: [] }
    }
    const prefixPattern = `${term}%`
    const containsPattern = `%${term}%`
    const [nameRows] = await db.query<NameRow[]>(
      'SELECT id, name FROM ingredients WHERE name LIKE ? ORDER BY name LIMIT 10',
      [prefixPattern]
    )
    const [aliasRows] = await db.query<AliasRow[]>(
      'SELECT DISTINCT i.id, i.name, a.alias FROM ingredient_aliases a JOIN ingredients i ON i.id = a.ingredient_id WHERE a.alias LIKE ? ORDER BY i.name LIMIT 10',
      [prefixPattern]
    )
    const mergedByName = new Map<number, { id: number; name: string }>()
    for (const row of [...nameRows, ...aliasRows]) {
      if (!mergedByName.has(row.id)) {
        mergedByName.set(row.id, { id: row.id, name: row.name })
      }
    }
    const ordered = [...mergedByName.values()].sort((a, b) => {
      const aExact = a.name === term ? 0 : 1
      const bExact = b.name === term ? 0 : 1
      return aExact - bExact || a.name.localeCompare(b.name)
    })
    if (ordered.length < 10) {
      const [containsRows] = await db.query<NameRow[]>(
        'SELECT id, name FROM ingredients WHERE name LIKE ? ORDER BY name LIMIT 20',
        [containsPattern]
      )
      for (const row of containsRows) {
        if (ordered.length >= 10) break
        if (!mergedByName.has(row.id)) {
          mergedByName.set(row.id, { id: row.id, name: row.name })
          ordered.push({ id: row.id, name: row.name })
        }
      }
    }
    const suggestions = ordered.slice(0, 10)
    const aliasMatch = aliasRows.find(row => normalizeName(row.alias) === term)
    const match =
      suggestions.find(suggestion => suggestion.name === term) ??
      (aliasMatch ? mergedByName.get(aliasMatch.id) ?? null : null)
    const fuzzy: { id: number; name: string; distance: number }[] = []
    if (suggestions.length < 5) {
      const allowedDistance = term.length >= 6 ? 2 : 1
      const [catalogRows] = await db.query<AliasRow[]>(
        `SELECT i.id, i.name, a.alias FROM ingredients i
         LEFT JOIN ingredient_aliases a ON a.ingredient_id = i.id`
      )
      const bestByIngredient = new Map<number, { id: number; name: string; distance: number }>()
      for (const row of catalogRows) {
        if (mergedByName.has(row.id)) continue
        const candidateNames = [normalizeName(row.name)]
        if (row.alias !== undefined && row.alias !== null) {
          candidateNames.push(normalizeName(row.alias))
        }
        for (const candidate of candidateNames) {
          if (candidate === term) continue
          const distance = editDistance(candidate, term)
          if (distance === 0 || distance > allowedDistance) continue
          const best = bestByIngredient.get(row.id)
          if (best === undefined || distance < best.distance) {
            bestByIngredient.set(row.id, { id: row.id, name: row.name, distance })
          }
        }
      }
      const closest = [...bestByIngredient.values()].sort(
        (first, second) => first.distance - second.distance || first.name.localeCompare(second.name)
      )
      fuzzy.push(...closest.slice(0, 5))
    }
    return { match, suggestions, fuzzy }
  }

  async resolveOrCreate(rawName: unknown): Promise<ResolvedCatalogIngredient> {
    const name = normalizeName(rawName as string)
    const [byName] = await db.query<CatalogIngredientRow[]>(
      'SELECT id, name, is_staple FROM ingredients WHERE name = ?',
      [name]
    )
    if (byName[0]) {
      return { id: byName[0].id, name: byName[0].name, isStaple: byName[0].is_staple, created: false }
    }
    const [byAlias] = await db.query<CatalogIngredientRow[]>(
      'SELECT i.id, i.name, i.is_staple FROM ingredient_aliases a JOIN ingredients i ON i.id = a.ingredient_id WHERE a.alias = ?',
      [name]
    )
    if (byAlias[0]) {
      return { id: byAlias[0].id, name: byAlias[0].name, isStaple: byAlias[0].is_staple, created: false }
    }
    const [result] = await db.query<ResultSetHeader>(
      'INSERT INTO ingredients (name, is_staple, parent_id) VALUES (?, 0, NULL)',
      [name]
    )
    return { id: result.insertId, name, isStaple: 0, created: true }
  }

  async listAll(): Promise<CatalogIngredientSummary[]> {
    const [rows] = await db.query<CatalogIngredientRow[]>(
      'SELECT id, name, is_staple FROM ingredients ORDER BY name ASC'
    )
    return rows.map(row => ({ id: row.id, name: row.name, isStaple: row.is_staple }))
  }

  async create(rawName: unknown): Promise<CatalogIngredientSummary | null> {
    const name = normalizeName(String(rawName ?? ''))
    const [existing] = await db.query<NameRow[]>('SELECT id FROM ingredients WHERE name = ?', [name])
    if (existing.length > 0) {
      return null
    }
    try {
      const [result] = await db.query<ResultSetHeader>(
        'INSERT INTO ingredients (name, is_staple, parent_id) VALUES (?, 0, NULL)',
        [name]
      )
      return { id: result.insertId, name, isStaple: 0 }
    } catch (err) {
      if (err && (err as { code?: string }).code === 'ER_DUP_ENTRY') {
        return null
      }
      throw err
    }
  }

  async update(id: number, rawName: unknown): Promise<IngredientUpdateResult> {
    const name = normalizeName(String(rawName ?? ''))
    const [rows] = await db.query<CatalogIngredientRow[]>(
      'SELECT id, name, is_staple FROM ingredients WHERE id = ?',
      [id]
    )
    const ingredient = rows[0]
    if (!ingredient) {
      return { ok: false, reason: 'not-found' }
    }
    const [conflict] = await db.query<NameRow[]>(
      'SELECT id FROM ingredients WHERE name = ? AND id <> ?',
      [name, id]
    )
    if (conflict.length > 0) {
      return { ok: false, reason: 'duplicate' }
    }
    await db.query('UPDATE ingredients SET name = ? WHERE id = ?', [name, id])
    return { ok: true, ingredient: { id, name, isStaple: ingredient.is_staple } }
  }

  async remove(id: number): Promise<IngredientDeleteResult> {
    const [rows] = await db.query<NameRow[]>('SELECT id, name FROM ingredients WHERE id = ?', [id])
    if (rows.length === 0) {
      return { ok: false, reason: 'not-found' }
    }
    const [counts] = await db.query<ReferenceCountRow[]>(
      `SELECT
         (SELECT COUNT(*) FROM pantry_items WHERE ingredient_id = ?) AS pantry,
         (SELECT COUNT(*) FROM ingredient_aliases WHERE ingredient_id = ?) AS aliases,
         (SELECT COUNT(*) FROM ingredient_group_members WHERE ingredient_id = ?) AS groupMembers,
         (SELECT COUNT(*) FROM substitutions
           WHERE required_ingredient_id = ? OR substitute_ingredient_id = ?) AS substitutions,
         (SELECT COUNT(*) FROM user_exclusions WHERE ingredient_id = ?) AS exclusions,
         (SELECT COUNT(*) FROM ingredients WHERE parent_id = ?) AS children`,
      [id, id, id, id, id, id, id]
    )
    const usage = counts[0]
    if (usage.pantry > 0) {
      return { ok: false, reason: 'blocked', blockedBy: 'pantry' }
    }
    if (usage.aliases > 0) {
      return { ok: false, reason: 'blocked', blockedBy: 'aliases' }
    }
    if (usage.groupMembers > 0) {
      return { ok: false, reason: 'blocked', blockedBy: 'group-members' }
    }
    if (usage.substitutions > 0) {
      return { ok: false, reason: 'blocked', blockedBy: 'substitutions' }
    }
    if (usage.exclusions > 0) {
      return { ok: false, reason: 'blocked', blockedBy: 'exclusions' }
    }
    if (usage.children > 0) {
      return { ok: false, reason: 'blocked', blockedBy: 'children' }
    }
    await db.query('DELETE FROM ingredients WHERE id = ?', [id])
    return { ok: true }
  }

  async exists(id: number): Promise<boolean> {
    const [rows] = await db.query<NameRow[]>('SELECT id FROM ingredients WHERE id = ?', [id])
    return rows.length > 0
  }

  async findById(id: number): Promise<{ id: number; name: string } | null> {
    const [rows] = await db.query<NameRow[]>('SELECT id, name FROM ingredients WHERE id = ?', [id])
    return rows[0] ?? null
  }

  async seedStaples(userId: number): Promise<void> {
    const [staples] = await db.query<NameRow[]>('SELECT id FROM ingredients WHERE is_staple = 1')
    if (staples.length === 0) return
    const values = staples.map(staple => [userId, staple.id])
    await db.query('INSERT IGNORE INTO pantry_items (user_id, ingredient_id) VALUES ?', [values])
  }

  async listGroups(): Promise<CatalogGroupSummary[]> {
    const [rows] = await db.query<GroupListRow[]>(
      `SELECT g.id, g.name, g.tier, COUNT(m.ingredient_id) AS members
       FROM ingredient_groups g
       LEFT JOIN ingredient_group_members m ON m.group_id = g.id
       GROUP BY g.id, g.name, g.tier
       ORDER BY g.tier ASC, g.name ASC`
    )
    return rows
  }
}

export const ingredientCatalogService = new IngredientCatalogService()
