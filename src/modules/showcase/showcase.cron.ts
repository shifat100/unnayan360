import { prisma } from '../../config/prisma';
import { checkProjectLinkHealth } from './showcase.service';

export function startShowcaseHealthCheckJob() {
  const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

  const runCheck = async () => {
    try {
      const projects = await prisma.digitalProject.findMany({
        where: { moderationStatus: { in: ['PUBLISHED', 'REPUBLISHED'] } },
        orderBy: { lastCheckedAt: 'asc' },
        take: 20,
        select: { id: true },
      });

      for (const proj of projects) {
        await checkProjectLinkHealth(proj.id).catch(() => null);
      }
    } catch (err) {
      console.error('Showcase link health job error:', err);
    }
  };

  setInterval(runCheck, TWELVE_HOURS_MS);
}