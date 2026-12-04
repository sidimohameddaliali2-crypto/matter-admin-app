import { saveReportingDelivery } from './reportingOutbox.js';
import axios from 'axios';
import User from '../models/User.js';
import Delivery from '../models/Delivery.js';


const calculateDistance = (lat1, lon1, lat2, lon2) => {
  if (!lat1 || !lon1 || !lat2 || !lon2) return Infinity;
  
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
};

const getDriverLocation = async (driverId) => {
  try {
    const lastDelivery = await Delivery.findOne({
      driver: driverId,
      status: 'delivered'
    })
      .sort({ updatedAt: -1 })
      .select('gpsLocation')
      .lean();

    if (lastDelivery?.gpsLocation?.lat && lastDelivery?.gpsLocation?.lng) {
      return {
        lat: lastDelivery.gpsLocation.lat,
        lng: lastDelivery.gpsLocation.lng
      };
    }

    const driver = await User.findById(driverId).select('profile').lean();
    return driver?.profile?.location || null;
  } catch (error) {
    console.error('Error getting driver location:', error);
    return null;
  }
};

const getDriverWorkload = async (driverId, date) => {
  try {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    const deliveries = await Delivery.find({
      driver: driverId,
      scheduledTime: { $gte: startOfDay, $lte: endOfDay },
      status: { $in: ['pending', 'assigned', 'in_progress', 'delivered'] }
    }).lean();

    return {
      total: deliveries.length,
      pending: deliveries.filter(d => d.status === 'pending' || d.status === 'assigned').length,
      inProgress: deliveries.filter(d => d.status === 'in_progress').length,
      delivered: deliveries.filter(d => d.status === 'delivered').length
    };
  } catch (error) {
    console.error('Error getting driver workload:', error);
    return { total: 0, pending: 0, inProgress: 0, delivered: 0 };
  }
};

const getDriverPerformance = async (driverId) => {
  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const deliveries = await Delivery.find({
      driver: driverId,
      updatedAt: { $gte: thirtyDaysAgo }
    })
      .select('status lateMinutes earlyMinutes')
      .lean();

    const total = deliveries.length;
    const completed = deliveries.filter(d => d.status === 'delivered').length;
    const onTime = deliveries.filter(d => 
      d.status === 'delivered' && !d.lateMinutes && !d.earlyMinutes
    ).length;
    const late = deliveries.filter(d => d.lateMinutes > 0).length;

    return {
      completionRate: total > 0 ? (completed / total) * 100 : 0,
      onTimeRate: completed > 0 ? (onTime / completed) * 100 : 0,
      lateRate: completed > 0 ? (late / completed) * 100 : 0,
      totalDeliveries: total
    };
  } catch (error) {
    console.error('Error getting driver performance:', error);
    return { completionRate: 0, onTimeRate: 0, lateRate: 0, totalDeliveries: 0 };
  }
};

const calculateDriverScore = (driver, delivery, options = {}) => {
  let score = 0;

  if (driver.workload.total >= 35) {
    return 0;
  }

  if (driver.areas && delivery.area && driver.areas.includes(delivery.area)) {
    score += 50;
  } else if (delivery.area) {
    score -= 30;
  }

  const workloadScore = Math.max(0, 30 - (driver.workload.total * 1.5));
  score += workloadScore;

  if (driver.distance !== null && driver.distance !== Infinity) {
    const distanceScore = Math.max(0, 20 - driver.distance);
    score += distanceScore;
  } else {
    score += 10;
  }

  const performanceBonus = (driver.performance.onTimeRate / 100) * 15;
  score += performanceBonus;

  if (driver.preferredCompanies && delivery.company && 
      driver.preferredCompanies.includes(delivery.company)) {
    score += 10;
  }

  if (driver.workload.inProgress > 0) {
    score -= 10;
  }

  return Math.max(0, Math.min(100, score));
};

const useOpenAIAssignment = async (drivers, delivery) => {
  if (!process.env.OPENAI_API_KEY) {
    return null;
  }

  try {
    const prompt = `You are an AI assistant for a delivery management system. Analyze the following data and recommend the best driver for this delivery.

Delivery Details:
- Location: ${delivery.address}
- Area: ${delivery.area || 'Unknown'}
- Company: ${delivery.company || 'Unknown'}
- Customer: ${delivery.customerName}
- Scheduled Time: ${delivery.scheduledTime}

Available Drivers:
${drivers.map((d, i) => `
Driver ${i + 1}:
- Name: ${d.name}
- Distance: ${d.distance === Infinity ? 'Unknown' : d.distance.toFixed(2) + ' km'}
- Current Workload: ${d.workload.pending} pending, ${d.workload.inProgress} in progress
- Performance: ${d.performance.onTimeRate.toFixed(1)}% on-time rate
- Areas: ${d.areas?.join(', ') || 'Any'}
- Score: ${d.score.toFixed(1)}
`).join('\n')}

Based on distance, workload, performance, and area knowledge, which driver should be assigned? Respond with ONLY the driver number (1, 2, 3, etc.) and a brief one-sentence reason.`;

    const response = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'system', content: 'You are an expert logistics AI that assigns deliveries to drivers optimally.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.3,
        max_tokens: 100
      },
      {
        headers: {
          'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
          'Content-Type': 'application/json'
        },
        timeout: 10000
      }
    );

    const aiResponse = response.data.choices[0].message.content.trim();
    console.log('OpenAI recommendation:', aiResponse);

    const match = aiResponse.match(/(\d+)/);
    if (match) {
      const driverIndex = parseInt(match[1]) - 1;
      if (driverIndex >= 0 && driverIndex < drivers.length) {
        return {
          driver: drivers[driverIndex],
          reason: aiResponse,
          method: 'openai'
        };
      }
    }

    return null;
  } catch (error) {
    console.error('OpenAI assignment error:', error.message);
    return null;
  }
};

