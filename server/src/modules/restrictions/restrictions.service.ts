import db from '../../shared/db.ts'
import { matchingEngine } from '../../modules/recipes/matching.service.ts'
import { ingredientCatalogService } from '../catalog/catalog.service.ts'
import type { MatcherData, SpoonacularRecipe } from '../../shared/types.ts'
import type { RowDataPacket, ResultSetHeader } from 'mysql2'

export type RestrictionTargetKind = 'ingredient' | 'family' | 'group'

export interface AdminRestriction {
  kind: RestrictionTargetKind
  targetId: number
  name: string
  coverage: number
  createdAt: Date | string
}

export const RESTRICTED_RECIPE_MESSAGE =
  'This recipe is unavailable because it contains globally restricted ingredients.'

interface RestrictedIngredientRow extends RowDataPacket {
  ingredientId: number
  kind: 'ingredient' | 'family'
}

interface RestrictedGroupRow extends RowDataPacket {
  groupId: number
}

interface GroupMemberRow extends RowDataPacket {
  ingredientId: number
}

interface IngredientRow extends RowDataPacket {
  id: number
  name: string
  parentId: number | null
}

interface IngredientRestrictionRow extends RowDataPacket {
  targetId: number
  kind: 'ingredient' | 'family'
  name: string
  createdAt: Date | string
}

interface GroupRestrictionRow extends RowDataPacket {
  targetId: number
  name: string
  tier: number
  createdAt: Date | string
  memberCount: number
}

export class RestrictionPolicyService {
  async list(): Promise<AdminRestriction[]> {
    const [ingredientRows] = await db.query<IngredientRestrictionRow[]>(
      `SELECT r.ingredient_id AS targetId, r.kind, i.name, r.created_at AS createdAt
       FROM restricted_ingredients r
       JOIN ingredients i ON i.id = r.ingredient_id
       ORDER BY r.created_at ASC, r.ingredient_id ASC`
    )
    const [groupRows] = await db.query<GroupRestrictionRow[]>(
      `SELECT r.group_id AS targetId, g.name, g.tier, r.created_at AS createdAt,
              COUNT(m.ingredient_id) AS memberCount
       FROM restricted_groups r
       JOIN ingredient_groups g ON g.id = r.group_id
       LEFT JOIN ingredient_group_members m ON m.group_id = r.group_id
       GROUP BY r.group_id, g.name, g.tier, r.created_at
       ORDER BY r.created_at ASC, g.name ASC`
    )
    const sizes = await this.familySizes()
    const restrictions: AdminRestriction[] = [
      ...ingredientRows.map(row => ({
        kind: row.kind as RestrictionTargetKind,
        targetId: row.targetId,
        name: row.name,
        coverage: row.kind === 'family' ? sizes.get(row.targetId) ?? 1 : 1,
        createdAt: row.createdAt
      })),
      ...groupRows.map(row => ({
        kind: 'group' as RestrictionTargetKind,
        targetId: row.targetId,
        name: row.name,
        coverage: row.memberCount,
        createdAt: row.createdAt
      }))
    ]
    return restrictions
  }

  async create(body: {
    kind: RestrictionTargetKind
    ingredientId?: number
    groupId?: number
  }): Promise<
    | { kind: 'created'; restriction: AdminRestriction }
    | { kind: 'not-found'; target: 'ingredient' | 'group' }
    | { kind: 'duplicate'; message: string }
  > {
    const { kind, ingredientId, groupId } = body
    if (kind === 'group') {
      const [groups] = await db.query<RowDataPacket[]>(`SELECT id FROM ingredient_groups WHERE id = ?`, [
        groupId
      ])
      if (!groups[0]) {
        return { kind: 'not-found', target: 'group' }
      }
      try {
        await db.query<ResultSetHeader>('INSERT INTO restricted_groups (group_id) VALUES (?)', [groupId])
      } catch (err) {
        if (err && (err as { code?: string }).code === 'ER_DUP_ENTRY') {
          return { kind: 'duplicate', message: 'This ingredient group is already restricted' }
        }
        throw err
      }
      const created = await this.loadCreatedGroup(groupId!)
      return { kind: 'created', restriction: created }
    }
    const ingredient = await ingredientCatalogService.findById(ingredientId!)
    if (!ingredient) {
      return { kind: 'not-found', target: 'ingredient' }
    }
    try {
      await db.query<ResultSetHeader>(
        'INSERT INTO restricted_ingredients (ingredient_id, kind) VALUES (?, ?)',
        [ingredient.id, kind]
      )
    } catch (err) {
      if (err && (err as { code?: string }).code === 'ER_DUP_ENTRY') {
        return {
          kind: 'duplicate',
          message:
            kind === 'family'
              ? 'This ingredient family is already restricted'
              : 'This ingredient is already restricted'
        }
      }
      throw err
    }
    const sizes = await this.familySizes()
    const restriction: AdminRestriction = {
      kind,
      targetId: ingredient.id,
      name: ingredient.name,
      coverage: kind === 'family' ? sizes.get(ingredient.id) ?? 1 : 1,
      createdAt: new Date()
    }
    return { kind: 'created', restriction }
  }

