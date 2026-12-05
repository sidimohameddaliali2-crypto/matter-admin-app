import express from 'express';
import Customer from '../models/Customer.js';
import Delivery from '../models/Delivery.js';
import Partner from '../models/Partner.js';
import DeliveryChange from '../models/DeliveryChange.js';
import DeliveryIssue from '../models/DeliveryIssue.js';
import BagNote from '../models/BagNote.js';
import Bag from '../models/Bag.js';
import Communication from '../models/Communication.js';
import FlaggedAlert from '../models/FlaggedAlert.js';
import SlackLog from '../models/SlackLog.js';
import MenuSelectionRecord from '../models/MenuSelectionRecord.js';
import { resolveCustomerMatch, resolveCustomerMatchBulk } from '../services/customerMatchService.js';
import { classifyUploadRow } from '../services/customerUploadIdentity.js';
import { nextCustomerId, isEmailDerivedCustomerId } from '../services/customerIdSequence.js';
import { relinkSubscription, LinkTargetNotFoundError } from '../services/subscriptionLink.js';
import { parsePinInput, isPlausibleCoordinate } from '../services/geocoding.js';
import { protect, authorize } from '../middleware/auth.js';
import { refreshCustomerMetadata } from '../services/matterCustomerMetadata.js';
import { effectivePermissions } from '../models/User.js';

const router = express.Router();

router.use(protect);
router.use(async (req, res, next) => {
  const permissions = effectivePermissions(req.user);
  const hasAny = (keys) => keys.some((key) => permissions[key]);
  const readKeys = ['customers', 'website_subscriptions', 'subscription', 'renewal', 'reports', 'delivery_changes', 'complaints'];
  let allowed;
  if (req.method === 'GET' || req.method === 'HEAD') {
    allowed = hasAny(readKeys) || (req.user.role !== 'driver' && permissions.deliveries);
    if (!allowed && req.user.role === 'driver' && /^\/[^/]+\/location\/?$/.test(req.path)) {
      try {
        allowed = !!await Delivery.exists({
          customerId: decodeURIComponent(req.path.split('/')[1]),
          driver: req.user._id,
        });
      } catch (error) {
        return res.status(403).json({ success: false, message: 'Customer access denied' });
      }
    }
  } else if (['/match/link', '/match/unlink', '/match/bulk'].includes(req.path.replace(/\/$/, ''))) {
    allowed = hasAny(['customers', 'website_subscriptions']);
  } else if (req.path.replace(/\/$/, '') === '/send-whatsapp-reminder') {
    allowed = hasAny(['customers', 'renewal']);
  } else {
    allowed = permissions.customers;
  }
  if (!allowed) return res.status(403).json({ success: false, message: 'Customer access denied' });
  res.setHeader('Cache-Control', 'no-store');
  next();
});

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const buildEmailRegex = (email) => {
  const cleaned = String(email || '').trim();
  return new RegExp(`^${escapeRegex(cleaned)}$`, 'i');
};

const EXCLUSION_SENTINELS = new Set(['none', 'n/a', 'na', '-', 'null']);

// Spreadsheet cells list phrases separated by comma, semicolon, or pipe.
// Do not split on spaces: "Raw Onion" and "All Fish" are single exclusions
// (issue #13). Case-insensitive duplicates collapse; the first spelling is kept.
const normalizeMealExclusions = (exclusions) => {
  const raw = String(exclusions || '').trim().replace(/\s+/g, ' ');
  if (!raw || EXCLUSION_SENTINELS.has(raw.toLowerCase())) return '';

  const phrases = [];
  const seen = new Set();
  for (const part of raw.split(/[,;|\n\r]+/)) {
    const phrase = part.trim().replace(/\s+/g, ' ');
    if (!phrase) continue;
    const key = phrase.toLowerCase();
    if (EXCLUSION_SENTINELS.has(key) || seen.has(key)) continue;
    seen.add(key);
    phrases.push(phrase);
  }
  return phrases.join(', ');
};

