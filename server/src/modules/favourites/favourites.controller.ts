import type { Request, Response } from 'express'
import { favouriteService } from './favourites.service.ts'
import { respondToServiceError } from '../recipes/recipe-source/respond-to-service-error.ts'

export async function listFavourites(req: Request, res: Response) {
  const favourites = await favouriteService.list(req.authUser.id)
  res.json({ favourites })
}

export async function addFavourite(req: Request, res: Response) {
  const recipeId = Number(req.body?.recipeId)
  const result = await favouriteService.create(req.authUser.id, recipeId)
  switch (result.kind) {
    case 'existing':
      return res.json({ favourited: true })
    case 'restricted':
      return res.status(403).json({ error: result.message, restricted: true })
    case 'service-error':
      return respondToServiceError(res, result.error)
    default:
      res.status(201).json({ favourited: true })
  }
}

export async function removeFavourite(req: Request, res: Response) {
  const removed = await favouriteService.remove(req.authUser.id, Number(req.params.recipeId))
  if (!removed) {
    return res.status(404).json({ error: 'Favourite not found' })
  }
  res.json({ ok: true })
}
