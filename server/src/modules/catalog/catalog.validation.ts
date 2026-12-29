import { z } from 'zod'
import { normalizeName } from '../../shared/normalize.ts'

export const ingredientBodySchema = z.unknown().superRefine((body, ctx) => {
  const source = (body ?? {}) as Record<string, unknown>
  const name = normalizeName(String(source.name ?? ''))
  if (!name) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Ingredient name is required' })
    return
  }
  if (name.length > 100) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Ingredient name is too long' })
  }
})

export const ingredientParams = z.object({
  id: z
    .string()
    .refine(value => Number.isInteger(Number(value)) && Number(value) > 0, {
      message: 'Ingredient not found'
    })
})
