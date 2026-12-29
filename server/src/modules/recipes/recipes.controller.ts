import type { Request, Response } from 'express'
import { recipeService } from './recipes.service.ts'
import { favouriteService } from '../favourites/favourites.service.ts'
import { respondToServiceError } from './recipe-source/respond-to-service-error.ts'

export async function discover(req: Request, res: Response) {
  const result = await recipeService.discover(req.authUser.id, req.query.mainAttraction, req.query.strict)
  if (result.kind === 'invalid-attraction') {
    return res.status(400).json({ error: 'Pick an ingredient that is in your pantry' })
  }
  res.json(result.payload)
}

export async function detail(req: Request, res: Response) {
  const snapshot = await favouriteService.findSnapshot(req.authUser.id, Number(req.params.id))
  const result = await recipeService.detail(req.authUser.id, Number(req.params.id), snapshot)
  switch (result.kind) {
    case 'restricted':
      return res.status(403).json({ error: result.message, restricted: true })
    case 'offline-payload':
      return res.json({ ...result.body })
    case 'service-error':
      return respondToServiceError(res, result.error)
    default:
      res.json({ recipe: result.body.recipe, offline: result.body.offline, snapshot: result.body.snapshot })
  }
}
