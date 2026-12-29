import { Router } from 'express'
import { discover, detail } from './recipes.controller.ts'
import { requireAuth } from '../auth/auth.guards.ts'
import { validateParams } from '../../shared/validation/validate.ts'
import { detailParams } from './recipes.validation.ts'

const router = Router()

router.use(requireAuth)

router.get('/discover', discover)
router.get('/:id', validateParams(detailParams, 404), detail)

export const recipesRouter = router