router.post('/upload-emails', async (req, res) => {
  try {
    const { customers, emails } = req.body;

    let customersToProcess = [];
    
    if (customers && Array.isArray(customers)) {
      customersToProcess = customers;
    } else if (emails && Array.isArray(emails)) {
      customersToProcess = emails.map((email, index) => ({
        customerId: email.toLowerCase().replace(/[^a-z0-9]/g, '_'),
        idGenerated: true,
        name: email.split('@')[0],
        email: email
      }));
    } else {
      return res.status(400).json({
        success: false,
        message: 'Please provide customer data (customers array with customerId, name, email)'
      });
    }

    if (customersToProcess.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No customers provided'
      });
    }

    let imported = 0;
    let updated = 0;
    let skipped = 0;
    const errors = [];
    const conflicts = [];

    for (const customerData of customersToProcess) {
      try {
        const { customerId, name, email } = customerData;

        if (!customerId || !name || !email) {
          errors.push(`Missing fields for customer: ${JSON.stringify(customerData)}`);
          continue;
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
          errors.push(`Invalid email format: ${email}`);
          continue;
        }

        const [byEmail, byId] = await Promise.all([
          Customer.findOne({ email: buildEmailRegex(email) }),
          Customer.findOne({ customerId: customerId.trim() })
        ]);
        const decision = classifyUploadRow(
          { customerId: customerId.trim(), idGenerated: customerData.idGenerated === true || isEmailDerivedCustomerId(customerId, email) },
          { byEmail, byId }
        );

        if (decision.action === 'conflict') {
          conflicts.push({ customerId: customerId.trim(), email, name, reason: decision.reason, existingCustomerId: decision.existingCustomerId, otherCustomerId: decision.otherCustomerId });
          continue;
        }

        const existingCustomer = decision.action === 'update' ? decision.customer : null;
        if (existingCustomer) {
          existingCustomer.email = email;
          existingCustomer.firstName = name.trim().split(' ')[0] || 'Unknown';
          existingCustomer.lastName = name.trim().split(' ').slice(1).join(' ') || '';
          existingCustomer.dataSource = 'ImportedFromExcel';
          
          await existingCustomer.save();
          updated++;
          continue;
        }

        const newCustomer = new Customer({
          customerId: customerData.idGenerated === true || isEmailDerivedCustomerId(customerId, email) ? await nextCustomerId() : customerId.trim(),
          email: email,
          firstName: name.trim().split(' ')[0] || 'Unknown',
          lastName: name.trim().split(' ').slice(1).join(' ') || '',
          dataSource: 'ImportedFromExcel'
        });

        await newCustomer.save();
        imported++;
      } catch (error) {
        console.error(`Error processing customer:`, error.message);
        if (error.code === 11000) {
          skipped++;
        } else {
          errors.push(`Error processing customer: ${error.message}`);
        }
      }
    }

    res.json({
      success: true,
      message: `Successfully processed ${customersToProcess.length} customers`,
      imported,
      updated,
      skipped,
      conflicts: conflicts.length > 0 ? conflicts : undefined,
      errors: errors.length > 0 ? errors : undefined,
      totalProcessed: imported + updated
    });
  } catch (error) {
    console.error('Error uploading customers:', error);
    res.status(500).json({
      success: false,
      message: 'Error uploading customers',
      error: error.message
    });
  }
});

