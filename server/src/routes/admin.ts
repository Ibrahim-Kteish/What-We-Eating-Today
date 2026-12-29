import { Router } from 'express'
import { requireAdmin } from '../modules/auth/auth.guards.ts'
import { usersAdminRouter } from '../modules/users/users.routes.ts'
import { catalogAdminRouter } from '../modules/catalog/catalog.routes.ts'
import { restrictionsAdminRouter } from '../modules/restrictions/restrictions.routes.ts'

const router = Router()

router.use(requireAdmin)

router.use(usersAdminRouter)
router.use(catalogAdminRouter)
router.use(restrictionsAdminRouter)

export default router