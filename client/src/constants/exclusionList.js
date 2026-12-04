export const EXCLUSION_LIST = [
  'All Sea Food',
  'Gluten Free Flour',
  'Parmesan Cheese',
  'Tandoori Spice',
  'Tortilla bread',
  'Vegan sausage',
  'Almond Milk',
  'Baby Carrot',
  'Baby Marrow',
  'Bean Noodles',
  'Beef Curry',
  'Black Grapes',
  'Boiled Egg',
  'Brown Sugar',
  'Brussels Sprouts',
  'Cheddar Cheese',
  'Cherry Tomato',
  'Coconut Milk',
  'Cooking cream',
  'Corn Flour',
  'Cream Dory',
  'Cube Beef',
  'Dragon Fruit',
  'Egg Noodles',
  'Feta cheese',
  'Green Beans',
  'Green Peas',
  'Kenya Beans',
  'Lollo Bionda',
  'Lollo Rosso',
  'Mash Potato',
  'Minced Beef',
  'Nile Perch',
  'Peanut Butter',
  'Pine Nuts',
  'Protein Powder',
  'Raw Onion',
  'Raw Tomato',
  'Red Meat',
  'Rice Noodles',
  'Risotto Rice',
  'Rock Melon',
  'Sea Bass',
  'Sea Bream',
  'Sesame Oil',
  'Snow Peas',
  'Sour cream',
  'Soy milk',
  'Soya meat',
  'Spring Onion',
  'Sweet Chili',
  'Sweet Potato',
  'Truffle Oil',
  'White Fish',
  'All Fish',
  'All Fruits',
  'All Nuts',
  'Baby corn',
  'Bok Choy',
  'Bulgur',
  'Almond',
  'Apple',
  'Apricot',
  'Asparagus',
  'Avacado',
  'Bacon',
  'Banana',
  'Basil',
  'Beans',
  'Beef',
  'Beetroot',
  'Blueberry',
  'Bread',
  'Broccoli',
  'Butter',
  'Butternut',
  'Cabbage',
  'Calamari',
  'Capsicum',
  'Carrot',
  'Cashew',
  'Cauliflower',
  'Cayenne',
  'Celery',
  'Chia',
  'Chicken',
  'Chickpeas',
  'Chili',
  'Cinnamon',
  'Cocoa',
  'Coconut',
  'Cod',
  'Coffee',
  'Coriander',
  'Corn',
  'Crab',
  'Cranberry',
  'Cucumber',
  'Cumin',
  'Dairy',
  'Dates',
  'Dill',
  'Edamame',
  'Egg',
  'Eggplant',
  'Fennel',
  'Ginger',
  'Gluten',
  'Grapes',
  'Honey',
  'Kale',
  'Ketchup',
  'Kimchi',
  'Kiwi',
  'Labneh',
  'Lamb',
  'Leeks',
  'Lemon',
  'Lentil',
  'Lettuce',
  'Mango',
  'Mayonnaise',
  'Meatloaf',
  'Milk',
  'Mushroom',
  'Mussel',
  'Mustard',
  'NA',
  'Nutmeg',
  'Nuts',
  'Oats',
  'Olives',
  'Orange',
  'Paneer',
  'Paprika',
  'Parsley',
  'Parsnip',
  'Pasta',
  'Peanuts',
  'Pineapple',
  'Pomegranate',
  'Potato',
  'Quinoa',
  'Radish',
  'Raisins',
  'Raspberry',
  'Rice',
  'Rosemary',
  'Saffron',
  'Salad',
  'Salmon',
  'Sausage',
  'Scallop',
  'Sesame',
  'Shrimp',
  'Soy',
  'Spicy',
  'Spinach',
  'Sprouts',
  'Strawberry',
  'Sugar',
  'Sumac',
  'Tabasco',
  'Tahina',
  'Tapioca',
  'Tofu',
  'Tortilla',
  'Tuna',
  'TURKEY',
  'Turmeric',
  'Vanilla',
  'Vinegar',
  'Walnut',
  'Yogurt',
  'Zaatar',
  'Zucchini',
];

export const groupExclusions = (rawString) => {
  if (!rawString) return [];

  const phraseMap = new Map(EXCLUSION_LIST.map((p) => [p.toLowerCase(), p]));

  const tokens = String(rawString)
    .split(/[,;|\n\r]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const result = [];
  let i = 0;

  while (i < tokens.length) {
    const direct = phraseMap.get(tokens[i].toLowerCase());
    if (direct) {
      result.push(direct);
      i++;
      continue;
    }

    let found = false;
    for (const phrase of EXCLUSION_LIST) {
      const words = phrase.split(' ');
      if (words.length < 2) continue;

      const slice = tokens.slice(i, i + words.length);
      if (
        slice.length === words.length &&
        slice.join(' ').toLowerCase() === phrase.toLowerCase()
      ) {
        result.push(phrase);
        i += words.length;
        found = true;
        break;
      }
    }

    if (!found) {
      result.push(tokens[i]);
      i++;
    }
  }

  return result;
};

export { EXCLUSION_GROUPS, exclusionMatchesTerm, allergenMatchesAny, exclusionMatchesAny } from './exclusionMatching/index.js';
