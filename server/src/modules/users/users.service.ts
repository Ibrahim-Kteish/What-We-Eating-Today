import bcrypt from 'bcryptjs'
import db from '../../shared/db.ts'
import type { RowDataPacket } from 'mysql2'

interface TargetRow extends RowDataPacket {
  id: number
  username: string
  banned_at: Date | null
  auth_version: number
  isAdmin: number
}

interface AdminCountRow extends RowDataPacket {
  activeAdmins: number
}

interface UserListRow extends RowDataPacket {
  id: number
  username: string
  isAdmin: number
  bannedAt: Date | null
  createdAt: Date
}

interface StatsRow extends RowDataPacket {
  users: number
  ingredients: number
  pantryItems: number
  favourites: number
  admins: number
}

export interface AdminUserSummary {
  id: number
  username: string
  isAdmin: number
}

export type AdminUserListRow = {
  id: number
  username: string
  isAdmin: number
  bannedAt: Date | null
  createdAt: Date
}

export type UpdateUsernameResult =
  | { kind: 'ok'; user: AdminUserSummary }
  | { kind: 'not-found' }
  | { kind: 'already-taken' }

export type GrantAdminResult =
  | { kind: 'ok'; user: AdminUserSummary }
  | { kind: 'not-found' }
  | { kind: 'already-admin' }

export type RevokeAdminResult =
  | { kind: 'ok'; user: AdminUserSummary }
  | { kind: 'not-found' }
  | { kind: 'not-admin' }
  | { kind: 'last-admin' }

export interface AdminStats {
  users: number
  ingredients: number
  pantryItems: number
  favourites: number
  admins: number
}

export type BanResult =
  | { kind: 'ok'; user: AdminUserSummary; banned: true }
  | { kind: 'not-found' }
  | { kind: 'already-banned' }
  | { kind: 'last-admin' }

export type UnbanResult =
  | { kind: 'ok'; user: AdminUserSummary; banned: false }
  | { kind: 'not-found' }
  | { kind: 'not-banned' }

export type DeleteResult =
  | { kind: 'ok'; deleted: { id: number; username: string } }
  | { kind: 'not-found' }
  | { kind: 'self-delete' }
  | { kind: 'last-admin' }

export class AdminUserService {
  async list(): Promise<AdminUserListRow[]> {
    const [rows] = await db.query<UserListRow[]>(
      `SELECT u.id, u.username, a.user_id IS NOT NULL AS isAdmin, u.banned_at AS bannedAt, u.created_at AS createdAt
       FROM users u
       LEFT JOIN admins a ON a.user_id = u.id
       ORDER BY u.id ASC`
    )
    return rows
  }

  async stats(): Promise<AdminStats> {
    const [rows] = await db.query<StatsRow[]>(
      `SELECT
         (SELECT COUNT(*) FROM users) AS users,
         (SELECT COUNT(*) FROM ingredients) AS ingredients,
         (SELECT COUNT(*) FROM pantry_items) AS pantryItems,
         (SELECT COUNT(*) FROM favourites) AS favourites,
         (SELECT COUNT(*) FROM admins) AS admins`
    )
    return rows[0]
  }

  async updateUsername(id: number, username: string): Promise<UpdateUsernameResult> {
    const target = await this.loadTarget(id)
    if (!target) {
      return { kind: 'not-found' }
    }
    try {
      await db.query('UPDATE users SET username = ? WHERE id = ?', [username, target.id])
    } catch (err) {
      if (err && (err as { code?: string }).code === 'ER_DUP_ENTRY') {
        return { kind: 'already-taken' }
      }
      throw err
    }
    return { kind: 'ok', user: { id: target.id, username, isAdmin: target.isAdmin ? 1 : 0 } }
  }

