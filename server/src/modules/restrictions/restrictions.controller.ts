import type { Request, Response } from 'express'
import { restrictionPolicy } from './restrictions.service.ts'
import type { RestrictionTargetKind } from './restrictions.service.ts'

export async function listRestrictions(_req: Request, res: Response) {
  const restrictions = await restrictionPolicy.list()
  res.json({ restrictions })
}

export async function createRestriction(req: Request, res: Response) {
  const body = req.body ?? {}
  const result = await restrictionPolicy.create({
    kind: body.kind,
    ingredientId: body.ingredientId,
    groupId: body.groupId
  })
  if (result.kind === 'not-found') {
    const message =
      result.target === 'group' ? 'Ingredient group not found' : 'Ingredient not found'
    return res.status(404).json({ error: message })
  }
  if (result.kind === 'duplicate') {
    return res.status(409).json({ error: result.message })
  }
  res.status(201).json({ restriction: result.restriction })
}

export async function removeRestriction(req: Request, res: Response) {
  const kind = req.params.kind as RestrictionTargetKind
  const targetId = Number(req.params.targetId)
  const removed = await restrictionPolicy.remove(kind, targetId)
  if (!removed) {
    return res.status(404).json({ error: 'Restriction not found' })
  }
  res.json({ ok: true })
}
