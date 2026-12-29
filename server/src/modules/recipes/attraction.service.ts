import { matchingEngine } from './matching.service.ts'
import { normalizeName } from '../../shared/normalize.ts'
import type { Ingredient, MatcherData, RecipeEvaluation, SpoonacularRecipe } from '../../shared/types.ts'

export class AttractionDetector {
  private ancestorChainOf(id: number, matcherData: MatcherData): Set<number> {
    const chain = new Set<number>()
    let current = id
    for (let depth = 0; depth < 8; depth += 1) {
      const row = matcherData.byId.get(current)
      if (!row || row.parentId === null) break
      chain.add(row.parentId)
      current = row.parentId
    }
    return chain
  }

  ancestors(id: number, matcherData: MatcherData): Set<number> {
    return this.ancestorChainOf(id, matcherData)
  }

  ingredientMatchesAttraction(
    row: Ingredient | null,
    attractionRow: Ingredient,
    matcherData: MatcherData
  ): boolean {
    if (!row) return false
    if (row.id === attractionRow.id) return true
    return this.ancestorChainOf(row.id, matcherData).has(attractionRow.id)
  }

  familyRelated(
    rowA: Ingredient | null,
    rowB: Ingredient | null,
    matcherData: MatcherData
  ): boolean {
    if (!rowA || !rowB) return false
    if (rowA.id === rowB.id) return true
    const chainA = this.ancestorChainOf(rowA.id, matcherData)
    const chainB = this.ancestorChainOf(rowB.id, matcherData)
    if (chainA.has(rowB.id) || chainB.has(rowA.id)) return true
    for (const id of chainA) {
      if (chainB.has(id)) return true
    }
    return false
  }

  private tokenBasedMatch(recipeIngredientName: string, attractionName: string): boolean {
    const recipeTokens = normalizeName(recipeIngredientName).split(' ').filter(Boolean)
    const attractionTokens = normalizeName(attractionName).split(' ').filter(Boolean)
    if (recipeTokens.length === 0 || attractionTokens.length === 0) return false
    const contains = (smaller: string[], larger: string[]) => smaller.every(token => larger.includes(token))
    return contains(attractionTokens, recipeTokens) || contains(recipeTokens, attractionTokens)
  }

  private containsTokenSequence(haystackTokens: string[], needleTokens: string[]): boolean {
    if (needleTokens.length === 0 || haystackTokens.length < needleTokens.length) return false
    for (let start = 0; start <= haystackTokens.length - needleTokens.length; start += 1) {
      let matched = true
      for (let offset = 0; offset < needleTokens.length; offset += 1) {
        if (haystackTokens[start + offset] !== needleTokens[offset]) {
          matched = false
          break
        }
      }
      if (matched) {
        return true
      }
    }
    return false
  }

  private childTitleNames(attractionRow: Ingredient, matcherData: MatcherData): string[] {
    const names: string[] = []
    for (const row of matcherData.byId.values()) {
      if (row.id === attractionRow.id) continue
      if (this.ancestorChainOf(row.id, matcherData).has(attractionRow.id)) {
        names.push(normalizeName(row.name))
      }
    }
    return names
  }

  private titleFeature(
    attractionRow: Ingredient | null,
    attractionName: string,
    matcherData: MatcherData,
    recipeTitle: string
  ): boolean {
    const haystack = normalizeName(recipeTitle).split(' ').filter(Boolean)
    if (haystack.length === 0) return false
    if (this.containsTokenSequence(haystack, normalizeName(attractionName).split(' '))) return true
    if (attractionRow) {
      for (const childName of this.childTitleNames(attractionRow, matcherData)) {
        if (this.containsTokenSequence(haystack, childName.split(' '))) return true
      }
    }
    return false
  }

  detectAttraction(
    evaluation: RecipeEvaluation,
    attractionName: string,
    matcherData: MatcherData
  ): { presence: boolean; position: number | null; titleHit: boolean; featuring: boolean } {
    const attractionRow = matchingEngine.canonicalize(attractionName, matcherData)
    const recipe: SpoonacularRecipe = evaluation.recipe
    let position: number | null = null
    const entryList = recipe.extendedIngredients ?? []
    for (let index = 0; index < entryList.length; index += 1) {
      const ingredient = entryList[index]!
      const row = matchingEngine.canonicalize(ingredient.name, matcherData)
      const matched = row
        ? attractionRow !== null && this.ingredientMatchesAttraction(row, attractionRow, matcherData)
        : this.tokenBasedMatch(ingredient.name, attractionName)
      if (matched) {
        position = index + 1
        break
      }
    }
    const titleHit = this.titleFeature(attractionRow, attractionName, matcherData, recipe.title)
    const presence = position !== null
    const featuring = presence && (titleHit || position! <= 3)
    return {
      presence,
      position,
      titleHit,
      featuring
    }
  }
}

export const attractionDetector = new AttractionDetector()
