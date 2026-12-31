import * as fs from 'fs';
import { cardPaymentsEnabled } from '../modules/payment/card-payments';
import { smsCodesAvailable } from '../common/otp/sms-availability';
import * as path from 'path';

// Minimal type declaration for js-yaml in test
// eslint-disable-next-line @typescript-eslint/no-require-imports
const yaml = require('js-yaml') as { load: (content: string) => unknown };

interface RenderEnvVar {
  key: string;
  value?: string;
  sync?: boolean;
  generateValue?: boolean;
  fromService?: {
    type: string;
    name: string;
    envVarKey?: string;
    property?: string;
  };
}

interface RenderService {
  type: string;
  name: string;
  runtime: string;
  buildCommand?: string;
  preDeployCommand?: string;
  startCommand?: string;
  healthCheckPath?: string;
  region?: string;
  plan?: string;
  maxmemoryPolicy?: string;
  ipAllowList?: unknown[];
  envVars?: RenderEnvVar[];
}

interface RenderBlueprint {
  services: RenderService[];
}

describe('Phase 6.5 Task 4: Deployment Configuration (render.yaml & DEPLOY.md)', () => {
  const rootDir = path.resolve(__dirname, '../../');
  const renderYamlPath = path.join(rootDir, 'render.yaml');
  const deployMdPath = path.join(rootDir, 'DEPLOY.md');

  let blueprint: RenderBlueprint;

  beforeAll(() => {
    expect(fs.existsSync(renderYamlPath)).toBe(true);
    expect(fs.existsSync(deployMdPath)).toBe(true);

    const fileContent = fs.readFileSync(renderYamlPath, 'utf8');
    blueprint = yaml.load(fileContent) as RenderBlueprint;
  });

  describe('1. Services Architecture', () => {
    it('declares a web service and a background worker from this single codebase, plus one Render Key Value', () => {
      expect(blueprint.services).toBeDefined();
      expect(blueprint.services.length).toBe(3);

      const types = blueprint.services.map((s) => s.type).sort();
      expect(types).toEqual(['keyvalue', 'web', 'worker']);
    });

    it('configures web service with start:prod and background worker with start:worker', () => {
      const webService = blueprint.services.find((s) => s.type === 'web');
      const workerService = blueprint.services.find((s) => s.type === 'worker');

      expect(webService).toBeDefined();
      expect(workerService).toBeDefined();

      expect(webService?.startCommand).toMatch(/npm run start:prod/);
      expect(workerService?.startCommand).toMatch(/npm run start:worker/);
    });

    it('points web service health check path at /health', () => {
      const webService = blueprint.services.find((s) => s.type === 'web');
      expect(webService?.healthCheckPath).toBe('/health');
    });
  });

  describe('2. Database Migrations (Schema Creation)', () => {
    it('configures preDeployCommand for prisma migrate deploy on web service only', () => {
      const webService = blueprint.services.find((s) => s.type === 'web');
      const workerService = blueprint.services.find((s) => s.type === 'worker');

      // Web service runs migrations before switching traffic, with the Prisma
      // pinned in package.json (npm run never downloads a newer one, which
      // `npx prisma` would do if node_modules lacked it).
      expect(webService?.preDeployCommand).toBe('npm run migrate:deploy');
      const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
      expect(pkg.scripts['migrate:deploy']).toBe('prisma migrate deploy');
      expect(pkg.devDependencies.prisma).toMatch(/^\d+\.\d+\.\d+$/);

      // Worker service must NOT run migrations to prevent concurrent execution conflicts
      expect(workerService?.preDeployCommand).toBeUndefined();
    });
  });

  describe('3. PROCESS_ROLE Gating & Environment Declarations', () => {
    it('explicitly declares PROCESS_ROLE=web on web service and PROCESS_ROLE=worker on worker service', () => {
      const webService = blueprint.services.find((s) => s.type === 'web');
      const workerService = blueprint.services.find((s) => s.type === 'worker');

      const webRoleVar = webService?.envVars?.find((v) => v.key === 'PROCESS_ROLE');
      const workerRoleVar = workerService?.envVars?.find((v) => v.key === 'PROCESS_ROLE');

      expect(webRoleVar).toBeDefined();
      expect(webRoleVar?.value).toBe('web');

      expect(workerRoleVar).toBeDefined();
      expect(workerRoleVar?.value).toBe('worker');
    });

    it('declares database and redis environment variables for both services without committed values', () => {
      const webService = blueprint.services.find((s) => s.type === 'web');
      const workerService = blueprint.services.find((s) => s.type === 'worker');

      // Render Key Value on the private network has no password, so
      // REDIS_PASSWORD (an Upstash leftover) is no longer declared.
      const requiredKeys = [
        'DATABASE_URL',
        'REDIS_HOST',
        'REDIS_PORT',
        'REDIS_TLS',
        'JWT_SECRET',
        'PUBLIC_APP_URL',
      ];

      for (const key of requiredKeys) {
        const webVar = webService?.envVars?.find((v) => v.key === key);
        const workerVar = workerService?.envVars?.find((v) => v.key === key);

        expect(webVar).toBeDefined();
        expect(workerVar).toBeDefined();

        // Must not commit hardcoded credentials
        if (webVar?.value) {
          expect(webVar.value).not.toMatch(/postgres:\/\/|redis:\/\/|password/i);
        }
      }
    });

    it('generates LOGIN_CODE_SECRET on the web service and shares it with the worker the same way as JWT_SECRET', () => {
      const webService = blueprint.services.find((s) => s.type === 'web');
      const workerService = blueprint.services.find((s) => s.type === 'worker');
      const webVar = webService?.envVars?.find((v) => v.key === 'LOGIN_CODE_SECRET');
      const workerVar = workerService?.envVars?.find((v) => v.key === 'LOGIN_CODE_SECRET');

      expect(webVar).toBeDefined();
      expect(webVar?.generateValue).toBe(true);
      expect(webVar?.value).toBeUndefined();
      expect(workerVar?.fromService).toEqual({
        type: 'web',
        name: 'laboura-api',
        envVarKey: 'LOGIN_CODE_SECRET',
      });

      const deploy = fs.readFileSync(deployMdPath, 'utf8');
      expect(deploy).toContain('LOGIN_CODE_SECRET');
    });

    it('configures PUBLIC_APP_URL without a committed value and shares it with the worker', () => {
      const webService = blueprint.services.find((s) => s.type === 'web');
      const workerService = blueprint.services.find((s) => s.type === 'worker');
      const webVar = webService?.envVars?.find((v) => v.key === 'PUBLIC_APP_URL');
      const workerVar = workerService?.envVars?.find((v) => v.key === 'PUBLIC_APP_URL');

      expect(webVar).toMatchObject({ key: 'PUBLIC_APP_URL', sync: false });
      expect(webVar?.value).toBeUndefined();
      expect(workerVar?.fromService).toEqual({
        type: 'web', name: 'laboura-api', envVarKey: 'PUBLIC_APP_URL',
      });
      expect(fs.readFileSync(deployMdPath, 'utf8')).toMatch(/PUBLIC_APP_URL.*public web address of the app/i);
    });

    it('declares provider modes defaulting to mock (§3)', () => {
      const webService = blueprint.services.find((s) => s.type === 'web');

      const providerModes = [
        'OTP_PROVIDER_MODE',
        'PAYMENT_PROVIDER_MODE',
        'WHATSAPP_PROVIDER_MODE',
        'TELEPHONY_PROVIDER_MODE',
      ];

      for (const mode of providerModes) {
        const envVar = webService?.envVars?.find((v) => v.key === mode);
        expect(envVar).toBeDefined();
        expect(envVar?.value).toBe('mock');
      }
    });

    it('declares sensitive credentials with sync: false, generateValue: true, or fromService (no committed secrets)', () => {
      const sensitiveKeys = [
        'DATABASE_URL',
        'DIRECT_URL',
        'REDIS_PASSWORD',
        'RAZORPAY_KEY_ID',
        'RAZORPAY_KEY_SECRET',
        'RAZORPAY_WEBHOOK_SECRET',
        'WHATSAPP_ACCESS_TOKEN',
        'SMS_API_KEY',
        'CALL_ROUTING_KEY',
        'PAYOUT_ACCOUNT_KEY',
        'PERMANENT_BAN_HASH_KEY',
        'TELEPHONY_WEBHOOK_SECRET',
        'MESSAGE_WEBHOOK_SECRET',
        'SUPABASE_URL',
        'SUPABASE_SERVICE_ROLE_KEY',
      ];

      for (const service of blueprint.services) {
        for (const envVar of service.envVars || []) {
          if (sensitiveKeys.includes(envVar.key)) {
            // Must not have a committed plaintext secret value
            expect(envVar.value).toBeUndefined();
            // Must be marked sync: false, generateValue: true, or fromService
            const isProtected =
              envVar.sync === false ||
              envVar.generateValue === true ||
              envVar.fromService !== undefined;
            expect(isProtected).toBe(true);
          }
        }
      }
    });
  });

  describe('4. Documentation (DEPLOY.md)', () => {
    it('declares UPI collection configuration without values and documents its optional startup behavior', () => {
      const webService = blueprint.services.find((s) => s.type === 'web');
      for (const key of ['COMPANY_UPI_VPA', 'COMPANY_UPI_PAYEE_NAME']) {
        const variable = webService?.envVars?.find((v) => v.key === key);
        expect(variable).toMatchObject({ key, sync: false });
        expect(variable?.value).toBeUndefined();
      }
      const content = fs.readFileSync(deployMdPath, 'utf8');
      expect(content).toContain('COMPANY_UPI_VPA');
      expect(content).toContain('COMPANY_UPI_PAYEE_NAME');
      expect(content).toContain('server can start without it');
    });

    it('declares company legal name with sync: false allowing runtime configuration without redeploy', () => {
      const webService = blueprint.services.find((s) => s.type === 'web');
      const companyNameVar = webService?.envVars?.find((v) => v.key === 'COMPANY_LEGAL_NAME');
      expect(companyNameVar).toBeDefined();
      expect(companyNameVar?.sync).toBe(false);
      expect(companyNameVar?.value).toBeUndefined();
    });

    it('provides clear dashboard-based instructions without requiring terminal or command line', () => {
      const content = fs.readFileSync(deployMdPath, 'utf8');

      // Mentions the required providers and dashboards
      expect(content).toContain('Render');
      expect(content).toContain('Supabase');
      expect(content).toContain('Render Key Value');
      expect(content).not.toContain('Upstash');

      // Explains migrations and preDeployCommand
      expect(content).toContain('npm run migrate:deploy');
      expect(content).toContain('Pre-Deploy');

      // Explains PROCESS_ROLE gating
      expect(content).toContain('PROCESS_ROLE');

      // Explicitly written for non-terminal operators
      expect(content).toContain('No command line or terminal is required');

      // Prominent warning on Cloudflare Access enforcement before real data entry
      expect(content).toContain('CLOUDFLARE_ACCESS_ENFORCED');
      expect(content).toContain('MUST be set to');
      expect(content).toContain('before any real candidate');

      // Phase 11: Call routing key, webhook addresses, and private recordings bucket in Supabase
      expect(content).toContain('CALL_ROUTING_KEY');
      expect(content).toContain('TELEPHONY_WEBHOOK_SECRET');
      expect(content).toContain('MESSAGE_WEBHOOK_SECRET');
      expect(content).toContain('SUPABASE_SERVICE_ROLE_KEY');
      expect(content).toContain('recordings');
      expect(content).toContain('/telephony/webhook/call-status');
      expect(content).toContain('/telephony/inbound');
      // Route removed from the app; it must not be offered to a vendor.
      expect(content).not.toContain('/payments/payout-webhook');
      expect(content).toContain('/messages/webhook/whatsapp');
      expect(content).toContain('/messages/webhook/sms');
    });

    it('verifies docs/calling-vendor-checklist.md documents all technical requirements and vendor comparison', () => {
      const checklistPath = path.join(rootDir, 'docs/calling-vendor-checklist.md');
      expect(fs.existsSync(checklistPath)).toBe(true);
      const checklist = fs.readFileSync(checklistPath, 'utf8');

      // Agent leg as ordinary mobile
      expect(checklist).toContain('Agent Leg');
      expect(checklist).toContain('ordinary mobile number');

      // Customer sees company number only
      expect(checklist).toContain('Customer Leg');
      expect(checklist).toContain('only Laboura');

      // Recording
      expect(checklist).toContain('This call is recorded for quality and service.');

      // CallStatusEvent fields
      expect(checklist).toContain('CallStatusEvent');
      expect(checklist).toContain('providerCallId');
      expect(checklist).toContain('durationSec');
      expect(checklist).toContain('recordingUrl');

      // 140 / 1600 series
      expect(checklist).toContain('140');
      expect(checklist).toContain('1600');

      // Exotel vs Tata choice check
      expect(checklist).toContain('Exotel');
      expect(checklist).toContain('Tata');
    });
  });
  describe('5. Render + Supabase hosting readiness', () => {
    const web = () => blueprint.services.find((s) => s.type === 'web') as RenderService;
    const worker = () => blueprint.services.find((s) => s.type === 'worker') as RenderService;
    const keyValue = () => blueprint.services.find((s) => s.type === 'keyvalue') as RenderService;
    const envOf = (service: RenderService, key: string) =>
      service.envVars?.find((v) => v.key === key);

    it('runs every service in Singapore', () => {
      for (const service of blueprint.services) {
        expect({ name: service.name, region: service.region }).toEqual({
          name: service.name,
          region: 'singapore',
        });
      }
    });

    it('installs devDependencies and generates the Prisma client before building, on both app services', () => {
      for (const service of [web(), worker()]) {
        const build = service.buildCommand ?? '';
        expect(build).toMatch(/^npm ci --include=dev && /);
        expect(build.indexOf('prisma generate')).toBeGreaterThan(-1);
        expect(build.indexOf('prisma generate')).toBeLessThan(build.indexOf('npm run build'));
      }
    });

    it('builds the worker with the same API build as the web service (build:api), so it never runs stale code', () => {
      const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8')) as {
        scripts: Record<string, string>;
      };
      expect(worker().buildCommand).toBe('npm ci --include=dev && npx prisma generate && npm run build:api');
      // The web service's full build starts with exactly the API build.
      // 3 GB: the server code no longer compiles in Node's default 2 GB (31 Dec 2026).
      expect(pkg.scripts['build:api']).toBe('node --max-old-space-size=3072 node_modules/@nestjs/cli/bin/nest.js build');
      expect(pkg.scripts.build.startsWith(`${pkg.scripts['build:api']} && `)).toBe(true);
      expect(web().buildCommand).toMatch(/&& npm run build$/);
      expect(pkg.scripts['start:worker']).toBe('node dist/worker');
    });

    it('declares a paid, private Render Key Value with the noeviction policy BullMQ needs', () => {
      const kv = keyValue();
      expect(kv.name).toBe('laboura-redis');
      expect(kv.maxmemoryPolicy).toBe('noeviction');
      expect(kv.plan).toBeDefined();
      expect(kv.plan).not.toBe('free');
      expect(kv.ipAllowList).toEqual([]);
    });

    it('wires REDIS_HOST and REDIS_PORT on both app services from the Key Value, with TLS off on the internal address', () => {
      for (const service of [web(), worker()]) {
        expect(envOf(service, 'REDIS_HOST')?.fromService).toEqual({
          type: 'keyvalue',
          name: 'laboura-redis',
          property: 'host',
        });
        expect(envOf(service, 'REDIS_PORT')?.fromService).toEqual({
          type: 'keyvalue',
          name: 'laboura-redis',
          property: 'port',
        });
        expect(envOf(service, 'REDIS_TLS')?.value).toBe('false');
        expect(envOf(service, 'REDIS_PASSWORD')).toBeUndefined();
      }
    });

    it('uses TRUST_PROXY_HOPS (the name the code reads), not TRUSTED_PROXY_HOPS', () => {
      expect(envOf(web(), 'TRUST_PROXY_HOPS')?.value).toBe('1');
      for (const service of blueprint.services) {
        expect(envOf(service, 'TRUSTED_PROXY_HOPS')).toBeUndefined();
      }
    });

    it('stores uploads in Supabase on both the web service and the worker', () => {
      for (const service of [web(), worker()]) {
        for (const key of [
          'CANDIDATE_PHOTO_STORAGE_MODE',
          'BUSINESS_PHOTO_STORAGE_MODE',
          'AGREEMENT_STORAGE_MODE',
          'RECORDING_STORAGE_MODE',
        ]) {
          expect({ service: service.name, key, value: envOf(service, key)?.value }).toEqual({
            service: service.name,
            key,
            value: 'supabase',
          });
        }
        expect(envOf(service, 'SUPABASE_URL')).toBeDefined();
        expect(envOf(service, 'SUPABASE_SERVICE_ROLE_KEY')).toBeDefined();
      }
    });

    it('asks for both Supabase connection strings: DATABASE_URL (transaction pooler) and DIRECT_URL (session pooler)', () => {
      expect(envOf(web(), 'DATABASE_URL')).toMatchObject({ sync: false });
      expect(envOf(web(), 'DIRECT_URL')).toMatchObject({ sync: false });
      expect(envOf(worker(), 'DATABASE_URL')?.fromService?.envVarKey).toBe('DATABASE_URL');

      const schema = fs.readFileSync(path.join(rootDir, 'prisma/schema.prisma'), 'utf8');
      expect(schema).toMatch(/directUrl\s*=\s*env\("DIRECT_URL"\)/);

      const deploy = fs.readFileSync(deployMdPath, 'utf8');
      expect(deploy).toContain(':6543');
      expect(deploy).toContain('pgbouncer=true&connection_limit=5&sslmode=require');
      expect(deploy).toContain('DIRECT_URL');
      expect(deploy).toMatch(/[Ss]ession pooler/);
      expect(deploy).toMatch(/[Tt]ransaction pooler/);
    });

    it('lets /health/ready on the web service watch the worker heartbeat', () => {
      expect(envOf(web(), 'WORKER_HEARTBEAT_CHECK')?.value).toBe('true');
      expect(envOf(worker(), 'WORKER_HEARTBEAT_CHECK')).toBeUndefined();
    });

    it('leaves a marked place in the web build command for the web/ app build', () => {
      const raw = fs.readFileSync(renderYamlPath, 'utf8');
      expect(raw).toContain('WEB APP BUILD STEP GOES HERE');
    });

    it('DEPLOY.md covers the Supabase Data API, the four private buckets and a restore test', () => {
      const deploy = fs.readFileSync(deployMdPath, 'utf8');
      expect(deploy).toContain('Data API');
      expect(deploy).toMatch(/row level security/i);
      for (const bucket of ['candidate-photos', 'business-photos', 'agreements', 'recordings']) {
        expect(deploy).toContain(bucket);
      }
      expect(deploy).toMatch(/test one restore/i);
      expect(deploy).not.toMatch(/Render Postgres/i);
    });

    it('the disaster recovery runbook is about Supabase, not Render Postgres or Upstash', () => {
      const runbook = fs.readFileSync(path.join(rootDir, 'docs/DISASTER_RECOVERY.md'), 'utf8');
      expect(runbook).toContain('Supabase');
      expect(runbook).toMatch(/Restore to a New Project/i);
      expect(runbook).not.toMatch(/Render (Managed )?PostgreSQL|Render Postgres/i);
      expect(runbook).not.toContain('Upstash');
    });
  });
});

