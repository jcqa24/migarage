import 'dotenv/config';
import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
});

async function bootstrap() {
  logger.info('Starting Edomex Data Collector');

  logger.info(
    {
      service: 'data-collector',
      version: '1.0.0',
      environment: process.env.NODE_ENV || 'development',
    },
    'Service initialized',
  );

  logger.info(
    'No data source is configured yet. Review docs/data-sources.md before implementing collection.',
  );
}

bootstrap().catch((error) => {
  logger.error({ err: error }, 'Service startup failed');
  process.exitCode = 1;
});
