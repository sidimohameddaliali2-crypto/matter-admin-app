import { hasDatedMenuPlans, requiresDatedMenuCalendar, menuNutritionForDate, menuPlanDates, menuPlanOwnsDate, menuMealPlanFields } from '../services/menuPlanSchedule.js';
import { syncMenuSelectionBreakfastsToPartnerMenu } from '../services/partnerBreakfastMenuSync.js';
import express from 'express';
import kitchenMealEditsRouter from './kitchenMealEdits.js';
import crypto from 'crypto';
import mongoose from 'mongoose';
import Customer from '../models/Customer.js';
import { effectivePermissions } from '../models/User.js';
import Partner from '../models/Partner.js';
import MenuItem from '../models/MenuItem.js';
import { withCurrentKitchenQuantities } from '../services/kitchenQuantitySettings.js';
import KitchenBreakfastPreset from '../models/KitchenBreakfastPreset.js';
import KitchenSnackPreset from '../models/KitchenSnackPreset.js';
import { snackPresetUpdate } from '../services/kitchenSnackPresets.js';
import WeeklyMenu from '../models/WeeklyMenu.js';
import MenuSelectionRecord from '../models/MenuSelectionRecord.js';
import MenuSelectionArchive from '../models/MenuSelectionArchive.js';
import { excludeRecreatedArchivedAliases } from '../services/archivedMenuAliases.js';
import { protect } from '../middleware/auth.js';
import { isMatterCoreDoubleDay } from '../utils/matterCoreDelivery.js';
import { appendKitchenMeals, matchSavedKitchenInputs } from '../services/kitchenSelectionWrite.js';
import { kitchenDateUnavailable } from '../services/kitchenDeliveryEligibility.js';
import { reconcileCoreBreakfast } from '../services/kitchenBreakfastEntitlement.js';
import { reconcileCoreDoubleAddOns, reconcileCoreMainMeals } from '../services/kitchenCoreEntitlement.js';
import { toKitchenOption, kitchenAllergyAllows, kitchenConflictList, kitchenConflictFields, mergeKitchenMetadata, buildLegacyKitchenMainRotation, identifyKitchenMenuItem } from '../services/kitchenExclusions.js';
import { coreSnackPoolForSlot, missingCoreSnackSlots } from '../services/kitchenSnackSlots.js';
import { canUseFallbackSnacks, eligibleFallbackSnacks, fallbackSnackSelection, kitchenSnackConflicts, loadFallbackSnackOptions, loadFallbackSnackRecipes } from '../services/kitchenFallbackSnacks.js';
import { kitchenDietaryExclusions } from '../services/kitchenDietaryExclusions.js';
import { kitchenUpload } from '../services/kitchenUpload.js';
import { saveManagedMenu } from '../services/managedMenuSave.js';
import { ensureShortMenuToken, menuShareFilter, invalidateMenuShareCache } from '../services/menuShareLinks.js';
import { assertAssignmentMacros } from '../services/kitchenMacroValidation.js';
import { readKitchenState, beginKitchenState } from '../services/kitchenProductionSnapshot.js';
import { kitchenMenuDates } from '../services/kitchenMenuDates.js';
import { menuSelectionNames } from '../services/menuSelectionNames.js';
import { assertKitchenSelectionClosed, kitchenSelectionWindow, readKitchenSelectionWindow } from '../services/kitchenSelectionDeadline.js';
import { cacheGet, cacheSet, cacheDelete, cacheDeletePattern } from '../config/cache.js';
import { FIXED_SELECTION_DEADLINES } from '../config/selectionDeadlines.js';
import athleatService from '../services/athleatService.js';
import matterApiService, { describeMatterApiError } from '../services/matterApiService.js';
import supyService from '../services/supyService.js';
import { withKitchenPreparation, preparationHasFailures, kitchenPreparationFailure } from '../services/kitchenPreparation.js';
import { matterSelectionIdentity, matterSelectionFilter, matchesMatterSelectionRecord, normalizeMatterEmail } from '../services/matterKitchenIdentity.js';
import { resolveMenuAllergyProfile, withMenuAllergyProfiles } from '../services/menuAllergyProfileService.js';
import { reviewSavedKitchenAllergies } from '../services/kitchenAllergyReview.js';
import { validatedMenuSelections } from '../services/menuSelectionValidation.js';
import { reconcileMenuSkippedDays, restoredMenuSkipDates } from '../services/menuSkipReconciliation.js';
import { getMenuNonSelectors } from '../services/menuNonSelectors.js';
import { getPartnerKitchenOrders } from '../services/partnerKitchenOrders.js';
import { syncMenuSelectionMainMealsToPartnerMenu } from '../services/menuSelectionPartnerSync.js';
import { previewSkipPauses, applyConfirmedPauses, resolveSubscriptionContext, validateRequiredResumeDates, expandSaturdaySkips } from '../services/matterPauseResumeService.js';


const router = express.Router();
router.use('/:id/kitchen-customers/:customerId', protect, kitchenMealEditsRouter);

router.get('/kitchen-partner-orders', protect, (req, res, next) => {
  const permissions = effectivePermissions(req.user);
  if (!permissions.kitchen_list && !permissions.kitchen_counting) {
    return res.status(403).json({ success: false, message: 'Kitchen access is required.' });
  }
  next();
}, async (req, res) => {
  try { res.json({ success: true, data: await getPartnerKitchenOrders(req.query.date) }); }
  catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Partner kitchen orders could not be loaded.' }); }
});

const toDayKey = (value) => {
  if (!value) return '';
  const s = String(value);
  return s.length >= 10 ? s.slice(0, 10) : s;
};

