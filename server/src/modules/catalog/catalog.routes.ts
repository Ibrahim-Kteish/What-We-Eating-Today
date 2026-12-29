import { Router } from 'express'
import {
  search,
  listIngredients,
  createIngredient,
  updateIngredient,
  deleteIngredient,
  listIngredientGroups
} from './catalog.controller.ts'
import { validateBody, validateParams } from '../../shared/validation/validate.ts'
import { ingredientBodySchema, ingredientParams } from './catalog.validation.ts'

const publicRouter = Router()

publicRouter.get('/search', search)

const adminRouter = Router()

adminRouter.get('/ingredients', listIngredients)
adminRouter.post('/ingredients', validateBody(ingredientBodySchema), createIngredient)
adminRouter.put(
  '/ingredients/:id',
  validateParams(ingredientParams, 404),
  validateBody(ingredientBodySchema),
  updateIngredient
)
adminRouter.delete('/ingredients/:id', validateParams(ingredientParams, 404), deleteIngredient)
adminRouter.get('/ingredient-groups', listIngredientGroups)

export const catalogPublicRouter = publicRouter
export const catalogAdminRouter = adminRouter
