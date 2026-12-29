import express from 'express'
import cors from 'cors'
import session from 'express-session'
import { healthRouter } from './modules/health/health.routes.ts'
import { authRouter } from './modules/auth/auth.routes.ts'
import { catalogPublicRouter } from './modules/catalog/catalog.routes.ts'
import { pantryRouter } from './modules/pantry/pantry.routes.ts'
import { recipesRouter } from './modules/recipes/recipes.routes.ts'
import { preferencesRouter } from './modules/preferences/preferences.routes.ts'
import { favouritesRouter } from './modules/favourites/favourites.routes.ts'
import adminRouter from './routes/admin.ts'
import { tokenService } from './modules/auth/auth.token.ts'
import type { NextFunction, Request, Response } from 'express'

declare module 'express-session' {
  interface SessionData {
    userId: number
    authVersion?: number
  }
}

export function createApp() {
  const sessionSecret = process.env.SESSION_SECRET
  if (typeof sessionSecret !== 'string' || sessionSecret.length < 16) {
    throw new Error(
      'SESSION_SECRET is not configured properly. Set it in server/.env (at least 16 characters) before starting the server.'
    )
  }
  tokenService.assertConfig()
  const app = express()

  app.use(cors({ origin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173', credentials: true }))
  app.use(express.json())
  app.use(
    session({
      secret: sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 1000 * 60 * 60 * 24 * 7
      }
    })
  )

  app.use('/api/health', healthRouter)

  app.use('/api/auth', authRouter)
  app.use('/api/ingredients', catalogPublicRouter)
  app.use('/api/pantry', pantryRouter)
  app.use('/api/recipes', recipesRouter)
  app.use('/api/preferences', preferencesRouter)
  app.use('/api/favourites', favouritesRouter)
  app.use('/api/admin', adminRouter)

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const type = (err as { type?: string } | null)?.type
    if (type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Request body must be valid JSON' })
      return
    }
    if (type === 'entity.too.large') {
      res.status(413).json({ error: 'Request body is too large' })
      return
    }
    console.error(err)
    res.status(500).json({ error: 'Something went wrong on the server' })
  })

  return app
}
