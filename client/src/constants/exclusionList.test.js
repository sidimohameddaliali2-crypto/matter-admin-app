import { allergenMatchesAny, exclusionMatchesAny } from './exclusionList';

test.each([
  ['All Nuts', 'Almond Flour'], ['All Nuts', 'Roasted Cashews'],
  ['All Sea Food', 'Shrimp'], ['All Fish', 'Grilled Salmon'],
  ['Potato', 'Sweet Potato Mash'], ['All Seafood', 'Calamari'],
])('%s detects %s in recipe names', (exclusion, term) => {
  expect(exclusionMatchesAny(exclusion, [term])).toBe(true);
});

test.each(['All Seafood', 'All Sea Food'])('%s includes fish, shrimp and seafood tags', exclusion => {
  for (const term of ['Fish', 'All Fish', 'Smoked Mackerel', 'Anchovies', 'NILE PERCH', 'SHRIMPS', 'Prawns',
    'Seafood', 'Sea Food', 'Shellfish', 'Crustaceans', 'Molluscs', 'Oysters']) {
    expect(exclusionMatchesAny(exclusion, [term])).toBe(true);
  }
  expect(exclusionMatchesAny(exclusion, ['Chicken', 'Sea Salt', 'Seaweed'])).toBe(false);
});

test('the standalone Shrimp exclusion matches plural tags and stays specific', () => {
  expect(exclusionMatchesAny('Shrimp', ['SHRIMPS'])).toBe(true);
  expect(exclusionMatchesAny('Shrimp', ['All Fish', 'Seafood', 'Mackerel'])).toBe(false);
});

test.each(['Legumes', 'All Legumes'])('%s includes beans and other named legumes', exclusion => {
  for (const ingredient of ['LEGUMES', 'Kenya Beans', 'Black Bean Purée', 'Butter Beans', 'Chickpea Curry',
    'Split Peas', 'Lentils', 'Edamame', 'Tofu', 'Peanut Butter', 'Lupin Flour', 'Falafel', 'Hummus',
    'Bengal Gram Flour', 'No Legume-Free Option']) {
    expect(exclusionMatchesAny(exclusion, [ingredient])).toBe(true);
  }
  expect(exclusionMatchesAny(exclusion, ['Coffee Beans', 'Cocoa Beans', 'Vanilla Bean', 'Jelly Beans', 'Legume-free pasta', 'Rice'])).toBe(false);
  expect(exclusionMatchesAny(exclusion, ['Coffee Beans with Black Beans'])).toBe(true);
});

test('whole-word boundaries and explicit free labels prevent incorrect dietary warnings', () => {
  expect(exclusionMatchesAny('Egg', ['Eggplant'])).toBe(false);
  expect(exclusionMatchesAny('Pea', ['Peanut Butter'])).toBe(false);
  expect(exclusionMatchesAny('Gluten', ['Gluten Free Flour'])).toBe(false);
  expect(exclusionMatchesAny('Gluten-Free', ['Gluten Free Flour'])).toBe(false);
  expect(exclusionMatchesAny('Gluten-Free', ['Gluten'])).toBe(true);
});

test('allergy matching handles full ingredient names, plurals and declared category aliases', () => {
  expect(allergenMatchesAny('Milk', ['Whole Milk'])).toBe(true);
  expect(allergenMatchesAny('Milk', ['Dairy'])).toBe(true);
  expect(allergenMatchesAny('Eggs', ['Boiled Egg'])).toBe(true);
  expect(allergenMatchesAny('Nuts', ['Almond Flour'])).toBe(true);
  expect(allergenMatchesAny('Fish', ['Grilled Salmon'])).toBe(true);
  expect(allergenMatchesAny('Shellfish', ['Shrimp'])).toBe(true);
  expect(allergenMatchesAny('Fish', ['Shrimp'])).toBe(false);
  expect(allergenMatchesAny('Egg', ['Eggplant'])).toBe(false);
});

