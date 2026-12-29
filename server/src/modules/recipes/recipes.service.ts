import { normalizeName } from '../../shared/normalize.ts'
import { spoonacular, isFixtureMode, SpoonacularError } from './recipe-source/spoonacular-client.service.ts'
import { matchingEngine } from './matching.service.ts'
import { dietaryFilterService } from './dietary.service.ts'
import { mealTypeClassifier } from './meal-types.service.ts'
import { offlineRecipeCatalog, OFFLINE_NOTICE } from './recipe-source/offline-recipes.service.ts'
import { attractionDetector } from './attraction.service.ts'
import { restrictionPolicy, RESTRICTED_RECIPE_MESSAGE } from '../restrictions/restrictions.service.ts'
import { preferenceService } from '../preferences/preferences.service.ts'
import db from '../../shared/db.ts'
import type { RowDataPacket } from 'mysql2'
import type {
  RecipeEvaluation,
  RecipeIngredient,
  RecipeGroup,
  IngredientIdentity,
  QuantityOutcome,
  MatcherData,
  SpoonacularRecipe
} from '../../shared/types.ts'

interface PantryQueryRow extends RowDataPacket {
  ingredientId: number
  name: string
  isStaple: number
  quantity: number | null
  unit: string | null
}

export interface RecipeCard {
  id: number
  title: string
  image: string | null
  readyInMinutes: number | null
  category: string
  usedCount: number
  matchPercent: number
  missingCount: number
  quantitiesUnverified: boolean
  missing: { name: string; note: string | null }[]
  verify: { recipeName: string; pantryName: string | null }[]
  substitutions: { recipeName: string; pantryName: string | null; note: string | null }[]
  mealTypes: string[]
}

export interface DiscoverPayload {
  recipes: RecipeCard[]
  alsoUses: RecipeCard[]
  pantryEmpty: boolean
  fixtureMode: boolean
  offline?: boolean
  notice?: string | null
  restrictionNotice?: string | null
  attraction: string | null
  strict: boolean
}

export function detailFromEvaluation(evaluation: RecipeEvaluation) {
  const recipe = evaluation.recipe
  const ingredients = (recipe.extendedIngredients ?? []).map(item => {
    const optional = Array.isArray(item.meta) && item.meta.includes('optional')
    const row = canonicalizeGroup(item, evaluation)
    return {
      name: item.name,
      original: item.original ?? null,
      amount: item.amount ?? null,
      unit: item.unit || null,
      metric: {
        amount: item.measures?.metric?.amount ?? null,
        unit: item.measures?.metric?.unitShort || null
      },
      status: matchingEngine.ingredientLineStatus(row.group, optional),
      quantityState: row.group.quantity.state,
      note: row.group.identity.note ?? row.group.quantity.note ?? null
    }
  })
  return {
    id: recipe.id,
    title: recipe.title,
    image: recipe.image ?? null,
    readyInMinutes: recipe.readyInMinutes ?? null,
    servings: recipe.servings ?? null,
    sourceUrl: recipe.sourceUrl ?? null,
    diets: {
      vegetarian: Boolean(recipe.vegetarian),
      vegan: Boolean(recipe.vegan),
      glutenFree: Boolean(recipe.glutenFree),
      dairyFree: Boolean(recipe.dairyFree)
    },
    category: evaluation.category,
    quantitiesUnverified: evaluation.unverifiedRequiredCount > 0,
    missing: evaluation.missing.map(group => ({
      name: group.name,
      note: group.quantity.note ?? null
    })),
    verify: evaluation.uncertain.map(group => ({
      recipeName: group.name,
      pantryName: group.identity.pantryItem?.name ?? null
    })),
    substitutions: evaluation.substitutions.map(group => ({
      recipeName: group.name,
      pantryName: group.identity.pantryItem?.name ?? null,
      note: group.identity.note
    })),
    ingredients,
    nutrition: nutritionSummary(recipe),
    ...extractInstructions(recipe)
  }
}

function canonicalizeGroup(item: RecipeIngredient, evaluation: RecipeEvaluation): { group: Pick<RecipeGroup, 'identity' | 'quantity'> } {
  let matched: Pick<RecipeGroup, 'identity' | 'quantity'> | null = null
  for (const group of evaluation.groups) {
    if (group.entries.some(entry => entry.ingredient === item) || group.optional.includes(item)) {
      matched = group
      break
    }
    if (group.name === item.name) {
      matched = matched ?? group
    }
  }
  const fallback = {
    identity: {
      tier: 5,
      note: null,
      pantryItem: null
    } as IngredientIdentity,
    quantity: {
      state: 'missing',
      note: null
    } as QuantityOutcome
  }
  return { group: matched ?? fallback }
}

function nutritionSummary(recipe: SpoonacularRecipe) {
  const nutrients = recipe.nutrition?.nutrients
  if (!Array.isArray(nutrients)) {
    return null
  }
  const nutrientFields: Record<string, string> = {
    calories: 'Calories',
    protein: 'Protein',
    carbohydrates: 'Carbohydrates',
    fat: 'Fat',
    fiber: 'Fiber'
  }
  const summary: Record<string, { amount: number; unit: string }> = {}
  for (const [field, displayName] of Object.entries(nutrientFields)) {
    const found = nutrients.find(nutrient => nutrient.name === displayName)
    if (found) {
      summary[field] = { amount: found.amount, unit: found.unit }
    }
  }
  return Object.keys(summary).length > 0 ? summary : null
}

