import type { Request, Response } from 'express'
import { ingredientCatalogService } from './catalog.service.ts'

const deleteBlockMessages: Record<string, string> = {
  pantry: 'This ingredient is in users pantries and cannot be deleted',
  aliases: 'This ingredient has aliases and cannot be deleted',
  'group-members': 'This ingredient belongs to ingredient groups and cannot be deleted',
  substitutions: 'This ingredient is part of substitutions and cannot be deleted',
  exclusions: 'This ingredient is excluded by users and cannot be deleted',
  children: 'This ingredient has child ingredients and cannot be deleted'
}

export async function search(req: Request, res: Response) {
  const result = await ingredientCatalogService.search(req.query.q)
  res.json(result)
}

export async function listIngredients(_req: Request, res: Response) {
  const ingredients = await ingredientCatalogService.listAll()
  res.json({ ingredients })
}

export async function createIngredient(req: Request, res: Response) {
  const ingredient = await ingredientCatalogService.create((req.body ?? {}).name)
  if (!ingredient) {
    return res.status(409).json({ error: 'That ingredient already exists' })
  }
  res.status(201).json({ ingredient })
}

export async function updateIngredient(req: Request, res: Response) {
  const result = await ingredientCatalogService.update(Number(req.params.id), (req.body ?? {}).name)
  if (!result.ok) {
    if (result.reason === 'not-found') {
      return res.status(404).json({ error: 'Ingredient not found' })
    }
    return res.status(409).json({ error: 'That ingredient already exists' })
  }
  res.json({ ingredient: result.ingredient })
}

export async function deleteIngredient(req: Request, res: Response) {
  const result = await ingredientCatalogService.remove(Number(req.params.id))
  if (!result.ok) {
    if (result.reason === 'not-found') {
      return res.status(404).json({ error: 'Ingredient not found' })
    }
    return res.status(409).json({ error: deleteBlockMessages[result.blockedBy] })
  }
  res.json({ ok: true })
}

export async function listIngredientGroups(_req: Request, res: Response) {
  const groups = await ingredientCatalogService.listGroups()
  res.json({ groups })
}
