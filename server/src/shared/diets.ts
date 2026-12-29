export const DIET_FLAGS: Record<string, 'vegetarian' | 'vegan' | 'glutenFree' | 'dairyFree'> = {
  vegetarian: 'vegetarian',
  vegan: 'vegan',
  gluten_free: 'glutenFree',
  dairy_free: 'dairyFree'
}

export const ALLOWED_DIETS = Object.keys(DIET_FLAGS)