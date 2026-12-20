/**
 * Customer and garage operational analytics service.
 */
const { DateTime } = require('luxon');
const { ValidationError } = require('../core/errors');

function createAnalyticsService({ repos }) {
  async function getOwnerAnalytics(ownerUserId) {
    const vehicles = await repos.vehicles.findAllActiveByOwner(ownerUserId);
    const vehicleIds = vehicles.map((v) => String(v._id));
    const services = await repos.serviceRecords.findByVehicleIds(vehicleIds);

    const expensesByMonth = new Map();
    const categoryCounts = new Map();
    const fleetKmByVehicle = new Map();

    for (const v of vehicles) {
      const km = parseInt(v.currentOdometerKm || 0, 10);
      fleetKmByVehicle.set(String(v._id), {
        name: `${v.brand || ''} ${v.variant || ''}`.trim() || 'Unknown Vehicle',
        maxKm: Number.isNaN(km) ? 0 : km,
      });
    }

    for (const s of services) {
      try {
        const dt = DateTime.fromISO(String(s.serviceDate || ''), { zone: 'utc' });
        const monthKey = dt.isValid ? dt.toFormat('yyyy-MM') : null;
        const cost = Number.isNaN(parseFloat(s.totalCost || 0)) ? 0 : parseFloat(s.totalCost || 0);
        if (monthKey) expensesByMonth.set(monthKey, (expensesByMonth.get(monthKey) || 0) + cost);
      } catch {
        // ignore
      }

      const cat = s.serviceCategory || 'Other';
      categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);

      try {
        const sKm = parseInt(s.odometerKm || 0, 10);
        const vId = s.vehicleId;
        if (fleetKmByVehicle.has(vId) && !Number.isNaN(sKm)) {
          const cur = fleetKmByVehicle.get(vId);
          if (sKm > cur.maxKm) cur.maxKm = sKm;
        }
      } catch {
        // ignore
      }
    }

    const sortedMonths = [...expensesByMonth.keys()].sort();
    const expenseTrend = sortedMonths.map((m) => ({ month: m, cost: expensesByMonth.get(m) }));
    const categoryDistribution = [...categoryCounts.entries()].map(([name, value]) => ({ name, value }));
    const fleetItems = [...fleetKmByVehicle.values()];
    const totalFleetKm = fleetItems.reduce((acc, item) => acc + (item.maxKm || 0), 0);
    const usageDistribution = fleetItems.filter((v) => (v.maxKm || 0) > 0).map((v) => ({ name: v.name || 'Unknown', km: v.maxKm }));

    return {
      expenseTrend,
      categoryDistribution,
      totalFleetKm,
      usageDistribution,
      totalVehicles: vehicles.length,
      totalServices: services.length,
    };
  }

  async function getGarageAnalytics(ownerUserId, days) {
    const garage = await repos.garages.findByOwner(ownerUserId, { activeOnly: true });
    if (!garage) {
      throw new ValidationError('Create your garage profile first');
    }

    let cutoffDate = null;
    if (days && days !== 'all') {
      const d = parseInt(days, 10);
      if (!Number.isNaN(d) && d > 0) {
        cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - d);
      }
    }

    const [bookings, services] = await Promise.all([
      repos.bookings.listForGarageAnalytics(garage._id, cutoffDate),
      repos.garageServices.listAllForGarage(garage._id),
    ]);

    const monthlyBookings = new Map();
    const monthlyRevenue = new Map();
    const statusCounts = new Map();
    const serviceCounts = new Map();

    let totalRevenue = 0;
    let completedCount = 0;
    let pendingCount = 0;

    for (const b of bookings) {
      const dt = DateTime.fromJSDate(b.createdAt instanceof Date ? b.createdAt : new Date(b.createdAt), { zone: 'utc' });
      const monthKey = dt.isValid ? dt.toFormat('MMM yy') : null;
      if (monthKey) monthlyBookings.set(monthKey, (monthlyBookings.get(monthKey) || 0) + 1);

      const status = String(b.status || 'UNKNOWN').toUpperCase();
      statusCounts.set(status, (statusCounts.get(status) || 0) + 1);

      if (status === 'PENDING' || status === 'REQUESTED') pendingCount++;
      if (status === 'COMPLETED') {
        completedCount++;
        const price = parseFloat((b.snapshots && b.snapshots.service && b.snapshots.service.price) || 0);
        if (!Number.isNaN(price)) {
          totalRevenue += price;
          if (monthKey) monthlyRevenue.set(monthKey, (monthlyRevenue.get(monthKey) || 0) + price);
        }
      }

      const serviceTitle = (b.snapshots && b.snapshots.service && b.snapshots.service.title) || 'Other';
      serviceCounts.set(serviceTitle, (serviceCounts.get(serviceTitle) || 0) + 1);
    }

    const parseMonth = (s) => DateTime.fromFormat(s, 'MMM yy', { zone: 'utc' }).toMillis();
    const allMonths = [...new Set([...monthlyBookings.keys(), ...monthlyRevenue.keys()])].sort((a, b) => parseMonth(a) - parseMonth(b));

    return {
      bookingsByMonth: allMonths.map((m) => ({ month: m, count: monthlyBookings.get(m) || 0 })),
      revenueByMonth: allMonths.map((m) => ({ month: m, revenue: monthlyRevenue.get(m) || 0 })),
      statusDistribution: [...statusCounts.entries()].map(([name, value]) => ({ name, value })),
      topServices: [...serviceCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, count]) => ({ name, bookings: count })),
      totalBookings: bookings.length,
      pendingCount,
      completedCount,
      totalRevenue,
      totalServices: services.length,
    };
  }

  return { getOwnerAnalytics, getGarageAnalytics };
}

module.exports = { createAnalyticsService };
