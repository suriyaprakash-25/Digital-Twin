// Cross-role Free Beta journey through the real UI against the real backend and a throwaway MongoDB:
// owner adds a vehicle and books the seeded garage -> garage accepts, starts and completes the job
// (service summary/bill generated without online payment) -> owner verifies Free Beta restrictions,
// views service summary & resale waitlist -> session survives reload -> sign-out locks protected pages.
//
// Serial: every step depends on the previous one, so a failure skips the rest.
import { test, expect } from '@playwright/test';
import { ACCOUNTS, API_URL, SEEDED_GARAGE } from './support/env.js';
import { apiGetFromPage, loginViaUi, logoutViaUi, newRoleContext, openFromSidebar } from './support/browser.js';

test.describe.configure({ mode: 'serial' });

const VEHICLE_NUMBER = `TN09E2E${Date.now().toString().slice(-6)}`;
const EXPECTED_GRAND_TOTAL = '1,180.00';

const isApi = (method, path) => (r) => r.request().method() === method && r.url().split('?')[0] === `${API_URL}/api${path}`;
const isApiPrefix = (method, prefix) => (r) => r.request().method() === method && r.url().startsWith(`${API_URL}/api${prefix}`);

async function expectOk(response, label) {
  expect(response.ok(), `${label} -> HTTP ${response.status()}: ${await response.text().catch(() => '')}`).toBeTruthy();
  return response;
}

function bookingCard(page, buttonName) {
  return page
    .locator('div')
    .filter({ hasText: VEHICLE_NUMBER })
    .filter({ has: page.getByRole('button', { name: buttonName, exact: true }) })
    .last();
}