const addDaysToDateKey = (dateKey, days) => {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const isWeekendKey = (dateKey) => {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const day = new Date(y, m - 1, d).getDay();
  return day === 0 || day === 6;
};
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const buildEmailRegex = (email) => {
  const cleaned = String(email || '').trim();
  return new RegExp(`^${escapeRegex(cleaned)}$`, 'i');
};

const isValidObjectId = (value) => mongoose.isValidObjectId(value);

const toMenuItemId = (value) => {
  const raw = (value && typeof value === 'object' && value._id) ? value._id : value;
  return raw === '' || raw === null || raw === undefined ? undefined : raw;
};

const buildMealName = (item = {}) => {
  const provided = String(item.mealName || '').trim();
  if (provided) return provided;

  const parts = [
    String(item.proteinSource || '').trim(),
    String(item.carbs || '').trim(),
    String(item.veg || '').trim(),
    String(item.sauce || '').trim()
  ].filter(Boolean);

  return parts.length ? parts.join(' | ') : '';
};

const normalizeBreakfastKey = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

const normalizeBreakfastPresetEntry = (raw = {}) => {
  return {
    breakfastName: String(raw.breakfastName || '').trim(),
    C: Number(raw.C ?? raw.carbs ?? 0) || 0,
    P: Number(raw.P ?? raw.protein ?? 0) || 0,
    F: Number(raw.F ?? raw.fats ?? 0) || 0,
    V: Number(raw.V ?? raw.vegWeight ?? 80) || 80,
    isLargeBreakfast: !!raw.isLargeBreakfast
  };
};

const parseKitchenBreakfastPreset = (menuDoc) => {
  const breakfastPreset = normalizeBreakfastPresetEntry(menuDoc?.breakfastPreset || menuDoc?.breakfastMacros || {});
  return {
    breakfastName: breakfastPreset.breakfastName,
    C: breakfastPreset.C,
    P: breakfastPreset.P,
    F: breakfastPreset.F,
    V: breakfastPreset.V,
    isLargeBreakfast: breakfastPreset.isLargeBreakfast
  };
};

const parseKitchenBreakfastPresetsByName = (menuDoc) => {
  const source = menuDoc?.breakfastPresetsByName;
  if (!source) return {};

  const pairs = source instanceof Map
    ? Array.from(source.entries())
    : Object.entries(source || {});

  return pairs.reduce((acc, [rawKey, rawValue]) => {
    const key = normalizeBreakfastKey(rawKey);
    if (!key) return acc;
    acc[key] = normalizeBreakfastPresetEntry(rawValue || {});
    return acc;
  }, {});
};

const normalizeSnackKey = normalizeBreakfastKey;

const normalizeSnackPresetEntry = (raw = {}) => ({
  snackName: String(raw.snackName || raw.name || '').trim(),
  C: Number(raw.C ?? raw.carbs ?? 0) || 0,
  P: Number(raw.P ?? raw.protein ?? 0) || 0,
  F: Number(raw.F ?? raw.fats ?? 0) || 0
});

const parseKitchenSnackPresetsByName = (doc) => {
  const source = doc?.presetsByName;
  if (!source) return {};

  const pairs = source instanceof Map
    ? Array.from(source.entries())
    : Object.entries(source || {});

  return pairs.reduce((acc, [rawKey, rawValue]) => {
    const key = normalizeSnackKey(rawKey);
    if (!key) return acc;
    acc[key] = normalizeSnackPresetEntry(rawValue || {});
    return acc;
  }, {});
};

const normalizeKitchenMacros = (rawMacros) => {
  if (!rawMacros) return { C: 0, P: 0, F: 0, calories: 0 };

  if (rawMacros.total) {
    return {
      C: Number(rawMacros.total.C) || 0,
      P: Number(rawMacros.total.P) || 0,
      F: Number(rawMacros.total.F) || 0,
      calories: Number(rawMacros.total.calories) || 0
    };
  }

  return {
    C: Number(rawMacros.C) || 0,
    P: Number(rawMacros.P) || 0,
    F: Number(rawMacros.F) || 0,
    calories: Number(rawMacros.calories) || 0
  };
};


router.get('/customers/:customerId/meal-profile', async (req, res) => {
  try {
    const { customerId } = req.params;
    const { email, menuId } = req.query;

    const resolvedEmail = String(email || (customerId.includes('@') ? customerId : '')).trim();

    console.log('=== GET meal-profile called ===');
    console.log('customerId:', customerId);
    console.log('email from query:', email);
    console.log('menuId from query:', menuId);

    const cacheKey = `customer:profile:${customerId}:${resolvedEmail}:${menuId || ''}`;
    if (menuId) {
      const cached = await cacheGet(cacheKey);
      if (cached) {
        return res.json({
          success: true,
          data: cached,
          cached: true
        });
      }
    }

    let customer = null;
    let matchedBy = resolvedEmail ? 'email' : null;
    if (resolvedEmail) {
      customer = await Customer.findOne({ email: buildEmailRegex(resolvedEmail) });
    }

    if (!customer) {
      customer = await Customer.findOne({ customerId });
      if (customer) matchedBy = 'customerId';
    }

    console.log('Customer found in DB:', customer ? 'YES' : 'NO');

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: 'Customer not found in database.'
      });
    }

    if (customer.partner) {
      await customer.populate('partner', 'businessName businessType menuSelectionEnabled');
    }

    let consolidatedMeals = [];
    let foundMenuSelectionRecord = false;

    if (menuId && resolvedEmail) {
      const record = await MenuSelectionRecord.findOne({
        weeklyMenuId: menuId,
        email: buildEmailRegex(resolvedEmail)
      });
      const manuallySelectedMeals = (record?.selectedMeals || []).filter((m) => !m.isAutoAssigned);

      if (record && manuallySelectedMeals.length > 0) {
        foundMenuSelectionRecord = true;
        consolidatedMeals = manuallySelectedMeals.map(m => ({
          date: m.date,
          mealType: m.mealType,
          menuItemId: m.menuItemId,
          mealName: m.mealName,
          description: m.description,
          slotNumber: m.slotNumber,
          proteinChoice: m.proteinChoice,
          vegChoice: m.vegChoice,
          carbChoice: m.carbChoice,
          sauceChoice: m.sauceChoice,
          quantity: m.quantity || 1
        }));
        console.log('Loaded', consolidatedMeals.length, 'selections from MenuSelectionRecord for menu', menuId);
      }
    }

    if (consolidatedMeals.length === 0) {
      let rawMeals = customer.selectedMeals || [];
      if (rawMeals.length > 0) {
        const consolidatedMap = new Map();
        rawMeals.forEach(meal => {
          const dateKey = meal.date ? meal.date.toISOString().split('T')[0] : '';
          const itemId = String(meal.menuItemId || '');
          const slotKey = Number(meal.slotNumber || 0);
          const mealNameKey = String(meal.mealName || '');
          const key = `${dateKey}-${itemId}-${slotKey}-${mealNameKey}`;
          if (consolidatedMap.has(key)) {
            const existing = consolidatedMap.get(key);
            existing.quantity = (existing.quantity || 1) + (meal.quantity || 1);
          } else {
            consolidatedMap.set(key, {
              date: meal.date,
              mealType: meal.mealType,
              menuItemId: meal.menuItemId,
              mealName: meal.mealName,
              description: meal.description,
              slotNumber: meal.slotNumber,
              proteinChoice: meal.proteinChoice,
              vegChoice: meal.vegChoice,
              carbChoice: meal.carbChoice,
              sauceChoice: meal.sauceChoice,
              quantity: meal.quantity || 1
            });
          }
        });
        consolidatedMeals = Array.from(consolidatedMap.values());

        if (consolidatedMeals.length !== customer.selectedMeals.length) {
          customer.selectedMeals = consolidatedMeals;
          await customer.save();
        }
      }
    }

    const returnData = {
      customerId: customer.customerId,
      email: customer.email,
      firstName: customer.firstName,
      lastName: customer.lastName,
      phone: customer.phone,
      partner: customer.partner || null,
      mealPerDay: customer.mealPerDay,
      unlimitedMeals: !!customer.unlimitedMeals,
      breakfastInclude: customer.breakfastInclude,
      mealSnack: customer.mealSnack,
      snackCount: customer.snackCount || 0,
      mealPlan: customer.mealPlan,
      mealExclusion: customer.mealExclusion,
      allergies: customer.allergies || [],
      athleatId: customer.athleatId,
      athleatSyncedAt: customer.athleatSyncedAt,
      selectedMeals: consolidatedMeals,
      macros: customer.macros || { C: 0, P: 0, F: 0 },
      currentWeekMenu: customer.currentWeekMenu,
      hasSubmittedForRequestedMenu: foundMenuSelectionRecord,
      lastMenuSelectionDate: customer.lastMenuSelectionDate,
      weekend: customer.weekend || false,
      hasFileMakerPreferences: !!(customer.mealPerDay > 1 || customer.mealPlan),
      matchedBy,
      note: null
    };

    if (menuId) {
      await cacheSet(cacheKey, returnData, 300);
    }

    return res.json({
      success: true,
      data: returnData
    });
  } catch (error) {
    console.error('Error in GET meal-profile:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/customers/:email/subscription-profile', async (req, res) => {
  try {
    const resolvedEmail = String(req.query.email || req.params.email || '').trim();
    const { menuId } = req.query;

    if (!resolvedEmail) {
      return res.status(400).json({ success: false, message: 'An email is required.' });
    }

    let nutrition;
    try {
      nutrition = await matterApiService.getKitchenNutrition({ email: resolvedEmail });
    } catch (matterError) {
      console.error('subscription-profile: Matter API lookup failed for', resolvedEmail, '-', matterError.message);
      return res.status(matterError.statusCode || 502).json({
        success: false,
        message: matterError.statusCode === 409 ? matterError.message : 'Unable to reach the subscription service right now. Please try again shortly.'
      });
    }

    if (!nutrition) {
      return res.status(404).json({
        success: false,
        message: 'We could not find an account under this email. Kindly contact customer service.'
      });
    }

    if (nutrition.replaces_subscription_id && isValidObjectId(menuId)) {
      const menu = await WeeklyMenu.findById(menuId).select('startDate').lean();
      if (menu?.startDate) nutrition = await matterApiService.withPriorKitchenSubscription(nutrition, toDateKey(menu.startDate));
    }
    const identity = matterSelectionIdentity(nutrition);
    const allergyProfile = await resolveMenuAllergyProfile(nutrition);
    const record = menuId ? await MenuSelectionRecord.findOne(matterSelectionFilter(menuId, nutrition)).lean() : null;
    await reconcileMenuSkippedDays(record, nutrition);
    const plansByDate = {};
    const deliveryDates = requiresDatedMenuCalendar(nutrition) ? menuPlanDates(nutrition) : nutrition.active_delivery_dates;
    for (const date of deliveryDates || []) {
      const plan = menuNutritionForDate(nutrition, date);
      const allergies = await resolveMenuAllergyProfile(plan);
      if (requiresDatedMenuCalendar(nutrition) && (!Number.isInteger(plan.meal_frequency) || plan.meal_frequency < 1)) throw Object.assign(new Error('Matter meal allowance is unavailable for this plan. Please retry.'), { statusCode: 409 });
      plansByDate[date] = { subscriptionId: String(plan.subscription_id), isUpcomingPlan: plan.is_upcoming_plan === true,
        mealPerDay: plan.meal_frequency, mealPlan: plan.plan_name,
        exclusionsAvailable: Array.isArray(plan.exclusions), mealExclusion: Array.isArray(plan.exclusions) ? plan.exclusions.join(', ') : null, ...allergies };
    }
    const consolidatedMeals = record?.selectedMeals || [];
    const savedSkippedDays = (record?.skippedDays || []).filter(day => !day.resumedAt);
    const foundMenuSelectionRecord = !!record;
    const matterMacros = nutrition.macros
      ? { C: nutrition.macros.carbohydrates || 0, P: nutrition.macros.protein || 0, F: nutrition.macros.fat || 0 }
      : { C: 0, P: 0, F: 0 };
    const [matterFirstName, ...matterLastNameParts] = String(nutrition.customer_name || '').trim().split(/\s+/).filter(Boolean);

    return res.json({
      success: true,
      data: {
        ...identity,
        email: identity.matterEmail,
        phone: nutrition.phone ?? null,
        subscriptionId: identity.matterSubscriptionId,
        mealPerDay: nutrition.meal_frequency ?? null,
        unlimitedMeals: false,
        breakfastInclude: nutrition.breakfast_included ?? null,
        mealSnack: (nutrition.snacks_per_day ?? 0) > 0,
        snackCount: nutrition.snacks_per_day ?? null,
        mealPlan: nutrition.plan_name ?? null,
        deliveryDates,
        plansByDate,
        upcomingPlanStartDate: nutrition.upcoming_plan?.starting_date || null,
        cycleEndDate: nutrition.cycle_end_date,
        exclusionsAvailable: Array.isArray(nutrition.exclusions),
        mealExclusion: Array.isArray(nutrition.exclusions) ? nutrition.exclusions.join(', ') : null,
        ...allergyProfile,
        partner: null,
        selectedMeals: consolidatedMeals,
        skippedDays: savedSkippedDays,
        restoredSkipDates: restoredMenuSkipDates(record, nutrition),
        macros: matterMacros,
        currentWeekMenu: record ? menuId : null,
        hasSubmittedForRequestedMenu: foundMenuSelectionRecord,
        lastMenuSelectionDate: record?.submittedAt || null,
        weekend: nutrition.weekend_enabled ?? false,
      }
    });
  } catch (error) {
    console.error('Error in GET subscription-profile:', error);
    return res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
});

router.get('/customers/:customerId/filemaker-layouts', async (req, res) => {
  try {
    const { customerId } = req.params;
    const { email } = req.query;

    const customer = await Customer.findOne({ customerId });
    const resolvedEmail = String(email || customer?.email || '').trim();

    if (!resolvedEmail) {
      return res.status(400).json({
        success: false,
        message: 'Email is required to fetch FileMaker layouts.'
      });
    }

    const parseFilemakerDate = (value) => {
      if (!value) return null;

      const raw = String(value).trim();
      if (!raw) return null;

      const direct = new Date(raw);
      if (!Number.isNaN(direct.getTime())) return direct;

      const mdY = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (mdY) {
        const month = Number(mdY[1]);
        const day = Number(mdY[2]);
        const year = Number(mdY[3]);
        const parsed = new Date(year, month - 1, day);
        if (!Number.isNaN(parsed.getTime())) return parsed;
      }

      return null;
    };

    const formatAsFilemakerDate = (date) => {
      const month = String(date.getMonth() + 1);
      const day = String(date.getDate());
      const year = String(date.getFullYear());
      return `${month}/${day}/${year}`;
    };

    const [customerLayout, leadLayout, orderLayout] = await Promise.all([
      athleatService.getCustomerRawByEmail(resolvedEmail),
      athleatService.getLeadRawByEmail(resolvedEmail),
      athleatService.getOrderRawByEmail(resolvedEmail)
    ]);

    const primaryCustomer = customerLayout[0] || null;
    const uuidCustomer = primaryCustomer?.fieldData?.uuid || '';

    const orderScheduleLayout = uuidCustomer
      ? await athleatService.getOrderScheduleRawByUUID(uuidCustomer)
      : [];

    const candidateDates = [];
    orderLayout.forEach((record) => {
      const fieldData = record?.fieldData || {};
      candidateDates.push(parseFilemakerDate(fieldData.dateStart));
      candidateDates.push(parseFilemakerDate(fieldData.dateEnd));
    });
    orderScheduleLayout.forEach((record) => {
      const fieldData = record?.fieldData || {};
      candidateDates.push(parseFilemakerDate(fieldData.date));
    });

    const validDates = candidateDates.filter(Boolean);
    let menuItemLayout = [];
    if (validDates.length > 0) {
      validDates.sort((a, b) => a.getTime() - b.getTime());
      const minDate = formatAsFilemakerDate(validDates[0]);
      const maxDate = formatAsFilemakerDate(validDates[validDates.length - 1]);
      menuItemLayout = await athleatService.getMenuItemsRaw(minDate, maxDate);
    }

    return res.json({
      success: true,
      data: {
        readOnly: true,
        note: 'Preview only. No customer/profile/FileMaker records are updated by this endpoint.',
        email: resolvedEmail,
        customerLayout,
        leadLayout,
        orderLayout,
        orderScheduleLayout,
        menuItemLayout,
        summary: {
          customerCount: customerLayout.length,
          leadCount: leadLayout.length,
          orderCount: orderLayout.length,
          orderScheduleCount: orderScheduleLayout.length,
          menuItemCount: menuItemLayout.length,
          uuidCustomer: uuidCustomer || null
        }
      }
    });
  } catch (error) {
    console.error('Error fetching FileMaker layouts:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch FileMaker layouts',
      error: error.message
    });
  }
});

router.post('/customers/:customerId/meal-profile', async (req, res) => {
  try {
    const { customerId } = req.params;
    const {
      email,
      mealPerDay,
      breakfastInclude,
      mealSnack,
      snackCount,
      mealPlan,
      mealExclusion,
      allergies,
      dietaryRestrictions,
      preferences,
      partner,
      unlimitedMeals,
      macros
    } = req.body;

    const updateFields = {};
    if (email !== undefined && email) updateFields.email = email;
    if (mealPerDay !== undefined) updateFields.mealPerDay = Number(mealPerDay);
    if (breakfastInclude !== undefined) updateFields.breakfastInclude = breakfastInclude;
    if (mealSnack !== undefined) updateFields.mealSnack = mealSnack;
    if (snackCount !== undefined) updateFields.snackCount = Number(snackCount) || 0;
    if (req.body.weekend !== undefined) updateFields.weekend = !!req.body.weekend;
    if (mealPlan !== undefined) updateFields.mealPlan = mealPlan;
    if (mealExclusion !== undefined) updateFields.mealExclusion = mealExclusion;
    if (allergies !== undefined) updateFields.allergies = allergies;
    if (dietaryRestrictions !== undefined) updateFields.dietaryRestrictions = dietaryRestrictions;
    if (preferences !== undefined) updateFields.preferences = preferences;
    if (macros !== undefined) updateFields.macros = macros;

    if (partner === '' || partner === null) {
      updateFields.partner = null;
    } else if (partner) {
      const linkedPartner = await Partner.findById(partner).select('menuSelectionEnabled presetMacros');
      if (!linkedPartner) {
        return res.status(400).json({ success: false, message: 'Partner not found' });
      }
      updateFields.partner = partner;
      if (linkedPartner.menuSelectionEnabled) {
        if (unlimitedMeals === undefined) updateFields.unlimitedMeals = true;
        if (macros === undefined) updateFields.macros = linkedPartner.presetMacros;
      }
    }
    if (unlimitedMeals !== undefined) updateFields.unlimitedMeals = !!unlimitedMeals;

    const customer = await Customer.findOneAndUpdate(
      { customerId },
      { $set: updateFields },
      { new: true, upsert: true, runValidators: true }
    );

    const emailVal = customer.email || '';
    const keysToDelete = [
      `customer:profile:${customerId}::`,
      `customer:profile:${customerId}:${emailVal}:`,
      `customer:profile:${emailVal}:${emailVal}:`,
    ];
    await Promise.all([
      cacheDeletePattern(`customer:profile:${customerId}:*`),
      cacheDeletePattern(`customer:profile:${emailVal}:*`),
      ...keysToDelete.map(k => cacheDelete(k).catch(() => {}))
    ]);

    res.json({
      success: true,
      message: 'Meal profile updated successfully',
      data: customer
    });
  } catch (error) {
    console.error('Error updating meal profile:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.get('/customers/:customerId/complete-profile', async (req, res) => {
  try {
    const { customerId } = req.params;
    const { email } = req.query;

    console.log('\n=== GET complete-profile called ===');
    console.log('customerId:', customerId);
    console.log('email:', email);

    let customer = await Customer.findOne({ customerId });

    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const emailToUse = email || customer.email;
    if (!emailToUse) {
      return res.json({
        customer: {
          customerId: customer.customerId,
          email: customer.email,
          firstName: customer.firstName,
          lastName: customer.lastName,
          phone: customer.phone
        },
        filemaked: null,
        note: 'No email found for this customer. Cannot fetch FileMaker profile.'
      });
    }

    return res.json({
      customer: {
        customerId: customer.customerId,
        email: customer.email,
        firstName: customer.firstName,
        lastName: customer.lastName,
        phone: customer.phone,
        athleatId: customer.athleatId,
        athleatSyncedAt: customer.athleatSyncedAt,
        uuid: customer.uuid
      },
      filemakeData: null,
      note: 'External FileMaker/Athleat API is disabled. Returning database profile only.'
    });
  } catch (error) {
    console.error('Error fetching complete profile:', error);
    res.status(500).json({ error: error.message });
  }
});

router.get('/customers/:customerId/filemaker-raw', async (req, res) => {
  try {
    const { customerId } = req.params;
    const { email, startDate, endDate } = req.query;

    console.log('\n=== GET filemaker-raw called ===');
    console.log('customerId:', customerId);
    console.log('email:', email);

    const customer = await Customer.findOne({ customerId });
    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    console.log('Customer found. email in DB:', customer.email);
    const emailToUse = email || customer.email;
    console.log('emailToUse:', emailToUse);
    
    if (!emailToUse) {
      return res.json({
        customer: {
          customerId: customer.customerId,
          email: customer.email
        },
        raw: null,
        note: 'No email found for this customer. Cannot fetch FileMaker data.'
      });
    }

    const uuidCustomer = customer.uuid || '';

    let startDateStr = startDate;
    let endDateStr = endDate;
    if (!startDateStr || !endDateStr) {
      const today = new Date();
      const end = new Date(today);
      end.setDate(end.getDate() + 30);
      startDateStr = `${today.getMonth() + 1}/${today.getDate()}/${today.getFullYear()}`;
      endDateStr = `${end.getMonth() + 1}/${end.getDate()}/${end.getFullYear()}`;
    }

    return res.json({
      customer: {
        customerId: customer.customerId,
        email: customer.email,
        uuid: uuidCustomer
      },
      dateRange: {
        startDate: startDateStr,
        endDate: endDateStr
      },
      raw: {
        customer: [],
        lead: [],
        order: [],
        schedule: []
      },
      note: 'External FileMaker/Athleat API is disabled.'
    });
  } catch (error) {
    console.error('Error fetching raw FileMaker data:', error);
    res.status(500).json({ error: error.message });
  }
});


router.get('/', protect, async (req, res) => {
  try {
    const { page = 1, limit = 10, isActive = 'true' } = req.query;

    const query = {};
    if (isActive !== 'all') {
      query.isActive = isActive === 'true' || isActive === true;
    }

    const menus = await WeeklyMenu.find(query)
      .populate('createdBy', 'profile.firstName profile.lastName')
      .sort({ startDate: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .exec();

    const total = await WeeklyMenu.countDocuments(query);

    const menuIds = menus.map((m) => m._id);
    const selectionAgg = menuIds.length > 0
      ? await MenuSelectionRecord.aggregate([
          { $match: { weeklyMenuId: { $in: menuIds } } },
          { $unwind: '$selectedMeals' },
          { $match: { 'selectedMeals.date': { $ne: null } } },
          {
            $group: {
              _id: { menuId: '$weeklyMenuId', date: '$selectedMeals.date' },
              count: { $sum: { $ifNull: ['$selectedMeals.quantity', 1] } }
            }
          }
        ])
      : [];
    const selectionsByMenuId = new Map();
    selectionAgg.forEach((row) => {
      const key = String(row._id.menuId);
      const list = selectionsByMenuId.get(key) || [];
      list.push({ date: row._id.date, count: row.count });
      selectionsByMenuId.set(key, list);
    });

    const menusWithSelections = menus.map((m) => ({
      ...m.toObject(),
      selectionsByDate: selectionsByMenuId.get(String(m._id)) || []
    }));

    res.json({
      success: true,
      data: menusWithSelections,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Error fetching menus:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.get('/kitchen-list', protect, async (req, res) => {
  try {
    const menus = await WeeklyMenu.find({ isActive: true })
      .select('title name startDate endDate selectionCount breakfastPreset breakfastMacros breakfastPresetsByName')
      .sort({ startDate: -1 })
      .lean();

    return res.json({
      success: true,
      data: menus.map((menu) => ({
        ...menu,
        breakfastPreset: parseKitchenBreakfastPreset(menu),
        breakfastPresetsByName: parseKitchenBreakfastPresetsByName(menu)
      }))
    });
  } catch (error) {
    console.error('Error fetching kitchen list menus:', error);
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.get('/kitchen-breakfast-presets', protect, async (req, res) => {
  try {
    const doc = await KitchenBreakfastPreset.findOne({ key: 'global' }).lean();

    return res.json({
      success: true,
      data: {
        breakfastPreset: parseKitchenBreakfastPreset(doc || {}),
        presetsByName: parseKitchenBreakfastPresetsByName({ breakfastPresetsByName: doc?.presetsByName })
      }
    });
  } catch (error) {
    console.error('Error fetching global breakfast presets:', error);
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.put('/kitchen-breakfast-presets', protect, async (req, res) => {
  try {
    const { presets = [], defaultPreset = null } = req.body || {};

    if (!Array.isArray(presets)) {
      return res.status(400).json({
        success: false,
        message: 'presets must be an array'
      });
    }

    const normalizedMap = presets.reduce((acc, row) => {
      const normalized = normalizeBreakfastPresetEntry(row || {});
      const key = normalizeBreakfastKey(normalized.breakfastName || row?.name || '');
      if (!key) return acc;
      acc[key] = normalized;
      return acc;
    }, {});

    const mapEntries = Object.values(normalizedMap);
    const resolvedDefault = normalizeBreakfastPresetEntry(defaultPreset || mapEntries[0] || {});

    const doc = await KitchenBreakfastPreset.findOneAndUpdate(
      { key: 'global' },
      {
        $set: {
          breakfastPreset: resolvedDefault,
          presetsByName: normalizedMap
        }
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();

    return res.json({
      success: true,
      data: {
        breakfastPreset: parseKitchenBreakfastPreset(doc || {}),
        presetsByName: parseKitchenBreakfastPresetsByName({ breakfastPresetsByName: doc?.presetsByName })
      }
    });
  } catch (error) {
    console.error('Error saving global breakfast presets:', error);
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.get('/kitchen-snack-presets', protect, async (req, res) => {
  try {
    const doc = await KitchenSnackPreset.findOne({ key: 'global' }).lean();
    return res.json({
      success: true,
      data: { presetsByName: parseKitchenSnackPresetsByName(doc || {}) }
    });
  } catch (error) {
    console.error('Error fetching global snack presets:', error);
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.get('/kitchen-fallback-snacks', protect, async (_req, res) => {
  try {
    const recipes = await loadFallbackSnackRecipes();
    return res.json({ success: true, data: recipes.map(({ name, mealName }) => ({ name, mealName })) });
  } catch (error) {
    console.error('Error reading fallback snack recipes:', error);
    return res.status(503).json({ success: false, message: 'Fallback snack recipes could not be verified.' });
  }
});

const saveKitchenSnackPresets = async (req, res) => {
  try {
    const update = snackPresetUpdate(req.body || {});

    const doc = await KitchenSnackPreset.findOneAndUpdate(
      { key: 'global' },
      update,
      { new: true, upsert: true, setDefaultsOnInsert: false }
    ).lean();

    return res.json({
      success: true,
      data: { presetsByName: parseKitchenSnackPresetsByName(doc || {}) }
    });
  } catch (error) {
    console.error('Error saving global snack presets:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message
    });
  }
};
router.put('/kitchen-snack-presets', protect, saveKitchenSnackPresets);
router.patch('/kitchen-snack-presets', protect, saveKitchenSnackPresets);

router.get('/:id/breakfast-presets', protect, async (req, res) => {
  try {
    const { id } = req.params;
    const menu = await WeeklyMenu.findById(id)
      .select('breakfastPreset breakfastMacros breakfastPresetsByName')
      .lean();

    if (!menu) {
      return res.status(404).json({
        success: false,
        message: 'Menu not found'
      });
    }

    return res.json({
      success: true,
      data: {
        breakfastPreset: parseKitchenBreakfastPreset(menu),
        presetsByName: parseKitchenBreakfastPresetsByName(menu)
      }
    });
  } catch (error) {
    console.error('Error fetching breakfast presets:', error);
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.put('/:id/breakfast-presets', protect, async (req, res) => {
  try {
    const { id } = req.params;
    const { presets = [], defaultPreset = null } = req.body || {};

    if (!Array.isArray(presets)) {
      return res.status(400).json({
        success: false,
        message: 'presets must be an array'
      });
    }

    const normalizedMap = presets.reduce((acc, row) => {
      const normalized = normalizeBreakfastPresetEntry(row || {});
      const key = normalizeBreakfastKey(normalized.breakfastName || row?.name || '');
      if (!key) return acc;
      acc[key] = normalized;
      return acc;
    }, {});

    const mapEntries = Object.values(normalizedMap);
    const resolvedDefault = normalizeBreakfastPresetEntry(
      defaultPreset || mapEntries[0] || {}
    );

    const menu = await WeeklyMenu.findByIdAndUpdate(
      id,
      {
        $set: {
          breakfastPreset: resolvedDefault,
          breakfastPresetsByName: normalizedMap
        }
      },
      { new: true }
    )
      .select('breakfastPreset breakfastPresetsByName')
      .lean();

    if (!menu) {
      return res.status(404).json({
        success: false,
        message: 'Menu not found'
      });
    }

    return res.json({
      success: true,
      data: {
        breakfastPreset: parseKitchenBreakfastPreset(menu),
        presetsByName: parseKitchenBreakfastPresetsByName(menu)
      }
    });
  } catch (error) {
    console.error('Error saving breakfast presets:', error);
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

const toDateKey = (value) => {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
};

const canonicalizeAssignCustomers = async (menuId, customers, matterInputs = [], { onlySnacks = false, date } = {}) => {
  if (!Array.isArray(customers) || !customers.length) return customers;
  const records = await MenuSelectionRecord.find({ weeklyMenuId: menuId }).select('email matterEmail matterCustomerId matterSubscriptionId').lean();
  const verified = await mapWithConcurrency(customers, 8, async (target) => {
    const record = records.find((record) => normalizeMatterEmail(record.email) === normalizeMatterEmail(target.email));
    const permanentId = target.matterCustomerId || record?.matterCustomerId;
    const source = matterInputs.find((input) => permanentId
      ? String(input.customer_id) === String(permanentId)
      : normalizeMatterEmail(input.customer_email) === normalizeMatterEmail(record?.matterEmail || target.email));
    const nutritionSource = source || await matterApiService.getKitchenNutrition({
      customerId: permanentId, email: record?.matterEmail || target.email,
      subscriptionId: record?.matterSubscriptionId || target.subscriptionId, date,
    });
    const nutrition = date ? menuNutritionForDate(nutritionSource, date) : nutritionSource;
    const identity = matterSelectionIdentity(nutrition);
    const exclusions = kitchenDietaryExclusions(nutrition);
    const unresolvedMeals = !onlySnacks && (!Number.isInteger(Number(nutrition.meal_frequency)) || Number(nutrition.meal_frequency) < 1
      || typeof nutrition.breakfast_included !== 'boolean');
    if (unresolvedMeals || nutrition.snacks_per_day == null
      || !Number.isInteger(Number(nutrition.snacks_per_day)) || Number(nutrition.snacks_per_day) < 0
      || !Array.isArray(exclusions)) throw new Error('Matter meal entitlements or exclusions are unresolved. Retry after checking Matter.');
    const existing = records.find((entry) => String(entry.matterCustomerId || '') === identity.matterCustomerId)
      || record;
    return { ...target, email: existing?.email || identity.matterEmail, ...identity,
      name: nutrition.customer_name, subscriptionId: identity.matterSubscriptionId,
      mealFrequency: nutrition.meal_frequency, breakfastIncluded: nutrition.breakfast_included,
      exclusions, nutrition,
    };
  });
  const profiles = withMenuAllergyProfiles(verified.map(customer => customer.nutrition));
  return verified.map((customer, index) => ({ ...customer, nutrition: profiles[index] }));
};

const splitIntolerances = (value) => String(value || '').split(/[,;|\n\r]/).map((s) => s.trim()).filter(Boolean);
const getMenuItemRotationByDate = async (menuDoc) => {
  const ids = (menuDoc?.meals || []).flatMap((m) => m.items || []);
  if (ids.length === 0) return {};
  const items = await MenuItem.find({ _id: { $in: ids } })
    .select('mealName mealType itemDate rotationCategory portionType intolerances')
    .lean();
  const byId = new Map(items.map((i) => [String(i._id), i]));
  const out = {};
  ids.forEach((id) => {
    const item = byId.get(String(id));
    const dateKey = item ? toDateKey(item.itemDate) : null;
    if (!dateKey) return;
    if (!out[dateKey]) out[dateKey] = { mainMeals: [], subMeals: [], breakfast: [] };
    const option = { name: item.mealName, type: item.portionType || '', exclusions: splitIntolerances(item.intolerances) };
    if (item.mealType === 'main' && item.rotationCategory === 'main') out[dateKey].mainMeals.push(option);
    else if (item.mealType === 'main' && item.rotationCategory === 'sub') out[dateKey].subMeals.push(option);
    else if (item.mealType === 'breakfast') out[dateKey].breakfast.push({ name: item.mealName, exclusions: option.exclusions });
  });
  return out;
};

const normalizeSnackPools = (value) => {
  if (Array.isArray(value)) return { first: value, second: [] };
  return { first: value?.first || [], second: value?.second || [] };
};

const mergeUploadedSnackPools = (menu, days) => {
  for (const day of days) {
    const dateKey = toDateKey(day?.date);
    if (!dateKey || !Array.isArray(day.items)) continue;

    const uploaded = day.items.filter((item) => item?.mealType === 'snack' && String(item.mealName || '').trim());
    if (uploaded.length === 0) continue;

    const current = normalizeSnackPools(menu.snackOptionsByDate.get(dateKey));
    const first = [...current.first];
    const second = [...current.second];
    const known = new Set([...first, ...second].map((opt) => String(opt.name).trim().toLowerCase()));

    for (const item of uploaded) {
      const name = String(item.mealName).trim();
      if (known.has(name.toLowerCase())) continue;
      known.add(name.toLowerCase());
      const exclusions = String(item.intolerances || '').split(/[,;|]/).map((e) => e.trim()).filter(Boolean);
      (first.length <= second.length ? first : second).push({ name, exclusions, C: 0, P: 0, F: 0 });
    }

    menu.snackOptionsByDate.set(dateKey, { first, second });
  }
};

router.get('/:id/snack-options', protect, async (req, res) => {
  try {
    const menu = await WeeklyMenu.findById(req.params.id).select('snackOptionsByDate').lean();
    if (!menu) {
      return res.status(404).json({ success: false, message: 'Menu not found' });
    }

    const optionsByDate = {};
    for (const [date, value] of Object.entries(menu.snackOptionsByDate || {})) {
      optionsByDate[date] = normalizeSnackPools(value);
    }

    res.json({ success: true, data: optionsByDate });
  } catch (error) {
    console.error('Error fetching snack options:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/:id/snack-options', protect, async (req, res) => {
  try {
    const { date, first, second, entries } = req.body || {};

    const normalizePool = (list) => (Array.isArray(list) ? list : [])
      .map((opt) => ({
        name: String(opt?.name || '').trim(),
        exclusions: Array.isArray(opt?.exclusions)
          ? opt.exclusions.map((e) => String(e).trim()).filter(Boolean)
          : String(opt?.exclusions || '').split(',').map((e) => e.trim()).filter(Boolean),
        C: Number(opt?.C) || 0,
        P: Number(opt?.P) || 0,
        F: Number(opt?.F) || 0
      }))
      .filter((opt) => opt.name);

    const menu = await WeeklyMenu.findById(req.params.id);
    if (!menu) {
      return res.status(404).json({ success: false, message: 'Menu not found' });
    }

    if (Array.isArray(entries) && entries.length > 0) {
      let appliedAny = false;
      for (const entry of entries) {
        const dateKey = toDateKey(entry?.date);
        if (!dateKey) continue;
        menu.snackOptionsByDate.set(dateKey, {
          first: normalizePool(entry?.first),
          second: normalizePool(entry?.second)
        });
        appliedAny = true;
      }
      if (!appliedAny) {
        return res.status(400).json({ success: false, message: 'No entry had a valid date' });
      }
    } else {
      const dateKey = toDateKey(date);
      if (!dateKey) {
        return res.status(400).json({ success: false, message: 'A valid date is required' });
      }
      menu.snackOptionsByDate.set(dateKey, {
        first: normalizePool(first),
        second: normalizePool(second)
      });
    }

    await menu.save();

    const optionsByDate = {};
    for (const [key, value] of menu.snackOptionsByDate.entries()) {
      optionsByDate[key] = normalizeSnackPools(value);
    }

    res.json({ success: true, data: optionsByDate });
  } catch (error) {
    console.error('Error saving snack options:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/:id/breakfast-options', protect, async (req, res) => {
  try {
    const menu = await WeeklyMenu.findById(req.params.id).select('breakfastOptionsByDate meals').lean();
    if (!menu) {
      return res.status(404).json({ success: false, message: 'Menu not found' });
    }

    const optionsByDate = {};
    for (const [date, options] of Object.entries(menu.breakfastOptionsByDate || {})) {
      optionsByDate[date] = options || [];
    }
    const derived = await getMenuItemRotationByDate(menu);
    for (const [date, value] of Object.entries(derived)) {
      if ((optionsByDate[date] || []).length === 0 && value.breakfast.length > 0) optionsByDate[date] = value.breakfast;
    }

    res.json({ success: true, data: optionsByDate });
  } catch (error) {
    console.error('Error fetching breakfast options:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/:id/breakfast-options', protect, async (req, res) => {
  try {
    const { date, options, entries } = req.body || {};

    const normalize = (list) => (Array.isArray(list) ? list : [])
      .map((opt) => ({
        name: String(opt?.name || '').trim(),
        exclusions: Array.isArray(opt?.exclusions)
          ? opt.exclusions.map((e) => String(e).trim()).filter(Boolean)
          : String(opt?.exclusions || '').split(',').map((e) => e.trim()).filter(Boolean)
      }))
      .filter((opt) => opt.name);

    const menu = await WeeklyMenu.findById(req.params.id);
    if (!menu) {
      return res.status(404).json({ success: false, message: 'Menu not found' });
    }

    if (Array.isArray(entries) && entries.length > 0) {
      let appliedAny = false;
      for (const entry of entries) {
        const dateKey = toDateKey(entry?.date);
        if (!dateKey) continue;
        menu.breakfastOptionsByDate.set(dateKey, normalize(entry?.options));
        appliedAny = true;
      }
      if (!appliedAny) {
        return res.status(400).json({ success: false, message: 'No entry had a valid date' });
      }
    } else {
      const dateKey = toDateKey(date);
      if (!dateKey) {
        return res.status(400).json({ success: false, message: 'A valid date is required' });
      }
      menu.breakfastOptionsByDate.set(dateKey, normalize(options));
    }

    await menu.save();
    const warnings = [];
    try { await syncMenuSelectionBreakfastsToPartnerMenu(menu); }
    catch (error) { console.error('Partner breakfast sync failed:', error.message); warnings.push('Breakfast options saved. Partner synchronization failed; save again to retry.'); }

    const optionsByDate = {};
    for (const [key, opts] of menu.breakfastOptionsByDate.entries()) {
      optionsByDate[key] = opts || [];
    }

    res.json({ success: true, data: optionsByDate, warnings });
  } catch (error) {
    console.error('Error saving breakfast options:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

const optionExcludedByCustomer = (option, customerExclusions) => {
  return kitchenConflictList(option, customerExclusions).length > 0;
};

const kitchenDishName = name => String(name || '').trim().toLowerCase();
const kitchenDishNames = option => [option.name, option.rotationName].map(kitchenDishName).filter(Boolean);
const sameKitchenDish = (option, existing) => {
  if (option._id && existing._id) {
    if (String(option._id) === String(existing._id)) return true;
    const differentProtein = option.assignmentProtein && existing.assignmentProtein && option.assignmentProtein !== existing.assignmentProtein;
    const differentRecipe = option.assignmentRecipeKey && existing.assignmentRecipeKey && option.assignmentRecipeKey !== existing.assignmentRecipeKey;
    const differentRestrictions = option.assignmentRestrictionKey && existing.assignmentRestrictionKey
      && option.assignmentRestrictionKey !== existing.assignmentRestrictionKey;
    if (differentProtein || differentRecipe || differentRestrictions) return false;
    const name = kitchenDishName(option.name);
    const sameSavedAlias = existing.historicalSelection && option.rotationName
      && kitchenDishName(option.rotationName) === kitchenDishName(existing.rotationName)
      && (!option.assignmentRecipeKey || !existing.assignmentRecipeKey || option.assignmentRecipeKey === existing.assignmentRecipeKey);
    return Boolean(name && name === kitchenDishName(existing.name))
      || Boolean(option.assignmentRecipeKey && option.assignmentRecipeKey === existing.assignmentRecipeKey) || Boolean(sameSavedAlias);
  }
  return kitchenDishNames(option).some(name => kitchenDishNames(existing).includes(name));
};
const sameKitchenRecipe = (option, existing) => option._id && existing._id
  ? String(option._id) === String(existing._id) : sameKitchenDish(option, existing);

const kitchenAssignedDishes = (meals, datedItems) => {
  const itemsById = new Map(datedItems.map(item => [String(item._id), item]));
  return meals.map(meal => {
    const ingredientSelection = meal.proteinChoice && /^meal\s+\d+\s*-\s*protein:/i.test(String(meal.mealName || '').trim());
    const id = meal.menuItemId?._id || meal.menuItemId;
    const datedItem = id && !ingredientSelection ? itemsById.get(String(id)) : null;
    return { _id: datedItem?._id, name: datedItem?.mealName || meal.mealName, rotationName: meal.mealName,
      assignmentRecipeKey: datedItem?.assignmentRecipeKey, assignmentProtein: datedItem?.assignmentProtein,
      assignmentRestrictionKey: datedItem?.assignmentRestrictionKey,
      historicalSelection: true, slotNumber: meal.slotNumber,
      quantity: Math.max(1, Math.floor(Number(meal.quantity) || 1)) };
  });
};

const savedCoreMealSlots = (meals, total) => {
  if (meals.some(meal => Number.isInteger(meal.slotNumber))) {
    const expanded = Array(total).fill(null);
    const fits = meals.every(meal => {
      const first = meal.slotNumber ?? (meal.quantity > 1 ? 0 : -1);
      if (!Number.isInteger(first) || first < 0 || first + meal.quantity > total) return false;
      for (let slot = first; slot < first + meal.quantity; slot += 1) {
        if (expanded[slot]) return false;
        expanded[slot] = meal;
      }
      return true;
    });
    if (fits) return expanded;
  }
  const slots = Array(total).fill(null);
  const rotationSize = total / 2;
  const unnumberedPair = rotationSize === 2 && meals.length === 1 && meals[0].quantity === 2 && meals[0].slotNumber == null;
  const hasRepeatPortions = unnumberedPair || meals.reduce((sum, meal) => sum + meal.quantity, 0) > rotationSize;
  const firstSlots = new Map();
  const usedPortions = new Map();
  for (const meal of meals) {
    const slot = meal.slotNumber;
    if (!Number.isInteger(slot) || slot < 0 || slot >= total || slots[slot]) continue;
    slots[slot] = meal;
    firstSlots.set(meal, slot);
    usedPortions.set(meal, 1);
  }
  for (const meal of meals) {
    if (firstSlots.has(meal)) continue;
    const slot = slots.indexOf(null);
    if (slot === -1) break;
    slots[slot] = meal;
    firstSlots.set(meal, slot);
    usedPortions.set(meal, 1);
  }
  for (const [meal, first] of firstSlots) {
    if (meal.slotNumber !== first) continue;
    for (let offset = 1; offset < meal.quantity && first + offset < total; offset += 1) {
      if (slots[first + offset]) continue;
      slots[first + offset] = meal;
      usedPortions.set(meal, usedPortions.get(meal) + 1);
    }
  }
  for (const meal of meals) {
    const repeatSlot = (firstSlots.get(meal) + rotationSize) % total;
    const firstUnplaced = usedPortions.get(meal);
    for (let portion = firstUnplaced; portion < meal.quantity; portion += 1) {
      const alternateRepeat = hasRepeatPortions && portion === firstUnplaced ? slots.indexOf(null, rotationSize) : -1;
      const slot = (hasRepeatPortions || repeatSlot < rotationSize) && !slots[repeatSlot] ? repeatSlot
        : alternateRepeat >= 0 ? alternateRepeat : slots.indexOf(null);
      if (slot === -1) break;
      slots[slot] = meal;
    }
  }
  return slots;
};

async function runAssignSnacks(menuId, { date, customers } = {}, { matterInputs = [], collectAllergyReviews = false } = {}) {
    if (Array.isArray(customers)) customers = await canonicalizeAssignCustomers(menuId, customers, matterInputs, { date });
    const scopedDateKey = date ? toDateKey(date) : null;
    const scopedEmails = Array.isArray(customers)
      ? new Set(customers.map((c) => String(c.email || '').trim().toLowerCase()).filter(Boolean))
      : null;
    const scopedNutrition = new Map((Array.isArray(customers) ? customers : [])
      .map(customer => [normalizeMatterEmail(customer.email), customer.nutrition]));

    const menu = await WeeklyMenu.findById(menuId).select('snackOptionsByDate meals selectionDeadlines').lean();
    if (!menu) {
      return { error: 'Menu not found', status: 404 };
    }
    if (scopedDateKey) assertKitchenSelectionClosed(menu, scopedDateKey);
    const snackOptionsByDate = menu.snackOptionsByDate || {};

    const allRecords = await MenuSelectionRecord.find({ weeklyMenuId: menuId });
    const records = scopedEmails
      ? allRecords.filter((r) => scopedEmails.has(String(r.email || '').trim().toLowerCase()))
      : allRecords;

    if (!scopedDateKey) for (const day of new Set(records.flatMap(record => (record.selectedMeals || []).filter(meal => meal.mealType !== 'snack').map(meal => toDateKey(meal.date))).filter(Boolean))) assertKitchenSelectionClosed(menu, day);

    const ingredientReads = new Map();
    const allergyOptionsByDate = new Map();
    const coreSnackBatches = new Map();
    let fallbackOptions;
    const verifiedInputs = await mapWithConcurrency(records, 8, async (record) => {
      const prepared = scopedNutrition.get(normalizeMatterEmail(record.email));
      const nutrition = prepared || matterInputs.find((input) => record.matterCustomerId
        ? String(input.customer_id) === String(record.matterCustomerId)

        : normalizeMatterEmail(input.customer_email) === normalizeMatterEmail(record.matterEmail || record.email))
        || await matterApiService.getKitchenNutrition({ customerId: record.matterCustomerId, email: record.matterEmail || record.email, subscriptionId: record.matterSubscriptionId, date: scopedDateKey });
      return scopedDateKey ? menuNutritionForDate(nutrition, scopedDateKey) : nutrition;
    });
    const nutritionByRecord = withMenuAllergyProfiles(verifiedInputs);
    const results = await mapWithConcurrency(records, 8, async (record, index) => {
      const stats = { assigned: 0, skippedNoSnacksNeeded: 0, skippedNoOptions: 0, datesWithNoOptions: [] };
      const subscriptionNutrition = nutritionByRecord[index];
      await reconcileMenuSkippedDays(record, subscriptionNutrition);

      const dateKeys = scopedDateKey
        ? [scopedDateKey]
        : Array.from(new Set(
            (record.selectedMeals || [])
              .filter((m) => m.mealType !== 'snack')
              .map((m) => toDateKey(m.date))
              .filter(Boolean)
          ));

      for (const dateKey of dateKeys) {
        const [nutrition] = withMenuAllergyProfiles([menuNutritionForDate(subscriptionNutrition, dateKey)]);
        if (!nutrition || nutrition.snacks_per_day == null || !Number.isFinite(Number(nutrition.snacks_per_day))) throw new Error('Snack entitlement is unresolved. Retry kitchen preparation.');
        const snacksPerDay = Number(nutrition.snacks_per_day);
        const core = String(nutrition.plan_name || '').trim().toLowerCase() === 'matter core';
        if (snacksPerDay <= 0) stats.skippedNoSnacksNeeded = 1;
        const sourceExclusions = kitchenDietaryExclusions(nutrition);
        const exclusions = (sourceExclusions || []).map(value => String(value).trim().toLowerCase()).filter(Boolean);

        if (await kitchenDateUnavailable(record, dateKey, nutrition)) continue;
        const hasCoreSnack = (record.selectedMeals || []).some(meal => meal.mealType === 'snack'
          && meal.coreDeliveryFoodDay && toDateKey(meal.date) === dateKey);
        if (core && (hasCoreSnack || (snacksPerDay > 0 && isMatterCoreDoubleDay(dateKey, nutrition.active_delivery_dates, nutrition.double_delivery_dates)))) {
          if (!coreSnackBatches.has(dateKey)) coreSnackBatches.set(dateKey, { customers: [], inputs: [] });
          const batch = coreSnackBatches.get(dateKey);
          batch.customers.push({ email: record.email, matterCustomerId: nutrition.customer_id });
          batch.inputs.push(nutrition);
          continue;
        }
        let dayRecord = record;
        if (hasCoreSnack) {
          dayRecord = await MenuSelectionRecord.findOne({ _id: record._id }).lean();
          if (!dayRecord || await kitchenDateUnavailable(dayRecord, dateKey, nutrition)) continue;
        }
        if (hasCoreSnack) dayRecord = await reconcileCoreDoubleAddOns(dayRecord, dateKey, nutrition, new Date(), { onlySnacks: true });
        if (!collectAllergyReviews) await reviewSavedKitchenAllergies(menuId, dateKey, dayRecord, nutrition, allergyOptionsByDate, 'snack');
        if (snacksPerDay <= 0) continue;
        const newSnacks = [];
        const existingSnackCount = (dayRecord.selectedMeals || []).filter(
          (m) => m.mealType === 'snack' && toDateKey(m.date) === dateKey
        ).length;
        const existingSnackPortions = (dayRecord.selectedMeals || []).filter((meal) => meal.mealType === 'snack' && toDateKey(meal.date) === dateKey).reduce((sum, meal) => sum + Math.max(1, Math.floor(Number(meal.quantity) || 1)), 0);
        const slotsNeeded = snacksPerDay - existingSnackPortions;
        if (slotsNeeded <= 0) continue;

        const rawPools = snackOptionsByDate[dateKey];
        const dayPools = Array.isArray(rawPools)
          ? { first: rawPools, second: [] }
          : { first: rawPools?.first || [], second: rawPools?.second || [] };
        if (!ingredientReads.has(dateKey)) ingredientReads.set(dateKey, MenuItem.find({
          _id: { $in: (menu.meals || []).flatMap(day => day.items || []) }, itemDate: new Date(dateKey), mealType: 'snack',
        }).lean().exec());
        const ingredients = await ingredientReads.get(dateKey);
        const eligible = option => kitchenAllergyAllows(option, nutrition.allergyProfile.allergies)
          && !kitchenSnackConflicts(option, exclusions).length;
        const snackRotation = [...dayPools.first, ...dayPools.second];
        const scheduled = {
          first: mergeKitchenMetadata(dayPools.first, ingredients, snackRotation),
          second: mergeKitchenMetadata(dayPools.second, ingredients, snackRotation),
        };
        const eligibleFirst = scheduled.first.filter(eligible);
        const eligibleSecond = scheduled.second.filter(eligible);
        const allergies = nutrition.allergyProfile.allergies;
        const fallback = !eligibleFirst.length && !eligibleSecond.length && nutrition.allergyProfile.allergiesAvailable
          && Array.isArray(sourceExclusions)
          && canUseFallbackSnacks(scheduled, exclusions, allergies)
          ? eligibleFallbackSnacks(await (fallbackOptions ||= loadFallbackSnackOptions()), scheduled, exclusions, allergies) : [];

        if (!eligibleFirst.length && !eligibleSecond.length && !fallback.length) {
          stats.skippedNoOptions += 1;
          stats.datesWithNoOptions.push(dateKey);
          continue;
        }

        for (let i = 0; i < slotsNeeded; i += 1) {
          const overallSlotIndex = existingSnackCount + i;
          const preferFirst = overallSlotIndex % 2 === 0;
          let pool = preferFirst ? eligibleFirst : eligibleSecond;
          if (pool.length === 0) pool = preferFirst ? eligibleSecond : eligibleFirst;
          const choice = fallback.length ? fallback[overallSlotIndex % fallback.length] : pool[Math.floor(Math.random() * pool.length)];
          newSnacks.push({
            date: new Date(dateKey),
            mealType: 'snack',
            mealName: choice.name,
            ...(choice.kitchenMenuItemId && { menuItemId: choice.kitchenMenuItemId }),
            quantity: 1,
            snackMacros: {
              C: (Number(choice.C) || 0) / snacksPerDay,
              P: (Number(choice.P) || 0) / snacksPerDay,
              F: (Number(choice.F) || 0) / snacksPerDay
            },
            ...(fallback.length && fallbackSnackSelection(choice)),
            isAutoAssigned: true
          });
        }

        if (newSnacks.length === 0) continue;

        newSnacks.forEach(meal => Object.assign(meal, menuMealPlanFields(menuNutritionForDate(nutrition, toDayKey(meal.date)))));
        await assertAssignmentMacros(newSnacks);
        const dayStart = new Date(dateKey);
        const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
        const writeResult = await MenuSelectionRecord.updateOne(
          {
            _id: record._id,
            $nor: [{ kitchenAutoHolds: { $elemMatch: { date: dateKey } } }],
            skippedDays: dayRecord.skippedDays || [],
            $expr: {
              $eq: [
                {
                  $size: {
                    $filter: {
                      input: { $ifNull: ['$selectedMeals', []] },
                      as: 'm',
                      cond: {
                        $and: [
                          { $eq: ['$$m.mealType', 'snack'] },
                          { $gte: ['$$m.date', dayStart] },
                          { $lt: ['$$m.date', dayEnd] }
                        ]
                      }
                    }
                  }
                },
                existingSnackCount
              ]
            }
          },
          { $push: { selectedMeals: { $each: newSnacks } } }
        );
        if (writeResult.modifiedCount > 0) stats.assigned += newSnacks.length;
      }

      return stats;
    });

    let assigned = results.reduce((sum, r) => sum + r.assigned, 0);
    const skippedNoSnacksNeeded = results.reduce((sum, r) => sum + r.skippedNoSnacksNeeded, 0);
    let skippedNoOptions = results.reduce((sum, r) => sum + r.skippedNoOptions, 0);
    const datesWithNoOptions = new Set(results.flatMap((r) => r.datesWithNoOptions));
    for (const [dateKey, batch] of coreSnackBatches) {
      const result = await runAssignMatterCoreMeals(menuId, dateKey, batch.customers, { onlySnacks: true, matterInputs: batch.inputs, collectAllergyReviews });
      if (result.error) return result;
      assigned += result.data.assignedSnacks;
      skippedNoOptions += result.data.skippedSnackNoOption;
      if (result.data.skippedSnackNoOption > 0) datesWithNoOptions.add(dateKey);
    }

    return {
      data: { assigned, skippedNoSnacksNeeded, skippedNoOptions, datesWithNoOptions: [...datesWithNoOptions].sort(), customersProcessed: records.length }
    };
}

router.post('/:id/assign-snacks', protect, async (req, res) => {
  try {
    const { date, customers } = req.body || {};
    const targets = Array.isArray(customers) ? customers.map(({ email, matterCustomerId, subscriptionId }) =>
      ({ email, matterCustomerId, subscriptionId })) : customers;
    const result = await runAssignSnacks(req.params.id, { date, customers: targets });
    if (result.error) {
      return res.status(result.status).json({ success: false, message: result.error });
    }
    return res.json({ success: true, data: result.data });
  } catch (error) {
    console.error('Error assigning snacks:', error);
    return res.status(error.statusCode || 500).json({ success: false, message: error.message, code: error.code, selectionWindow: error.selectionWindow });
  }
});

const mapWithConcurrency = async (items, limit, mapper) => {
  const results = new Array(items.length);
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await mapper(items[current], current);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};

async function runAssignMatterCoreMeals(menuId, dateKey, customers, { snackOnly = false, includeBreakfast = false, onlySnacks = false, matterInputs = [], collectAllergyReviews = false } = {}) {

  const menu = await WeeklyMenu.findById(menuId)
    .select('breakfastOptionsByDate snackOptionsByDate meals selectionDeadlines')
    .lean();
  if (!menu) {
    return { error: 'Menu not found', status: 404 };
  }
  assertKitchenSelectionClosed(menu, dateKey);
  customers = await canonicalizeAssignCustomers(menuId, customers, matterInputs, { onlySnacks, date: dateKey });

  const corePlanMenuItems = onlySnacks ? [] : (await MenuItem.find({
    _id: { $in: (menu.meals || []).flatMap((day) => (day.items || []).map((item) => item._id || item)) },
    itemDate: new Date(dateKey),
    mealType: 'main',
    usedForCorePlan: true
  }).lean()).map(identifyKitchenMenuItem);
  const mealList = corePlanMenuItems.map(toKitchenOption);
  let breakfastOptions = (menu.breakfastOptionsByDate || {})[dateKey] || [];
  if (!onlySnacks) {
    const dayBreakfastItems = await MenuItem.find({ _id: { $in: (menu.meals || []).flatMap((day) => (day.items || []).map((item) => item._id || item)) }, itemDate: new Date(dateKey), mealType: 'breakfast' }).sort({ _id: 1 }).lean();
    breakfastOptions = breakfastOptions.length ? mergeKitchenMetadata(breakfastOptions, dayBreakfastItems) : dayBreakfastItems.map(toKitchenOption);
  }
  const rawSnackPools = (menu.snackOptionsByDate || {})[dateKey];
  let snackPools = Array.isArray(rawSnackPools)
    ? { first: rawSnackPools, second: [] }
    : { first: rawSnackPools?.first || [], second: rawSnackPools?.second || [] };
  if (snackPools.first.length || snackPools.second.length) {
    const snackItems = await MenuItem.find({
      _id: { $in: (menu.meals || []).flatMap(day => day.items || []) },
      itemDate: new Date(dateKey), mealType: 'snack',
    }).lean();
    const snackRotation = [...snackPools.first, ...snackPools.second];
    snackPools = {
      first: mergeKitchenMetadata(snackPools.first, snackItems, snackRotation),
      second: mergeKitchenMetadata(snackPools.second, snackItems, snackRotation),
    };
  }

  const breakfastIncludeByEmail = new Map(customers.map((c) => [normalizeMatterEmail(c.email), c.breakfastIncluded]));

  const sortedCustomers = [...customers].sort(
    (a, b) => String(a.name || a.email || '').localeCompare(String(b.name || b.email || ''))
  );

  const snacksPerDayBySubscriptionId = new Map();
  const deliveryDatesBySubscriptionId = new Map();
  await mapWithConcurrency(
    sortedCustomers.filter((c) => c.subscriptionId),
    8,
    async (c) => {
      try {
        const nutrition = c.nutrition;
        if (!nutrition || nutrition.snacks_per_day == null || !Number.isFinite(Number(nutrition.snacks_per_day))) throw new Error('Unresolved snack entitlement');
        snacksPerDayBySubscriptionId.set(c.subscriptionId, Number(nutrition.snacks_per_day));
        deliveryDatesBySubscriptionId.set(c.subscriptionId, Array.isArray(nutrition.active_delivery_dates) ? nutrition.active_delivery_dates : null);
      } catch (err) {
        console.error(`Matter Core assignment: nutrition lookup failed for subscription ${c.subscriptionId}:`, err.message);
        throw new Error('Matter Core snack entitlement could not be verified. Retry preparation.');
      }
    }
  );

  let assignedMainMeals = 0;
  let skippedNoOption = 0;
  let assignedBreakfast = 0;
  let skippedBreakfastNoOption = 0;
  let assignedSnacks = 0;
  let skippedSnackNoOption = 0;
  let doubleDeliveryCustomers = 0;
  const allergyOptionsByDate = new Map();
  let fallbackOptions;

  for (const customer of sortedCustomers) {
    const email = String(customer.email || '').trim();
    if (!email) continue;

    let existingRecord = await MenuSelectionRecord.findOne({ weeklyMenuId: menuId, email }).lean();
    await reconcileMenuSkippedDays(existingRecord, customer.nutrition);
    if (await kitchenDateUnavailable(existingRecord, dateKey, customer.nutrition)) continue;
    if (!onlySnacks) {
      existingRecord = await reconcileCoreBreakfast(existingRecord, dateKey, customer.nutrition);
      existingRecord = await reconcileCoreMainMeals(existingRecord, dateKey, customer.nutrition);
    }
    existingRecord = await reconcileCoreDoubleAddOns(existingRecord, dateKey, customer.nutrition, new Date(), { onlySnacks });
    if (!collectAllergyReviews) await reviewSavedKitchenAllergies(menuId, dateKey, existingRecord, customer.nutrition, allergyOptionsByDate, onlySnacks ? 'snack' : undefined);
    const existingMainMeals = (existingRecord?.selectedMeals || []).filter(
      (m) => toDateKey(m.date) === dateKey && m.mealType === 'main'
    );
    const existingMainMealsCount = existingMainMeals.reduce((sum, meal) => sum + Math.max(1, Math.floor(Number(meal.quantity) || 1)), 0);
    const existingBreakfastCount = (existingRecord?.selectedMeals || [])
      .filter(meal => toDateKey(meal.date) === dateKey && meal.mealType === 'breakfast')
      .reduce((sum, meal) => sum + Math.max(1, Math.floor(Number(meal.quantity) || 1)), 0);
    const existingSnacks = (existingRecord?.selectedMeals || []).filter(
      (m) => m.mealType === 'snack' && toDateKey(m.date) === dateKey
    );

    const breakfastInclude = typeof customer.breakfastIncluded === 'boolean'
      ? customer.breakfastIncluded
      : (breakfastIncludeByEmail.get(email.toLowerCase()) || false);
    const mealFrequency = Math.max(1, Number(customer.mealFrequency) || 1);
    const isDoubleDay = isMatterCoreDoubleDay(dateKey, deliveryDatesBySubscriptionId.get(customer.subscriptionId), customer.nutrition.double_delivery_dates);
    if (isDoubleDay) doubleDeliveryCustomers += 1;
    const corePlan = String(customer.nutrition.plan_name || '').trim().toLowerCase() === 'matter core';
    const addOnMultiplier = corePlan && isDoubleDay ? 2 : 1;
    const totalNeeded = mealFrequency * (isDoubleDay ? 2 : 1);
    const slotsNeeded = totalNeeded - existingMainMealsCount;

    const newMeals = [];

    const exclusions = customer.exclusions || [];
    const allergyAllows = option => kitchenAllergyAllows(option, customer.nutrition.allergyProfile.allergies);
    const safeCoreMeals = mealList.filter(allergyAllows);
    const eligible = option => allergyAllows(option) && !optionExcludedByCustomer(option, exclusions);
    const eligibleCoreMeals = safeCoreMeals.filter(option => !optionExcludedByCustomer(option, exclusions));
    const coreChoices = eligibleCoreMeals.length ? eligibleCoreMeals : safeCoreMeals;

    if (!onlySnacks && (!snackOnly || isDoubleDay) && slotsNeeded > 0) {
      const assignedDishes = kitchenAssignedDishes(existingMainMeals, corePlanMenuItems);
      const unused = option => !assignedDishes.some(saved => sameKitchenDish(option, saved));
      const repeatsRotation = isDoubleDay && mealFrequency > 1;
      const rotatedCoreChoice = index => coreChoices[index % coreChoices.length];
      const savedSlots = repeatsRotation ? savedCoreMealSlots(assignedDishes, totalNeeded) : [];
      const positions = repeatsRotation ? savedSlots.flatMap((saved, index) => saved ? [] : [index])
        : Array.from({ length: slotsNeeded }, (_, index) => existingMainMealsCount + index);
      const savedRotationDish = saved => saved && (saved._id
        ? coreChoices.find(option => String(option._id) === String(saved._id))
        : coreChoices.find(option => sameKitchenDish(option, saved)));
      const resolvedRotation = savedSlots.slice(0, mealFrequency).map(savedRotationDish);
      const savedRepeats = savedSlots.slice(mealFrequency).map(savedRotationDish);
      const repeatDishes = savedSlots.slice(mealFrequency).filter(Boolean);
      const followsSmallPoolRotation = repeatsRotation && coreChoices.length > 0 && coreChoices.length < mealFrequency
        && savedSlots.some(Boolean) && savedSlots.every((saved, index) => !saved
          || sameKitchenRecipe(rotatedCoreChoice(index % mealFrequency), saved));
      const portionsOf = (dishes, option) => dishes.filter(dish => dish && sameKitchenRecipe(option, dish)).length;
      const savedQuantities = new Map();
      if (repeatsRotation) for (const saved of assignedDishes) {
        const option = savedRotationDish(saved);
        if (option) savedQuantities.set(option, (savedQuantities.get(option) || 0) + saved.quantity);
      }
      const unpairedDish = option => (savedQuantities.get(option) || 0) % 2 === 1;
      const unusedRecipes = coreChoices.filter(unused);
      const mergedWithoutSlots = assignedDishes.some(dish => dish.quantity > 1 && dish.slotNumber == null);
      const mergedFirstRotation = existingMainMealsCount === mealFrequency && mergedWithoutSlots && unusedRecipes.length
        && assignedDishes.every(dish => dish.slotNumber == null);
      const inferPairs = repeatsRotation && (existingMainMealsCount > mealFrequency || mergedFirstRotation);
      const outstanding = inferPairs ? coreChoices.filter(unpairedDish) : [];
      const openAfterPairs = positions.length - outstanding.length;
      if (inferPairs && mergedWithoutSlots
        && openAfterPairs >= 2 && openAfterPairs % 2 === 0 && unusedRecipes.length) {
        for (let index = 0; index < openAfterPairs / 2; index += 1) {
          const choice = unusedRecipes[index % unusedRecipes.length];
          outstanding.push(choice, choice);
        }
      }
      const smallPoolDeficits = [];
      if (repeatsRotation && coreChoices.length > 0 && coreChoices.length < mealFrequency
        && assignedDishes.length && assignedDishes.every(dish => dish.slotNumber == null)) {
        const targets = new Map();
        for (let index = 0; index < mealFrequency; index += 1) {
          const dish = rotatedCoreChoice(index);
          targets.set(dish, (targets.get(dish) || 0) + 2);
        }
        for (const [dish, target] of targets) {
          const saved = savedQuantities.get(dish) || 0;
          for (let count = saved; count < target; count += 1) smallPoolDeficits.push(dish);
        }
      }
      const savedRotationDeficits = [];
      if (repeatsRotation && resolvedRotation.every(Boolean) && savedSlots.slice(0, mealFrequency).every((saved, index) =>
        Number.isInteger(saved?.slotNumber) && index >= saved.slotNumber && index < saved.slotNumber + saved.quantity)) {
        for (const dish of new Set(resolvedRotation)) {
          const target = portionsOf(resolvedRotation, dish);
          for (let count = portionsOf(repeatDishes, dish); count < target; count += 1) savedRotationDeficits.push(dish);
        }
      }
      const useSavedRotation = savedRotationDeficits.length === positions.length;
      const useSmallPoolTargets = !useSavedRotation && smallPoolDeficits.length === positions.length;
      const unpaired = useSavedRotation ? savedRotationDeficits : useSmallPoolTargets ? smallPoolDeficits
        : outstanding.length === positions.length ? outstanding : [];
      const completeQuantityPlan = unpaired.length > 1;
      const usedSlots = new Set();
      for (const saved of assignedDishes) {
        if (saved.slotNumber == null && saved.quantity === 1) continue;
        const first = Number(saved.slotNumber) || 0;
        for (let offset = 0; offset < saved.quantity; offset += 1) usedSlots.add(first + offset);
      }
      for (const [additionIndex, position] of positions.entries()) {
        const rotationIndex = repeatsRotation ? position % mealFrequency : position;
        const firstRotation = !repeatsRotation || position < mealFrequency;
        let repeatChoice;
        let hasKnownCounterpart = false;
        if (!firstRotation) {
          const planned = resolvedRotation[rotationIndex];
          const firstSaved = savedSlots[rotationIndex];
          const unusedRepeat = option => !repeatDishes.some(dish => sameKitchenDish(option, dish));
          const needsRepeat = option => portionsOf(resolvedRotation, option) > portionsOf(repeatDishes, option);
          const preferredIndex = firstSaved?.quantity > 1 ? (existingMainMealsCount + additionIndex) % mealFrequency : rotationIndex;
          const preferred = rotatedCoreChoice(preferredIndex);
          hasKnownCounterpart = planned && needsRepeat(planned) && Number.isInteger(firstSaved?.slotNumber)
            && preferred && sameKitchenRecipe(preferred, planned);
          const isReserved = option => resolvedRotation.some((dish, index) => dish && !savedSlots[mealFrequency + index]
            && index !== rotationIndex && sameKitchenDish(option, dish));
          const availableRepeat = option => unusedRepeat(option) && !isReserved(option);
          repeatChoice = (planned && needsRepeat(planned) && planned)
            || resolvedRotation.find(dish => dish && needsRepeat(dish) && !isReserved(dish))
            || coreChoices.find(option => unpairedDish(option) && !isReserved(option))
            || coreChoices.find(availableRepeat)
            || resolvedRotation.find(dish => dish && needsRepeat(dish))
            || coreChoices.find(unusedRepeat) || planned;
        }
        let chosen = repeatChoice || rotatedCoreChoice(rotationIndex);
        if (!chosen) {
          skippedNoOption += 1;
          continue;
        }
        const counterpart = firstRotation && repeatsRotation ? savedRepeats[rotationIndex] : null;
        if (counterpart && (!unpaired.length || unpaired.includes(counterpart))
          && portionsOf(savedSlots.slice(0, mealFrequency), counterpart) < portionsOf(savedRepeats, counterpart)) {
          chosen = counterpart;
          hasKnownCounterpart = true;
        }
        if (hasKnownCounterpart && !completeQuantityPlan && unpaired.length && !unpaired.includes(chosen)) unpaired.length = 0;
        if (unpaired.length) {
          const legacyPosition = (existingMainMealsCount + additionIndex) % mealFrequency;
          const preferred = unpaired.indexOf(useSmallPoolTargets ? rotatedCoreChoice(legacyPosition) : chosen);
          [chosen] = unpaired.splice(preferred < 0 ? 0 : preferred, 1);
        } else if (firstRotation && repeatsRotation && eligibleCoreMeals.length && !hasKnownCounterpart && !followsSmallPoolRotation) {
          const unusedFirst = option => !savedSlots.slice(0, mealFrequency).some(dish => dish && sameKitchenDish(option, dish));
          const unreserved = option => unusedFirst(option) && !savedRepeats.some((dish, index) => dish
            && !savedSlots[index] && index !== rotationIndex && sameKitchenDish(option, dish));
          chosen = (unreserved(chosen) && chosen)
            || coreChoices.find(unreserved) || coreChoices.find(unusedFirst) || chosen;
        } else if (firstRotation && !repeatsRotation && eligibleCoreMeals.length && !unused(chosen)) {
          chosen = eligibleCoreMeals.find(unused) || chosen;
        }
        if (firstRotation && repeatsRotation) {
          savedSlots[position] = chosen;
          resolvedRotation[rotationIndex] = chosen;
        }
        if (!firstRotation) {
          repeatDishes.push(chosen);
          savedSlots[position] = chosen;
        }
        if (repeatsRotation) savedQuantities.set(chosen, (savedQuantities.get(chosen) || 0) + 1);
        assignedDishes.push(chosen);
        let slotNumber = position;
        while (usedSlots.has(slotNumber)) slotNumber = (slotNumber + 1) % totalNeeded;
        usedSlots.add(slotNumber);
        newMeals.push({
          date: new Date(dateKey),
          mealType: 'main',
          menuItemId: chosen._id,
          mealName: chosen.name,
          quantity: 1,
          slotNumber,
          ...kitchenConflictFields(chosen, exclusions),
          isAutoAssigned: true
        });
        assignedMainMeals += 1;
      }
    }

    const breakfastsNeeded = addOnMultiplier - existingBreakfastCount;
    if (!onlySnacks && (!snackOnly || includeBreakfast) && breakfastInclude && breakfastsNeeded > 0) {
      const choice = breakfastOptions.find(eligible);
      if (choice) {
        for (let index = existingBreakfastCount; index < addOnMultiplier; index++) {
          newMeals.push({
            date: new Date(dateKey),
            mealType: 'breakfast',
            mealName: choice.name,
            ...(choice.kitchenMenuItemId && { menuItemId: choice.kitchenMenuItemId }),
            quantity: 1,
            ...(addOnMultiplier === 2 && { slotNumber: index, coreDeliveryFoodDay: index + 1 }),
            isAutoAssigned: true
          });
        }
        assignedBreakfast += breakfastsNeeded;
      } else {
        skippedBreakfastNoOption += breakfastsNeeded;
      }
    }

    const snacksPerDay = customer.subscriptionId
      ? (snacksPerDayBySubscriptionId.get(customer.subscriptionId) || 0)
      : 0;
    const eligibleSnackPools = {
      first: snackPools.first.filter(option => allergyAllows(option) && !kitchenSnackConflicts(option, exclusions).length),
      second: snackPools.second.filter(option => allergyAllows(option) && !kitchenSnackConflicts(option, exclusions).length),
    };
    const poolForSlot = slot => {
      const preferred = coreSnackPoolForSlot(slot, snacksPerDay);
      const pool = eligibleSnackPools[preferred];
      return (onlySnacks || addOnMultiplier === 2) && !pool.length
        ? eligibleSnackPools[preferred === 'first' ? 'second' : 'first'] : pool;
    };
    const requiredSnacks = snacksPerDay * addOnMultiplier;
    let missingSnackSlots = missingCoreSnackSlots(existingSnacks, requiredSnacks, eligibleSnackPools, snackPools, snacksPerDay);
    const allergyProfile = customer.nutrition.allergyProfile;
    const fallback = missingSnackSlots.length > 0 && !eligibleSnackPools.first.length && !eligibleSnackPools.second.length
      && allergyProfile.allergiesAvailable
      && canUseFallbackSnacks(snackPools, exclusions, allergyProfile.allergies)
      ? eligibleFallbackSnacks(await (fallbackOptions ||= loadFallbackSnackOptions()), snackPools, exclusions, allergyProfile.allergies) : [];
    if (addOnMultiplier === 2 || existingSnacks.some(meal => meal.coreDeliveryFoodDay)) {
      const savedPortions = existingSnacks.reduce((sum, meal) => sum + Math.max(1, Math.floor(Number(meal.quantity) || 1)), 0);
      const stillNeeded = Math.max(0, requiredSnacks - savedPortions);
      const usable = missingSnackSlots.filter(slot => poolForSlot(slot).length);
      missingSnackSlots = [...usable, ...missingSnackSlots.filter(slot => !usable.includes(slot))].slice(0, stillNeeded);
    }
    if (missingSnackSlots.length > 0) {
      for (const overallSlotIndex of missingSnackSlots) {
        const pool = poolForSlot(overallSlotIndex);
        const choice = fallback.length ? fallback[(overallSlotIndex % snacksPerDay) % fallback.length]
          : onlySnacks ? pool[Math.floor(Math.random() * pool.length)] : pool[0];
        if (!choice) {
          skippedSnackNoOption += 1;
          continue;
        }
        newMeals.push({
          date: new Date(dateKey),
          mealType: 'snack',
          mealName: choice.name,
          ...(choice.kitchenMenuItemId && { menuItemId: choice.kitchenMenuItemId }),
          quantity: 1,
          slotNumber: overallSlotIndex,
          ...(addOnMultiplier === 2 && {
            coreDeliveryFoodDay: Math.floor(overallSlotIndex / snacksPerDay) + 1,
            coreDeliverySnackSlot: overallSlotIndex % snacksPerDay,
          }),
          snackMacros: {
            C: (Number(choice.C) || 0) / snacksPerDay,
            P: (Number(choice.P) || 0) / snacksPerDay,
            F: (Number(choice.F) || 0) / snacksPerDay
          },
          ...(fallback.length && fallbackSnackSelection(choice)),
          isAutoAssigned: true
        });
        assignedSnacks += 1;
      }
    }

    if (newMeals.length === 0) continue;

    newMeals.forEach(meal => Object.assign(meal, menuMealPlanFields(customer.nutrition)));
    await assertAssignmentMacros(newMeals);
    await appendKitchenMeals(menuId, email, existingRecord,
      {
        $setOnInsert: {
          weeklyMenuId: menuId,
          email,
          matterCustomerId: customer.matterCustomerId,
          matterEmail: customer.matterEmail,
          matterSubscriptionId: customer.matterSubscriptionId,
          customerId: customer.customerId ? String(customer.customerId) : undefined,
          firstName: customer.name || email
        },
        $push: { selectedMeals: { $each: newMeals } }
      }
    );
  }

  return {
    data: {
      assignedMainMeals,
      skippedNoOption,
      assignedBreakfast,
      skippedBreakfastNoOption,
      assignedSnacks,
      skippedSnackNoOption,
      doubleDeliveryCustomers,
      customersProcessed: sortedCustomers.length
    }
  };
}

router.post('/:id/assign-matter-core-meals', protect, async (req, res) => {
  try {
    const { date, customers } = req.body || {};
    const dateKey = toDateKey(date);
    if (!dateKey) {
      return res.status(400).json({ success: false, message: 'A valid date is required' });
    }
    if (!Array.isArray(customers) || customers.length === 0) {
      return res.status(400).json({ success: false, message: 'customers must be a non-empty array' });
    }

    const result = await runAssignMatterCoreMeals(req.params.id, dateKey, customers, { snackOnly: !!req.body?.snackOnly, includeBreakfast: !!req.body?.includeBreakfast });
    if (result.error) {
      return res.status(result.status).json({ success: false, message: result.error });
    }
    return res.json({ success: true, data: result.data });
  } catch (error) {
    console.error('Error assigning Matter Core meals:', error);
    return res.status(error.statusCode || 500).json({ success: false, message: error.message, code: error.code, selectionWindow: error.selectionWindow });
  }
});

async function runAutoPopulateMissing(menuId, dateKey, options) {
  const window = await readKitchenSelectionWindow(menuId, dateKey);
  if (!window.canAutoAssign) throw Object.assign(new Error(window.message), { statusCode: 409, code: 'KITCHEN_SELECTION_OPEN', selectionWindow: window });
  return withKitchenPreparation(`menu:${menuId}:${dateKey}`, () => populateMissingKitchenSelections(menuId, dateKey, options));
}

async function populateMissingKitchenSelections(menuId, dateKey, { freshInputs = false, collectAllergyReviews = false } = {}) {
  const cacheKey = `menu:${menuId}:autoPopulated:v7:${dateKey}`;
  const cached = freshInputs ? null : await cacheGet(cacheKey);
  if (cached && !freshInputs) return { data: cached, cached: true };

  const subscriptions = await matterApiService.findSubscriptionsWithDeliveryOnDate(dateKey, { includeKitchenInputs: true });
  if (subscriptions.length === 0) {
    const empty = {
      ...(freshInputs ? { kitchenInputs: [], kitchenRoster: [], rosterComplete: true } : {}),
      matterSubscriptionsChecked: 0,
      alreadyCovered: 0,
      newlyCreatedCustomers: 0,
      customersAssigned: 0,
      matterCoreCustomersAssigned: 0,
      snackOnlyCustomersAssigned: 0,
      matterCoreSnackOnlyCustomersAssigned: 0,
      assignedMainMeals: null,
      assignedSnacks: null,
      assignedSnacksOnly: null,
      assignedMatterCore: null,
      assignedMatterCoreSnacksOnly: null
    };
    await cacheSet(cacheKey, empty, 60);
    return { data: empty };
  }

  const existingRecords = await MenuSelectionRecord.find({ weeklyMenuId: menuId })
    .select('email legacyStorageEmail matterEmail matterCustomerId matterSubscriptionId selectedMeals skippedDays unpausedDays weeklyMenuId kitchenAutoHolds').lean();
  const matterInputs = withMenuAllergyProfiles(subscriptions.map(sub => sub.kitchen_inputs));
  const sourceOptions = { matterInputs, collectAllergyReviews };
  const roster = subscriptions.map(({ kitchen_inputs, ...subscription }) => subscription);
  let alreadyCovered = 0;
  const newlyCreatedCustomers = 0;
  const needsAssignment = [], needsMatterCoreAssignment = [], needsSnackOnly = [], needsMatterCoreSnackOnly = [];
  const allergyOptionsByDate = new Map();
  const reviewSaved = (record, nutrition) => collectAllergyReviews
    ? undefined : reviewSavedKitchenAllergies(menuId, dateKey, record, nutrition, allergyOptionsByDate);
  for (const nutrition of matterInputs) {
    const identity = matterSelectionIdentity(nutrition);
    const matches = existingRecords.filter(record => matchesMatterSelectionRecord(record, nutrition));
    if (matches.length > 1) throw new Error('Multiple saved selections match the same Matter customer. Resolve the duplicate selection before production.');
    let record = matches[0];
    await reconcileMenuSkippedDays(record, nutrition);
    const linkedSubscriptionId = nutrition.is_upcoming_plan && record?.matterSubscriptionId
      ? record.matterSubscriptionId : identity.matterSubscriptionId;
    if (record && (!record.matterCustomerId || record.matterEmail !== identity.matterEmail || record.matterSubscriptionId !== linkedSubscriptionId || normalizeMatterEmail(record.email) !== identity.matterEmail)) {
      const resolved = { ...identity, email: identity.matterEmail, matterSubscriptionId: linkedSubscriptionId,
        ...(normalizeMatterEmail(record.email) !== identity.matterEmail ? { legacyStorageEmail: record.legacyStorageEmail || record.email } : {}) };
      await MenuSelectionRecord.updateOne({ _id: record._id }, { $set: resolved });
      Object.assign(record, resolved);
    }
    if (await kitchenDateUnavailable(record, dateKey, nutrition)) {
      await reviewSaved(record, nutrition);
      continue;
    }
    record = await reconcileCoreBreakfast(record, dateKey, nutrition);
    record = await reconcileCoreMainMeals(record, dateKey, nutrition);
    record = await reconcileCoreDoubleAddOns(record, dateKey, nutrition);
    await reviewSaved(record, nutrition);
    const core = String(nutrition.plan_name || '').trim().toLowerCase() === 'matter core';
    const portions = (record?.selectedMeals || []).filter((meal) => toDateKey(meal.date) === dateKey && (core ? meal.mealType === 'main' : meal.mealType !== 'snack'))
      .reduce((sum, meal) => sum + Math.max(1, Math.floor(Number(meal.quantity) || 1)), 0);
    const item = { ...identity, email: record?.email || identity.matterEmail,
      name: nutrition.customer_name, subscriptionId: identity.matterSubscriptionId,
      mealFrequency: nutrition.meal_frequency, breakfastIncluded: nutrition.breakfast_included,
      exclusions: nutrition.exclusions || [], nutrition,
    };
    const required = Math.max(1, Number(nutrition.meal_frequency) || 1) * (core && isMatterCoreDoubleDay(dateKey, nutrition.active_delivery_dates, nutrition.double_delivery_dates) ? 2 : 1);
    if (portions >= required) {
      alreadyCovered++;
      (core ? needsMatterCoreSnackOnly : needsSnackOnly).push(item);
    } else (core ? needsMatterCoreAssignment : needsAssignment).push(item);
  }

  let assignedMainMeals = null;
  let assignedSnacks = null;
  if (needsAssignment.length > 0) {
    const mainResult = await runAssignMainMeals(menuId, dateKey, needsAssignment, sourceOptions);
    assignedMainMeals = mainResult.error ? { error: mainResult.error } : mainResult.data;

    const snackResult = await runAssignSnacks(menuId, {
      date: dateKey,
      customers: needsAssignment
    }, sourceOptions);
    assignedSnacks = snackResult.error ? { error: snackResult.error } : snackResult.data;
  }

  let assignedSnacksOnly = null;
  if (needsSnackOnly.length > 0) {
    const snackOnlyResult = await runAssignSnacks(menuId, {
      date: dateKey,
      customers: needsSnackOnly
    }, sourceOptions);
    assignedSnacksOnly = snackOnlyResult.error ? { error: snackOnlyResult.error } : snackOnlyResult.data;
  }

  let assignedMatterCore = null;
  if (needsMatterCoreAssignment.length > 0) {
    const matterCoreResult = await runAssignMatterCoreMeals(menuId, dateKey, needsMatterCoreAssignment, sourceOptions);
    assignedMatterCore = matterCoreResult.error ? { error: matterCoreResult.error } : matterCoreResult.data;
  }

  let assignedMatterCoreSnacksOnly = null;
  if (needsMatterCoreSnackOnly.length > 0) {
    const matterCoreSnackOnlyResult = await runAssignMatterCoreMeals(
      menuId,
      dateKey,
      needsMatterCoreSnackOnly,
      { ...sourceOptions, snackOnly: true, includeBreakfast: true }
    );
    assignedMatterCoreSnacksOnly = matterCoreSnackOnlyResult.error
      ? { error: matterCoreSnackOnlyResult.error }
      : matterCoreSnackOnlyResult.data;
  }

  const summary = {
    ...(freshInputs ? {
      kitchenInputs: matterInputs,
      kitchenRoster: roster,
      rosterComplete: true
    } : {}),
    matterSubscriptionsChecked: subscriptions.length,
    alreadyCovered,
    newlyCreatedCustomers,
    customersAssigned: needsAssignment.length,
    matterCoreCustomersAssigned: needsMatterCoreAssignment.length,
    snackOnlyCustomersAssigned: needsSnackOnly.length,
    matterCoreSnackOnlyCustomersAssigned: needsMatterCoreSnackOnly.length,
    assignedMainMeals,
    assignedSnacks,
    assignedSnacksOnly,
    assignedMatterCore,
    assignedMatterCoreSnacksOnly
  };

  if (preparationHasFailures(summary)) {
    await cacheDelete(cacheKey);
    const failure = kitchenPreparationFailure(summary, dateKey);
    if (collectAllergyReviews) return { data: summary, failure };
    throw failure;
  }
  const cachedSummary = { ...summary };
  delete cachedSummary.kitchenInputs;
  delete cachedSummary.kitchenRoster;
  delete cachedSummary.rosterComplete;
  await cacheSet(cacheKey, cachedSummary, 60);
  return { data: summary };
}

router.get('/:id/kitchen-state', protect, async (req, res) => {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') || toDateKey(req.query.date) !== req.query.date) return res.status(400).json({ success: false, message: 'Select a valid date.' });
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, ...await readKitchenState(req.params.id, req.query.date, req.query.job,
      { verifyAllergies: req.query.verifyAllergies === 'true' }) });
  } catch (error) { return res.status(error.statusCode || 503).json({ success: false, message: error.message, code: error.code, selectionWindow: error.selectionWindow }); }
});

router.post('/:id/kitchen-state', protect, async (req, res) => {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.body.date || '') || toDateKey(req.body.date) !== req.body.date) return res.status(400).json({ success: false, message: 'Select a valid date.' });
    const state = await beginKitchenState(req.params.id, req.body.date,
      () => runAutoPopulateMissing(req.params.id, req.body.date, { freshInputs: true, collectAllergyReviews: true }), { refresh: req.body.refresh === true });
    return res.status(state.state === 'running' ? 202 : 200).json({ success: true, ...state });
  } catch (error) { return res.status(error.statusCode || 503).json({ success: false, message: error.message, code: error.code, selectionWindow: error.selectionWindow }); }
});

router.post('/:id/kitchen-upload', protect, async (req, res) => {
  try { return res.json({ success: true, data: await kitchenUpload(req.params.id, req.body) }); }
  catch (error) { return res.status(error.statusCode || 503).json({ success: false, message: error.message }); }
});

router.post('/:id/auto-populate-missing', protect, async (req, res) => {
  try {
    const { date } = req.body || {};
    const dateKey = toDateKey(date);
    if (!dateKey) {
      return res.status(400).json({ success: false, message: 'A valid date is required' });
    }

    res.set('Cache-Control', 'no-store');
    const result = await runAutoPopulateMissing(req.params.id, dateKey, { freshInputs: req.body?.freshInputs === true });
    await cacheDeletePattern(`menu:${req.params.id}:selections:*`);
    return res.json({ success: true, preparation: 'completed', preparedAt: new Date().toISOString(), data: result.data, cached: !!result.cached });
  } catch (error) {
    console.error('Error auto-populating missing selections:', error);
    return res.status(error.statusCode || 500).json({ success: false, code: error.code, preparation: 'failed', message: error.message, selectionWindow: error.selectionWindow,
      ...(error.code === 'KITCHEN_ASSIGNMENT_INCOMPLETE' ? { failures: error.failures } : {}) });
  }
});

router.get('/:id/main-meal-options', protect, async (req, res) => {
  try {
    const menu = await WeeklyMenu.findById(req.params.id).select('mainMealOptionsByDate meals').lean();
    if (!menu) {
      return res.status(404).json({ success: false, message: 'Menu not found' });
    }

    const optionsByDate = {};
    for (const [date, value] of Object.entries(menu.mainMealOptionsByDate || {})) {
      optionsByDate[date] = { mainMeals: value?.mainMeals || [], subMeals: value?.subMeals || [] };
    }
    const derived = await getMenuItemRotationByDate(menu);
    for (const [date, value] of Object.entries(derived)) {
      if ((optionsByDate[date]?.mainMeals || []).length === 0 && value.mainMeals.length > 0) {
        optionsByDate[date] = { mainMeals: value.mainMeals, subMeals: value.subMeals };
      }
    }

    res.json({ success: true, data: optionsByDate });
  } catch (error) {
    console.error('Error fetching main meal options:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/:id/main-meal-options', protect, async (req, res) => {
  try {
    const { date, mainMeals, subMeals, entries } = req.body || {};

    const normalize = (list) => (Array.isArray(list) ? list : [])
      .map((opt) => ({
        name: String(opt?.name || '').trim(),
        type: ['chicken', 'beef', 'fish'].includes(opt?.type) ? opt.type : null,
        exclusions: Array.isArray(opt?.exclusions)
          ? opt.exclusions.map((e) => String(e).trim()).filter(Boolean)
          : String(opt?.exclusions || '').split(',').map((e) => e.trim()).filter(Boolean)
      }))
      .filter((opt) => opt.name && opt.type);

    const menu = await WeeklyMenu.findById(req.params.id);
    if (!menu) {
      return res.status(404).json({ success: false, message: 'Menu not found' });
    }

    if (Array.isArray(entries) && entries.length > 0) {
      let appliedAny = false;
      for (const entry of entries) {
        const dateKey = toDateKey(entry?.date);
        if (!dateKey) continue;
        menu.mainMealOptionsByDate.set(dateKey, {
          mainMeals: normalize(entry?.mainMeals).slice(0, 3),
          subMeals: normalize(entry?.subMeals)
        });
        appliedAny = true;
      }
      if (!appliedAny) {
        return res.status(400).json({ success: false, message: 'No entry had a valid date' });
      }
    } else {
      const dateKey = toDateKey(date);
      if (!dateKey) {
        return res.status(400).json({ success: false, message: 'A valid date is required' });
      }
      menu.mainMealOptionsByDate.set(dateKey, {
        mainMeals: normalize(mainMeals).slice(0, 3),
        subMeals: normalize(subMeals)
      });
    }

    await menu.save();

    const optionsByDate = {};
    for (const [key, value] of menu.mainMealOptionsByDate.entries()) {
      optionsByDate[key] = { mainMeals: value?.mainMeals || [], subMeals: value?.subMeals || [] };
    }

    res.json({ success: true, data: optionsByDate });
  } catch (error) {
    console.error('Error saving main meal options:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/:id/matter-core-meal-options', protect, async (req, res) => {
  try {
    const menu = await WeeklyMenu.findById(req.params.id).select('matterCoreMealOptionsByDate').lean();
    if (!menu) {
      return res.status(404).json({ success: false, message: 'Menu not found' });
    }

    const optionsByDate = {};
    for (const [date, value] of Object.entries(menu.matterCoreMealOptionsByDate || {})) {
      optionsByDate[date] = Array.isArray(value) ? value : [];
    }

    res.json({ success: true, data: optionsByDate });
  } catch (error) {
    console.error('Error fetching Matter Core meal options:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/:id/matter-core-meal-options', protect, async (req, res) => {
  try {
    const { date, meals, entries } = req.body || {};

    const normalize = (list) => (Array.isArray(list) ? list : [])
      .map((opt) => ({ name: String(opt?.name || '').trim() }))
      .filter((opt) => opt.name);

    const menu = await WeeklyMenu.findById(req.params.id);
    if (!menu) {
      return res.status(404).json({ success: false, message: 'Menu not found' });
    }

    if (Array.isArray(entries) && entries.length > 0) {
      let appliedAny = false;
      for (const entry of entries) {
        const dateKey = toDateKey(entry?.date);
        if (!dateKey) continue;
        menu.matterCoreMealOptionsByDate.set(dateKey, normalize(entry?.meals));
        appliedAny = true;
      }
      if (!appliedAny) {
        return res.status(400).json({ success: false, message: 'No entry had a valid date' });
      }
    } else {
      const dateKey = toDateKey(date);
      if (!dateKey) {
        return res.status(400).json({ success: false, message: 'A valid date is required' });
      }
      menu.matterCoreMealOptionsByDate.set(dateKey, normalize(meals));
    }

    await menu.save();

    const optionsByDate = {};
    for (const [key, value] of menu.matterCoreMealOptionsByDate.entries()) {
      optionsByDate[key] = value || [];
    }

    res.json({ success: true, data: optionsByDate });
  } catch (error) {
    console.error('Error saving Matter Core meal options:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

async function runAssignMainMeals(menuId, dateKey, customers, { matterInputs = [], collectAllergyReviews = false } = {}) {

    const menu = await WeeklyMenu.findById(menuId)
      .select('mainMealOptionsByDate breakfastOptionsByDate meals selectionDeadlines')
      .lean();
    if (!menu) {
      return { error: 'Menu not found', status: 404 };
    }
    assertKitchenSelectionClosed(menu, dateKey);
    customers = await canonicalizeAssignCustomers(menuId, customers, matterInputs, { date: dateKey });

    const allowedItemIds = (menu.meals || []).flatMap((day) => (day.items || []).map((item) => item._id || item));
    const dayMenuItems = (await MenuItem.find({
      _id: { $in: allowedItemIds },
      itemDate: new Date(dateKey),
      mealType: 'main',
    }).lean()).map(identifyKitchenMenuItem);
    let mainMeals = dayMenuItems.filter((i) => i.rotationCategory === 'main').map(toKitchenOption);
    let subMeals = dayMenuItems.filter((i) => i.rotationCategory === 'sub').map(toKitchenOption);

    if (mainMeals.length === 0) {
      const legacy = buildLegacyKitchenMainRotation(menu.mainMealOptionsByDate?.[dateKey], dayMenuItems);
      mainMeals = legacy.mains;
      subMeals = legacy.subs;
    }

    let breakfastOptions = (menu.breakfastOptionsByDate || {})[dateKey] || [];
    {
      const dayBreakfastItems = await MenuItem.find({ _id: { $in: allowedItemIds }, itemDate: new Date(dateKey), mealType: 'breakfast' }).lean();
      breakfastOptions = breakfastOptions.length ? mergeKitchenMetadata(breakfastOptions, dayBreakfastItems) : dayBreakfastItems.map(toKitchenOption);
    }

    if (!mainMeals.length) {
      return { error: 'No main meals configured for this date', status: 400 };
    }

    const breakfastIncludeByEmail = new Map(customers.map((c) => [normalizeMatterEmail(c.email), c.breakfastIncluded]));

    const sortedCustomers = [...customers].sort(
      (a, b) => String(a.name || a.email || '').localeCompare(String(b.name || b.email || ''))
    );

    const MAIN_MEAL_TYPE_ORDER = ['chicken', 'beef', 'fish'];

    let assigned = 0;
    let skippedNoOption = 0;
    let skippedAlreadyAssigned = 0;
    let repeatedDish = 0;
    let assignedWithExclusionConflict = 0;
    const skippedCustomers = new Set();
    let assignedBreakfast = 0;
    let skippedBreakfastNoOption = 0;
    let substitutedBreakfastWithMain = 0;
    const allergyOptionsByDate = new Map();

    for (const customer of sortedCustomers) {
      const email = String(customer.email || '').trim();
      if (!email) continue;

      const existingRecord = await MenuSelectionRecord.findOne({ weeklyMenuId: menuId, email }).lean();
      await reconcileMenuSkippedDays(existingRecord, customer.nutrition);
      if (await kitchenDateUnavailable(existingRecord, dateKey, customer.nutrition)) continue;
      if (!collectAllergyReviews) await reviewSavedKitchenAllergies(menuId, dateKey, existingRecord, customer.nutrition, allergyOptionsByDate);
      const existingMainMeals = (existingRecord?.selectedMeals || []).filter(
        (m) => toDateKey(m.date) === dateKey && m.mealType === 'main'
      );
      const existingMainMealsCount = existingMainMeals.reduce((sum, meal) => sum + Math.max(1, Math.floor(Number(meal.quantity) || 1)), 0);
      const hasBreakfastAlready = (existingRecord?.selectedMeals || []).some(
        (m) => toDateKey(m.date) === dateKey && m.mealType === 'breakfast'
      );

      const customerExclusions = (customer.exclusions || []).map((e) => String(e).toLowerCase().trim());
      const allergyAllows = option => kitchenAllergyAllows(option, customer.nutrition.allergyProfile.allergies);
      const safeMains = mainMeals.filter(allergyAllows);
      const safeSubs = subMeals.filter(allergyAllows);

      const breakfastInclude = typeof customer.breakfastIncluded === 'boolean'
        ? customer.breakfastIncluded
        : (breakfastIncludeByEmail.get(email.toLowerCase()) || false);
      const eligibleBreakfasts = breakfastOptions.filter(option => allergyAllows(option) && !optionExcludedByCustomer(option, customerExclusions));
      const breakfastCoversASlot = breakfastInclude && (hasBreakfastAlready || eligibleBreakfasts.length > 0);
      const baseMealFrequency = Math.max(1, Number(customer.mealFrequency) || 1);
      const totalNeeded = Math.max(0, baseMealFrequency - (breakfastCoversASlot ? 1 : 0));
      const slotsNeeded = totalNeeded - existingMainMealsCount;

      const assignedMeals = [];

      const assignedDishesToday = kitchenAssignedDishes(existingMainMeals, dayMenuItems);

      if (slotsNeeded > 0) {
        const typesForSlots = [];
        for (let slot = 0; slot < slotsNeeded; slot += 1) {
          typesForSlots.push(MAIN_MEAL_TYPE_ORDER[slot % MAIN_MEAL_TYPE_ORDER.length]);
        }

        typesForSlots.forEach((type) => {
          let chosen = null;
          const isEligible = (opt) => !optionExcludedByCustomer(opt, customerExclusions)
            && !assignedDishesToday.some(existing => sameKitchenDish(opt, existing));

          const startIndex = MAIN_MEAL_TYPE_ORDER.indexOf(type);
          for (let offset = 0; offset < MAIN_MEAL_TYPE_ORDER.length && !chosen; offset += 1) {
            const tryType = MAIN_MEAL_TYPE_ORDER[(startIndex + offset) % MAIN_MEAL_TYPE_ORDER.length];
            chosen = safeMains.find((m) => m.type === tryType && isEligible(m))
              || safeSubs.find((s) => s.type === tryType && isEligible(s))
              || null;
          }

          if (!chosen) {
            for (let offset = 0; offset < MAIN_MEAL_TYPE_ORDER.length && !chosen; offset += 1) {
              const tryType = MAIN_MEAL_TYPE_ORDER[(startIndex + offset) % MAIN_MEAL_TYPE_ORDER.length];
              chosen = safeMains.find((m) => m.type === tryType && !optionExcludedByCustomer(m, customerExclusions))
                || safeSubs.find((s) => s.type === tryType && !optionExcludedByCustomer(s, customerExclusions))
                || null;
            }
            if (chosen) repeatedDish += 1;
          }

          if (!chosen) {
            const conflictsFor = (opt) => {
              return kitchenConflictList(opt, customerExclusions);
            };
            let best = null;
            for (let offset = 0; offset < MAIN_MEAL_TYPE_ORDER.length; offset += 1) {
              const tryType = MAIN_MEAL_TYPE_ORDER[(startIndex + offset) % MAIN_MEAL_TYPE_ORDER.length];
              [...safeMains, ...safeSubs]
                .filter((opt) => opt.type === tryType)
                .forEach((opt) => {
                  const conflicts = conflictsFor(opt);
                  if (!best || conflicts.length < best.conflicts.length) best = { opt, conflicts };
                });
            }
            if (best) {
              chosen = best.opt;
              assignedWithExclusionConflict += 1;
            }
          }

          if (chosen) {
            assignedDishesToday.push(chosen);
            assignedMeals.push(chosen);
            assigned += 1;
          } else {
            skippedNoOption += 1;
            skippedCustomers.add(customer.name || email);
          }
        });
      } else {
        skippedAlreadyAssigned += 1;
      }

      const newMeals = assignedMeals.map((meal, index) => ({
        date: new Date(dateKey),
        mealType: 'main',
        menuItemId: meal.kitchenMenuItemId || undefined,
        mealName: meal.rotationName || meal.name,
        manualProteinType: meal.type,
        quantity: 1,
        slotNumber: existingMainMealsCount + index,
        ...kitchenConflictFields(meal, customerExclusions),
        isAutoAssigned: true
      }));

      if (breakfastInclude && !hasBreakfastAlready) {
        if (eligibleBreakfasts.length > 0) {
          const choice = eligibleBreakfasts[Math.floor(Math.random() * eligibleBreakfasts.length)];
          newMeals.push({
            date: new Date(dateKey),
            mealType: 'breakfast',
            mealName: choice.name,
            ...(choice.kitchenMenuItemId && { menuItemId: choice.kitchenMenuItemId }),
            quantity: 1,
            isAutoAssigned: true
          });
          assignedBreakfast += 1;
        } else {
          if (existingMainMealsCount + assignedMeals.length >= baseMealFrequency) substitutedBreakfastWithMain += 1;
          else skippedBreakfastNoOption += 1;
        }
      }

      if (newMeals.length === 0) continue;

      newMeals.forEach(meal => Object.assign(meal, menuMealPlanFields(customer.nutrition)));
      await assertAssignmentMacros(newMeals);
      await appendKitchenMeals(menuId, email, existingRecord,
        {
          $setOnInsert: {
            weeklyMenuId: menuId,
            email,
            matterCustomerId: customer.matterCustomerId,
          matterEmail: customer.matterEmail,
          matterSubscriptionId: customer.matterSubscriptionId,
            customerId: customer.customerId ? String(customer.customerId) : undefined,
            firstName: customer.name || email
          },
          $push: { selectedMeals: { $each: newMeals } }
        }
      );
    }

    return {
      data: {
        assigned,
        skippedNoOption,
        skippedAlreadyAssigned,
        repeatedDish,
        assignedWithExclusionConflict,
        skippedCustomers: Array.from(skippedCustomers),
        assignedBreakfast,
        skippedBreakfastNoOption,
        substitutedBreakfastWithMain,
        customersProcessed: sortedCustomers.length
      }
    };
}

router.get('/kitchen-partners', protect, async (req, res) => {
  try {
    const partners = await Partner.find({})
      .select('businessName businessType')
      .sort({ businessName: 1 })
      .lean();
    return res.json({ success: true, data: partners });
  } catch (error) {
    console.error('Error listing kitchen partners:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/kitchen-partners/:partnerId/members', protect, async (_req, res) => res.status(409).json({ success: false, message: 'This legacy workflow used Internal customer records. Kitchen customers must be verified in Matter.' }));

router.get('/:id/kitchen-components', protect, async (req, res) => {
  try {
    const date = toDateKey(req.query.date);
    if (!date) return res.status(400).json({ success: false, message: 'A valid date is required' });
    const menu = await WeeklyMenu.findById(req.params.id).select('meals').lean();
    if (!menu) return res.status(404).json({ success: false, message: 'Menu not found' });
    const items = await MenuItem.find({
      _id: { $in: (menu.meals || []).flatMap(day => day.items || []) }, itemDate: new Date(date),
    }).select('mealName mealType proteinSource carbs veg sauce garnish category portionType rotationCategory ingredients cycleMeal.id cycleMeal.qtyUnit cycleMeal.gramsPerPiece cycleMeal.category cycleMeal.mealType cycleMeal.mealKind cycleMeal.mealFormat cycleMeal.isSaladBase cycleMeal.notes cycleMeal.temperature cycleMeal.allergens cycleMeal.ingredients cycleMeal.components.type cycleMeal.components.name cycleMeal.components.notes cycleMeal.components.adaptation cycleMeal.components.replacement cycleMeal.components.exclusions cycleMeal.components.allergens cycleMeal.components.ingredients').lean();
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, data: await withCurrentKitchenQuantities(items) });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Could not load kitchen component names' });
  }
});

router.get('/:id/day-dishes', protect, async (req, res) => {
  try {
    const dateKey = toDateKey(req.query.date);
    if (!dateKey) {
      return res.status(400).json({ success: false, message: 'A valid date is required' });
    }
    const menu = await WeeklyMenu.findById(req.params.id)
      .select('mainMealOptionsByDate breakfastOptionsByDate snackOptionsByDate')
      .lean();
    if (!menu) {
      return res.status(404).json({ success: false, message: 'Menu not found' });
    }

    const items = await MenuItem.find({ itemDate: new Date(dateKey) })
      .select('mealName mealType')
      .lean();
    const seen = new Set();
    const pushUnique = (list, entry) => {
      const key = `${entry.mealType}::${String(entry.mealName).trim().toLowerCase()}`;
      if (!entry.mealName || seen.has(key)) return;
      seen.add(key);
      list.push(entry);
    };

    const dishes = [];
    items.forEach((item) => {
      const mealType = ['breakfast', 'snack'].includes(item.mealType) ? item.mealType : 'main';
      pushUnique(dishes, { mealType, mealName: item.mealName, menuItemId: item._id });
    });
    const legacyMain = (menu.mainMealOptionsByDate || {})[dateKey] || {};
    [...(legacyMain.mainMeals || []), ...(legacyMain.subMeals || [])]
      .forEach((opt) => pushUnique(dishes, { mealType: 'main', mealName: opt.name }));
    ((menu.breakfastOptionsByDate || {})[dateKey] || [])
      .forEach((opt) => pushUnique(dishes, { mealType: 'breakfast', mealName: opt.name }));
    const snackPools = (menu.snackOptionsByDate || {})[dateKey];
    const snackList = Array.isArray(snackPools)
      ? snackPools
      : [...(snackPools?.first || []), ...(snackPools?.second || [])];
    snackList.forEach((opt) => pushUnique(dishes, { mealType: 'snack', mealName: opt.name }));

    return res.json({ success: true, data: dishes });
  } catch (error) {
    console.error('Error listing day dishes:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/:id/partner-meals', protect, async (_req, res) => res.status(409).json({ success: false, message: 'This legacy workflow used Internal customer records. Kitchen customers must be verified in Matter.' }));

router.post('/:id/assign-main-meals', protect, async (req, res) => {
  try {
    const { date, customers } = req.body || {};
    const dateKey = toDateKey(date);
    if (!dateKey) {
      return res.status(400).json({ success: false, message: 'A valid date is required' });
    }
    if (!Array.isArray(customers) || customers.length === 0) {
      return res.status(400).json({ success: false, message: 'customers must be a non-empty array' });
    }

    const result = await runAssignMainMeals(req.params.id, dateKey, customers);
    if (result.error) {
      return res.status(result.status).json({ success: false, message: result.error });
    }
    return res.json({ success: true, data: result.data });
  } catch (error) {
    console.error('Error assigning main meals:', error);
    return res.status(error.statusCode || 500).json({ success: false, message: error.message, code: error.code, selectionWindow: error.selectionWindow });
  }
});

router.get('/share/:token', async (req, res) => {
  try {
    const { token } = req.params;
    const cacheKey = `menu:share:${token}`;

    const cached = await cacheGet(cacheKey);
    if (cached) {
      return res.json({
        success: true,
        data: cached,
        cached: true
      });
    }

    const menu = await WeeklyMenu.findOne(menuShareFilter(token))
      .populate({
        path: 'meals.items',
        model: 'MenuItem'
      });

    if (!menu) {
      return res.status(404).json({
        success: false,
        message: 'Menu not found or link expired'
      });
    }

    if (menu.shareLink?.isActive === false) {
      return res.status(410).json({
        success: false,
        message: 'This link is expired'
      });
    }

    if (menu.shareLink.expiresAt && new Date() > menu.shareLink.expiresAt) {
      menu.shareLink.expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await menu.save();
    }

    menu.viewCount += 1;
    await menu.save();

    await cacheSet(cacheKey, menu.toObject(), 300);

    console.log('=== Returning menu from /share/:token ===');
    console.log('Menu ID:', menu._id);
    console.log('enableCompletionMessage:', menu.enableCompletionMessage);
    console.log('completionMessage:', menu.completionMessage);

    res.json({
      success: true,
      data: menu
    });
  } catch (error) {
    console.error('Error fetching shared menu:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.get('/:id', protect, async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(404).json({
        success: false,
        message: 'Menu not found'
      });
    }

    const menu = await WeeklyMenu.findById(id)
      .populate({ path: 'meals.items', model: 'MenuItem' });

    if (!menu) {
      return res.status(404).json({
        success: false,
        message: 'Menu not found'
      });
    }

    return res.json({
      success: true,
      data: menu
    });
  } catch (error) {
    console.error('Error fetching menu:', error);
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

const saveMenuResponse = async (req, res, creating) => {
  try {
    if (!creating && !isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Menu not found' });
    const menu = await saveManagedMenu({
      menuId: creating ? null : req.params.id, body: req.body, userId: req.user._id,
      buildMealName, mergeUploadedSnackPools,
    });
    const warnings = [];
    try { await invalidateMenuShareCache(menu, cacheDelete); }
    catch { warnings.push('Menu saved, but its public cache could not be refreshed. Retry the public menu shortly.'); }
    try {
      if (menu.isPublished) await syncMenuSelectionMainMealsToPartnerMenu(menu);
      await syncMenuSelectionBreakfastsToPartnerMenu(menu);
    } catch (error) {
      console.error('Partner menu sync failed after menu commit:', error.message);
      warnings.push('Menu saved. Partner synchronization failed; retry saving the menu to synchronize partner dishes.');
    }
    return res.status(creating ? 201 : 200).json({
      success: true, message: creating ? 'Menu created successfully' : 'Menu updated successfully', data: menu, warnings,
    });
  } catch (error) {
    console.error('Menu save failed:', error.message);
    return res.status(error.statusCode || (error.name === 'ValidationError' ? 400 : 503)).json({
      success: false, message: error.message, ...(error.conflicts ? { conflicts: error.conflicts } : {}),
    });
  }
};

router.post('/', protect, (req, res) => saveMenuResponse(req, res, true));

router.put('/:id', protect, (req, res) => saveMenuResponse(req, res, false));

router.get('/:id/share-link', protect, async (req, res) => {
  try {
    const { id } = req.params;

    const menu = await WeeklyMenu.findById(id);

    if (!menu) {
      return res.status(404).json({
        success: false,
        message: 'Menu not found'
      });
    }

    const fallbackOrigin = req.get('origin') || `${req.protocol}://${req.get('host')}`;
    const shortToken = await ensureShortMenuToken(menu);
    const origin = (process.env.FRONTEND_URL || fallbackOrigin).replace(/\/$/, '');
    const shareUrl = `${origin}/m/${shortToken}`;

    res.json({
      success: true,
      data: {
        shareLink: menu.shareLink.token,
        shortToken,
        shareUrl,
        expiresAt: menu.shareLink.expiresAt
      }
    });
  } catch (error) {
    console.error('Error getting share link:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.delete('/:id', protect, async (req, res) => {
  try {
    const { id } = req.params;
    const menu = await WeeklyMenu.findById(id);

    if (!menu) {
      return res.status(404).json({
        success: false,
        message: 'Menu not found'
      });
    }

    if (menu.isPublished || await MenuSelectionRecord.exists({ weeklyMenuId: id })) {
      return res.status(409).json({ success: false, message: 'This menu is published or has customer selection history. Unpublish or archive it instead of deleting selected dishes.' });
    }

    await WeeklyMenu.findByIdAndDelete(id);

    return res.json({
      success: true,
      message: 'Menu deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting menu:', error);
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.get('/:id/kitchen-dates', protect, async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Menu not found' });
    const menu = await WeeklyMenu.findById(req.params.id)
      .select('startDate endDate mainMealOptionsByDate breakfastOptionsByDate snackOptionsByDate meals.items').lean();
    if (!menu) return res.status(404).json({ success: false, message: 'Menu not found' });
    const itemIds = (menu.meals || []).flatMap(day => day.items || []);
    const [dates, uploadedDates] = await Promise.all([
      MenuSelectionRecord.aggregate([
        { $match: { weeklyMenuId: new mongoose.Types.ObjectId(req.params.id) } },
        { $unwind: '$selectedMeals' },
        { $group: { _id: '$selectedMeals.date' } },
      ]),
      itemIds.length ? MenuItem.distinct('itemDate', { _id: { $in: itemIds } }) : [],
    ]);
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, data: kitchenMenuDates(menu, dates.map(row => row._id), uploadedDates) });
  } catch (error) { return res.status(500).json({ success: false, message: error.message }); }
});

router.get('/:id/did-not-select', protect, (req, res, next) => {
  if (!effectivePermissions(req.user).menus) return res.status(403).json({ success: false, message: 'Menu access is required.' });
  next();
}, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Select a valid menu.' });
  try {
    res.json({ success: true, data: await getMenuNonSelectors(req.params.id) });
  } catch (error) {
    res.status(error.statusCode || 502).json({ success: false, message: error.statusCode ? error.message : 'Could not check active deliveries with Matter. Please retry.' });
  }
});

router.get('/:id/selections', protect, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const records = await MenuSelectionRecord.find({ weeklyMenuId: req.params.id })
      .populate('selectedMeals.menuItemId', '_id mealName mealType itemDate portionType rotationCategory usedForCorePlan')
      .sort({ submittedAt: -1 });
    const rows = records.map(record => record.toObject ? record.toObject() : record);
    const aliases = rows.filter(row => !row.matterCustomerId).map(row => row.email);
    const archives = aliases.length ? await MenuSelectionArchive.find({
      'original.weeklyMenuId': new mongoose.Types.ObjectId(req.params.id), 'original.email': { $in: aliases },
    }).lean() : [];
    const visible = excludeRecreatedArchivedAliases(rows, archives);
    let names = null;
    if (req.query?.includeNames === 'true') {
      try { names = menuSelectionNames(visible, await matterApiService.listAllSubscriptions()); }
      catch { names = new Map(); }
    }
    res.json({ success: true, data: visible.map((record) => {
      const row = record.toObject ? record.toObject() : record;
      return { _id: row._id, email: row.email, matterEmail: row.matterEmail || null,
        ...(names ? names.get(String(row._id)) || { firstName: '', lastName: '' } : {}),
        customerId: row.matterCustomerId || null, matterCustomerId: row.matterCustomerId || null,
        matterSubscriptionId: row.matterSubscriptionId || null,
        selectedMeals: row.selectedMeals || [], skippedDays: row.skippedDays || [], dayNotes: row.dayNotes || [],
        kitchenAutoHolds: row.kitchenAutoHolds || [], kitchenLastMealEdit: row.kitchenLastMealEdit || null,
        lastMenuSelectionDate: row.submittedAt, nutritionStatus: 'missing',
      };
    }) });
  } catch (error) { res.status(500).json({ success: false, message: error.message }); }
});


router.get('/supy-recipes/search', protect, async (req, res) => {
  try {
    const results = await supyService.searchRecipes(req.query.q);
    res.json({ success: true, data: results });
  } catch (error) {
    console.error('Error searching Supy recipes:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});


router.get('/items', async (req, res) => {
  try {
    const { date, mealType, mealPlan, isAvailable = true } = req.query;

    const query = {};
    if (isAvailable) query.isAvailable = true;
    if (date) query.itemDate = new Date(date);
    if (mealType) query.mealType = mealType;
    if (mealPlan) query.mealPlan = mealPlan;

    const items = await MenuItem.find(query).sort({ itemDate: 1, mealType: 1 });

    res.json({
      success: true,
      data: items
    });
  } catch (error) {
    console.error('Error fetching menu items:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.post('/items', protect, async (req, res) => {
  try {
    const {
      itemDate,
      mealType,
      mealName,
      mealPlan,
      description,
      ingredients,
      category,
      intolerances,
      garnish,
        veg,
        sauce,
      proteinSource,
      portionIngredients,
      carbIngredients,
      vegIngredients,
      sauceIngredients,
      portionType,
      rotationCategory,
      usedForCorePlan,
      calories,
      protein,
      carbs,
      fat,
      allergens,
      isVegan,
      isGlutenFree
    } = req.body;

    const item = new MenuItem({
      itemDate: new Date(itemDate),
      mealType,
      mealName,
      mealPlan,
      description,
      ingredients,
      category,
      intolerances,
      garnish,
      veg,
      sauce,
      proteinSource,
      portionIngredients,
      carbIngredients,
      vegIngredients,
      sauceIngredients,
      portionType,
      rotationCategory,
      usedForCorePlan,
      calories,
      protein,
      carbs,
      fat,
      allergens,
      isVegan,
      isGlutenFree
    });

    await item.save();

    res.status(201).json({
      success: true,
      message: 'Menu item created successfully',
      data: item
    });
  } catch (error) {
    console.error('Error creating menu item:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.post('/customers/:email/skip-pause-preview', async (req, res) => {
  try {
    const cleanEmail = String(req.params.email || '').trim();
    const dates = Array.isArray(req.body?.dates) ? req.body.dates.map(toDayKey).filter(Boolean) : [];
    if (!cleanEmail || dates.length === 0) {
      return res.json({ success: true, data: { subscriptionId: null, pauses: [] } });
    }

    let matterSub = null;
    try {
      matterSub = await matterApiService.getKitchenNutrition({ email: cleanEmail });
    } catch (matterError) {
      console.error('skip-pause-preview: Matter lookup failed for', cleanEmail, '-', matterError.message);
    }
    const record = req.body.weeklyMenuId && matterSub
      ? await MenuSelectionRecord.findOne(matterSelectionFilter(req.body.weeklyMenuId, matterSub)).lean() : null;
    const preview = await previewSkipPauses({
      email: cleanEmail,
      matterSubscriptionId: matterSub?.subscription_id || null,
      matterCustomerId: matterSub?.customer_id || null,
      skippedDateKeys: dates,
      restoredSkipDates: restoredMenuSkipDates(record, matterSub),
      existingSkips: (record?.skippedDays || []).filter(day => !day.resumedAt).map(day => toDayKey(day.date)),
      weekendEnabled: matterSub?.weekend_enabled === true
    });

    res.json({ success: true, data: preview });
  } catch (error) {
    console.error('Error previewing skip pauses:', error);
    const dates = Array.isArray(req.body?.dates) ? req.body.dates.map(toDayKey).filter(Boolean) : [];
    res.json({
      success: true,
      data: { subscriptionId: null, availabilityError: 'Could not verify active deliveries with Matter. Please retry.', pauses: dates.map((date) => ({ date, alreadyPaused: false, resumeDate: null, error: error.message })) }
    });
  }
});

router.post('/customers/:email/select-meals', async (req, res) => {
  try {
    const { email } = req.params;
    const { weeklyMenuId, selections, macros, skippedDates, subscriptionId, pauseDecisions } = req.body;
    if (!Array.isArray(selections) || selections.some(sel => !sel || typeof sel !== 'object' || Array.isArray(sel))) return res.status(400).json({ success: false, message: 'Could not save your selections.' });
    if (!isValidObjectId(weeklyMenuId)) return res.status(409).json({ success: false, message: 'Could not save your selections.' });
    const cleanEmail = String(email || '').trim();
    const cleanSubscriptionId = subscriptionId ? String(subscriptionId).trim() : undefined;

    let skippedDateKeys = Array.from(new Set(
      (Array.isArray(skippedDates) ? skippedDates : [])
        .map(toDayKey)
        .filter(Boolean)
    ));

    const pauseDecisionByDate = new Map(
      (Array.isArray(pauseDecisions) ? pauseDecisions : [])
        .map((d) => [toDayKey(d?.date), d])
        .filter(([date]) => date)
    );

    console.log('=== POST /select-meals ===');
    console.log('Email:', cleanEmail);
    console.log('Selections received:', selections?.length || 0);
    if (selections && selections.length > 0) {
      console.log('First selection sample:', JSON.stringify(selections[0], null, 2));
      const totalWithQty = selections.reduce((sum, m) => sum + (m.quantity || 1), 0);
      console.log('Total meals (with quantity):', totalWithQty);
    }

    let matterSub = null;
    try {
      matterSub = await matterApiService.getKitchenNutrition({ email: cleanEmail });
    } catch (matterError) {
      console.error('select-meals: Matter lookup failed for', cleanEmail, '-', matterError.message);
      return res.status(matterError.statusCode || 502).json({ success: false, message: matterError.statusCode === 409 ? matterError.message : 'Could not verify your Matter subscription. Please retry before submitting.' });
    }
    if (!matterSub) return res.status(409).json({ success: false, message: 'A verified Matter subscription is required to submit meals.' });

    const identity = matterSelectionIdentity(matterSub);
    if (req.body.matterCustomerId && String(req.body.matterCustomerId) !== identity.matterCustomerId) return res.status(409).json({ success: false, message: 'Your Matter account changed. Sign in again before submitting.' });
    const customer = { ...identity, email: identity.matterEmail, selectedMeals: [] };
    const selectionFilter = matterSelectionFilter(weeklyMenuId, matterSub);

    const prior = weeklyMenuId ? await MenuSelectionRecord.findOne(selectionFilter)
      .select('skippedDays unpausedDays matterCustomerId matterSubscriptionId weeklyMenuId selectedMeals').lean() : null;
    if (matterSub.replaces_subscription_id) {
      const [earliestDate] = [...selections.map(sel => toDateKey(sel.date)), ...skippedDateKeys,
        ...pauseDecisionByDate.keys(), ...(prior?.skippedDays || []).map(day => toDayKey(day.date))].filter(Boolean).sort();
      matterSub = await matterApiService.withPriorKitchenSubscription(matterSub, earliestDate);
    }
    await reconcileMenuSkippedDays(prior, matterSub);
    const restoredDates = new Set(restoredMenuSkipDates(prior, matterSub));
    const staleSkip = skippedDateKeys.find((date) => restoredDates.has(date)
      && !(pauseDecisionByDate.get(date)?.action === 'pause'
        && pauseDecisionByDate.get(date)?.alreadyPaused === false
        && pauseDecisionByDate.get(date)?.resumeDate));
    if (staleSkip) return res.status(409).json({ success: false, message: `Delivery on ${staleSkip} was unpaused in Matter. Reopen the menu to select your meals.` });
    const priorByDate = new Map((prior?.skippedDays || []).filter(day => !day.resumedAt).map((s) => [toDayKey(s.date), s]));
    skippedDateKeys = [...new Set([...priorByDate.keys(), ...skippedDateKeys])].sort();
    const committedPauses = new Set([...priorByDate].filter(([, p]) => ['success', 'already_paused'].includes(p.pauseStatus)).map(([date]) => date));
    const alreadyPaused = new Set(committedPauses);
    const claimedExisting = [...pauseDecisionByDate.values()].filter((d) => d.alreadyPaused && !alreadyPaused.has(toDayKey(d.date)));
    const newSkipDates = skippedDateKeys.filter(date => !priorByDate.has(date));
    const includesSaturday = newSkipDates.some(date => new Date(`${date}T00:00:00Z`).getUTCDay() === 6);
    if (hasDatedMenuPlans(matterSub) && (claimedExisting.length || includesSaturday)) {
      const verifiedDates = [...new Set([...newSkipDates, ...claimedExisting.map(d => toDayKey(d.date))])].sort();
      const preview = await previewSkipPauses({ email: cleanEmail, matterSubscriptionId: matterSub.subscription_id,
        matterCustomerId: matterSub.customer_id, skippedDateKeys: verifiedDates, restoredSkipDates: [...restoredDates], existingSkips: [...priorByDate.keys()] });
      if (preview.availabilityError) return res.status(502).json({ success: false, message: preview.availabilityError });
      skippedDateKeys = [...new Set([...skippedDateKeys, ...(preview.pauses || []).map(pause => pause.date)])];
      for (const pause of preview.pauses || []) {
        if (pause.alreadyPaused) alreadyPaused.add(pause.date);
        const decision = pauseDecisionByDate.get(pause.date);
        if (decision) decision.alreadyPaused = pause.alreadyPaused;
      }
    } else if (claimedExisting.length || includesSaturday) {
      const ctx = await resolveSubscriptionContext({ email: cleanEmail, matterSubscriptionId: matterSub?.subscription_id || identity.matterSubscriptionId, matterCustomerId: matterSub?.customer_id || null });
      if (ctx.error) return res.status(502).json({ success: false, message: ctx.error });
      skippedDateKeys = [...new Set([...skippedDateKeys, ...expandSaturdaySkips(newSkipDates, new Set([...ctx.activeDeliveryDates, ...ctx.existingPaused]))])].sort();
      skippedDateKeys = skippedDateKeys.filter((date) => !restoredDates.has(date) || pauseDecisionByDate.has(date));
      claimedExisting.forEach((d) => {
        d.alreadyPaused = ctx.existingPaused.has(toDayKey(d.date));
        if (d.alreadyPaused) alreadyPaused.add(toDayKey(d.date));
      });
    }
    const changedSkipDates = [...new Set([
      ...skippedDateKeys.filter(date => !priorByDate.has(date)),
      ...pauseDecisionByDate.keys(),
    ])].filter(date => !committedPauses.has(date));
    if (requiresDatedMenuCalendar(matterSub)) for (const date of changedSkipDates) {
      const plan = menuNutritionForDate(matterSub, date);
      if (!menuPlanOwnsDate(matterSub, plan, date) || (!plan.active_delivery_dates?.includes(date) && !plan.paused_delivery_dates?.includes(date))) {
        return res.status(409).json({ success: false, message: 'Matter does not confirm a delivery for a skipped day. Reopen the menu.' });
      }
    }
    const resumeError = validateRequiredResumeDates({ skippedDateKeys: changedSkipDates, blockedResumeDates: skippedDateKeys,
      decisions: [...pauseDecisionByDate.values()], alreadyPaused });
    if (resumeError) return res.status(400).json({ success: false, message: resumeError });

    const menu = await WeeklyMenu.findById(weeklyMenuId).populate({ path: 'meals.items', model: 'MenuItem' }).lean();
    if (!menu) return res.status(404).json({ success: false, message: 'Menu not found.' });
    const requestedDates = new Set([
      ...selections.map(sel => toDateKey(sel.date)).filter(Boolean),
      ...changedSkipDates,
    ]);
    const checkClosedRequest = now => [...requestedDates].find(date => kitchenSelectionWindow(menu, date, now).canAutoAssign);
    const closedResponse = date => res.status(409).json({ success: false,
      message: `Selection closed for ${date}. Reopen the menu before changing your other dates.` });
    const closedRequest = checkClosedRequest(new Date());
    if (closedRequest) return closedResponse(closedRequest);
    const decisions = [...pauseDecisionByDate.values()].map(decision => ({
      date: toDayKey(decision.date),
      action: decision.action === 'decline' ? 'decline' : 'pause',
      subscriptionId: String(decision.subscriptionId ?? '').trim(),
      resumeDate: decision.resumeDate,
      alreadyPaused: !!decision.alreadyPaused,
    })).filter(decision => !committedPauses.has(decision.date));
    if (decisions.some(decision => decision.action === 'pause' && (!decision.subscriptionId
      || decision.subscriptionId !== String(menuNutritionForDate(matterSub, decision.date).subscription_id)))) {
      return res.status(409).json({ success: false, message: 'Your Matter plan changed or was not verified. Reopen the pause calendar before confirming.' });
    }

    const checkedSelections = await validatedMenuSelections({ menuId: weeklyMenuId, loadedMenu: menu, nutrition: matterSub,
      selections: selections.filter(sel => !skippedDateKeys.includes(toDayKey(sel.date))) });
    const mappedSelections = checkedSelections.map(sel => ({
      matterSubscriptionId: sel.matterSubscriptionId,
      isUpcomingPlan: sel.isUpcomingPlan === true,
      date: sel.date,
      mealType: sel.mealType,
      menuItemId: toMenuItemId(sel.menuItemId),
      mealName: sel.mealName,
      description: sel.description,
      slotNumber: sel.slotNumber,
      proteinChoice: sel.proteinChoice,
      vegChoice: sel.vegChoice,
      carbChoice: sel.carbChoice,
      sauceChoice: sel.sauceChoice,
      manualProteinType: String(sel.manualProteinType || '').trim().toLowerCase(),
      quantity: Number(sel.quantity) || 1,
      carbVegPreference: sel.carbVegPreference || undefined,
      carbVegAction: sel.carbVegAction || undefined,
      carbVegConflict: sel.carbVegConflict?.length ? sel.carbVegConflict : undefined,
      carbConflict: sel.carbConflict?.length ? sel.carbConflict : undefined,
      vegConflict: sel.vegConflict?.length ? sel.vegConflict : undefined,
      keptCarbConflict: sel.keptCarbConflict?.length ? sel.keptCarbConflict : undefined,
      keptVegConflict: sel.keptVegConflict?.length ? sel.keptVegConflict : undefined,
      needsSauceChange: !!sel.needsSauceChange,
      needsGarnishChange: !!sel.needsGarnishChange,
      sauceConflict: sel.sauceConflict?.length ? sel.sauceConflict : undefined,
      garnishConflict: sel.garnishConflict?.length ? sel.garnishConflict : undefined,
      preferenceConflict: sel.preferenceConflict?.length ? sel.preferenceConflict : undefined,
      exclusionConflict: sel.exclusionConflict?.length ? sel.exclusionConflict : undefined
    }));

    console.log('Mapped selections with quantity:', mappedSelections.map(s => ({ 
      mealName: s.mealName, 
      quantity: s.quantity,
      quantityType: typeof s.quantity
    })));

    customer.selectedMeals = mappedSelections;
    const resolvedMacros = undefined;
    const matterExclusion = (matterSub.exclusions || []).join(', ');

    if (weeklyMenuId) {
      const skippedDays = skippedDateKeys.map((date) => {
        const previous = priorByDate.get(date);
        if (previous && (committedPauses.has(date) || !pauseDecisionByDate.has(date))) return previous;
        return { date, pauseStatus: 'pending' };
      });

      const now = new Date();
      const newlyClosedRequest = checkClosedRequest(now);
      if (newlyClosedRequest) return closedResponse(newlyClosedRequest);
      const protectedMeals = (prior?.selectedMeals || []).filter(meal => {
        const date = toDateKey(meal.date);
        return date && kitchenSelectionWindow(menu, date, now).canAutoAssign;
      });
      const saved = await MenuSelectionRecord.findOneAndUpdate(
        { ...selectionFilter, ...(prior?._id && { _id: prior._id }),
          ...(prior ? { $expr: matchSavedKitchenInputs(prior) } : { selectedMeals: { $exists: false } }) },
        {
          $set: {
            weeklyMenuId,
            email: customer.email,
            customerId: customer.customerId,
            firstName: customer.firstName,
            lastName: customer.lastName,
            mealExclusion: matterExclusion,
            selectedMeals: [...protectedMeals, ...mappedSelections],
            skippedDays,
            submittedAt: new Date(),
            macros: resolvedMacros,
            ...(matterSub ? {
              matterEmail: matterSub.customer_email || cleanEmail,
              matterCustomerId: matterSub.customer_id == null ? undefined : String(matterSub.customer_id),
              matterSubscriptionId: String(matterSub.subscription_id)
            } : (cleanSubscriptionId ? { matterSubscriptionId: cleanSubscriptionId } : {}))
          }
        },
        { upsert: !prior, new: true }
      );
      if (!saved) return res.status(409).json({ success: false, message: 'Meals changed while submitting. Reopen the menu before trying again.' });
      console.log('MenuSelectionRecord upserted for', customer.email, 'menu', weeklyMenuId, '- skipped days:', skippedDateKeys.length);
    }

    if (weeklyMenuId) {
      const selectionTotal = await MenuSelectionRecord.countDocuments({ weeklyMenuId });
      await WeeklyMenu.findByIdAndUpdate(weeklyMenuId, { $set: { selectionCount: selectionTotal } });
    }

    const pauseResults = decisions.filter(decision => decision.action === 'decline').map(decision => ({ date: decision.date, pauseStatus: 'declined' }));
    if (decisions.length > 0) {
      const groups = new Map();
      for (const decision of decisions.filter(decision => decision.action === 'pause')) {
        if (!groups.has(decision.subscriptionId)) groups.set(decision.subscriptionId, []);
        groups.get(decision.subscriptionId).push(decision);
      }
      for (const [subscriptionId, group] of groups) {
        const ctx = await resolveSubscriptionContext({ email: cleanEmail, matterCustomerId: matterSub.customer_id, date: group[0].date });
        if (ctx.error || String(ctx.subscriptionId) !== String(subscriptionId)) {
          pauseResults.push(...group.map(decision => ({ date: decision.date, pauseStatus: 'failed',
            error: ctx.error || 'Your Matter plan changed. Reopen the menu.' })));
        } else pauseResults.push(...await applyConfirmedPauses({ subscriptionId, decisions: group, matterCustomerId: matterSub.customer_id }));
      }
      const outcomeByDate = new Map(pauseResults.map((r) => [r.date, r]));
      const freshRecord = await MenuSelectionRecord.findOne(selectionFilter).select('skippedDays').lean();
      if (freshRecord) {
        const mergedSkippedDays = (freshRecord.skippedDays || []).map((s) => {
          const r = outcomeByDate.get(toDayKey(s.date));
          if (!r) return s;
          return {
            date: s.date,
            pauseStatus: r.pauseStatus,
            resumeDate: r.resumeDate || s.resumeDate,
            subscriptionId: r.subscriptionId || s.subscriptionId,
            error: r.pauseStatus === 'failed' ? r.error : undefined,
            processedAt: new Date()
          };
        });
        await MenuSelectionRecord.updateOne(selectionFilter, { $set: { skippedDays: mergedSkippedDays } });
      }
    }

    res.json({
      success: true,
      message: 'Meals selected successfully',
      pauseResults,
      data: customer
    });

  } catch (error) {
    console.error('Error selecting meals:', error);
    if (error.code === 11000) return res.status(409).json({ success: false, message: 'Meals changed while submitting. Reopen the menu before trying again.' });
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message
    });
  }
});

router.delete('/:menuId/selections/:email', protect, async (req, res) => {
  try {
    const { menuId, email } = req.params;
    const cleanEmail = decodeURIComponent(String(email || '')).trim().toLowerCase();

    const deleted = await MenuSelectionRecord.findOneAndDelete({
      weeklyMenuId: menuId,
      email: { $regex: new RegExp(`^${cleanEmail}$`, 'i') }
    });

    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Selection record not found' });
    }

    const selectionTotal = await MenuSelectionRecord.countDocuments({ weeklyMenuId: menuId });
    await WeeklyMenu.findByIdAndUpdate(menuId, { $set: { selectionCount: selectionTotal } });

    return res.json({ success: true, message: 'Selection deleted successfully' });
  } catch (error) {
    console.error('Error deleting selection:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.patch('/:menuId/selections/:email/macros-presets', protect, async (req, res) => {
  try {
    const { menuId } = req.params;
    const email = decodeURIComponent(req.params.email).trim().toLowerCase();
    const { breakfast, snack } = req.body;

    const update = {};
    if (breakfast) update['macros.presets.breakfast'] = breakfast;
    if (snack)     update['macros.presets.snack']     = snack;

    const record = await MenuSelectionRecord.findOneAndUpdate(
      { weeklyMenuId: menuId, email: { $regex: new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
      { $set: update },
      { new: true }
    );

    if (!record) {
      return res.status(404).json({ success: false, message: 'Selection record not found' });
    }

    return res.json({ success: true, data: record.macros });
  } catch (error) {
    console.error('Error updating macro presets:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.patch('/:menuId/selections/:email/day-notes', protect, async (req, res) => {
  try {
    const { menuId } = req.params;
    const email = decodeURIComponent(req.params.email).trim();
    const { date, note } = req.body || {};

    const dateKey = toDateKey(date);
    if (!dateKey) {
      return res.status(400).json({ success: false, message: 'A valid date is required' });
    }

    const safeEmailRegex = new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    const trimmedNote = String(note || '').trim();

    const record = await MenuSelectionRecord.findOne({ weeklyMenuId: menuId, email: safeEmailRegex });
    if (!record) {
      return res.status(404).json({ success: false, message: 'Selection record not found' });
    }

    const existingIndex = (record.dayNotes || []).findIndex((n) => n.date === dateKey);
    if (!trimmedNote) {
      if (existingIndex >= 0) record.dayNotes.splice(existingIndex, 1);
    } else if (existingIndex >= 0) {
      record.dayNotes[existingIndex].note = trimmedNote;
    } else {
      record.dayNotes = record.dayNotes || [];
      record.dayNotes.push({ date: dateKey, note: trimmedNote });
    }

    await record.save();
    return res.json({ success: true, data: { dayNotes: record.dayNotes } });
  } catch (error) {
    console.error('Error saving day note:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.patch('/:menuId/selections/:email/meal-remarks', protect, async (req, res) => {
  try {
    const { menuId } = req.params;
    const email = decodeURIComponent(req.params.email).trim();
    const { entries } = req.body || {};

    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ success: false, message: 'entries must be a non-empty array' });
    }

    const safeEmailRegex = new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    const record = await MenuSelectionRecord.findOne({ weeklyMenuId: menuId, email: safeEmailRegex });
    if (!record) {
      return res.status(404).json({ success: false, message: 'Selection record not found' });
    }

    const normalizeMealName = (value) => String(value || '').trim().toLowerCase();

    let updated = 0;
    const unmatched = [];

    entries.forEach((entry) => {
      const dateKey = toDateKey(entry?.date);
      const mealNameKey = normalizeMealName(entry?.mealName);
      if (!dateKey || !mealNameKey) {
        unmatched.push({ date: entry?.date, mealName: entry?.mealName, reason: 'invalid date or meal name' });
        return;
      }

      const sameDateAndName = (record.selectedMeals || []).filter(
        (m) => toDateKey(m.date) === dateKey && normalizeMealName(m.mealName) === mealNameKey
      );
      const meal = (entry?.slotNumber !== undefined && entry?.slotNumber !== null
        && sameDateAndName.find((m) => m.slotNumber === entry.slotNumber))
        || sameDateAndName[0];
      if (!meal) {
        unmatched.push({ date: dateKey, mealName: entry.mealName, reason: 'no matching meal on that date' });
        return;
      }

      meal.remark = String(entry.remark || '').trim();
      updated += 1;
    });

    if (updated > 0) await record.save();

    return res.json({ success: true, data: { updated, unmatched } });
  } catch (error) {
    console.error('Error saving meal remarks:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/:menuId/selections/:email', protect, async (req, res) => {
  try {
    const { menuId } = req.params;
    if (!isValidObjectId(menuId)) return res.status(409).json({ success: false, message: 'Could not save your selections.' });
    const email = decodeURIComponent(req.params.email).trim();
    const { selections } = req.body;

    if (!Array.isArray(selections) || selections.some(sel => !sel || typeof sel !== 'object' || Array.isArray(sel))) {
      return res.status(400).json({ success: false, message: 'selections must be an array' });
    }

    const menu = await WeeklyMenu.findById(menuId);
    if (!menu) return res.status(404).json({ success: false, message: 'Menu not found' });

    const safeEmailRegex = new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

    const recordFilter = { weeklyMenuId: menuId, ...(req.body.matterCustomerId ? { matterCustomerId: String(req.body.matterCustomerId) } : { email: safeEmailRegex }) };
    const existingRecord = await MenuSelectionRecord.findOne(recordFilter).lean();
    if (!existingRecord) return res.status(404).json({ success: false, message: 'Saved selection not found. Refresh before editing.' });
    const profileEmail = existingRecord.matterEmail || existingRecord.email;
    const nutrition = await matterApiService.getKitchenNutrition({ email: profileEmail });
    if (!nutrition || (existingRecord.matterCustomerId
      ? String(nutrition.customer_id || '') !== String(existingRecord.matterCustomerId)
      : String(nutrition.customer_email || '').trim().toLowerCase() !== String(profileEmail || '').trim().toLowerCase())) {
      return res.status(409).json({ success: false, message: 'Could not save your selections.' });
    }
    const [earliestDate] = selections.map(meal => toDateKey(meal.date)).filter(Boolean).sort();
    const checkedSelections = await validatedMenuSelections({ menuId, selections,
      nutrition: await matterApiService.withPriorKitchenSubscription(nutrition, earliestDate), staffRecord: existingRecord });
    const normalizedSelections = checkedSelections.map((sel) => sel.isAutoAssigned ? sel : ({
      matterSubscriptionId: sel.matterSubscriptionId,
      isUpcomingPlan: sel.isUpcomingPlan === true,
      date: sel.date,
      mealType: sel.mealType,
      menuItemId: toMenuItemId(sel.menuItemId),
      mealName: sel.mealName,
      description: sel.description,
      slotNumber: sel.slotNumber,
      proteinChoice: sel.proteinChoice,
      vegChoice: sel.vegChoice,
      carbChoice: sel.carbChoice,
      sauceChoice: sel.sauceChoice,
      manualProteinType: String(sel.manualProteinType || '').trim().toLowerCase(),
      quantity: Number(sel.quantity) || 1,
      carbVegPreference: sel.carbVegPreference || undefined,
      carbVegAction: sel.carbVegAction,
      carbVegConflict: sel.carbVegConflict,
      carbConflict: sel.carbConflict,
      vegConflict: sel.vegConflict,
      keptCarbConflict: sel.keptCarbConflict,
      keptVegConflict: sel.keptVegConflict,
      needsSauceChange: !!sel.needsSauceChange,
      needsGarnishChange: !!sel.needsGarnishChange,
      sauceConflict: sel.sauceConflict,
      garnishConflict: sel.garnishConflict,
      remark: String(sel.remark || '').trim(),
      preferenceConflict: sel.preferenceConflict?.length ? sel.preferenceConflict : undefined,
      exclusionConflict: Array.isArray(sel.exclusionConflict) ? sel.exclusionConflict : [],
      isAutoAssigned: !!sel.isAutoAssigned
    }));

    const record = await MenuSelectionRecord.findOneAndUpdate(
      recordFilter,
      {
        $set: {
          selectedMeals: normalizedSelections,
          submittedAt: new Date(),
          email
        }
      },
      { new: true }
    );

    if (!record) return res.status(404).json({ success: false, message: 'Saved selection not found. Refresh before editing.' });
    cacheDeletePattern(`weekly-menu`);

    return res.json({ success: true, message: 'Selection updated successfully', record });
  } catch (error) {
    console.error('Error updating selection (admin override):', error);
    return res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
});

export { runAssignMainMeals, runAssignSnacks, runAutoPopulateMissing, runAssignMatterCoreMeals };
export default router;
