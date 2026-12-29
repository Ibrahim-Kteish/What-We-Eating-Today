import type { Request, Response } from 'express'
import { pantryService } from './pantry.service.ts'

export async function listItem(req: Request, res: Response) {
  const items = await pantryService.list(req.authUser.id)
  res.json({ items })
}

export async function addItem(req: Request, res: Response) {
  const body = req.body ?? {}
  const result = await pantryService.add(req.authUser.id, body.ingredientName, body.quantity, body.unit)
  if (result.kind === 'conflict') {
    return res.status(409).json({
      error: `${result.name} is already in your pantry. Update its quantity instead.`,
      existing: result.existing,
      canAddTogether: result.canAddTogether
    })
  }
  res.status(201).json({ item: result.item })
}

export async function updateItem(req: Request, res: Response) {
  const result = await pantryService.update(req.authUser.id, Number(req.params.id), req.body ?? {})
  switch (result.kind) {
    case 'not-found':
      return res.status(404).json({ error: 'Pantry item not found' })
    case 'unit-conflict':
      return res.status(409).json({
        error: `Cannot combine different units. Existing entry is measured in ${result.existingUnit ?? 'no unit'}.`
      })
    case 'zero-removal':
      return res.status(409).json({
        error: `Setting ${result.name} to 0 marks it out of stock. Confirm removal instead.`,
        zeroQuantityRemoval: true
      })
    case 'too-large':
      return res.status(400).json({ error: 'Combined quantity exceeds the maximum of 99,999,999' })
    default:
      res.json({ item: result.item })
  }
}

export async function removeItem(req: Request, res: Response) {
  const removed = await pantryService.remove(req.authUser.id, Number(req.params.id))
  if (!removed) {
    return res.status(404).json({ error: 'Pantry item not found' })
  }
  res.json({ ok: true })
}
