import type { Request, Response } from 'express'
import { adminUserService } from './users.service.ts'

export async function listUsers(_req: Request, res: Response) {
  const users = await adminUserService.list()
  res.json({ users })
}

export async function stats(_req: Request, res: Response) {
  const adminStats = await adminUserService.stats()
  res.json({ stats: adminStats })
}

export async function updateUser(req: Request, res: Response) {
  const username = String((req.body ?? {}).username ?? '').trim()
  const result = await adminUserService.updateUsername(Number(req.params.id), username)
  if (result.kind === 'not-found') {
    return res.status(404).json({ error: 'User not found' })
  }
  if (result.kind === 'already-taken') {
    return res.status(409).json({ error: 'That username is already taken' })
  }
  res.json({ user: result.user })
}

export async function banUser(req: Request, res: Response) {
  const result = await adminUserService.ban(Number(req.params.id))
  if (result.kind === 'not-found') {
    return res.status(404).json({ error: 'User not found' })
  }
  if (result.kind === 'already-banned') {
    return res.status(409).json({ error: 'User is already banned' })
  }
  if (result.kind === 'last-admin') {
    return res.status(409).json({ error: 'The last active administrator cannot be removed from that role' })
  }
  res.json({ user: result.user, banned: true })
}

export async function unbanUser(req: Request, res: Response) {
  const result = await adminUserService.unban(Number(req.params.id))
  if (result.kind === 'not-found') {
    return res.status(404).json({ error: 'User not found' })
  }
  if (result.kind === 'not-banned') {
    return res.status(409).json({ error: 'User is not banned' })
  }
  res.json({ user: result.user, banned: false })
}

export async function resetUserPassword(req: Request, res: Response) {
  const result = await adminUserService.resetPassword(Number(req.params.id), String((req.body ?? {}).newPassword ?? ''))
  if (result.kind === 'not-found') {
    return res.status(404).json({ error: 'User not found' })
  }
  res.json({ ok: true, message: 'Password reset. Deliver it to the account owner through a private channel.' })
}

export async function grantAdmin(req: Request, res: Response) {
  const result = await adminUserService.grantAdmin(Number(req.params.id))
  if (result.kind === 'not-found') {
    return res.status(404).json({ error: 'User not found' })
  }
  if (result.kind === 'already-admin') {
    return res.status(409).json({ error: 'User is already an administrator' })
  }
  res.json({ user: result.user })
}

export async function revokeAdmin(req: Request, res: Response) {
  const result = await adminUserService.revokeAdmin(Number(req.params.id))
  if (result.kind === 'not-found') {
    return res.status(404).json({ error: 'User not found' })
  }
  if (result.kind === 'not-admin') {
    return res.status(409).json({ error: 'User is not an administrator' })
  }
  if (result.kind === 'last-admin') {
    return res.status(409).json({ error: 'The last active administrator cannot be removed from that role' })
  }
  res.json({ user: result.user })
}

export async function deleteUser(req: Request, res: Response) {
  const result = await adminUserService.delete(Number(req.params.id), req.authUser.id)
  if (result.kind === 'not-found') {
    return res.status(404).json({ error: 'User not found' })
  }
  if (result.kind === 'self-delete') {
    return res.status(409).json({ error: 'You cannot delete your own account' })
  }
  if (result.kind === 'last-admin') {
    return res.status(409).json({ error: 'The last active administrator cannot be removed from that role' })
  }
  res.json({ ok: true, deleted: result.deleted })
}
