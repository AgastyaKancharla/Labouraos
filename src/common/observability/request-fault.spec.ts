import { Controller, Module, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { GlobalExceptionFilter } from './global-exception.filter';

@Controller()
class Door {
  @Post('door')
  door() {
    return { ok: true };
  }
  @Post('away')
  away() {
    throw Object.assign(new Error('Timed out fetching a new connection from the connection pool'), { code: 'P2024' });
  }
}
@Module({ controllers: [Door] })
class Mod {}

it('a body that is too big or not JSON is the sender\'s fault: 413 and 400, and no alarm', async () => {
  const notifyException = jest.fn();
  const app = (await Test.createTestingModule({ imports: [Mod] }).compile()).createNestApplication();
  app.useGlobalFilters(new GlobalExceptionFilter({ notifyException } as never));
  await app.init();
  await request(app.getHttpServer()).post('/door').send({ text: 'x'.repeat(200_000) }).expect(413);
  await request(app.getHttpServer()).post('/door').set('content-type', 'application/json').send('{"a":').expect(400);
  expect(notifyException).not.toHaveBeenCalled();
  await app.close();
});

it('while the database is away: 503 with plain words, and one alarm, not one for every person', async () => {
  const notifyException = jest.fn();
  const app = (await Test.createTestingModule({ imports: [Mod] }).compile()).createNestApplication();
  app.useGlobalFilters(new GlobalExceptionFilter({ notifyException } as never));
  await app.init();
  for (let i = 0; i < 3; i++) {
    const answer = await request(app.getHttpServer()).post('/away').expect(503);
    expect(answer.body.message).toBe('Laboura is busy right now. Try again in a minute.');
    expect(answer.headers['retry-after']).toBe('10');
  }
  expect(notifyException).toHaveBeenCalledTimes(1);
  await app.close();
});
