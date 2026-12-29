import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import {
  adminSeedAccount,
  aliasSeedRows,
  groupMemberSeedRows,
  groupSeedRows,
  ingredientSeedRows,
  substitutionSeedRows
} from './seed-data.ts'

export interface SeedSectionResult {
  section: string
  inserted: number
}

export interface SeedSummary {
  database: string
  sections: SeedSectionResult[]
  totalInserted: number
}

export interface DatabaseSeederOptions {
  allowProduction?: boolean
}

interface IdRow extends RowDataPacket {
  id: number
}

interface DatabaseNameRow extends RowDataPacket {
  db: string | null
}

export const PRODUCTION_DATABASE = 'what_we_eating'

export class DatabaseSeeder {
  private readonly pool: Pool
  private readonly allowProduction: boolean

  constructor(pool: Pool, options: DatabaseSeederOptions = {}) {
    this.pool = pool
    this.allowProduction = options.allowProduction === true
  }

  async seed(): Promise<SeedSummary> {
    const connection = await this.pool.getConnection()
    try {
      await connection.beginTransaction()
      const [nameRows] = await connection.query<DatabaseNameRow[]>('SELECT DATABASE() AS db')
      const database = nameRows[0]?.db ?? ''
      if (database === PRODUCTION_DATABASE && !this.allowProduction) {
        throw new Error(
          `Refusing to seed the production database "${PRODUCTION_DATABASE}" without an explicit override`
        )
      }
      const sections: SeedSectionResult[] = []
      sections.push(await this.seedIngredients(connection))
      sections.push(await this.seedIngredientAliases(connection))
      sections.push(await this.seedIngredientGroups(connection))
      sections.push(await this.seedIngredientGroupMembers(connection))
      sections.push(await this.seedSubstitutions(connection))
      sections.push(await this.seedAdminAccount(connection))
      await connection.commit()
      const totalInserted = sections.reduce((sum, section) => sum + section.inserted, 0)
      return { database, sections, totalInserted }
    } catch (err) {
      await connection.rollback()
      throw err
    } finally {
      connection.release()
    }
  }

  private async seedIngredients(connection: PoolConnection): Promise<SeedSectionResult> {
    let inserted = 0
    for (const row of ingredientSeedRows) {
      const parentId =
        row.parentName === null ? null : await this.requireIngredientId(connection, row.parentName)
      inserted += await this.insertIgnore(
        connection,
        'INSERT IGNORE INTO ingredients (name, is_staple, parent_id) VALUES (?, ?, ?)',
        [row.name, row.isStaple ? 1 : 0, parentId]
      )
    }
    return { section: 'ingredients', inserted }
  }

  private async seedIngredientAliases(connection: PoolConnection): Promise<SeedSectionResult> {
    let inserted = 0
    for (const row of aliasSeedRows) {
      const ingredientId = await this.requireIngredientId(connection, row.canonicalName)
      inserted += await this.insertIgnore(
        connection,
        'INSERT IGNORE INTO ingredient_aliases (ingredient_id, alias) VALUES (?, ?)',
        [ingredientId, row.alias]
      )
    }
    return { section: 'ingredient_aliases', inserted }
  }

  private async seedIngredientGroups(connection: PoolConnection): Promise<SeedSectionResult> {
    let inserted = 0
    for (const row of groupSeedRows) {
      inserted += await this.insertIgnore(
        connection,
        'INSERT IGNORE INTO ingredient_groups (name, tier) VALUES (?, ?)',
        [row.name, row.tier]
      )
    }
    return { section: 'ingredient_groups', inserted }
  }

  private async seedIngredientGroupMembers(connection: PoolConnection): Promise<SeedSectionResult> {
    let inserted = 0
    for (const row of groupMemberSeedRows) {
      const groupId = await this.requireGroupId(connection, row.groupName)
      const ingredientId = await this.requireIngredientId(connection, row.memberName)
      inserted += await this.insertIgnore(
        connection,
        'INSERT IGNORE INTO ingredient_group_members (group_id, ingredient_id) VALUES (?, ?)',
        [groupId, ingredientId]
      )
    }
    return { section: 'ingredient_group_members', inserted }
  }

  private async seedSubstitutions(connection: PoolConnection): Promise<SeedSectionResult> {
    let inserted = 0
    for (const row of substitutionSeedRows) {
      const requiredId = await this.requireIngredientId(connection, row.requiredName)
      const substituteId = await this.requireIngredientId(connection, row.substituteName)
      inserted += await this.insertIgnore(
        connection,
        'INSERT IGNORE INTO substitutions (required_ingredient_id, substitute_ingredient_id, level, note) VALUES (?, ?, ?, ?)',
        [requiredId, substituteId, row.level, row.note]
      )
    }
    return { section: 'substitutions', inserted }
  }

  private async seedAdminAccount(connection: PoolConnection): Promise<SeedSectionResult> {
    let inserted = await this.insertIgnore(
      connection,
      'INSERT IGNORE INTO users (username, password_hash) VALUES (?, ?)',
      [adminSeedAccount.username, adminSeedAccount.passwordHash]
    )
    const userId = await this.requireUserId(connection, adminSeedAccount.username)
    inserted += await this.insertIgnore(
      connection,
      'INSERT IGNORE INTO admins (user_id) VALUES (?)',
      [userId]
    )
    return { section: 'admin account', inserted }
  }

  private async insertIgnore(
    connection: PoolConnection,
    sql: string,
    params: unknown[]
  ): Promise<number> {
    const [result] = await connection.query<ResultSetHeader>(sql, params)
    return result.affectedRows
  }

  private async requireIngredientId(connection: PoolConnection, name: string): Promise<number> {
    const [rows] = await connection.query<IdRow[]>(
      'SELECT id FROM ingredients WHERE name = ? LIMIT 1',
      [name]
    )
    if (!rows[0]) {
      throw new Error(`Seed data references missing ingredient: ${name}`)
    }
    return rows[0].id
  }

  private async requireGroupId(connection: PoolConnection, name: string): Promise<number> {
    const [rows] = await connection.query<IdRow[]>(
      'SELECT id FROM ingredient_groups WHERE name = ? LIMIT 1',
      [name]
    )
    if (!rows[0]) {
      throw new Error(`Seed data references missing ingredient group: ${name}`)
    }
    return rows[0].id
  }

  private async requireUserId(connection: PoolConnection, username: string): Promise<number> {
    const [rows] = await connection.query<IdRow[]>(
      'SELECT id FROM users WHERE username = ? LIMIT 1',
      [username]
    )
    if (!rows[0]) {
      throw new Error(`Seed data references missing user: ${username}`)
    }
    return rows[0].id
  }
}
