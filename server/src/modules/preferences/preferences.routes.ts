import { Router } from 'express'
import { getPreferences, updatePreferences } from './preferences.controller.ts'
import { requireAuth } from '../auth/auth.guards.ts'
import { validateBody } from '../../shared/validation/validate.ts'
import { updateSchema } from './preferences.validation.ts'

const router = Router()

router.use(requireAuth)

router.get('/', getPreferences)
router.put('/', validateBody(updateSchema), updatePreferences)

export const preferencesRouter = router
