import type { Request, Response } from 'express'
import { preferenceService } from './preferences.service.ts'
import { ALLOWED_DIETS } from '../../shared/diets.ts'

export async function getPreferences(req: Request, res: Response) {
  const preferences = await preferenceService.get(req.authUser.id)
  res.json({ ...preferences, allowedDiets: ALLOWED_DIETS })
}

export async function updatePreferences(req: Request, res: Response) {
  const body = req.body ?? {}
  const diets: string[] = []
  for (const diet of body.diets) {
    if (!diets.includes(diet)) {
      diets.push(diet)
    }
  }
  const exclusionIds: number[] = []
  for (const id of body.exclusions) {
    exclusionIds.push(Number(id))
  }
  const result = await preferenceService.replace(req.authUser.id, diets, exclusionIds)
  if (!result.ok) {
    return res.status(400).json({ error: 'An excluded ingredient does not exist' })
  }
  res.json({ ...result.preferences, allowedDiets: ALLOWED_DIETS })
}
