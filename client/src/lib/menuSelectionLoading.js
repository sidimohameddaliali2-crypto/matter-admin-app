import { enrichSelectionsWithNutrition } from './kitchenData';

export const loadMenuSelectionSummaries = async (api, menuId) => {
  const response = await api.get(`/menus/${menuId}/selections`, { params: { includeNames: 'true' }, timeout: 30000 });
  if (!response.data?.success) throw new Error(response.data?.message || 'Failed to load selections');
  return response.data.data || [];
};

export const loadMenuSelectionDetails = (api, customers) => enrichSelectionsWithNutrition(
  api, customers, { current: new Map() }, { extended: true }
);
