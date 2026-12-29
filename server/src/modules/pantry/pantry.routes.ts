import { Router } from 'express'
import { listItem, addItem, updateItem, removeItem } from './pantry.controller.ts'
import { requireAuth } from '../auth/auth.guards.ts'
import { validateBody, validateParams } from '../../shared/validation/validate.ts'
import { createSchema, updateSchema, updateParams, removeParams } from './pantry.validation.ts'

const router = Router()

router.use(requireAuth)

router.get('/', listItem)
router.post('/', validateBody(createSchema), addItem)
router.put('/:id', validateParams(updateParams, 404), validateBody(updateSchema), updateItem)
router.delete('/:id', validateParams(removeParams, 404), removeItem)

export const pantryRouter = router