/**
 * Main function: Auto-assign a delivery to the best available driver
 * @param {Object} delivery - The delivery to assign
 * @param {Object} options - Assignment options (useAI, maxDistance, etc.)
 * @returns {Object} - Assigned driver and assignment details
 */
export const autoAssignDelivery = async (delivery, options = {}) => {
  try {
    const {
      useAI = false,
      maxDistance = 50,
      minScore = 20,
      excludeDrivers = [],
      maxDeliveriesPerDriver = 35
    } = options;

    console.log(`🤖 Auto-assigning delivery ${delivery._id}...`);

    const drivers = await User.find({
      role: 'driver',
      _id: { $nin: excludeDrivers },
      'profile.isActive': { $ne: false }
    })
      .select('profile email')
      .lean();

    if (drivers.length === 0) {
      throw new Error('No available drivers found');
    }

    console.log(`Found ${drivers.length} available drivers`);

    const enrichedDrivers = await Promise.all(
      drivers.map(async (driver) => {
        const location = await getDriverLocation(driver._id);
        const workload = await getDriverWorkload(driver._id, delivery.scheduledTime);
        const performance = await getDriverPerformance(driver._id);

        const distance = delivery.gpsLocation?.lat && delivery.gpsLocation?.lng && location
          ? calculateDistance(
              location.lat,
              location.lng,
              delivery.gpsLocation.lat,
              delivery.gpsLocation.lng
            )
          : Infinity;

        return {
          id: driver._id,
          name: `${driver.profile?.firstName || ''} ${driver.profile?.lastName || ''}`.trim() || driver.email,
          email: driver.email,
          location,
          distance,
          workload,
          performance,
          areas: driver.profile?.areas || [],
          preferredCompanies: driver.profile?.preferredCompanies || [],
          isAvailable: distance === Infinity ? true : distance <= maxDistance
        };
      })
    );

    const scoredDrivers = enrichedDrivers.map(driver => ({
      ...driver,
      score: calculateDriverScore(driver, delivery, options)
    }));

    const eligibleDrivers = scoredDrivers
      .filter(d => d.score >= minScore)
      .sort((a, b) => b.score - a.score);

    if (eligibleDrivers.length === 0) {
      throw new Error('No eligible drivers found within criteria');
    }

    console.log(`${eligibleDrivers.length} eligible drivers found`);
    console.log('Delivery Zone:', delivery.area || 'Not specified');
    console.log('Top 3 candidates:', eligibleDrivers.slice(0, 3).map(d => ({
      name: d.name,
      score: d.score.toFixed(1),
      zone: d.areas.join(', ') || 'No zones',
      zoneMatch: d.areas.includes(delivery.area) ? '✓' : '✗',
      workload: `${d.workload.total}/35`,
      distance: d.distance === Infinity ? 'Unknown' : d.distance.toFixed(2) + ' km'
    })));

    let assignmentResult = null;
    if (useAI) {
      assignmentResult = await useOpenAIAssignment(eligibleDrivers.slice(0, 5), delivery);
    }

    if (!assignmentResult) {
      assignmentResult = {
        driver: eligibleDrivers[0],
        reason: `Best match based on score: ${eligibleDrivers[0].score.toFixed(1)}/100`,
        method: 'rule-based'
      };
    }

    console.log(`✅ Assigned to ${assignmentResult.driver.name} (${assignmentResult.method})`);

    return {
      success: true,
      assignedDriver: {
        id: assignmentResult.driver.id,
        name: assignmentResult.driver.name,
        email: assignmentResult.driver.email
      },
      score: assignmentResult.driver.score,
      distance: assignmentResult.driver.distance,
      reason: assignmentResult.reason,
      method: assignmentResult.method,
      alternativeDrivers: eligibleDrivers.slice(1, 4).map(d => ({
        id: d.id,
        name: d.name,
        score: d.score,
        distance: d.distance
      }))
    };
  } catch (error) {
    console.error('Auto-assignment error:', error);
    throw error;
  }
};

export const batchAutoAssign = async (deliveries, options = {}) => {
  const results = {
    success: [],
    failed: []
  };

  console.log(`📦 Batch assigning ${deliveries.length} deliveries...`);

  for (const delivery of deliveries) {
    try {
      const assignment = await autoAssignDelivery(delivery, options);
      
      delivery.driver = assignment.assignedDriver.id;
      delivery.status = 'assigned';
      await saveReportingDelivery(delivery);

      results.success.push({
        deliveryId: delivery._id,
        assignment
      });
    } catch (error) {
      results.failed.push({
        deliveryId: delivery._id,
        error: error.message
      });
    }
  }

  return results;
};

export default {
  autoAssignDelivery,
  batchAutoAssign
};
