/** 櫃台、投郵筒 */
import type { FastifyInstance } from 'fastify';
import { requireMember, user } from '../app.ts';
import {
  appendEnvelope,
  confirmAddress,
  getCounter,
  getTrip,
  goHome,
  insertLetter,
  patchCounter,
  placePostmark,
  placeStamp,
  seal,
  setBox,
  startTrip,
  type CounterPatch,
} from '../services/counter.ts';
import { postLetter } from '../services/shipments.ts';
import { enm, num, obj, posSchema, str, strokeSchema, uuidParam } from './schemas.ts';

type IdP = { Params: { id: string } };
const uuidOrNull = { type: ['string', 'null'], pattern: '^[0-9a-fA-F-]{36}$' };

export async function postRoutes(app: FastifyInstance) {
  const ctx = app.ctx;

  await app.register(async (r) => {
    r.addHook('preHandler', requireMember);

    /** 把信拿到櫃台：不用選地點、不用等（D-076） */
    r.post<IdP & { Body?: { box?: 'green' | 'red' } }>(
      '/letters/:id/trip',
      { schema: { params: uuidParam(), body: { ...obj({ box: enm('green', 'red') }), nullable: true } } },
      async (req, reply) => reply.status(201).send(await startTrip(ctx, user(req).id, req.params.id, req.body ?? {})),
    );
    r.get<IdP>('/letters/:id/trip', { schema: { params: uuidParam() } }, async (req) => ({ trip: await getTrip(ctx, user(req).id, req.params.id) }));
    /** 換郵筒（綠色普通／紅色限時） */
    r.post<IdP & { Body: { box: 'green' | 'red' } }>(
      '/letters/:id/trip/box',
      { schema: { params: uuidParam(), body: obj({ box: enm('green', 'red') }, ['box']) } },
      async (req) => setBox(ctx, user(req).id, req.params.id, req.body.box),
    );
    r.post<IdP>('/letters/:id/trip/home', { schema: { params: uuidParam() } }, async (req, reply) => {
      await goHome(ctx, user(req).id, req.params.id);
      return reply.status(204).send();
    });

    /* ---- 櫃台 ---- */
    r.get<IdP>('/letters/:id/counter', { schema: { params: uuidParam() } }, async (req) => getCounter(ctx, user(req).id, req.params.id));

    r.patch<IdP & { Body: CounterPatch }>(
      '/letters/:id/counter',
      {
        schema: {
          params: uuidParam(),
          body: obj({
            env: enm('post', 'kraft', 'chinese', 'wax', 'custom', 'card'),
            skinAttachmentId: str({ pattern: '^[0-9a-fA-F-]{36}$' }),
            stamp: enm('plum', 'junk', 'bird', 'tear', 's5', 's6', 's2', 's10', 's7'),
            stampAttachmentId: uuidOrNull,
            pm: enm('date', 'wave'),
            pmAttachmentId: uuidOrNull,
            emode: enm('type', 'hand'),
            cardSide: enm('front', 'back'),
          }),
        },
      },
      async (req) => patchCounter(ctx, user(req).id, req.params.id, req.body),
    );

    r.post<IdP>('/letters/:id/counter/confirm-address', { schema: { params: uuidParam() } }, async (req) =>
      confirmAddress(ctx, user(req).id, req.params.id),
    );

    r.post<IdP & { Body: { zone: 'from' | 'to'; text?: string; stroke?: never; box?: { x: number; y: number; w: number }; opId?: string } }>(
      '/letters/:id/counter/envelope-text',
      {
        schema: {
          params: uuidParam(),
          body: obj(
            {
              zone: enm('from', 'to'),
              text: str({ minLength: 1, maxLength: 400 }),
              stroke: strokeSchema,
              box: obj({ x: num(), y: num(), w: num() }, ['x', 'y', 'w']),
              opId: str({ pattern: '^[0-9a-fA-F-]{36}$' }),
            },
            ['zone'],
          ),
        },
      },
      async (req, reply) => reply.status(201).send(await appendEnvelope(ctx, user(req).id, req.params.id, req.body)),
    );

    r.post<IdP>('/letters/:id/counter/insert', { schema: { params: uuidParam() } }, async (req) => insertLetter(ctx, user(req).id, req.params.id));
    r.post<IdP>('/letters/:id/counter/seal', { schema: { params: uuidParam() } }, async (req) => seal(ctx, user(req).id, req.params.id));
    r.post<IdP & { Body: { x: number; y: number; r: number } }>(
      '/letters/:id/counter/stamp',
      { schema: { params: uuidParam(), body: posSchema } },
      async (req) => placeStamp(ctx, user(req).id, req.params.id, req.body),
    );
    r.post<IdP & { Body: { x: number; y: number; r: number } }>(
      '/letters/:id/counter/postmark',
      { schema: { params: uuidParam(), body: posSchema } },
      async (req) => placePostmark(ctx, user(req).id, req.params.id, req.body),
    );

    /** 投郵筒：檢查寄出前條件，建立寄件與排程 */
    r.post<IdP>('/letters/:id/post', { schema: { params: uuidParam() } }, async (req, reply) =>
      reply.status(201).send(await postLetter(ctx, user(req).id, req.params.id)),
    );
  });
}
