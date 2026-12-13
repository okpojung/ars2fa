import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { resetDb, seedClient } from './helpers';

let app: INestApplication;
let prisma: PrismaService;
let jwt: JwtService;

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
  await app.init();
  prisma = app.get(PrismaService);
  jwt = app.get(JwtService);
});
afterAll(async () => { await app.close(); });
beforeEach(async () => { await resetDb(prisma); });

const token = (kind: 'admin' | 'user', id: string, role?: string) => ({ Authorization: `Bearer ${jwt.sign({ id, email: `${id}@example.com`, kind, role })}` });

test('customer can rename only own approved service without replacing apps or API keys', async () => {
  const c = await seedClient(prisma);
  const application = await prisma.apiApplication.findUniqueOrThrow({ where: { id: c.app.applicationId } });
  const owner = await prisma.user.findUniqueOrThrow({ where: { id: application.userId } });
  const key = await prisma.apiKey.findFirstOrThrow({ where: { applicationId: c.app.applicationId }, select: { id: true, keyHash: true } });
  const ownerAuth = token('user', owner.id);
  const outsiderAuth = token('user', 'another-user');
  const url = `/api/applications/${c.app.applicationId}/service-name`;

  await request(app.getHttpServer()).patch(url).set(outsiderAuth).send({ serviceName: '탈취' }).expect(404);
  await request(app.getHttpServer()).patch(url).set(ownerAuth).send({ serviceName: '   ' }).expect(400);
  await request(app.getHttpServer()).patch(url).set(ownerAuth).send({ serviceName: 'x'.repeat(81) }).expect(400);
  const updated = await request(app.getHttpServer()).patch(url).set(ownerAuth).send({ serviceName: '  새 서비스명  ' }).expect(200);
  expect(updated.body).toMatchObject({ id: c.app.applicationId, serviceName: '새 서비스명' });
  const detail = await request(app.getHttpServer()).get(`/api/applications/${c.app.applicationId}`).set(ownerAuth).expect(200);
  expect(detail.body.serviceName).toBe('새 서비스명');
  expect(detail.body.apps.map((a: { id: string }) => a.id)).toContain(c.app.id);
  expect(detail.body.apiKeys.map((k: { id: string }) => k.id)).toContain(key.id);
  expect((await prisma.apiKey.findUniqueOrThrow({ where: { id: key.id }, select: { keyHash: true } })).keyHash).toBe(key.keyHash);
  expect(await prisma.auditLog.count({ where: { action: 'APPLICATION_SERVICE_NAME_UPDATE', targetId: c.app.applicationId } })).toBe(1);
});

test('only super admin can hard-delete revoked key; linked history is removed and customer list follows', async () => {
  const c = await seedClient(prisma);
  const key = await prisma.apiKey.findFirstOrThrow({ where: { applicationId: c.app.applicationId } });
  const number = await prisma.virtualNumber.create({ data: { vn: '050700952000', rn: '07051901950', ordinal: 0 } });
  const s = await prisma.arsSession.create({ data: { sessionId: 'ars_key_delete_test', apiKeyId: key.id, applicationAppId: c.app.id,
    mobileAppName: c.app.mobileAppName, displayName: c.app.displayName ?? c.app.mobileAppName, clientPlatform: 'ANDROID',
    vnId: number.id, vn: number.vn, rn: number.rn, status: 'PENDING', expiresAt: new Date(Date.now() + 60_000) } });
  const req = await prisma.authRequest.create({ data: { requestId: 'key-delete-request', apiKeyId: key.id, applicationAppId: c.app.id,
    mobileAppName: c.app.mobileAppName, clientPlatform: 'ANDROID', appsid: 'test-appsid', status: 'INSTALL_REQUESTED' } });
  await prisma.authEvent.create({ data: { authRequestId: req.id, eventType: 'INSTALL', endpoint: '/test' } });
  await prisma.integrityChallenge.create({ data: { nonce: 'key-delete-nonce', apiKeyId: key.id, applicationAppId: c.app.id, expiresAt: new Date(Date.now() + 60_000) } });
  const url = `/api/admin/api-keys/${key.id}`;
  const superAdmin = token('admin', 'super-admin', 'SUPER_ADMIN');
  await request(app.getHttpServer()).delete(url).set(token('user', 'customer')).expect(403);
  await request(app.getHttpServer()).delete(url).set(token('admin', 'key-manager', 'KEY_MANAGER')).expect(403);
  await request(app.getHttpServer()).delete(url).set(superAdmin).expect(409); // active key
  await prisma.apiKey.update({ where: { id: key.id }, data: { status: 'REVOKED' } });
  await request(app.getHttpServer()).delete(url).set(superAdmin).expect(409); // pending session
  await prisma.arsSession.update({ where: { id: s.id }, data: { status: 'FAILED' } });
  const deleted = await request(app.getHttpServer()).delete(url).set(superAdmin).expect(200);
  expect(deleted.body).toMatchObject({ id: key.id, deleted: true, deletedCounts: { sessions: 1, authRequests: 1, events: 1, challenges: 1 } });
  expect(await prisma.apiKey.findUnique({ where: { id: key.id } })).toBeNull();
  expect(await prisma.arsSession.count({ where: { apiKeyId: key.id } })).toBe(0);
  expect(await prisma.authRequest.count({ where: { apiKeyId: key.id } })).toBe(0);
  expect(await prisma.authEvent.count({ where: { authRequestId: req.id } })).toBe(0);
  const application = await prisma.apiApplication.findUniqueOrThrow({ where: { id: c.app.applicationId } });
  const list = await request(app.getHttpServer()).get(`/api/applications/${c.app.applicationId}`).set(token('user', application.userId)).expect(200);
  expect(list.body.apiKeys).toHaveLength(0);
  const adminList = await request(app.getHttpServer()).get('/api/admin/api-keys').set(superAdmin).expect(200);
  expect(adminList.body.find((k: { id: string }) => k.id === key.id)).toBeUndefined();
  expect(await prisma.auditLog.count({ where: { action: 'API_KEY_PERMANENT_DELETE', targetId: key.id } })).toBe(1);
  await request(app.getHttpServer()).delete(url).set(superAdmin).expect(404);
});