function extractInstructions(recipe: SpoonacularRecipe) {
  const blocks = Array.isArray(recipe.analyzedInstructions) ? recipe.analyzedInstructions : []
  const steps = blocks
    .flatMap(block => (Array.isArray(block?.steps) ? block.steps : []))
    .map((entry, index) => ({ number: index + 1, text: entry.step ?? '' }))
    .filter(step => step.text)
  if (steps.length > 0) {
    return { instructions: steps, instructionsText: null }
  }
  const raw =
    typeof recipe.instructions === 'string'
      ? recipe.instructions
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      : ''
  return { instructions: [], instructionsText: raw || null }
}

export type DiscoverResult =
  | { kind: 'payload'; payload: DiscoverPayload }
  | { kind: 'invalid-attraction' }

export type DetailResult =
  | { kind: 'payload'; body: { recipe: ReturnType<typeof detailFromEvaluation>; offline: false; snapshot?: true } }
  | { kind: 'offline-payload'; body: { recipe: ReturnType<typeof detailFromEvaluation>; offline: true; notice: string } }
  | { kind: 'restricted'; message: string }
  | { kind: 'service-error'; error: unknown }

export class RecipeService {
  async discover(userId: number, rawAttraction: unknown, rawStrict: unknown): Promise<DiscoverResult> {
    const strict = rawStrict === '1' || rawStrict === 'true'
    const { matcherData, pantryItems, searchIngredientNames } = await this.loadMatcherForUser(userId)
    if (searchIngredientNames.length === 0) {
      return {
        kind: 'payload',
        payload: {
          recipes: [],
          alsoUses: [],
          pantryEmpty: true,
          fixtureMode: isFixtureMode(),
          attraction: null,
          strict: false,
          restrictionNotice: null
        }
      }
    }
    const attractionRaw = normalizeName(String(rawAttraction ?? '').trim())
    let attraction: string | null = null
    if (attractionRaw) {
      const attractionRow = matchingEngine.canonicalize(attractionRaw, matcherData)
      const owned = pantryItems.some(item => {
        if (attractionRow && item.canonical) {
          return attractionDetector.familyRelated(item.canonical, attractionRow, matcherData)
        }
        return item.name === attractionRaw
      })
      if (!owned) {
        return { kind: 'invalid-attraction' }
      }
      attraction = attractionRaw
    }
    try {
      const searchResults = await spoonacular.searchByIngredients(searchIngredientNames)
      const ids = searchResults.map(result => result.id)
      if (ids.length === 0) {
        return {
          kind: 'payload',
          payload: {
            recipes: [],
            alsoUses: [],
            pantryEmpty: false,
            fixtureMode: isFixtureMode(),
            offline: false,
            notice: null,
            attraction,
            strict
          }
        }
      }
      const recipes = await spoonacular.getInformationBulk(ids)
      const preferences = await preferenceService.get(userId)
      const restrictedIds = await restrictionPolicy.loadRestrictedIds(matcherData)
      const allEvaluations = recipes.map(recipe => matchingEngine.evaluateRecipe(recipe, pantryItems, matcherData))
      const evaluations = allEvaluations.filter(
        evaluation =>
          !restrictionPolicy.violates(evaluation.recipe, matcherData, restrictedIds) &&
          dietaryFilterService.passesDietaryFilters(evaluation.recipe, preferences, matcherData)
      )
      return {
        kind: 'payload',
        payload: this.buildDiscoverPayload(evaluations, matcherData, {
          attraction,
          strict,
          offline: false,
          restrictionNotice: restrictionPolicy.noticeFor(allEvaluations.length, evaluations.length)
        })
      }
    } catch (err) {
      if (err instanceof SpoonacularError) {
        const preferences = await preferenceService.get(userId)
        const restrictedIds = await restrictionPolicy.loadRestrictedIds(matcherData)
        const allEvaluations = offlineRecipeCatalog.all().map(recipe => matchingEngine.evaluateRecipe(recipe, pantryItems, matcherData))
        const evaluations = allEvaluations.filter(
          evaluation =>
            !restrictionPolicy.violates(evaluation.recipe, matcherData, restrictedIds) &&
            dietaryFilterService.passesDietaryFilters(evaluation.recipe, preferences, matcherData)
        )
        return {
          kind: 'payload',
          payload: this.buildDiscoverPayload(evaluations, matcherData, {
            attraction,
            strict,
            offline: true,
            restrictionNotice: restrictionPolicy.noticeFor(allEvaluations.length, evaluations.length)
          })
        }
      }
      throw err
    }
  }

