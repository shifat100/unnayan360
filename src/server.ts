import app from './app';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { startShowcaseHealthCheckJob } from './modules/showcase/showcase.cron';

async function startServer() {
  try {
    await prisma.$connect();
    console.log('✅ PostgreSQL Database connected securely.');

    const server = app.listen(env.PORT, () => {
      if (env.NODE_ENV === 'production') {
  startShowcaseHealthCheckJob();
}
      console.log(`🚀 Server running in ${env.NODE_ENV} mode on port ${env.PORT}`);
    });

    const shutdown = async () => {
      console.log('Shutting down gracefully...');
      server.close(async () => {
        await prisma.$disconnect();
        process.exit(0);
      });
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

startServer();