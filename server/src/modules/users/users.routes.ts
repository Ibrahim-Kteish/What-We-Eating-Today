import { Router } from 'express'
import {
  listUsers,
  stats,
  updateUser,
  banUser,
  unbanUser,
  resetUserPassword,
  grantAdmin,
  revokeAdmin,
  deleteUser
} from './users.controller.ts'
import { validateBody, validateParams } from '../../shared/validation/validate.ts'
import { userParams, userUpdateSchema, resetPasswordSchema } from './users.validation.ts'

const router = Router()

router.get('/users', listUsers)
router.get('/stats', stats)
router.patch('/users/:id', validateParams(userParams, 404), validateBody(userUpdateSchema), updateUser)
router.patch('/users/:id/ban', validateParams(userParams, 404), banUser)
router.patch('/users/:id/unban', validateParams(userParams, 404), unbanUser)
router.post(
  '/users/:id/reset-password',
  validateParams(userParams, 404),
  validateBody(resetPasswordSchema),
  resetUserPassword
)
router.post('/users/:id/grant-admin', validateParams(userParams, 404), grantAdmin)
router.delete('/users/:id/grant-admin', validateParams(userParams, 404), revokeAdmin)
router.delete('/users/:id', validateParams(userParams, 404), deleteUser)

export const usersAdminRouter = router