router.post('/upload-bulk', async (req, res) => {
  try {
    const { customers } = req.body;

    if (!customers || !Array.isArray(customers)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide customer data as an array'
      });
    }

    if (customers.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No customers provided'
      });
    }

    const errors = [];
    const parsed = [];
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    for (const customerData of customers) {
      const {
        customerId, name, mealPlan, starterDate, macroC, macroP, macroF, exclusions,
        noOfMeals, breakfast, phone, email,
        cycleDuration, amountPaid, discount, snackCount
      } = customerData;

      if (!customerId || !name || !email) {
        errors.push(`Missing required fields (ID/Name/Email): ${customerId || '?'}`);
        continue;
      }
      if (!emailRegex.test(email)) {
        errors.push(`Invalid email: ${email}`);
        continue;
      }

      let planStart = null;
      if (starterDate) {
        const mmddyyyy = String(starterDate).match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
        if (mmddyyyy) {
          planStart = new Date(Number(mmddyyyy[3]), Number(mmddyyyy[1]) - 1, Number(mmddyyyy[2]));
        } else {
          planStart = new Date(starterDate);
        }
      }
      const parsedBreakfast = breakfast === true || breakfast === 'true' || breakfast === '1' || String(breakfast).toLowerCase() === 'yes';

      const doc = {
        customerId: customerId.trim(),
        email: email.trim().toLowerCase(),
        firstName: name.trim().split(' ')[0] || 'Unknown',
        lastName: name.trim().split(' ').slice(1).join(' ') || '',
        mealPlan: mealPlan || 'Standard',
        mealExclusion: normalizeMealExclusions(exclusions),
        mealPerDay: parseInt(noOfMeals) || 1,
        breakfastInclude: parsedBreakfast,
        snackCount: parseInt(snackCount) || 0,
        phone: phone || '',
        macros: { C: Number(macroC) || 0, P: Number(macroP) || 0, F: Number(macroF) || 0 },
        planStartDate: planStart && !isNaN(planStart) ? planStart : null,
        cycleDuration: parseInt(cycleDuration) || 0,
        amountPaid: amountPaid || '',
        discount: discount || '',
        dataSource: 'ImportedFromExcel',
        updatedAt: new Date()
      };

      parsed.push(doc);
    }

    const byIdMap = new Map();
    const byEmailMap = new Map();
    if (parsed.length > 0) {
      const [idMatches, emailMatches] = await Promise.all([
        Customer.find({ customerId: { $in: [...new Set(parsed.map((d) => d.customerId))] } }).select('_id customerId email').lean(),
        Customer.find({ email: { $in: [...new Set(parsed.map((d) => d.email))] } })
          .collation({ locale: 'en', strength: 2 })
          .select('_id customerId email').lean()
      ]);
      idMatches.forEach((c) => byIdMap.set(c.customerId, c));
      emailMatches.forEach((c) => byEmailMap.set(String(c.email).toLowerCase(), c));
    }

    const ops = [];
    const conflicts = [];
    for (const doc of parsed) {
      const decision = classifyUploadRow(
        { customerId: doc.customerId, idGenerated: isEmailDerivedCustomerId(doc.customerId, doc.email) },
        { byEmail: byEmailMap.get(doc.email) || null, byId: byIdMap.get(doc.customerId) || null }
      );

      if (decision.action === 'conflict') {
        conflicts.push({
          customerId: doc.customerId,
          email: doc.email,
          name: `${doc.firstName} ${doc.lastName}`.trim(),
          reason: decision.reason,
          existingCustomerId: decision.existingCustomerId,
          otherCustomerId: decision.otherCustomerId
        });
        continue;
      }

      if (decision.action === 'update') {
        const { customerId: _keepExistingId, ...fields } = doc;
        ops.push({ updateOne: { filter: { customerId: decision.customer.customerId }, update: { $set: fields } } });
      } else {
        if (isEmailDerivedCustomerId(doc.customerId, doc.email)) doc.customerId = await nextCustomerId();
        ops.push({
          updateOne: {
            filter: { customerId: doc.customerId },
            update: { $set: doc, $setOnInsert: { createdAt: new Date() } },
            upsert: true
          }
        });
        const placeholder = { _id: `new:${doc.customerId}`, customerId: doc.customerId, email: doc.email };
        byIdMap.set(doc.customerId, placeholder);
        byEmailMap.set(doc.email, placeholder);
      }
    }

    let created = 0;
    let updated = 0;

    if (ops.length > 0) {
      const result = await Customer.bulkWrite(ops, { ordered: false });
      created = result.upsertedCount || 0;
      updated = (result.modifiedCount || 0) + (result.matchedCount || 0) - created;
    }

    res.json({
      success: true,
      message: `Successfully processed ${ops.length} customers`,
      created,
      updated,
      skipped: conflicts.length,
      conflicts: conflicts.length > 0 ? conflicts : undefined,
      errors: errors.length > 0 ? errors : undefined,
      totalProcessed: created + updated
    });
  } catch (error) {
    console.error('Error uploading customers:', error);
    res.status(500).json({
      success: false,
      message: 'Error uploading customers',
      error: error.message
    });
  }
});

