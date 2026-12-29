import type { NextFunction, Request, Response } from 'express'
import { tokenService } from './auth.token.ts'
import { authService } from './auth.service.ts'

export interface AuthUser {
  id: number
  username: string
}

declare module 'express-serve-static-core' {
  interface Request {
    authUser: AuthUser
  }
}

type Credential = { id: number; credentialVersion: number }

export type AuthResult =
  | { ok: true; user: AuthUser }
  | { ok: false; reason: 'anonymous' | 'invalid' | 'suspended' }

export function readCredential(req: Request): Credential | null {
  const header = req.headers.authorization
  if (typeof header === 'string' && header.toLowerCase().startsWith('bearer')) {
    const token = header.slice(6).trim()
    const payload = token ? tokenService.verify(token) : null
    if (!payload) {
      return null
    }
    return { id: payload.id, credentialVersion: payload.av }
  }
  if (req.session.userId) {
    return { id: req.session.userId, credentialVersion: req.session.authVersion ?? 0 }
  }
  return null
}

export async function authenticateRequest(req: Request): Promise<AuthResult> {
  const credential = readCredential(req)
  if (!credential) {
    return { ok: false, reason: 'anonymous' }
  }
  return authService.authenticateCredential(credential.id, credential.credentialVersion)
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await authenticateRequest(req)
    if (!result.ok) {
      const message = result.reason === 'suspended' ? 'Account suspended' : 'Please log in'
      return res.status(401).json({ error: message })
    }
    req.authUser = result.user
    next()
  } catch (err) {
    next(err)
  }
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await authenticateRequest(req)
    if (!result.ok) {
      const message = result.reason === 'suspended' ? 'Account suspended' : 'Please log in'
      return res.status(401).json({ error: message })
    }
    const admin = await authService.isAdmin(result.user.id)
    if (!admin) {
      return res.status(403).json({ error: 'Administrator access required' })
    }
    req.authUser = result.user
    next()
  } catch (err) {
    next(err)
  }
}