  async detail(userId: number, recipeId: number, snapshot: SpoonacularRecipe | null): Promise<DetailResult> {
    const { matcherData, pantryItems } = await this.loadMatcherForUser(userId)
    if (snapshot) {
      if (await this.recipeIsRestricted(snapshot, matcherData)) {
        return { kind: 'restricted', message: RESTRICTED_RECIPE_MESSAGE }
      }
      const evaluation = matchingEngine.evaluateRecipe(snapshot, pantryItems, matcherData)
      return { kind: 'payload', body: { recipe: detailFromEvaluation(evaluation), offline: false, snapshot: true } }
    }
    try {
      const recipe = await spoonacular.getInformation(recipeId)
      if (await this.recipeIsRestricted(recipe, matcherData)) {
        return { kind: 'restricted', message: RESTRICTED_RECIPE_MESSAGE }
      }
      const evaluation = matchingEngine.evaluateRecipe(recipe, pantryItems, matcherData)
      return { kind: 'payload', body: { recipe: detailFromEvaluation(evaluation), offline: false } }
    } catch (err) {
      const offlineRecipe = err instanceof SpoonacularError ? offlineRecipeCatalog.byId(recipeId) : null
      if (offlineRecipe) {
        if (await this.recipeIsRestricted(offlineRecipe, matcherData)) {
          return { kind: 'restricted', message: RESTRICTED_RECIPE_MESSAGE }
        }
        const evaluation = matchingEngine.evaluateRecipe(offlineRecipe, pantryItems, matcherData)
        return {
          kind: 'offline-payload',
          body: { recipe: detailFromEvaluation(evaluation), offline: true, notice: OFFLINE_NOTICE }
        }
      }
      return { kind: 'service-error', error: err }
    }
  }

  private async loadMatcherForUser(userId: number) {
    const matcherData = await matchingEngine.loadMatcherData()
    const pantryRows = await this.loadPantryItems(userId)
    const pantryItems = matchingEngine.preparePantryItems(pantryRows, matcherData)
    const searchIngredientNames = pantryRows
      .filter(row => !row.isStaple)
      .map(row => normalizeName(row.name))
    return { matcherData, pantryItems, searchIngredientNames }
  }

  private async loadPantryItems(userId: number): Promise<PantryQueryRow[]> {
    const [rows] = await db.query<PantryQueryRow[]>(
      `SELECT p.ingredient_id AS ingredientId, i.name, i.is_staple AS isStaple, p.quantity, p.unit
       FROM pantry_items p
       JOIN ingredients i ON i.id = p.ingredient_id
       WHERE p.user_id = ? AND (p.quantity IS NULL OR p.quantity > 0)`,
      [userId]
    )
    return rows
  }

  private async recipeIsRestricted(recipe: SpoonacularRecipe, matcherData: MatcherData): Promise<boolean> {
    const restrictedIds = await restrictionPolicy.loadRestrictedIds(matcherData)
    return restrictionPolicy.violates(recipe, matcherData, restrictedIds)
  }

  private buildDiscoverPayload(
    evaluations: RecipeEvaluation[],
    matcherData: MatcherData,
    { attraction, strict, offline, restrictionNotice }: { attraction: string | null; strict: boolean; offline: boolean; restrictionNotice: string | null }
  ) {
    let featured = evaluations
    let alsoUses: RecipeEvaluation[] = []
    if (attraction) {
      featured = []
      alsoUses = []
      for (const evaluation of evaluations) {
        const detection = attractionDetector.detectAttraction(evaluation, attraction, matcherData)
        if (!detection.presence) continue
        ;(detection.featuring ? featured : alsoUses).push(evaluation)
      }
    }
    return {
      recipes: matchingEngine.rankRecipes(featured).map(evaluation => this.cardFromEvaluation(evaluation)),
      alsoUses: strict ? [] : matchingEngine.rankRecipes(alsoUses).map(evaluation => this.cardFromEvaluation(evaluation)),
      pantryEmpty: false,
      fixtureMode: isFixtureMode(),
      offline,
      notice: offline ? OFFLINE_NOTICE : null,
      restrictionNotice,
      attraction,
      strict
    }
  }

  private cardFromEvaluation(evaluation: RecipeEvaluation): RecipeCard {
    const recipe = evaluation.recipe
    return {
      id: recipe.id,
      title: recipe.title,
      image: recipe.image ?? null,
      readyInMinutes: typeof recipe.readyInMinutes === 'number' && recipe.readyInMinutes > 0 ? recipe.readyInMinutes : null,
      category: evaluation.category,
      usedCount: evaluation.distinctPantryCount,
      matchPercent: evaluation.matchPercent,
      missingCount: evaluation.missingCount,
      quantitiesUnverified: evaluation.unverifiedRequiredCount > 0,
      missing: evaluation.missing.map(group => ({
        name: group.name,
        note: group.quantity.note ?? null
      })),
      verify: evaluation.uncertain.map(group => ({
        recipeName: group.name,
        pantryName: group.identity.pantryItem?.name ?? null
      })),
      substitutions: evaluation.substitutions.map(group => ({
        recipeName: group.name,
        pantryName: group.identity.pantryItem?.name ?? null,
        note: group.identity.note
      })),
      mealTypes: mealTypeClassifier.mealTypesOf(recipe)
    }
  }
}

export const recipeService = new RecipeService()