router.post('/upload-macros', async (req, res) => {
  try {
    const { records } = req.body;

    if (!records || !Array.isArray(records)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide macro records as an array'
      });
    }

    if (records.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No macro records provided'
      });
    }

    const errors = [];
    const operations = [];
    const seenIds = new Set();

    for (const record of records) {
      const { customerId, customerName, C, P, F } = record;
      if (!customerId || C === undefined || P === undefined || F === undefined) {
        errors.push(`Missing required fields for macro record: ${JSON.stringify(record)}`);
        continue;
      }

      const normalizedCustomerId = String(customerId).trim();
      if (!normalizedCustomerId) {
        errors.push(`Row missing valid customerId: ${JSON.stringify(record)}`);
        continue;
      }

      if (seenIds.has(normalizedCustomerId)) {
        errors.push(`Duplicate customerId found: ${normalizedCustomerId}`);
        continue;
      }
      seenIds.add(normalizedCustomerId);

      const macroC = Number(C);
      const macroP = Number(P);
      const macroF = Number(F);

      if (Number.isNaN(macroC) || Number.isNaN(macroP) || Number.isNaN(macroF)) {
        errors.push(`Invalid macro numbers for record: ${JSON.stringify(record)}`);
        continue;
      }

      const nameParts = (String(customerName || '').trim() || '').split(' ').filter(Boolean);
      const firstName = nameParts[0] || 'Unknown';
      const lastName = nameParts.slice(1).join(' ');

      operations.push({
        updateOne: {
          filter: { customerId: normalizedCustomerId },
          update: {
            $set: {
              customerId: normalizedCustomerId,
              firstName,
              lastName,
              macros: { C: macroC, P: macroP, F: macroF },
              dataSource: 'ImportedFromExcel'
            }
          },
          upsert: true
        }
      });
    }

    if (operations.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No valid macro records to process',
        errors
      });
    }

    const bulkResult = await Customer.bulkWrite(operations, { ordered: false });
    const created = bulkResult.upsertedCount || 0;
    const updated = bulkResult.modifiedCount || bulkResult.nModified || 0;

    res.json({
      success: true,
      message: `Processed ${operations.length} macro records`,
      created,
      updated,
      errors: errors.length > 0 ? errors : undefined,
      totalProcessed: operations.length
    });
  } catch (error) {
    console.error('Error uploading macro records:', error);
    res.status(500).json({
      success: false,
      message: 'Error uploading macro records',
      error: error.message
    });
  }
});

router.post('/', async (req, res) => {
  try {
    const { customerId, firstName, lastName, email, phone, company } = req.body;

    if (!firstName || !email) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields: firstName and email are required'
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid email format'
      });
    }

    const existingCustomer = await Customer.findOne({
      $or: [
        { email: buildEmailRegex(email) },
        ...(customerId ? [{ customerId: customerId.trim() }] : [])
      ]
    });

    if (existingCustomer) {
      return res.status(409).json({
        success: false,
        message: existingCustomer.email.toLowerCase() === email.toLowerCase()
          ? `Customer with email ${email} already exists`
          : `Customer with ID ${customerId} already exists`
      });
    }

    const newCustomer = new Customer({
      customerId: !customerId || customerId === 'CUST-' || isEmailDerivedCustomerId(customerId, email) ? await nextCustomerId() : customerId.trim(),
      firstName: firstName.trim(),
      lastName: lastName?.trim() || '',
      email: email.trim(),
      phone: phone?.trim() || '',
      company: company?.trim() || '',
      dataSource: 'ManualEntry'
    });

    await newCustomer.save();

    res.status(201).json({
      success: true,
      message: 'Customer created successfully',
      data: newCustomer
    });
  } catch (error) {
    console.error('Error creating customer:', error);
    res.status(500).json({
      success: false,
      message: 'Error creating customer',
      error: error.message
    });
  }
});

router.post('/matter-metadata/refresh', authorize(['admin', 'super_admin', 'dispatcher', 'manager']), async (req, res) => {
  try {
    res.json({ success: true, data: await refreshCustomerMetadata() });
  } catch (error) {
    console.error('Matter customer metadata refresh failed:', error.code || error.name);
    res.status(502).json({ success: false, message: 'Matter details could not be refreshed. Previously saved labels are still available. Retry the refresh.' });
  }
});