test.describe('cross-role Free Beta booking, service summary, and waitlist journey', () => {
  let ownerContext;
  let garageContext;
  let owner;
  let garage;
  let invoiceNumber;
  let vehicleId;

  test.beforeAll(async ({ browser }) => {
    ownerContext = await newRoleContext(browser);
    garageContext = await newRoleContext(browser);
    owner = await ownerContext.newPage();
    garage = await garageContext.newPage();
  });

  test.afterAll(async () => {
    await ownerContext?.close();
    await garageContext?.close();
  });

  test('1. owner signs in and adds a vehicle', async () => {
    await loginViaUi(owner, ACCOUNTS.owner);
    await expect(owner.getByText('DrivePortz is now in Free Beta! Explore all features at no cost.')).toBeVisible();
    await openFromSidebar(owner, 'Add Vehicle', '/add-vehicle');
    await expect(owner.getByRole('heading', { name: 'Register Vehicle' })).toBeVisible();

    await owner.getByLabel(/^Vehicle Number/).fill(VEHICLE_NUMBER);
    await owner.getByLabel('Brand', { exact: true }).fill('Honda');
    await owner.getByLabel(/^Model Name/).fill('City');
    await owner.getByLabel(/^Fuel Type/).selectOption('Petrol');
    await owner.getByLabel(/^Manufacturing Year/).fill('2021');
    await owner.getByLabel(/^Current Odometer/).fill('15000');

    const [response] = await Promise.all([
      owner.waitForResponse(isApi('POST', '/vehicles/add')),
      owner.getByRole('button', { name: /Register Complete Profiling/ }).click(),
    ]);
    await expectOk(response, 'add vehicle');
    const created = await response.json();
    vehicleId = created.vehicleId || created.id || created._id;
    await expect(owner.getByRole('heading', { name: 'Vehicle Added Successfully' })).toBeVisible();
  });

  test('2. owner requests a free booking for the seeded garage service', async () => {
    await openFromSidebar(owner, 'Garages', '/marketplace');
    await expect(owner.getByText('Booking is completely free during DrivePortz Beta. Pay the garage directly for services at the garage.')).toBeVisible();
    const vehicleSelect = owner.getByLabel('Vehicle', { exact: true });
    await expect(vehicleSelect.locator('option', { hasText: VEHICLE_NUMBER })).toHaveCount(1);
    await vehicleSelect.selectOption({ label: VEHICLE_NUMBER });

    const request = owner.getByRole('button', { name: `Request ${SEEDED_GARAGE.serviceTitle} at ${SEEDED_GARAGE.name}` });
    await expect(request).toBeEnabled();
    const [response] = await Promise.all([
      owner.waitForResponse(isApi('POST', '/bookings')),
      request.click(),
    ]);
    await expectOk(response, 'create booking');
    expect(response.request().postDataJSON()).toMatchObject({ serviceId: expect.any(String), vehicleId: expect.any(String) });
    await expect(owner.getByText(`Booking requested for ${SEEDED_GARAGE.serviceTitle}!`, { exact: false })).toBeVisible();
  });

  test('3. garage accepts, starts and completes the booking without online payment collection', async () => {
    await loginViaUi(garage, ACCOUNTS.garage);
    await expect(garage.getByText('DrivePortz Beta: No platform commission or online payment collection. Customers pay you directly at your garage.')).toBeVisible();
    await expect(garage.getByRole('heading', { name: 'Booking Requests' })).toBeVisible();

    const [accepted] = await Promise.all([
      garage.waitForResponse(isApiPrefix('PATCH', '/bookings/')),
      bookingCard(garage, 'Accept Booking').getByRole('button', { name: 'Accept Booking' }).click(),
    ]);
    await expectOk(accepted, 'accept booking');
    expect(accepted.request().postDataJSON()).toEqual({ status: 'ACCEPTED' });

    const [started] = await Promise.all([
      garage.waitForResponse(isApiPrefix('PATCH', '/bookings/')),
      bookingCard(garage, 'Start Job').getByRole('button', { name: 'Start Job' }).click(),
    ]);
    await expectOk(started, 'start job');
    expect(started.request().postDataJSON()).toEqual({ status: 'IN_PROGRESS' });

    await bookingCard(garage, 'Mark Complete').getByRole('button', { name: 'Mark Complete', exact: true }).click();
    await expect(garage).toHaveURL(/\/garage\/add-service\?.*completionMode=true/);
    await expect(garage.getByRole('heading', { name: 'Complete Service' })).toBeVisible();
    await expect(garage.getByText('Completion Mode', { exact: true })).toBeVisible();
    await expect(garage.getByText(VEHICLE_NUMBER).first()).toBeVisible();

    await garage.getByLabel(/^Current Odometer/).fill('15500');
    const labourRate = garage.getByLabel('Labour item 1 rate per hour in rupees');
    await expect(labourRate).toHaveValue(String(SEEDED_GARAGE.servicePrice));

    await garage.getByRole('button', { name: /Complete Service & Generate Invoice/ }).click();
    const confirm = garage.getByRole('dialog', { name: 'Confirm Invoice Generation' });
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(EXPECTED_GRAND_TOTAL);

    const [completed] = await Promise.all([
      garage.waitForResponse(isApi('POST', '/services/complete')),
      confirm.getByRole('button', { name: 'Confirm & Generate' }).click(),
    ]);
    await expectOk(completed, 'complete service');
    const body = await completed.json();
    expect(body.success).toBe(true);
    expect(body.paymentStatus).toBe('DIRECT_AT_GARAGE');
    expect(body.onlinePaymentsEnabled).toBe(false);
    invoiceNumber = body.invoiceNumber;
    expect(invoiceNumber).toBeTruthy();

    await expect(garage.getByRole('heading', { name: 'Service Completed Successfully' })).toBeVisible();
    await expect(garage.getByText(invoiceNumber, { exact: true }).first()).toBeVisible();
    await expect(garage.getByText('Pay Directly at Garage')).toBeVisible();
  });

  test('4. owner sees service summary without Pay Now, payment APIs fail closed, and waitlist works', async () => {
    await owner.goto(`/service-history/${vehicleId}`);
    await expect(owner.getByText(invoiceNumber)).toBeVisible();
    await expect(owner.getByRole('button', { name: /Pay/i })).toHaveCount(0);
    await expect(owner.getByText('Online payments are unavailable during the free beta. Please pay the garage directly.')).toBeVisible();

    // Backend enforces payment lock even if called directly.
    const blocked = await owner.evaluate(async (apiUrl) => {
      const res = await fetch(`${apiUrl}/api/payments/create-order`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'DrivePortz' },
        body: JSON.stringify({ serviceId: 'test' }),
      });
      return { status: res.status, body: await res.json() };
    }, API_URL);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('PAYMENTS_DISABLED_IN_BETA');

    // Legacy /payments route redirects cleanly to dashboard.
    await owner.goto('/payments');
    await expect(owner).toHaveURL(/\/user-dashboard$/);

    // Resale report & Premium Waitlist
    await owner.goto(`/resale-report/${vehicleId}`);
    await expect(owner.getByRole('heading', { name: 'Premium Vehicle Report' })).toBeVisible();
    await owner.getByRole('button', { name: 'Join the Waitlist' }).click();
    await owner.getByLabel(/^Phone Number/).fill('9876543210');
    await owner.getByRole('button', { name: 'Join the Waitlist' }).click();
    await expect(owner.getByText("You're on the list! We'll notify you when the Premium Vehicle Report launches.")).toBeVisible();
  });

  test('5. owner reloads and is still signed in (cookie session restore)', async () => {
    await owner.goto('/user-dashboard');
    await owner.reload();
    await expect(owner).toHaveURL(/\/user-dashboard$/);
    await expect(owner.getByRole('heading', { name: 'User Dashboard' })).toBeVisible();
    const storageKeys = await owner.evaluate(() => Object.keys(window.localStorage));
    expect(storageKeys).not.toContain('token');
  });

  test('6. owner signs out and protected pages redirect to login', async () => {
    await logoutViaUi(owner);
    const cookies = await ownerContext.cookies(API_URL);
    expect(cookies.find((c) => c.name === 'dp_session')).toBeUndefined();

    for (const path of ['/user-dashboard', '/add-vehicle']) {
      await owner.goto(path);
      await expect(owner, `${path} should require a session`).toHaveURL(/\/login$/);
    }
    const session = await apiGetFromPage(owner, '/auth/session');
    expect(session.status).toBe(401);
  });
});