describe('B1: render.free.yaml — the free-tier setup for testing', () => {
  const rootDir = path.resolve(__dirname, '../../');
  const free = yaml.load(fs.readFileSync(path.join(rootDir, 'render.free.yaml'), 'utf8')) as RenderBlueprint;
  const deploy = fs.readFileSync(path.join(rootDir, 'DEPLOY.md'), 'utf8');
  const web = () => free.services.find((s) => s.type === 'web') as RenderService;
  const kv = () => free.services.find((s) => s.type === 'keyvalue') as RenderService;
  const envOf = (service: RenderService, key: string) => service.envVars?.find((v) => v.key === key);

  it('is one free web service and one free Key Value, both in Singapore, and no worker', () => {
    expect(free.services.map((s) => s.type).sort()).toEqual(['keyvalue', 'web']);
    for (const service of free.services) {
      expect({ name: service.name, plan: service.plan, region: service.region }).toEqual({
        name: service.name,
        plan: 'free',
        region: 'singapore',
      });
    }
    expect(kv().maxmemoryPolicy).toBe('noeviction');
    expect(kv().ipAllowList).toEqual([]);
  });

  it('applies the migrations at the end of the build (free services have no Pre-Deploy Command)', () => {
    expect(web().preDeployCommand).toBeUndefined();
    expect(web().buildCommand).toBe(
      'npm ci --include=dev && npx prisma generate && npm run build && npm run migrate:deploy',
    );
    expect(web().buildCommand?.endsWith('&& npm run migrate:deploy')).toBe(true);
    expect(web().startCommand).toBe('npm run start:prod');
    expect(web().healthCheckPath).toBe('/health');
  });

  it('runs the jobs in the single web process (PROCESS_ROLE=all) and watches them on /health/ready', () => {
    expect(envOf(web(), 'PROCESS_ROLE')?.value).toBe('all');
    expect(envOf(web(), 'WORKER_HEARTBEAT_CHECK')?.value).toBe('true');
    expect(envOf(web(), 'NODE_ENV')?.value).toBe('production');
    expect(envOf(web(), 'TRUST_PROXY_HOPS')?.value).toBe('1');
  });

  it('wires Redis from the free Key Value and keeps every vendor in mock mode, with no committed secret', () => {
    expect(envOf(web(), 'REDIS_HOST')?.fromService).toEqual({ type: 'keyvalue', name: kv().name, property: 'host' });
    expect(envOf(web(), 'REDIS_PORT')?.fromService).toEqual({ type: 'keyvalue', name: kv().name, property: 'port' });
    for (const mode of ['OTP_PROVIDER_MODE', 'SMS_PROVIDER_MODE', 'PAYMENT_PROVIDER_MODE', 'WHATSAPP_PROVIDER_MODE', 'TELEPHONY_PROVIDER_MODE']) {
      expect({ mode, value: envOf(web(), mode)?.value }).toEqual({ mode, value: 'mock' });
    }
    for (const key of ['DATABASE_URL', 'DIRECT_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'PUBLIC_APP_URL']) {
      expect(envOf(web(), key)).toMatchObject({ sync: false });
      expect(envOf(web(), key)?.value).toBeUndefined();
    }
    for (const key of ['JWT_SECRET', 'LOGIN_CODE_SECRET', 'STAFF_BOOTSTRAP_SECRET', 'CALL_ROUTING_KEY', 'PAYOUT_ACCOUNT_KEY', 'PERMANENT_BAN_HASH_KEY']) {
      expect(envOf(web(), key)?.generateValue).toBe(true);
    }
  });

  it('leaves the paid render.yaml as it was', () => {
    const paid = yaml.load(fs.readFileSync(path.join(rootDir, 'render.yaml'), 'utf8')) as RenderBlueprint;
    expect(paid.services.map((s) => s.type).sort()).toEqual(['keyvalue', 'web', 'worker']);
    expect(paid.services.find((s) => s.type === 'web')?.preDeployCommand).toBe('npm run migrate:deploy');
  });

  it('DEPLOY.md has the beginner "Free tier for testing" steps: Mumbai Supabase, uptime monitor, proxy hops', () => {
    expect(deploy).toContain('## Free tier for testing');
    expect(deploy).toContain('render.free.yaml');
    expect(deploy).toMatch(/Mumbai/);
    expect(deploy).toContain('ap-south-1');
    expect(deploy).toMatch(/uptime monitor/i);
    expect(deploy).toContain('/health/ready');
    expect(deploy).toMatch(/10 minutes/);
    expect(deploy).toContain('TRUST_PROXY_HOPS');
    expect(deploy).toContain('PROCESS_ROLE');
    expect(deploy).toContain('npm ci --include=dev && npx prisma generate && npm run build && npm run migrate:deploy');
  });
});

describe('render.production.yaml — the live setup (app.laboura.in), deployed by hand', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { assertNoPretendSmsOnLive } = require('../common/process/no-pretend-sms') as typeof import('../common/process/no-pretend-sms');
  const { assertNoPretendOtpOnLive } = require('../common/process/no-pretend-otp') as typeof import('../common/process/no-pretend-otp');
  const { assertCustomerOtpTestModeSafe, assertHumanCheckSafe } =
    require('../common/customer-auth/customer-otp-test-mode') as typeof import('../common/customer-auth/customer-otp-test-mode');
  const { assertDurableUploadStorage } = require('../common/storage/durable-storage') as typeof import('../common/storage/durable-storage');
  const { assertKnownProcessRole } = require('../common/process/process-role') as typeof import('../common/process/process-role');
  const { assertNoMockIdCheck } = require('../common/process/no-mock-id-check') as typeof import('../common/process/no-mock-id-check');
  const { assertStoreReviewLoginSafe } = require('../common/otp/store-review-login') as typeof import('../common/otp/store-review-login');
  const { assertSafeRecipientsSafe } = require('../common/safe-recipients/safe-recipients') as typeof import('../common/safe-recipients/safe-recipients');
  const { assertUidaiCertificatesPinned, loadUidaiCertificates } =
    require('../modules/aadhaar-qr/uidai-certificates') as typeof import('../modules/aadhaar-qr/uidai-certificates');
  const { resolveTrustProxyHops } = require('../common/http/trust-proxy') as typeof import('../common/http/trust-proxy');
  const { CloudflareAccessVerifier } = require('../common/auth/cloudflare-access.verifier') as typeof import('../common/auth/cloudflare-access.verifier');
  /* eslint-enable @typescript-eslint/no-require-imports */

  const rootDir = path.resolve(__dirname, '../../');
  const load = (file: string) => yaml.load(fs.readFileSync(path.join(rootDir, file), 'utf8')) as RenderBlueprint & {
    services: Array<RenderService & { autoDeploy?: boolean; autoDeployTrigger?: string; branch?: string }>;
  };
  const prod = load('render.production.yaml');
  const runbookPath = path.join(rootDir, 'docs/PRODUCTION_SETUP.md');
  const web = () => prod.services.find((s) => s.type === 'web') as RenderService & { autoDeploy?: boolean; autoDeployTrigger?: string };
  const worker = () => prod.services.find((s) => s.type === 'worker') as RenderService & { autoDeploy?: boolean; autoDeployTrigger?: string };
  const kv = () => prod.services.find((s) => s.type === 'keyvalue') as RenderService;
  const envOf = (service: RenderService, key: string) => service.envVars?.find((v) => v.key === key);

  /** What a process would see: fixed values as written, fromService copied, typed and generated secrets as stand-ins. */
  function simulatedEnv(service: RenderService): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {};
    const fingerprints = loadUidaiCertificates().map((k) => k.fingerprint256).join(',');
    const standIn = (key: string) =>
      key === 'UIDAI_CERT_FINGERPRINTS' ? fingerprints : key === 'SUPABASE_URL' ? 'https://example.supabase.co' : `stand-in-${key.toLowerCase()}-0123456789abcdef0123456789`;
    for (const v of service.envVars ?? []) {
      if (v.value !== undefined) env[v.key] = String(v.value);
      else if (v.fromService?.type === 'keyvalue') env[v.key] = v.fromService.property === 'port' ? '6379' : 'red-standin';
      else if (v.fromService) {
        const source = envOf(web(), v.fromService.envVarKey ?? '');
        env[v.key] = source?.value !== undefined ? String(source.value) : standIn(v.key);
      } else env[v.key] = standIn(v.key);
    }
    return env;
  }

  it('is a web service, a worker and a paid Key Value in Singapore, named apart from the test services', () => {
    expect(prod.services.map((s) => s.type).sort()).toEqual(['keyvalue', 'web', 'worker']);
    const otherNames = new Set([...load('render.yaml').services, ...load('render.free.yaml').services].map((s) => s.name));
    for (const service of prod.services) {
      expect(otherNames.has(service.name)).toBe(false);
      expect(service.name.startsWith('laboura-prod-')).toBe(true);
      expect(service.region).toBe('singapore');
      expect(service.plan).toBeDefined();
      expect(service.plan).not.toBe('free');
    }
    expect(kv().maxmemoryPolicy).toBe('noeviction');
    expect(kv().ipAllowList).toEqual([]);
  });

  it('never deploys by itself: auto-deploy is off on the web service and the worker', () => {
    for (const service of [web(), worker()]) {
      expect(service.autoDeploy).toBe(false);
      expect(service.autoDeployTrigger).toBe('off');
    }
  });

  it('builds, migrates and starts like render.yaml (migrations on the web service only, no seed)', () => {
    const paid = load('render.yaml');
    const paidWeb = paid.services.find((s) => s.type === 'web') as RenderService;
    const paidWorker = paid.services.find((s) => s.type === 'worker') as RenderService;
    expect(web().buildCommand).toBe(paidWeb.buildCommand);
    expect(web().preDeployCommand).toBe('npm run migrate:deploy');
    expect(web().startCommand).toBe('npm run start:prod');
    expect(web().healthCheckPath).toBe('/health');
    expect(worker().buildCommand).toBe(paidWorker.buildCommand);
    expect(worker().preDeployCommand).toBeUndefined();
    expect(worker().startCommand).toBe('npm run start:worker');
    // The test data seed never runs on production: no build, pre-deploy or start command calls it.
    for (const service of [web(), worker()]) {
      for (const command of [service.buildCommand, service.preDeployCommand, service.startCommand]) expect(command ?? '').not.toMatch(/seed/);
    }
  });

  it('is the live setup on both app services, with the addresses app.laboura.in and field.laboura.in', () => {
    for (const service of [web(), worker()]) {
      expect(envOf(service, 'LABOURA_SETUP')?.value).toBe('live');
      expect(envOf(service, 'NODE_ENV')?.value).toBe('production');
      expect(envOf(service, 'CUSTOMER_OTP_TEST_MODE')?.value).toBe('off');
      // PIN sign-in until Meta approves WhatsApp codes (owner, 10 Dec 2026).
      expect(envOf(service, 'CUSTOMER_SIGNIN_MODE')?.value).toBe('pin');
    }
    expect(envOf(web(), 'PROCESS_ROLE')?.value).toBe('web');
    expect(envOf(worker(), 'PROCESS_ROLE')?.value).toBe('worker');
    expect(envOf(web(), 'PUBLIC_APP_URL')?.value).toBe('https://app.laboura.in');
    expect(envOf(web(), 'FIELD_HOST')?.value).toBe('field.laboura.in');
    expect(envOf(worker(), 'PUBLIC_APP_URL')?.fromService).toEqual({ type: 'web', name: 'laboura-prod-api', envVarKey: 'PUBLIC_APP_URL' });
    expect(envOf(web(), 'WORKER_HEARTBEAT_CHECK')?.value).toBe('true');
    expect(resolveTrustProxyHops(envOf(web(), 'TRUST_PROXY_HOPS')?.value)).toBe(2);
  });

  it('is WhatsApp only through Meta: SMS off, no pretend SMS, on both app services', () => {
    for (const service of [web(), worker()]) {
      expect(envOf(service, 'SMS_PROVIDER_MODE')?.value).toBe('off');
      expect(envOf(service, 'OTP_PROVIDER_MODE')?.value).toBe('off');
      expect(envOf(service, 'WHATSAPP_PROVIDER_MODE')?.value).toBe('meta');
      // Values the provider factories accept (an unknown value stops the start).
      expect(['mock', 'off', 'real', 'msg91', 'dlt']).toContain(envOf(service, 'OTP_PROVIDER_MODE')?.value);
      expect(['mock', 'real', 'razorpay']).toContain(envOf(service, 'PAYMENT_PROVIDER_MODE')?.value);
      expect(['mock', 'telecmi', 'real', 'exotel', 'twilio']).toContain(envOf(service, 'TELEPHONY_PROVIDER_MODE')?.value);
      expect(['mock', 'real', 'expo']).toContain(envOf(service, 'CUSTOMER_PUSH_PROVIDER_MODE')?.value);
    }
    // The worker sends WhatsApp messages too: it gets the sending keys from the web service.
    for (const key of ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_BUSINESS_ACCOUNT_ID']) {
      expect(envOf(web(), key)).toMatchObject({ sync: false });
      expect(envOf(worker(), key)?.fromService).toEqual({ type: 'web', name: 'laboura-prod-api', envVarKey: key });
    }
    for (const key of ['WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN']) expect(envOf(web(), key)).toMatchObject({ sync: false });
  });

  it('UPI first: no card and no "Send by SMS" on production (card gateway and SMS not set up)', () => {
    expect(envOf(web(), 'CARD_PAYMENTS_ENABLED')?.value).toBe('false');
    expect(cardPaymentsEnabled(simulatedEnv(web()))).toBe(false);
    expect(smsCodesAvailable(simulatedEnv(web()))).toBe(false);
  });

  it('turns Cloudflare Access on from the first start and asks for its two values', () => {
    expect(envOf(web(), 'CLOUDFLARE_ACCESS_ENFORCED')?.value).toBe('true');
    expect(envOf(web(), 'CLOUDFLARE_ACCESS_TEAM_DOMAIN')).toMatchObject({ sync: false });
    expect(envOf(web(), 'CLOUDFLARE_ACCESS_AUD')).toMatchObject({ sync: false });
  });

  it('passes every start-up check of the live setup, on the web service and on the worker', () => {
    for (const service of [web(), worker()]) {
      const env = simulatedEnv(service);
      expect(() => assertKnownProcessRole(env)).not.toThrow();
      expect(() => assertDurableUploadStorage(env)).not.toThrow();
      expect(() => assertNoMockIdCheck(env)).not.toThrow();
      expect(() => assertNoPretendSmsOnLive(env)).not.toThrow();
      expect(() => assertNoPretendOtpOnLive(env)).not.toThrow();
      expect(() => assertStoreReviewLoginSafe(env)).not.toThrow();
      expect(() => assertUidaiCertificatesPinned(env)).not.toThrow();
      expect(() => assertCustomerOtpTestModeSafe(env)).not.toThrow();
      expect(() => assertHumanCheckSafe(env)).not.toThrow();
      expect(() => assertSafeRecipientsSafe(env)).not.toThrow();
      // The test site's safety list is never on the live setup: copying it there stops the start.
      expect(envOf(service, 'TEST_SAFE_RECIPIENTS')).toBeUndefined();
      expect(() => assertSafeRecipientsSafe({ ...env, TEST_SAFE_RECIPIENTS: '9100000001' })).toThrow(/LABOURA_SETUP=test/);
      expect(resolveTrustProxyHops(env.TRUST_PROXY_HOPS)).toBeGreaterThanOrEqual(0);
      for (const key of ['JWT_SECRET', 'LOGIN_CODE_SECRET', 'CALL_ROUTING_KEY', 'PAYOUT_ACCOUNT_KEY', 'PERMANENT_BAN_HASH_KEY', 'DATABASE_URL', 'PUBLIC_APP_URL']) {
        expect({ service: service.name, key, set: Boolean(env[key]) }).toEqual({ service: service.name, key, set: true });
      }
    }
    // The UIDAI check really runs on live: without the fingerprints it refuses.
    expect(() => assertUidaiCertificatesPinned({ ...simulatedEnv(worker()), UIDAI_CERT_FINGERPRINTS: '' })).toThrow(/UIDAI_CERT_FINGERPRINTS/);
    // Cloudflare Access on: the web service starts only with its team domain and AUD.
    const saved = { ...process.env };
    try {
      Object.assign(process.env, simulatedEnv(web()));
      expect(() => new CloudflareAccessVerifier().onModuleInit()).not.toThrow();
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
      Object.assign(process.env, saved);
    }
  });

  it('commits no secret: secrets are generated, typed in the dashboard or copied from the web service', () => {
    const fixedAllowed = new Set([
      'NODE_ENV', 'PROCESS_ROLE', 'LABOURA_SETUP', 'TRUST_PROXY_HOPS', 'WORKER_HEARTBEAT_CHECK', 'PUBLIC_APP_URL', 'FIELD_HOST',
      'REDIS_TLS', 'JWT_EXPIRES_IN', 'CUSTOMER_OTP_TEST_MODE', 'CUSTOMER_SIGNIN_MODE', 'CUSTOMER_OTP_DAILY_LIMIT', 'HUMAN_CHECK_PROVIDER_MODE',
      'CANDIDATE_PHOTO_STORAGE_MODE', 'BUSINESS_PHOTO_STORAGE_MODE', 'AGREEMENT_STORAGE_MODE', 'RECORDING_STORAGE_MODE',
      'CLOUDFLARE_ACCESS_ENFORCED', 'SMS_PROVIDER_MODE', 'OTP_PROVIDER_MODE', 'WHATSAPP_PROVIDER_MODE', 'PAYMENT_PROVIDER_MODE',
      'TELEPHONY_PROVIDER_MODE', 'CUSTOMER_PUSH_PROVIDER_MODE', 'CARD_PAYMENTS_ENABLED',
    ]);
    for (const service of [web(), worker()]) {
      for (const v of service.envVars ?? []) {
        if (v.value !== undefined) {
          expect({ service: service.name, key: v.key, fixedAllowed: fixedAllowed.has(v.key) }).toEqual({ service: service.name, key: v.key, fixedAllowed: true });
          expect(String(v.value)).not.toMatch(/postgres(ql)?:\/\/|redis:\/\/|password|secret/i);
        } else {
          expect(v.sync === false || v.generateValue === true || v.fromService !== undefined).toBe(true);
        }
      }
    }
    for (const key of ['JWT_SECRET', 'LOGIN_CODE_SECRET', 'STAFF_BOOTSTRAP_SECRET', 'CALL_ROUTING_KEY', 'PAYOUT_ACCOUNT_KEY', 'PERMANENT_BAN_HASH_KEY', 'CUSTOMER_JWT_SECRET']) {
      expect(envOf(web(), key)?.generateValue).toBe(true);
    }
  });

  it('copies to the worker only settings the production web service declares, and wires Redis from its own Key Value', () => {
    for (const v of worker().envVars ?? []) {
      if (v.fromService?.type === 'web') {
        expect(v.fromService.name).toBe('laboura-prod-api');
        expect({ key: v.key, declaredOnWeb: Boolean(envOf(web(), v.fromService.envVarKey ?? '')) }).toEqual({ key: v.key, declaredOnWeb: true });
      }
    }
    for (const service of [web(), worker()]) {
      expect(envOf(service, 'REDIS_HOST')?.fromService).toEqual({ type: 'keyvalue', name: 'laboura-prod-redis', property: 'host' });
      expect(envOf(service, 'REDIS_PORT')?.fromService).toEqual({ type: 'keyvalue', name: 'laboura-prod-redis', property: 'port' });
      expect(envOf(service, 'REDIS_PASSWORD')).toBeUndefined();
    }
  });

  it('docs/PRODUCTION_SETUP.md covers every setting the web service declares, the manual release and the go-live checklist', () => {
    expect(fs.existsSync(runbookPath)).toBe(true);
    const runbook = fs.readFileSync(runbookPath, 'utf8');
    for (const v of web().envVars ?? []) expect({ key: v.key, documented: runbook.includes(v.key) }).toEqual({ key: v.key, documented: true });
    for (const text of ['render.production.yaml', 'Auto Sync', 'Manual Deploy', 'app.laboura.in', 'field.laboura.in', 'laboura-production', 'Go-live checklist', 'EXPO_PUBLIC_API_URL']) {
      expect(runbook).toContain(text);
    }
  });
});
