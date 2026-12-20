/**
 * System health check and readiness service.
 */
const { publicBetaSnapshot, getBetaConfig } = require('../config/betaConfig');
const { getMongoStatus } = require('../db');

function financialJobsStatus() {
  const requested = String(process.env.FINANCIAL_JOBS_ENABLED || '').trim().toLowerCase() === 'true';
  return requested ? 'blocked_not_started' : 'disabled';
}

function createSystemHealthService({ getRepos, mongoStatusFn = getMongoStatus }) {
  async function pingDatabase() {
    const mongoStatus = mongoStatusFn();
    let dbOk = false;
    try {
      if (mongoStatus.connected) {
        await getRepos().financialGovernance.ping();
        dbOk = true;
      }
    } catch {
      dbOk = false;
    }
    return { mongoStatus, dbOk, healthy: mongoStatus.connected && dbOk };
  }

  async function getReadiness() {
    const { mongoStatus, dbOk, healthy } = await pingDatabase();
    return {
      statusCode: healthy ? 200 : 503,
      body: {
        status: healthy ? 'READY' : 'NOT_READY',
        timestamp: new Date().toISOString(),
        database: { connected: mongoStatus.connected, pingOk: dbOk },
      },
    };
  }

  async function getHealth() {
    const { healthy } = await pingDatabase();
    const beta = publicBetaSnapshot();
    return {
      statusCode: healthy ? 200 : 503,
      body: {
        status: healthy ? 'healthy' : 'unhealthy',
        timestamp: new Date().toISOString(),
        environment: process.env.NODE_ENV || 'development',
        beta,
        services: {
          database: healthy ? 'healthy' : 'degraded',
          razorpay: beta.betaMode ? 'disabled_in_beta' : (process.env.RAZORPAY_KEY_ID ? 'configured' : 'not_configured'),
          cashfree: beta.betaMode ? 'disabled_in_beta' : (process.env.CASHFREE_APP_ID ? 'configured' : 'not_configured'),
          settlement: beta.betaMode ? 'disabled_in_beta' : (process.env.SETTLEMENT_PROVIDER || 'mock'),
          financialJobs: financialJobsStatus(),
        },
      },
    };
  }

  async function getDetailedDiagnostics() {
    const repos = getRepos();
    const mongoStatus = mongoStatusFn();
    let dbStats = null;
    try {
      dbStats = await repos.financialGovernance.stats();
    } catch {
      // ignore db stats errors
    }

    const [settlementCount, alertCount, riskCaseCount] = await Promise.all([
      repos.settlements.count(),
      repos.financialGovernance.countOpenAlerts(),
      repos.financialGovernance.countOpenRiskCases(),
    ]);

    return {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      memoryUsage: process.memoryUsage(),
      database: {
        connected: mongoStatus.connected,
        dbName: mongoStatus.dbName,
        collections: dbStats?.collections || 0,
        objects: dbStats?.objects || 0,
      },
      financialMetrics: {
        totalSettlements: settlementCount,
        openAlerts: alertCount,
        openRiskCases: riskCaseCount,
      },
      configuration: {
        nodeEnv: process.env.NODE_ENV || 'development',
        betaMode: getBetaConfig().betaMode,
        paymentsEnabled: getBetaConfig().paymentsEnabled,
        settlementMode: process.env.SETTLEMENT_MODE || 'MOCK_TEST_MODE',
        settlementProvider: process.env.SETTLEMENT_PROVIDER || 'mock',
        financialJobs: financialJobsStatus(),
        minSettlementAmount: process.env.MIN_SETTLEMENT_AMOUNT || 500,
        highValueThreshold: process.env.HIGH_VALUE_SETTLEMENT_THRESHOLD || 50000,
      },
    };
  }

  return { getReadiness, getHealth, getDetailedDiagnostics };
}

module.exports = { createSystemHealthService };
