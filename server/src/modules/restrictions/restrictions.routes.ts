import { Router } from 'express'
import { listRestrictions, createRestriction, removeRestriction } from './restrictions.controller.ts'
import { validateBody, validateParams } from '../../shared/validation/validate.ts'
import { restrictionBodySchema, restrictionParams } from './restrictions.validation.ts'

const router = Router()

router.get('/restrictions', listRestrictions)
router.post('/restrictions', validateBody(restrictionBodySchema), createRestriction)
router.delete('/restrictions/:kind/:targetId', validateParams(restrictionParams, 404), removeRestriction)

export const restrictionsAdminRouter = router