  async remove(kind: RestrictionTargetKind, targetId: number): Promise<boolean> {
    if (kind === 'group') {
      const [result] = await db.query<ResultSetHeader>(
        'DELETE FROM restricted_groups WHERE group_id = ?',
        [targetId]
      )
      return result.affectedRows > 0
    }
    const [result] = await db.query<ResultSetHeader>(
      'DELETE FROM restricted_ingredients WHERE ingredient_id = ? AND kind = ?',
      [targetId, kind]
    )
    return result.affectedRows > 0
  }

  async loadRestrictedIds(matcherData: MatcherData): Promise<Set<number>> {
    const [rows] = await db.query<RestrictedIngredientRow[]>(
      'SELECT ingredient_id AS ingredientId, kind FROM restricted_ingredients'
    )
    const [groups] = await db.query<RestrictedGroupRow[]>(
      'SELECT group_id AS groupId FROM restricted_groups'
    )
    if (rows.length === 0 && groups.length === 0) {
      return new Set()
    }
    const restricted = new Set<number>()
    for (const row of rows) {
      restricted.add(row.ingredientId)
      if (row.kind === 'family') {
        for (const candidate of matcherData.byId.values()) {
          if (candidate.id !== row.ingredientId && this.isDescendantOf(candidate.id, row.ingredientId, matcherData)) {
            restricted.add(candidate.id)
          }
        }
      }
    }
    if (groups.length > 0) {
      const ids = groups.map(group => group.groupId)
      const markers = ids.map(() => '?').join(', ')
      const [members] = await db.query<GroupMemberRow[]>(
        `SELECT ingredient_id AS ingredientId FROM ingredient_group_members WHERE group_id IN (${markers})`,
        ids
      )
      for (const member of members) {
        restricted.add(member.ingredientId)
      }
    }
    return restricted
  }

  violates(
    recipe: SpoonacularRecipe,
    matcherData: MatcherData,
    restrictedIds: Set<number>
  ): boolean {
    if (restrictedIds.size === 0) {
      return false
    }
    for (const line of recipe.extendedIngredients ?? []) {
      const row = matchingEngine.canonicalize(String(line.name ?? ''), matcherData)
      if (row && restrictedIds.has(row.id)) {
        return true
      }
    }
    return false
  }

  noticeFor(totalCandidates: number, keptCandidates: number): string | null {
    if (totalCandidates <= keptCandidates) {
      return null
    }
    const removed = totalCandidates - keptCandidates
    if (keptCandidates === 0) {
      return `No eligible recipes remain. ${removed} candidate${removed === 1 ? '' : 's'} were hidden by globally restricted ingredients.`
    }
    return `${removed} candidate${removed === 1 ? '' : 's'} were hidden by globally restricted ingredients.`
  }

  private async familySizes(): Promise<Map<number, number>> {
    const [rows] = await db.query<IngredientRow[]>('SELECT id, name, parent_id AS parentId FROM ingredients')
    const children = new Map<number, number[]>()
    for (const row of rows) {
      if (row.parentId === null) continue
      const list = children.get(row.parentId)
      if (list) {
        list.push(row.id)
      } else {
        children.set(row.parentId, [row.id])
      }
    }
    const sizes = new Map<number, number>()
    function count(headId: number): number {
      const cached = sizes.get(headId)
      if (cached !== undefined) return cached
      sizes.set(headId, 0)
      let total = 1
      for (const child of children.get(headId) ?? []) {
        total += count(child)
      }
      sizes.set(headId, total)
      return total
    }
    for (const row of rows) {
      count(row.id)
    }
    return sizes
  }

  private isDescendantOf(candidateId: number, headId: number, matcherData: MatcherData): boolean {
    let current = candidateId
    for (let depth = 0; depth < 8; depth += 1) {
      const row = matcherData.byId.get(current)
      if (!row || row.parentId === null) return false
      if (row.parentId === headId) return true
      current = row.parentId
    }
    return false
  }

  private async loadCreatedGroup(groupId: number) {
    const [rows] = await db.query<GroupRestrictionRow[]>(
      `SELECT r.group_id AS targetId, g.name, g.tier, r.created_at AS createdAt,
              COUNT(m.ingredient_id) AS memberCount
       FROM restricted_groups r
       JOIN ingredient_groups g ON g.id = r.group_id
       LEFT JOIN ingredient_group_members m ON m.group_id = r.group_id
       WHERE r.group_id = ?
       GROUP BY r.group_id, g.name, g.tier, r.created_at`,
      [groupId]
    )
    const row = rows[0]
    return {
      kind: 'group' as RestrictionTargetKind,
      targetId: row.targetId,
      name: row.name,
      coverage: row.memberCount,
      createdAt: row.createdAt
    }
  }
}

export const restrictionPolicy = new RestrictionPolicyService()