router.get('/', async (req, res) => {
  try {
    const { search, limit } = req.query;
    const query = {};

    if (search && search.trim().length > 0) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      query.$or = [
        { customerId: regex },
        { firstName: regex },
        { lastName: regex },
        { email: regex },
        { phone: regex },
        { $expr: { $regexMatch: { input: { $concat: [{ $ifNull: ['$firstName', ''] }, ' ', { $ifNull: ['$lastName', ''] }] }, regex: escaped, options: 'i' } } }
      ];
    }

    const maxLimit = Math.min(parseInt(limit, 10) || 10000, 10000);

    const customers = await Customer.find(query)
      .select('customerId email cpf macros firstName lastName phone company address gpsLocation matterCustomerId matterSubscriptionId matterMetadata planStartDate cycleDuration amountPaid discount')
      .sort({ createdAt: -1 })
      .limit(maxLimit);

    res.json({
      success: true,
      data: customers,
      count: customers.length
    });
  } catch (error) {
    console.error('Error fetching customers:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching customers',
      error: error.message
    });
  }
});

router.post('/send-whatsapp-reminder', async (req, res) => {
  try {
    const { customerId, customerName, mealPlan, lastDeliveryDate, remaining, discount, phone } = req.body;

    const recipientPhone = (process.env.GALLABOX_DEFAULT_PHONE || phone || '').replace(/\s+/g, '');

    if (!recipientPhone) {
      return res.status(400).json({ success: false, message: 'No recipient phone number available' });
    }

    let endDate = 'N/A';
    if (lastDeliveryDate) {
      const date = new Date(lastDeliveryDate);
      if (!Number.isNaN(date.getTime())) {
        endDate = date.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
      }
    }

    const formattedPhone = recipientPhone.startsWith('+') ? recipientPhone.slice(1) : recipientPhone;

    const payload = {
      channelId: process.env.GALLABOX_CHANNEL_ID,
      channelType: 'whatsapp',
      recipient: {
        name: customerName || 'Customer',
        phone: formattedPhone,
      },
      whatsapp: {
        type: 'template',
        template: {
          templateName: 'renewal_reminder2_clone',
          bodyValues: {
            name: customerName || 'Customer',
            variable_2: mealPlan || 'Standard',
            variable_3: endDate,
            variable_4: String(remaining ?? 0),
            variable_5: discount || '0',
            variable_6: 'CIRCLE',
          },
          buttonValues: [
            { index: 0, sub_type: 'quick_reply', parameters: { type: 'payload', payload: 'www.matternutrition.xyz' } },
            { index: 1, sub_type: 'quick_reply', parameters: { type: 'payload', payload: 'No Renewal' } },
          ],
        },
      },
    };

    console.log('Gallabox payload:', JSON.stringify(payload, null, 2));

    const response = await fetch('https://server.gallabox.com/devapi/messages/whatsapp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apiKey: process.env.GALLABOX_API_KEY,
        apiSecret: process.env.GALLABOX_API_SECRET,
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    console.log('Gallabox response:', response.status, JSON.stringify(data));

    if (!response.ok) {
      return res.status(response.status).json({ success: false, message: data?.message || 'Gallabox API error', details: data });
    }

    console.log(`WhatsApp reminder sent to ${customerName} (${recipientPhone})`);
    res.json({ success: true, message: 'Reminder sent', data });
  } catch (error) {
    console.error('Error sending WhatsApp reminder:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.patch('/:customerId', async (req, res) => {
  try {
    const allowed = [
      'planStartDate', 'cycleDuration', 'amountPaid', 'discount',
      'firstName', 'lastName', 'phone', 'company', 'address', 'email',
      'partner', 'unlimitedMeals', 'macros',
    ];
    const updates = {};
    allowed.forEach(k => { if (req.body[k] !== undefined) updates[k] = req.body[k]; });

    if (updates.email === '' || updates.email === null) delete updates.email;

    if (updates.partner === '' || updates.partner === null) {
      updates.partner = null;
    } else if (updates.partner) {
      const linkedPartner = await Partner.findById(updates.partner).select('menuSelectionEnabled presetMacros');
      if (!linkedPartner) {
        return res.status(400).json({ success: false, message: 'Partner not found' });
      }
      if (linkedPartner.menuSelectionEnabled) {
        if (req.body.unlimitedMeals === undefined) updates.unlimitedMeals = true;
        if (req.body.macros === undefined) updates.macros = linkedPartner.presetMacros;
      }
    }

    if (req.body.mapsLink !== undefined) {
      const raw = String(req.body.mapsLink ?? '').trim();
      if (!raw) {
        updates.gpsLocation = { lat: null, lng: null, source: null, address: null, geocodedAt: null };
      } else {
        const pin = parsePinInput(raw);
        if (!pin || !isPlausibleCoordinate(pin.lat, pin.lng)) {
          return res.status(400).json({
            success: false,
            message: 'Could not read a location from that. Paste a full Google Maps link that contains the coordinates (open the short link first) or type "lat, lng", e.g. 25.2048, 55.2708.'
          });
        }
        let pinAddress = typeof updates.address === 'string' ? updates.address.trim() : null;
        if (pinAddress === null) {
          const existing = await Customer.findOne({ customerId: req.params.customerId }).select('address').lean();
          pinAddress = String(existing?.address || '').trim();
        }
        updates.gpsLocation = { lat: pin.lat, lng: pin.lng, source: 'manual', address: pinAddress, geocodedAt: new Date() };
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ success: false, message: 'No valid fields to update' });
    }

    const customer = await Customer.findOneAndUpdate(
      { customerId: req.params.customerId },
      { $set: updates, $setOnInsert: { customerId: req.params.customerId } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    res.json({ success: true, data: customer });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ success: false, message: 'That email is already used by another customer' });
    }
    console.error('Error updating customer:', error);
    res.status(500).json({ success: false, message: 'Error updating customer' });
  }
});

router.patch('/:oldCustomerId/rename-id', async (req, res) => {
  try {
    const newCustomerId = String(req.body.newCustomerId || '').trim();
    if (!newCustomerId) {
      return res.status(400).json({ success: false, message: 'newCustomerId is required' });
    }

    const customer = await Customer.findOne({ customerId: req.params.oldCustomerId });
    if (!customer) {
      return res.status(404).json({ success: false, message: 'Customer not found' });
    }

    const oldCustomerId = customer.customerId;
    if (newCustomerId === oldCustomerId) {
      return res.json({ success: true, data: customer, cascaded: null });
    }

    const clash = await Customer.findOne({ customerId: newCustomerId, _id: { $ne: customer._id } }).select('_id');
    if (clash) {
      return res.status(409).json({ success: false, message: `Customer ID "${newCustomerId}" is already in use` });
    }

    customer.customerId = newCustomerId;
    await customer.save();

    const cascadeTargets = [
      ['deliveries', Delivery, 'customerId'],
      ['deliveryChanges', DeliveryChange, 'customerId'],
      ['deliveryIssues', DeliveryIssue, 'customerId'],
      ['bagNotes', BagNote, 'customerId'],
      ['bagsCurrentAssignment', Bag, 'assignedTo.customer.customerId'],
      ['communications', Communication, 'customerId'],
      ['flaggedAlerts', FlaggedAlert, 'customerId'],
      ['slackLogs', SlackLog, 'customerId'],
      ['menuSelectionRecords', MenuSelectionRecord, 'customerId']
    ];

    const cascaded = {};
    const failures = [];
    for (const [label, Model, field] of cascadeTargets) {
      try {
        const result = await Model.updateMany({ [field]: oldCustomerId }, { $set: { [field]: newCustomerId } });
        cascaded[label] = result.modifiedCount || 0;
      } catch (cascadeError) {
        failures.push(label);
        cascaded[label] = `failed: ${cascadeError.message}`;
      }
    }

    console.info('[customer-id-rename]', JSON.stringify({
      from: oldCustomerId,
      to: newCustomerId,
      by: req.user?._id ? String(req.user._id) : null,
      cascaded,
      partialFailure: failures.length > 0 ? failures : null
    }));

    res.json({
      success: true,
      data: customer,
      cascaded,
      partialFailure: failures.length > 0 ? failures : undefined
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ success: false, message: 'That Customer ID is already in use' });
    }
    console.error('Error renaming customer ID:', error);
    res.status(500).json({ success: false, message: 'Error renaming customer ID' });
  }
});