  async ban(id: number): Promise<BanResult> {
    const target = await this.loadTarget(id)
    if (!target) {
      return { kind: 'not-found' }
    }
    if (target.banned_at !== null) {
      return { kind: 'already-banned' }
    }
    if (target.isAdmin) {
      const activeAdmins = await this.activeAdminCount()
      if (activeAdmins <= 1) {
        return { kind: 'last-admin' }
      }
    }
    await db.query(
      'UPDATE users SET banned_at = CURRENT_TIMESTAMP, auth_version = auth_version + 1 WHERE id = ?',
      [target.id]
    )
    return { kind: 'ok', user: { id: target.id, username: target.username, isAdmin: target.isAdmin ? 1 : 0 }, banned: true }
  }

  async unban(id: number): Promise<UnbanResult> {
    const target = await this.loadTarget(id)
    if (!target) {
      return { kind: 'not-found' }
    }
    if (target.banned_at === null) {
      return { kind: 'not-banned' }
    }
    await db.query('UPDATE users SET banned_at = NULL WHERE id = ?', [target.id])
    return { kind: 'ok', user: { id: target.id, username: target.username, isAdmin: target.isAdmin ? 1 : 0 }, banned: false }
  }

  async resetPassword(id: number, newPassword: string): Promise<{ kind: 'ok' } | { kind: 'not-found' }> {
    const target = await this.loadTarget(id)
    if (!target) {
      return { kind: 'not-found' }
    }
    const passwordHash = await bcrypt.hash(newPassword, 10)
    await db.query(
      'UPDATE users SET password_hash = ?, auth_version = auth_version + 1 WHERE id = ?',
      [passwordHash, target.id]
    )
    return { kind: 'ok' }
  }

  async grantAdmin(id: number): Promise<GrantAdminResult> {
    const target = await this.loadTarget(id)
    if (!target) {
      return { kind: 'not-found' }
    }
    if (target.isAdmin) {
      return { kind: 'already-admin' }
    }
    try {
      await db.query('INSERT INTO admins (user_id) VALUES (?)', [target.id])
    } catch (err) {
      if (err && (err as { code?: string }).code === 'ER_DUP_ENTRY') {
        return { kind: 'already-admin' }
      }
      throw err
    }
    return { kind: 'ok', user: { id: target.id, username: target.username, isAdmin: 1 } }
  }

  async revokeAdmin(id: number): Promise<RevokeAdminResult> {
    const target = await this.loadTarget(id)
    if (!target) {
      return { kind: 'not-found' }
    }
    if (!target.isAdmin) {
      return { kind: 'not-admin' }
    }
    if (target.banned_at === null) {
      const activeAdmins = await this.activeAdminCount()
      if (activeAdmins <= 1) {
        return { kind: 'last-admin' }
      }
    }
    await db.query('DELETE FROM admins WHERE user_id = ?', [target.id])
    return { kind: 'ok', user: { id: target.id, username: target.username, isAdmin: 0 } }
  }

  async delete(id: number, requesterId: number): Promise<DeleteResult> {
    const target = await this.loadTarget(id)
    if (!target) {
      return { kind: 'not-found' }
    }
    if (target.id === requesterId) {
      return { kind: 'self-delete' }
    }
    if (target.isAdmin && target.banned_at === null) {
      const activeAdmins = await this.activeAdminCount()
      if (activeAdmins <= 1) {
        return { kind: 'last-admin' }
      }
    }
    await db.query('DELETE FROM users WHERE id = ?', [target.id])
    return { kind: 'ok', deleted: { id: target.id, username: target.username } }
  }

  private async loadTarget(id: number) {
    const [rows] = await db.query<TargetRow[]>(
      `SELECT u.id, u.username, u.banned_at, u.auth_version, a.user_id IS NOT NULL AS isAdmin
       FROM users u
       LEFT JOIN admins a ON a.user_id = u.id
       WHERE u.id = ?`,
      [id]
    )
    return rows[0] ?? null
  }

  private async activeAdminCount() {
    const [rows] = await db.query<AdminCountRow[]>(
      `SELECT COUNT(*) AS activeAdmins
       FROM admins a
       JOIN users u ON u.id = a.user_id
       WHERE u.banned_at IS NULL`
    )
    return rows[0] ? Number(rows[0].activeAdmins) : 0
  }
}

export const adminUserService = new AdminUserService()
