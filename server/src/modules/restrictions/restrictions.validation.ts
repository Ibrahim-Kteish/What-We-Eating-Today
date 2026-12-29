import { z } from 'zod'

function restrictionTargetIdField() {
  return z.number(
    {
      required_error: 'A restriction target is required',
      invalid_type_error: 'A restriction target is required'
    }
  ).int().positive({ message: 'Restriction target id must be a positive number' })
}

export const restrictionBodySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ingredient', {
      errorMap: () => ({ message: 'Restriction kind must be ingredient, family, or group' })
    }),
    ingredientId: restrictionTargetIdField()
  }),
  z.object({
    kind: z.literal('family', {
      errorMap: () => ({ message: 'Restriction kind must be ingredient, family, or group' })
    }),
    ingredientId: restrictionTargetIdField()
  }),
  z.object({
    kind: z.literal('group', {
      errorMap: () => ({ message: 'Restriction kind must be ingredient, family, or group' })
    }),
    groupId: restrictionTargetIdField()
  })
])

export const restrictionParams = z.object({
  kind: z.enum(['ingredient', 'family', 'group'], {
    errorMap: () => ({ message: 'Restriction not found' })
  }),
  targetId: z
    .string()
    .refine(value => Number.isInteger(Number(value)) && Number(value) > 0, {
      message: 'Restriction not found'
    })
})