const normalizePhoneDigits = (value) => String(value || '').replace(/\D/g, '');
const phoneSuffix = (value, len = 9) => normalizePhoneDigits(value).slice(-len);

router.get('/match', async (req, res) => {
  try {
    const { email, phone, name, subscriptionId } = req.query;
    const { customer, matchedBy } = await resolveCustomerMatch({ email, phone, name, subscriptionId });
    res.json({ success: true, data: { customer, matchedBy } });
  } catch (error) {
    console.error('Error matching customer:', error);
    res.status(500).json({ success: false, message: 'Error matching customer', error: error.message });
  }
});

router.post('/match/link', async (req, res) => {
  try {
    const { customerId, subscriptionId } = req.body || {};
    if (!customerId || !subscriptionId) {
      return res.status(400).json({ success: false, message: 'customerId and subscriptionId are required' });
    }

    const subId = String(subscriptionId).trim();

    const customer = await relinkSubscription({ subId, customerId });

    res.json({ success: true, data: { customer, matchedBy: 'manual' } });
  } catch (error) {
    if (error instanceof LinkTargetNotFoundError) {
      return res.status(404).json({ success: false, message: 'Customer not found' });
    }
    if (error?.code === 11000) {
      return res.status(409).json({ success: false, message: 'That subscription is already linked to another customer' });
    }
    console.error('Error linking customer to subscription:', error);
    res.status(500).json({ success: false, message: 'Error linking customer', error: error.message });
  }
});