test.each([['Soya', 'Tofu'], ['Tree Nuts', 'Almond flour'], ['Crustaceans', 'SHRIMPS'],
  ['Sesame Seeds', 'Tahina'], ['Cereals Containing Gluten', 'Wheat flour'], ['Fish', 'Anchovies'],
  ['Shellfish', 'Clams'], ['Molluscs', 'Squid'], ['Gluten', 'Pasta'], ['Wheat', 'Durum Semolina'],
  ['Milk', 'Cooking cream'], ['Milk', 'Labneh'], ['Milk', 'Paneer'], ['Egg', 'Mayonnaise'], ['Peanuts', 'Groundnut Oil'],
  ['Sulphites', 'Sulfites'], ['Sulfites', 'Sodium metabisulphite']])('Matter label %s blocks %s', (allergy, ingredient) => {
  expect(allergenMatchesAny(allergy, [ingredient])).toBe(true);
});

test('the catalog gluten-free flour does not override a separate Gluten declaration', () => {
  expect(allergenMatchesAny('Gluten', ['Gluten Free Flour'])).toBe(false);
  expect(allergenMatchesAny('Gluten', ['Gluten Free Flour', 'Gluten'])).toBe(true);
});

test.each([['Soy', 'Soya meat'], ['Sesame', 'Tahina'], ['Gluten', 'Wheat flour'],
  ['Dairy', 'Butter'], ['Peanuts', 'Nuts']])('recorded %s blocks %s', (allergy, ingredient) => {
  expect(allergenMatchesAny(allergy, [ingredient])).toBe(true);
});

test('a specific plant butter is not the dairy ingredient butter', () => {
  expect(allergenMatchesAny('Dairy', ['Peanut butter'])).toBe(false);
  expect(allergenMatchesAny('Peanuts', ['Peanut butter'])).toBe(true);
  expect(allergenMatchesAny('Dairy', ['Coconut Milk', 'Cream Dory'])).toBe(false);
});

test('a Tree Nuts allergy distinguishes peanut-only ingredients from generic nut declarations', () => {
  expect(allergenMatchesAny('Tree Nuts', ['Peanuts', 'Peanut Butter'])).toBe(false);
  expect(allergenMatchesAny('Tree Nuts', ['Mixed Nuts'])).toBe(true);
});

test('a Wheat allergy distinguishes wheat from other gluten-containing grains', () => {
  expect(allergenMatchesAny('Wheat', ['Barley'])).toBe(false);
  expect(allergenMatchesAny('Gluten', ['Barley'])).toBe(true);
});

test('Raw Onion requires the full phrase while Onion remains a general exclusion', () => {
  for (const term of ['Onion', 'Cooked Onion', 'Caramelized Onion', 'Onion Sauce']) {
    expect(exclusionMatchesAny('Raw Onion', [term])).toBe(false);
  }
  for (const term of ['Raw Onion', 'RAW ONION', 'Salad with Raw Onion']) {
    expect(exclusionMatchesAny('Raw Onion', [term])).toBe(true);
  }
  expect(exclusionMatchesAny('Onion', ['Raw Onion'])).toBe(true);
  expect(allergenMatchesAny('Onion', ['Raw Onion'])).toBe(true);
});


test.each([['Milk', 'Butter'], ['Gluten', 'Wheat flour'], ['Soy', 'Tofu'], ['All Nuts', 'Brazil nuts']])('%s matches its ingredient %s', (allergy, ingredient) => {
  expect(allergenMatchesAny(allergy, [ingredient])).toBe(true);
});

test('milk category distinguishes named plant ingredients while respecting explicit declarations', () => {
  expect(allergenMatchesAny('Milk', ['Peanut butter', 'Coconut milk'])).toBe(false);
  expect(allergenMatchesAny('Milk', ['Coconut milk', 'Milk'])).toBe(true);
});


test.each(['Cream Dory', 'Butter beans'])('milk does not block the non-dairy ingredient %s', ingredient => {
  expect(allergenMatchesAny('Milk', [ingredient])).toBe(false);
  expect(allergenMatchesAny('Dairy', [ingredient, 'Milk'])).toBe(true);
});

test('tree nuts do not expand generic nut aliases back to peanuts', () => {
  expect(allergenMatchesAny('Tree nuts', ['Peanut butter'])).toBe(false);
  expect(allergenMatchesAny('Tree nuts', ['Almond flour'])).toBe(true);
  expect(allergenMatchesAny('All Nuts', ['Peanut butter'])).toBe(true);
});
