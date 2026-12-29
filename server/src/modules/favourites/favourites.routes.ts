import { Router } from 'express'
import { listFavourites, addFavourite, removeFavourite } from './favourites.controller.ts'
import { requireAuth } from '../auth/auth.guards.ts'
import { validateBody, validateParams } from '../../shared/validation/validate.ts'
import { createSchema, removeParams } from './favourites.validation.ts'

const router = Router()

router.use(requireAuth)

router.get('/', listFavourites)
router.post('/', validateBody(createSchema), addFavourite)
router.delete('/:recipeId', validateParams(removeParams, 404), removeFavourite)

export const favouritesRouter = router