router.post('/match/unlink', async (req, res) => {
  try {
    const { subscriptionId } = req.body || {};
    if (!subscriptionId) {
      return res.status(400).json({ success: false, message: 'subscriptionId is required' });
    }
    await Customer.updateMany(
      { matterSubscriptionId: String(subscriptionId).trim() },
      { $set: { matterSubscriptionId: null } }
    );
    res.json({ success: true });
  } catch (error) {
    console.error('Error unlinking customer from subscription:', error);
    res.status(500).json({ success: false, message: 'Error unlinking customer', error: error.message });
  }
});

router.post('/match/bulk', async (req, res) => {
  try {
    const { subscriptions } = req.body || {};
    if (!Array.isArray(subscriptions) || subscriptions.length === 0) {
      return res.json({ success: true, data: { unmatchedIds: [] } });
    }

    const customers = await Customer.find({})
      .select('email firstName lastName phone matterSubscriptionId')
      .lean();

    const results = resolveCustomerMatchBulk(customers, subscriptions);

    const unmatchedIds = subscriptions
      .filter((s) => s && s.subscriptionId != null)
      .map((s) => String(s.subscriptionId))
      .filter((subId) => !results.get(subId)?.customer);

    res.json({ success: true, data: { unmatchedIds } });
  } catch (error) {
    console.error('Error bulk-matching customers:', error);
    res.status(500).json({ success: false, message: 'Error bulk-matching customers', error: error.message });
  }
});

router.get('/email/:email', async (req, res) => {
  try {
    const customer = await Customer.findOne({ email: buildEmailRegex(req.params.email) });

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: 'Customer not found'
      });
    }

    res.json({
      success: true,
      data: customer
    });
  } catch (error) {
    console.error('Error fetching customer:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching customer',
      error: error.message
    });
  }
});

router.get('/:customerId/location', async (req, res) => {
  try {
    const query = { customerId: req.params.customerId, address: { $exists: true, $ne: '' } };
    if (req.user.role === 'driver') query.driver = req.user._id;
    const delivery = await Delivery.findOne(
      query,
      { address: 1, zone: 1, gpsLocation: 1 }
    ).sort({ scheduledTime: -1 }).lean();

    if (!delivery) {
      return res.json({ success: true, data: null });
    }

    res.json({
      success: true,
      data: {
        address: delivery.address || '',
        zone: delivery.zone || '',
        gpsLocation: delivery.gpsLocation || null
      }
    });
  } catch (error) {
    console.error('Error fetching customer location:', error);
    res.status(500).json({ success: false, message: 'Error fetching customer location' });
  }
});

export default router;
