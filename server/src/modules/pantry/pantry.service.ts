import db from '../../shared/db.ts'
import { ingredientCatalogService } from '../catalog/catalog.service.ts'
import { maxQuantity, parseQuantityInput, parseUnitInput } from './pantry.validation.ts'
import type { RowDataPacket } from 'mysql2'

interface PantryListRow extends RowDataPacket {
  id: number
  ingredientId: number
  quantity: number | null
  unit: string | null
  name: string
  isStaple: number
}

interface PantryExistingRow extends RowDataPacket {
  id: number
  quantity: number | null
  unit: string | null
}

interface PantryPutRow extends RowDataPacket {
  id: number
  quantity: number | null
  unit: string | null
  name: string
}

export interface PantryListItem {
  id: number
  ingredientId: number
  quantity: number | null
  unit: string | null
  name: string
  isStaple: number
}

export type PantryAddResult =
  | { kind: 'created'; item: { id: number; ingredientId: number; name: string; isStaple: number; quantity: number | null; unit: string | null } }
  | { kind: 'conflict'; name: string; existing: { id: number; quantity: number | null; unit: string | null }; canAddTogether: boolean }

export type PantryUpdateResult =
  | { kind: 'updated'; item: PantryListItem }
  | { kind: 'not-found' }
  | { kind: 'unit-conflict'; existingUnit: string | null }
  | { kind: 'zero-removal'; name: string }
  | { kind: 'too-large' }

export class PantryService {
  async list(userId: number): Promise<PantryListItem[]> {
    const [rows] = await db.query<PantryListRow[]>(
      `SELECT p.id, p.ingredient_id AS ingredientId, p.quantity, p.unit,
              i.name, i.is_staple AS isStaple
       FROM pantry_items p
       JOIN ingredients i ON i.id = p.ingredient_id
       WHERE p.user_id = ?
       ORDER BY i.is_staple ASC, i.name ASC`,
      [userId]
    )
    return rows.map(row => ({
      ...row,
      quantity: row.quantity === null ? null : Number(row.quantity)
    }))
  }

  async add(
    userId: number,
    ingredientName: unknown,
    quantity: unknown,
    unit: unknown
  ): Promise<PantryAddResult> {
    const parsedQuantity = parseQuantityInput(quantity)
    const parsedUnit = parseUnitInput(unit)
    const ingredient = await ingredientCatalogService.resolveOrCreate(ingredientName)
    const [existingRows] = await db.query<PantryExistingRow[]>(
      'SELECT id, quantity, unit FROM pantry_items WHERE user_id = ? AND ingredient_id = ?',
      [userId, ingredient.id]
    )
    const existing = existingRows[0]
    if (existing) {
      const incomingUnit = parsedUnit.unit
      const sameUnit = (existing.unit ?? null) === incomingUnit
      const canAddTogether =
        existing.quantity !== null && parsedQuantity.quantity !== null && sameUnit
      return {
        kind: 'conflict',
        name: ingredient.name,
        existing: {
          id: existing.id,
          quantity: existing.quantity === null ? null : Number(existing.quantity),
          unit: existing.unit
        },
        canAddTogether
      }
    }
    const [result] = await db.query(
      'INSERT INTO pantry_items (user_id, ingredient_id, quantity, unit) VALUES (?, ?, ?, ?)',
      [userId, ingredient.id, parsedQuantity.quantity, parsedUnit.unit]
    )
    const insertId = (result as { insertId: number }).insertId
    return {
      kind: 'created',
      item: {
        id: insertId,
        ingredientId: ingredient.id,
        name: ingredient.name,
        isStaple: ingredient.isStaple,
        quantity: parsedQuantity.quantity,
        unit: parsedUnit.unit
      }
    }
  }

  async update(
    userId: number,
    itemId: number,
    body: Record<string, unknown>
  ): Promise<PantryUpdateResult> {
    const [rows] = await db.query<PantryPutRow[]>(
      `SELECT p.id, p.quantity, p.unit, i.name
       FROM pantry_items p JOIN ingredients i ON i.id = p.ingredient_id
       WHERE p.id = ? AND p.user_id = ?`,
      [itemId, userId]
    )
    const item = rows[0]
    if (!item) {
      return { kind: 'not-found' }
    }
    const hasQuantity = Object.hasOwn(body, 'quantity')
    const hasUnit = Object.hasOwn(body, 'unit')
    const mode = body.mode

    const incomingQuantity = hasQuantity ? parseQuantityInput(body.quantity) : null
    const incomingUnit = hasUnit ? parseUnitInput(body.unit) : null

    let finalQuantity: number | null
    let finalUnit: string | null

    if (mode === 'add') {
      const addedQuantity = incomingQuantity!.quantity as number
      const nextUnit = incomingUnit ? incomingUnit.unit : item.unit
      if (item.quantity === null) {
        finalQuantity = addedQuantity
        finalUnit = nextUnit
      } else if (nextUnit !== item.unit) {
        return { kind: 'unit-conflict', existingUnit: item.unit }
      } else {
        finalQuantity = Number(item.quantity) + addedQuantity
        finalUnit = item.unit
      }
      if (finalQuantity > maxQuantity) {
        return { kind: 'too-large' }
      }
    } else {
      finalQuantity = incomingQuantity ? incomingQuantity.quantity : item.quantity
      finalUnit = incomingUnit ? incomingUnit.unit : item.unit
    }

    if (finalQuantity === 0) {
      return { kind: 'zero-removal', name: item.name }
    }

    finalQuantity = finalQuantity === null ? null : Math.round(Number(finalQuantity) * 100) / 100

    await db.query('UPDATE pantry_items SET quantity = ?, unit = ? WHERE id = ? AND user_id = ?', [
      finalQuantity,
      finalUnit,
      itemId,
      userId
    ])
    const [updatedRows] = await db.query<PantryListRow[]>(
      `SELECT p.id, p.ingredient_id AS ingredientId, p.quantity, p.unit,
              i.name, i.is_staple AS isStaple
       FROM pantry_items p JOIN ingredients i ON i.id = p.ingredient_id
       WHERE p.id = ? AND p.user_id = ?`,
      [itemId, userId]
    )
    const updated = updatedRows[0]
    return {
      kind: 'updated',
      item: {
        ...updated,
        quantity: updated.quantity === null ? null : Number(updated.quantity)
      }
    }
  }

  async remove(userId: number, itemId: number): Promise<boolean> {
    const [result] = await db.query(
      'DELETE FROM pantry_items WHERE id = ? AND user_id = ?',
      [itemId, userId]
    )
    return (result as { affectedRows: number }).affectedRows > 0
  }
}

export const pantryService = new PantryService()
