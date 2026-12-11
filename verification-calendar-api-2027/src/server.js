import Fastify from 'fastify';
import swagger from '@fastify/swagger';
import swaggerUI from '@fastify/swagger-ui';
import { z } from 'zod';
import { config } from './config.js';
import { states } from './data/states.js';
import { normalizePlate } from './domain/plate.js';
import { findVerificationPeriod } from './domain/lookup.js';

const app = Fastify({ logger: true });
await app.register(swagger, {
  openapi: { info: { title: 'Verification Calendar API 2027', version: '1.0.0',
    description: 'Determina el periodo de verificación según el estado de registro, placa y tipo de vehículo.' } }
});
await app.register(swaggerUI, { routePrefix: '/docs' });

const querySchema = z.object({
  state: z.string().length(3).transform(v => v.toUpperCase()),
  plate: z.string().min(5).max(12),
  vehicleType: z.enum(['private', 'public_transport', 'cargo']),
  municipality: z.string().min(2).max(120).optional()
});

app.get('/health', async () => ({ status: 'ok', service: 'verification-calendar-api', year: 2027 }));
app.get('/api/v1/states', async () => ({ total: states.length, data: states }));

app.get('/api/v1/verification/calendar', async (request, reply) => {
  const parsed = querySchema.safeParse(request.query);
  if (!parsed.success) {
    return reply.code(400).send({
      error: 'Parámetros inválidos',
      details: parsed.error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message }))
    });
  }

  const plate = normalizePlate(parsed.data.plate);
  if (plate.length < 5 || plate.length > 10) {
    return reply.code(400).send({ error: 'La placa debe contener entre 5 y 10 caracteres alfanuméricos.' });
  }

  const state = states.find(item => item.code === parsed.data.state);
  if (!state) return reply.code(404).send({ error: 'Estado de registro no reconocido.' });

  const result = findVerificationPeriod({
    state: state.code,
    plate,
    vehicleType: parsed.data.vehicleType,
    municipality: parsed.data.municipality ?? null
  });

  return {
    state: { code: state.code, name: state.name, basis: 'registration_state' },
    plate,
    vehicleType: parsed.data.vehicleType,
    municipality: parsed.data.municipality ?? null,
    year: 2027,
    verification: result
  };
});

app.setErrorHandler((error, request, reply) => {
  request.log.error(error);
  reply.code(500).send({ error: 'Error interno del servidor.' });
});

try {
  await app.listen({ port: config.port, host: config.host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
