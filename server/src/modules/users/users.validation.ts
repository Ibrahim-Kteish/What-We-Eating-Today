import { z } from 'zod'
import { usernameField } from '../auth/auth.validation.ts'

export const userParams = z.object({
  id: z
    .string()
    .refine(value => Number.isInteger(Number(value)) && Number(value) > 0, {
      message: 'User not found'
    })
})

export const userUpdateSchema = z.object({
  username: usernameField
    .refine(value => value.trim().length <= 50, { message: 'Username is too long' })
})

export const resetPasswordSchema = z.object({
  newPassword: z
    .string({
      required_error: 'New password is required',
      invalid_type_error: 'New password is required'
    })
    .refine(value => value.length >= 6, { message: 'New password needs at least 6 characters' })
})
