import { matchingEngine } from './matching.service.ts'
import { attractionDetector } from './attraction.service.ts'
import { DIET_FLAGS } from '../../shared/diets.ts'
import type { MatcherData, SpoonacularRecipe } from '../../shared/types.ts'

export const ALLOWED_DIETS = Object.keys(DIET_FLAGS)

export class DietaryFilterService {
  passesDietaryFilters(
    recipe: SpoonacularRecipe,
    preferences: { diets: string[]; exclusions: { ingredientId: number; name: string }[] },
    matcherData: MatcherData
  ): boolean {
    for (const diet of preferences.diets) {
      const flag = DIET_FLAGS[diet]
      if (flag === undefined || recipe[flag] !== true) {
        return false
      }
    }
    if (preferences.exclusions.length > 0) {
      const excludedIds = new Set(preferences.exclusions.map(row => row.ingredientId))
      for (const ingredient of recipe.extendedIngredients ?? []) {
        const row = matchingEngine.canonicalize(ingredient.name, matcherData)
        if (!row) continue
        if (excludedIds.has(row.id)) return false
        for (const ancestorId of attractionDetector.ancestors(row.id, matcherData)) {
          if (excludedIds.has(ancestorId)) return false
        }
      }
    }
    return true
  }
}

export const dietaryFilterService = new DietaryFilterService()
