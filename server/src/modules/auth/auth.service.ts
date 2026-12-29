import bcrypt from 'bcryptjs'
import db from '../../shared/db.ts'
import { ingredientCatalogService } from '../catalog/catalog.service.ts'
import type { ResultSetHeader, RowDataPacket } from 'mysql2'

export interface AuthUser {
  id: number
  username: string
}

export type AuthResult =
  | { ok: true; user: AuthUser }
  | { ok: false; reason: 'anonymous' | 'invalid' | 'suspended' }

export interface LoginInput {
  username: string
  password: string
}

interface UserWithRoleRow extends RowDataPacket {
  id: number
  username: string
  password_hash: string
  banned_at: Date | null
  auth_version: number
  isAdmin: number
}

interface UserVersionRow extends RowDataPacket {
  id: number
  username: string
  auth_version: number
}

interface UserAuthRow extends RowDataPacket {
  id: number
  username: string
  banned_at: Date | null
  auth_version: number
}

interface AdminRow extends RowDataPacket {
  user_id: number
}

export interface RegisterResult {
  kind: 'created' | 'duplicate'
  id?: number
  username?: string
  authVersion?: number
}

export interface LoginResult {
  kind: 'ok' | 'invalid' | 'suspended'
  user?: { id: number; username: string; authVersion: number; isAdmin: boolean }
}

export interface PasswordChangeResult {
  kind: 'ok' | 'not-found' | 'wrong-current'
  user?: { id: number; username: string; isAdmin: boolean }
  nextVersion?: number
}

export class AuthService {
  async register(rawUsername: string, rawPassword: string): Promise<RegisterResult> {
    const passwordHash = await bcrypt.hash(rawPassword, 10)
    let insertId: number
    try {
      const [result] = await db.query<ResultSetHeader>(
        'INSERT INTO users (username, password_hash) VALUES (?, ?)',
        [rawUsername.trim(), passwordHash]
      )
      insertId = result.insertId
    } catch (err) {
      if (err && (err as { code?: string }).code === 'ER_DUP_ENTRY') {
        return { kind: 'duplicate' }
      }
      throw err
    }
    await ingredientCatalogService.seedStaples(insertId)
    const created = await this.loadUserVersion(insertId)
    return {
      kind: 'created',
      id: insertId,
      username: rawUsername.trim(),
      authVersion: created ? created.auth_version : 1
    }
  }

  async login(input: LoginInput): Promise<LoginResult> {
    const [rows] = await db.query<UserWithRoleRow[]>(
      `SELECT u.id, u.username, u.password_hash, u.banned_at, u.auth_version, a.user_id IS NOT NULL AS isAdmin
       FROM users u
       LEFT JOIN admins a ON a.user_id = u.id
       WHERE u.username = ?`,
      [input.username.trim()]
    )
    const user = rows[0]
    if (!user) {
      return { kind: 'invalid' }
    }
    const match = await bcrypt.compare(input.password, user.password_hash)
    if (!match) {
      return { kind: 'invalid' }
    }
    if (user.banned_at !== null) {
      return { kind: 'suspended' }
    }
    return {
      kind: 'ok',
      user: {
        id: user.id,
        username: user.username,
        authVersion: user.auth_version,
        isAdmin: Boolean(user.isAdmin)
      }
    }
  }

  async authenticateCredential(id: number, credentialVersion: number): Promise<AuthResult> {
    const [rows] = await db.query<UserAuthRow[]>(
      'SELECT id, username, banned_at, auth_version FROM users WHERE id = ? LIMIT 1',
      [id]
    )
    const row = rows[0]
    if (!row) {
      return { ok: false, reason: 'invalid' }
    }
    if (row.banned_at !== null) {
      return { ok: false, reason: 'suspended' }
    }
    if (row.auth_version !== credentialVersion) {
      return { ok: false, reason: 'invalid' }
    }
    return { ok: true, user: { id: row.id, username: row.username } }
  }

  async loadWithRole(id: number): Promise<{ id: number; username: string; isAdmin: boolean } | null> {
    const [rows] = await db.query<UserWithRoleRow[]>(
      `SELECT u.id, u.username, a.user_id IS NOT NULL AS isAdmin
       FROM users u
       LEFT JOIN admins a ON a.user_id = u.id
       WHERE u.id = ?`,
      [id]
    )
    const user = rows[0]
    if (!user) {
      return null
    }
    return { id: user.id, username: user.username, isAdmin: Boolean(user.isAdmin) }
  }

  async changeOwnPassword(
    userId: number,
    currentPassword: string,
    newPassword: string
  ): Promise<PasswordChangeResult> {
    const [rows] = await db.query<UserWithRoleRow[]>(
      `SELECT u.id, u.username, u.password_hash, u.banned_at, u.auth_version, a.user_id IS NOT NULL AS isAdmin
       FROM users u
       LEFT JOIN admins a ON a.user_id = u.id
       WHERE u.id = ?`,
      [userId]
    )
    const user = rows[0]
    if (!user) {
      return { kind: 'not-found' }
    }
    const currentMatches = await bcrypt.compare(currentPassword, user.password_hash)
    if (!currentMatches) {
      return { kind: 'wrong-current' }
    }
    const passwordHash = await bcrypt.hash(newPassword, 10)
    await db.query(
      'UPDATE users SET password_hash = ?, auth_version = auth_version + 1 WHERE id = ?',
      [passwordHash, user.id]
    )
    const updated = await this.loadUserVersion(user.id)
    const nextVersion = updated ? updated.auth_version : user.auth_version + 1
    return {
      kind: 'ok',
      user: { id: user.id, username: user.username, isAdmin: Boolean(user.isAdmin) },
      nextVersion
    }
  }

  async isAdmin(userId: number): Promise<boolean> {
    const [rows] = await db.query<AdminRow[]>(
      'SELECT user_id FROM admins WHERE user_id = ? LIMIT 1',
      [userId]
    )
    return rows.length > 0
  }

  private async loadUserVersion(id: number) {
    const [rows] = await db.query<UserVersionRow[]>(
      'SELECT id, username, auth_version FROM users WHERE id = ? LIMIT 1',
      [id]
    )
    return rows[0] ?? null
  }
}

export const authService = new AuthService()
