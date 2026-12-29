import type { Request, Response } from 'express'
import { authService } from './auth.service.ts'
import { tokenService } from './auth.token.ts'
import { authenticateRequest } from './auth.guards.ts'

function roleFor(isAdmin: number | boolean): 'user' | 'admin' {
  return isAdmin ? 'admin' : 'user'
}

export async function register(req: Request, res: Response) {
  const { username, password } = req.body ?? {}
  const result = await authService.register(username, password)
  if (result.kind === 'duplicate') {
    return res.status(409).json({ error: 'That username is already taken' })
  }
  req.session.userId = result.id!
  req.session.authVersion = result.authVersion!
  res.status(201).json({
    user: { id: result.id!, username: result.username!, role: 'user' },
    token: tokenService.sign({
      id: result.id!,
      username: result.username!,
      authVersion: result.authVersion!
    })
  })
}

export async function login(req: Request, res: Response) {
  const { username, password } = req.body ?? {}
  const result = await authService.login({ username, password })
  if (result.kind === 'invalid') {
    return res.status(401).json({ error: 'Invalid username or password' })
  }
  if (result.kind === 'suspended') {
    return res.status(401).json({ error: 'This account has been suspended. Contact an administrator.' })
  }
  req.session.userId = result.user!.id
  req.session.authVersion = result.user!.authVersion
  res.json({
    user: { id: result.user!.id, username: result.user!.username, role: roleFor(result.user!.isAdmin) },
    token: tokenService.sign({
      id: result.user!.id,
      username: result.user!.username,
      authVersion: result.user!.authVersion
    })
  })
}

export function logout(req: Request, res: Response) {
  req.session.destroy(() => {
    res.json({ ok: true })
  })
}

export async function me(req: Request, res: Response) {
  const result = await authenticateRequest(req)
  if (!result.ok) {
    const message = result.reason === 'suspended' ? 'Account suspended' : 'Not logged in'
    return res.status(401).json({ error: message })
  }
  const user = await authService.loadWithRole(result.user.id)
  if (!user) {
    return res.status(401).json({ error: 'Not logged in' })
  }
  res.json({ user: { id: user.id, username: user.username, role: roleFor(user.isAdmin) } })
}

export async function changeOwnPassword(req: Request, res: Response) {
  const { currentPassword, newPassword } = req.body ?? {}
  const result = await authService.changeOwnPassword(req.authUser.id, currentPassword, newPassword)
  if (result.kind === 'not-found') {
    return res.status(401).json({ error: 'Please log in' })
  }
  if (result.kind === 'wrong-current') {
    return res.status(403).json({ error: 'Current password is incorrect' })
  }
  req.session.authVersion = result.nextVersion
  res.json({
    ok: true,
    message: 'Password changed. Other sessions and tokens were signed out.',
    user: { id: result.user!.id, username: result.user!.username, role: roleFor(result.user!.isAdmin) },
    token: tokenService.sign({
      id: result.user!.id,
      username: result.user!.username,
      authVersion: result.nextVersion!
    })
  })
}
