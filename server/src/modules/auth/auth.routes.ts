import { Router } from 'express'
import { register, login, logout, me, changeOwnPassword } from './auth.controller.ts'
import { requireAuth } from './auth.guards.ts'
import { validateBody } from '../../shared/validation/validate.ts'
import { registerSchema, loginSchema, passwordChangeSchema } from './auth.validation.ts'

const router = Router()

router.post('/register', validateBody(registerSchema), register)
router.post('/login', validateBody(loginSchema), login)
router.post('/logout', logout)
router.get('/me', me)
router.post('/password', requireAuth, validateBody(passwordChangeSchema), changeOwnPassword)

export const authRouter = router
